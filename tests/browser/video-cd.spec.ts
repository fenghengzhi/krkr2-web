import { readFileSync } from 'node:fs'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { test, expect, observeVideoFrames } from '../helpers/video-presentation-browser.ts'
import { installHandoffReadbacks, type ProbeWindow } from '../helpers/video-handoff-capture.ts'
import { installVideoAudioProbe, observeVideoAudio, observeVideoMedia, type VideoAudioObservation } from '../helpers/video-audio-probe.ts'
import { videoCdGameSource } from '../helpers/video-cd-game.ts'
import { vcdDiscInput } from '../helpers/vcd-disc.ts'
import { vcdMusic } from '../helpers/vcd-music.ts'
import { vcdNero, vcdSessions } from '../helpers/vcd-sessions.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { legacyFrameCode } from '../helpers/legacy-video-game.ts'
import { installVideoSeekRegistrations, observeVideoSeekRegistrations, pendingVideoRequests } from '../helpers/video-seek-registration.ts'

const cases: { backend: string; binary: boolean; disc: false | 2352 | 2336; compact?: boolean; music?: boolean; recording?: 'CCD' | 'ETN2' | 'single ETNF' }[] =
  ['asyncify', 'jspi'].flatMap(backend => [false, true].flatMap(binary =>
    [false, true].map(compact => ({ backend, binary, disc: false as const, compact }))))
cases.push({ backend: 'asyncify', binary: false, disc: 2352 }, { backend: 'asyncify', binary: false, disc: 2336 })
cases.push({ backend: 'asyncify', binary: false, disc: 2352, recording: 'CCD' },
  { backend: 'asyncify', binary: true, disc: 2336, recording: 'single ETNF' },
  { backend: 'jspi', binary: true, disc: 2336, recording: 'ETN2' })
cases.push({ backend: 'asyncify', binary: false, disc: 2352, music: true },
  { backend: 'jspi', binary: true, disc: 2336, music: true })
for (const { backend, binary, disc, compact, recording, music } of cases) {
  const scenario = music ? `a split MODE2/${disc} game disc opens both ADPCM tracks then seeks and plays the following XA movie`
    : recording ? `a ${recording} disc opens, seeks and plays its ${recording === 'single ETNF' ? 'second-track' : 'multi-session'} XA movie`
    : disc ? `a real VCD ${disc === 2336 ? 'MODE2/2336 ' : ''}CUE and BIN mounted as D: exposes its movie, opens, seeks and plays`
    : compact && binary ? 'a padded 2336-byte Video CD DAT in compressed XP3 opens, seeks and plays after an invalid DAT'
    : compact ? 'a standalone 2336-byte Video CD DAT opens, seeks and plays after an invalid DAT'
    : 'a Video CD DAT opens, seeks and plays'
  test(`${backend}/${binary ? 'bytecode' : 'source'}: ${scenario} before continuing the chapter`, async ({ page }, info) => {
    test.setTimeout(120000)
    const failures: unknown[] = [], pictures: unknown[] = [], errors: string[] = [], directory = resolve('out/verification/video-tracks'),
      reference = JSON.parse(readFileSync(resolve(directory, 'vcd-reference.json'), 'utf8')) as {
        complete: boolean; commit: string; fixtures: { file: string; bytes: number; sha256: string; normalizedVideoTimes: number[] }[]
      }, file = compact ? 'legacy-vcd-2336.dat' : 'legacy-vcd#opening.DAT',
      entry = reference.fixtures.find(item => item.file === file)!, bytes = readFileSync(resolve(directory, file)),
      mounted = disc ? vcdDiscInput(disc) : undefined, packed = compact && binary ? vcdDiscInput(2336) : undefined,
      appended = recording && recording !== 'single ETNF' ? vcdSessions(mounted!, recording) : undefined,
      imported = music ? vcdMusic(mounted!) : recording === 'single ETNF' ? [vcdNero(mounted!)] : appended?.files ?? mounted?.files,
      authored = mounted ?? packed, inputImage = (imported ?? authored?.files)?.find(file => /\.(bin|img|nrg)$/.test(file.name)),
      moviePath = mounted ? 'D:/MPEGAV/AVSEQ01.DAT' : packed ? 'movies.xp3>opening.dat' : file,
      times = authored ? authored.manifest.readback.normalizedVideoTimes : entry.normalizedVideoTimes
    expect(reference.complete).toBe(true); expect(entry).toBeDefined()
    if (process.env.GITHUB_SHA) expect(reference.commit).toBe(process.env.GITHUB_SHA)
    expect(bytes.length).toBe(entry.bytes); expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry.sha256)
    let movieInput: { name: string; mimeType: string; buffer: Buffer } =
      { name: file, mimeType: 'application/octet-stream', buffer: bytes }
    if (packed) {
      const { movie, firstDataIndex1 } = packed.manifest.layout, start = (firstDataIndex1 + movie.extent) * 2336,
        extracted = inputImage!.buffer.subarray(start, start + movie.sectors * 2336)
      expect(createHash('sha256').update(extracted).digest('hex')).toBe(movie.rawSha256)
      movieInput = { ...movieInput, name: 'movies.xp3', buffer: xp3Fixture({ 'opening.dat': extracted }, { compressed: true }).bytes }
    }
    page.on('pageerror', error => errors.push(error.message))
    await installVideoSeekRegistrations(page)
    await observeVideoFrames(page, { passive: true }); await installHandoffReadbacks(page); await installVideoAudioProbe(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const canvas = page.locator('.game-window').filter({ has: page.locator('.game-window-title', { hasText: /^Video CD chapter$/ }) }).locator('canvas[data-window-id]')
    const click = async (index: number) => {
      await canvas.scrollIntoViewIfNeeded()
      const box = await canvas.boundingBox(); expect(box).not.toBeNull()
      await canvas.click({ position: { x: (index * 112 + 54) * box!.width / 352, y: 320 * box!.height / 352 } })
    }
    // Keep the two complete RGBA planes. Serializing the unused GPU/CPU
    // comparisons as millions of individual Playwright values can stall
    // the same runner that is driving the real-time audio device.
    const capture = async (time: number) => {
      const sample = await canvas.evaluate(node => {
        const { media, paint } = (window as unknown as ProbeWindow).handoffReadbacks.capture(
          document.querySelector<HTMLVideoElement>('video[data-video-id]')!, node as HTMLCanvasElement)
        const encode = (pixels: number[]) => {
          let data = ''
          for (let i = 0; i < pixels.length; i += 8192) data += String.fromCharCode(...pixels.slice(i, i + 8192))
          return btoa(data)
        }
        return { media: { ...media, pixels: encode(media.pixels) }, paint: { ...paint, pixels: encode(paint.pixels) } }
      })
      const media = Buffer.from(sample.media.pixels, 'base64'), paint = Buffer.from(sample.paint.pixels, 'base64')
      pictures.push({ time, media: { ...sample.media, pixels: [...media] }, paint: { ...sample.paint, pixels: [...paint] } })
      expect(sample.media.paused).toBe(true); expect(sample.media.seeking).toBe(false)
      expect(sample.media.position).toBe(time); expect([sample.media.width, sample.media.height]).toEqual([352, 288])
      let expected = 0
      for (const [frame, pts] of times.entries()) if (pts <= time + 1e-6) expected = frame
      expect(legacyFrameCode(media, 352, 288)).toBe(expected)
      expect([sample.paint.width, sample.paint.height]).toEqual([352, 352])
      expect(paint.length).toBe(352 * 352 * 4)
      expect(paint.subarray(0, 352 * 288 * 4).equals(media), 'Complete paused movie rectangle').toBe(true)
      return media
    }
    let played: { elapsed: number; time: number; ready: boolean; audio: VideoAudioObservation; presentedTime: string | undefined;
      presentedFrames: string | undefined; jointPauseMs: number }[] = []
    try {
      if (mounted || packed) await page.locator('#project-mode').selectOption('root')
      if (imported) await page.locator('#cdda-discs').fill('D=' + imported.find(file => /\.(cue|ccd|nrg)$/.test(file.name))!.name)
      const lookup = music ? `var cdMusic=new CDDASoundBuffer(null);
        cdMusic.open("D:2");var firstLength=cdMusic.totalTime;
        cdMusic.open("D:3");Debug.message("vcd-music:"+Storages.searchCD("KRKR_VCD")+":"+firstLength+":"+cdMusic.totalTime);
        invalidate cdMusic;`
        : appended ? 'Debug.message("vcd-session:"+Storages.searchCD("APPEND_XA")+":"+int(Storages.isExistentStorage("D:/DISC.DAT")));' : ''
      await page.locator('#files').setInputFiles([
        { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("vcd.tjs","savedata/vcd.cjs",false,true,false);Scripts.execStorage("savedata/vcd.cjs");'
          : 'Scripts.execStorage("vcd.tjs");') },
        { name: 'vcd.tjs', mimeType: 'text/plain', buffer: Buffer.from(lookup + videoCdGameSource(moviePath, compact)) },
        ...(compact ? [{ name: 'non-video.dat', mimeType: 'application/octet-stream', buffer: Buffer.from('ordinary chapter data, not a movie') }] : []),
        ...(imported ?? [movieInput]),
      ])
      await expect(page.getByText('vcd-open:352:288:25:1:1', { exact: true })).toBeVisible({ timeout: 90000 })
      if (appended) await expect(page.getByText('vcd-session:D:1', { exact: true })).toBeVisible()
      if (music) await expect(page.getByText('vcd-music:D:813:1146', { exact: true })).toBeVisible()
      if (compact) await expect(page.locator('#logs')).toContainText(/vcd-rejected:unload:.*Legacy movie conversion failed \(-?[1-9]\d*\)/)
      await expect(page.getByText('vcd-ready:0:pause', { exact: true })).toBeVisible()
      const opening = await observeVideoSeekRegistrations(page)
      expect(opening.dropped).toBe(0)
      expect(opening.events.some(event => event.event === 'frame' && event.presentedFrames! > 0 &&
        event.mediaTime! >= 0 && event.mediaTime! < times[1]!)).toBe(true)
      const firstPicture = await capture(0)
      await click(0)
      await expect(page.getByText('vcd-seek:2000:50:pause', { exact: true })).toBeVisible(); await capture(2)
      if (compact) {
        // Exercise Rewind and SetFrame separately with the same real disc
        // data. Keep the original single-click SetPosition + Play below.
        const reset = binary ? 'vcdMovie.frame=0' : 'vcdMovie.rewind()'
        await evaluate(page, `(function(){${reset};return vcdMovie.position+","+vcdMovie.frame+","+vcdMovie.__videoStatus;})()`, '0,0,pause', 'enter')
        expect((await capture(0)).equals(firstPicture), 'All returned opening pixels').toBe(true)
        await evaluate(page, '(function(){vcdMovie.position=2000;return vcdMovie.frame;})()', '50', 'enter')
        await capture(2)
      }
      await enableGameSound(page)
      const beforeReturn = await observeVideoSeekRegistrations(page)
      await click(1); await expect(page.getByText('vcd-play:play', { exact: true })).toBeVisible()
      await expect(async () => {
        const activate = page.getByRole('button', { name: '播放视频', exact: true })
        if (await activate.isVisible()) await activate.click({ timeout: 500 })
        expect(await page.locator('video[data-video-id]').evaluate(video => !(video as HTMLVideoElement).paused)).toBe(true)
      }).toPass({ timeout: 15000 })
      played = await page.evaluate(async () => {
        const video = document.querySelector<HTMLVideoElement>('video[data-video-id]')!, probe = window as unknown as { videoAudioObservation(): VideoAudioObservation },
          rows: typeof played = [], start = performance.now()
        let jointPauseMs = 0
        // Retain the original 4.5 seconds. Only add time when consecutive
        // observations prove that BOTH the running audio device and a ready,
        // playing decoder stopped advancing. A video-only stall, long JS
        // task, playback suspension or missing audio must not extend the test.
        while (performance.now() - start < 4500 + jointPauseMs && rows.length < 160) {
          if (!video.paused) {
            const elapsed = performance.now() - start, audio = probe.videoAudioObservation(), time = video.currentTime,
              ready = video.readyState >= 3 && !video.seeking && !video.error && !document.hidden,
              previous = rows.at(-1), graph = audio.graphs[0], old = previous?.audio.graphs[0]
            if (previous?.ready && ready && elapsed - previous.elapsed <= 125 &&
                time === previous.time && audio.graphs.length === 1 && previous.audio.graphs.length === 1 &&
                graph?.state === 'running' && old?.state === 'running' && graph.time === old.time)
              jointPauseMs = Math.min(3000, jointPauseMs + elapsed - previous.elapsed)
            rows.push({ elapsed, time, ready, audio, presentedTime: video.dataset.presentedTime,
              presentedFrames: video.dataset.presentedFrames, jointPauseMs })
          }
          await new Promise(resolve => setTimeout(resolve, 50))
        }
        return rows
      })
      await expect(page.getByText('vcd-return:0:0:pause', { exact: true })).toBeVisible()
      const afterReturn = await observeVideoSeekRegistrations(page)
      const back = afterReturn.events.slice(beforeReturn.events.length)
      const prior = beforeReturn.events.filter(e => e.event === 'frame').at(-1)!
      expect(afterReturn.dropped).toBe(0)
      const address = back.findIndex(e => e.event === 'seek' && e.from === 2 &&
        e.target! > 0 && e.target! < times[1]! && e.pending > 0)
      const picture = back.findIndex(e => e.event === 'frame' && e.mediaTime! >= 0 &&
        e.mediaTime! < times[1]! && e.presentedFrames! > prior.presentedFrames!)
      const zero = back.findIndex(e => e.event === 'seek' && e.target === 0)
      expect(address).toBeGreaterThanOrEqual(0)
      expect(picture).toBeGreaterThan(address)
      expect(zero).toBeGreaterThan(picture)
      for (const [low, high, hz] of [[.8, 1.3, 440], [1.95, 2.45, 660], [3.15, 3.65, 880]] as const) {
        const phase = played.filter(row => row.time >= low && row.time <= high)
        expect(phase.length).toBeGreaterThanOrEqual(2)
        expect(new Set(phase.map(row => row.time)).size).toBeGreaterThanOrEqual(2)
        expect(new Set(phase.map(row => row.audio.graphs[0]?.time)).size).toBeGreaterThanOrEqual(2)
        for (const row of phase) {
          expect(row.audio.graphs).toHaveLength(1); expect(row.audio.graphs[0]!.peak).toBeGreaterThan(.04)
          expect(Math.abs(row.audio.graphs[0]!.frequency - hz)).toBeLessThan(30)
        }
      }
      // The log is emitted inside onClick, before the Window update at
      // the end of the event round. In Tests 476 the old picture was
      // visible at the log and the chapter was on screen 62 ms later.
      const handoff = await canvas.evaluateHandle(node => {
        const context = new OffscreenCanvas(352, 288).getContext('2d', { willReadFrequently: true })!
        const read = () => {
          context.clearRect(0, 0, 352, 288)
          context.drawImage(node as HTMLCanvasElement, 0, 0)
          return context.getImageData(0, 0, 352, 288).data
        }
        const encode = (pixels: Uint8ClampedArray) => {
          let data = ''
          for (let i = 0; i < pixels.length; i += 8192) data += String.fromCharCode(...pixels.subarray(i, i + 8192))
          return btoa(data)
        }
        // Snapshot just before the canvas forwards the button release.
        // Scrolling it into view can span the last few movie frames.
        let prior: Uint8ClampedArray | undefined
        node.addEventListener('mouseup', () => { prior = read() }, { capture: true, once: true })
        const rgba = [32, 128, 64, 255]
        return async () => {
          if (!prior || !node.isConnected) throw new Error('Missing the movie canvas at chapter release')
          const previous = prior
          const samples: { ms: number; previous: boolean; differentBytes: number }[] = []
          const start = performance.now(), first = read()
          let current = first, confirmed = 0
          for (;;) {
            let differentBytes = 0, unchanged = true
            for (let i = 0; i < current.length; i++) {
              if (current[i] !== previous[i]) unchanged = false
              if (current[i] !== rgba[i % 4]) differentBytes++
            }
            const ms = performance.now() - start
            samples.push({ ms, previous: unchanged, differentBytes })
            // Permit only the exact pre-click buffer until the first
            // complete chapter. A torn image or any later regression fails.
            if (ms > 2000) break
            if (!differentBytes) confirmed++
            else if (!unchanged || confirmed) break
            if (confirmed === 3 || samples.length >= 120) break
            await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
            current = read()
          }
          return { samples, confirmed, previous: encode(previous), first: encode(first), final: encode(current) }
        }
      })
      try {
        await click(2)
        await expect(page.getByText('vcd-chapter:1:stop', { exact: true })).toBeVisible()
        const chapter = await handoff.evaluate(read => read())
        await info.attach('video-cd-chapter-pixels.json.gz', { contentType: 'application/gzip', body: gzipSync(JSON.stringify(chapter)) })
        const expected = Buffer.alloc(352 * 288 * 4, Buffer.from([32, 128, 64, 255]))
        expect(Buffer.from(chapter.previous, 'base64').equals(expected)).toBe(false)
        expect(chapter.confirmed, JSON.stringify(chapter.samples)).toBe(3)
        expect(Buffer.from(chapter.final, 'base64').equals(expected), 'All pixels after the chapter resumes').toBe(true)
      } finally { await handoff.dispose() }
      await expect.poll(async () => (await observeVideoAudio(page)).graphs[0]?.peak ?? 0).toBeLessThan(.005)
      await info.attach('video-cd-chapter', { body: await canvas.screenshot(), contentType: 'image/png' })
    } catch (error) { failures.push(error) }
    try {
      await info.attach('video-cd-pictures.json.gz', { contentType: 'application/gzip', body: gzipSync(JSON.stringify(pictures)) })
      await info.attach('video-cd-observations', { contentType: 'application/json', body: JSON.stringify({
        file: moviePath, inputObject: mounted ? inputImage!.name : movieInput.name,
        inputSha256: createHash('sha256').update(mounted ? inputImage!.buffer : movieInput.buffer).digest('hex'),
        recording, music, geometry: appended && { ...appended.row, kept: appended.kept, start: appended.start, stride: appended.stride },
        imported: imported?.map(({ name, buffer }) => ({ name, bytes: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex') })),
        disc: mounted?.manifest, extractedFrom: packed?.manifest,
        played, samplesInFirst4500ms: played.filter(row => row.elapsed < 4500).length,
        media: await observeVideoMedia(page), registrations: await observeVideoSeekRegistrations(page),
        logs: await page.locator('#logs').innerText(),
      }) })
    } catch (error) { failures.push(error) }
    try {
      const modal = page.locator('dialog[open]:visible').getByRole('button', { name: '停止游戏', exact: true })
      if (await modal.count()) await modal.last().click()
      else if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
      await expect(page.locator('.game-window,video,.video-presentation-surface')).toHaveCount(0)
      await expect.poll(() => page.workers().filter(worker => /session\.worker|transcode/.test(worker.url())).length).toBe(0)
      const audio = await observeVideoAudio(page)
      expect(audio.graphs).toHaveLength(0); expect(audio.liveUrls).toBe(0); expect(errors).toEqual([])
      expect(pendingVideoRequests(await observeVideoSeekRegistrations(page))).toEqual([])
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Video CD chapter or cleanup failed', { cause: failures[0] })
  })
}
