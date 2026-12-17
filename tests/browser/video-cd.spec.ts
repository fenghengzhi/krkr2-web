import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { test, expect, observeVideoFrames } from '../helpers/video-presentation-browser.ts'
import { installHandoffReadbacks, type ProbeWindow } from '../helpers/video-handoff-capture.ts'
import { installVideoAudioProbe, observeVideoAudio, observeVideoMedia, type VideoAudioObservation } from '../helpers/video-audio-probe.ts'
import { videoCdGameSource } from '../helpers/video-cd-game.ts'
import { vcdDiscInput } from '../helpers/vcd-disc.ts'
import { legacyFrameCode } from '../helpers/legacy-video-game.ts'
import { installVideoSeekRegistrations, observeVideoSeekRegistrations, pendingVideoRequests } from '../helpers/video-seek-registration.ts'

const cases: { backend: string; binary: boolean; disc: false | 2352 | 2336 }[] =
  ['asyncify', 'jspi'].flatMap(backend => [false, true].map(binary => ({ backend, binary, disc: false as const })))
cases.push({ backend: 'asyncify', binary: false, disc: 2352 }, { backend: 'asyncify', binary: false, disc: 2336 })
for (const { backend, binary, disc } of cases)
  test(`${backend}/${binary ? 'bytecode' : 'source'}: ${disc ? `a real VCD ${disc === 2336 ? 'MODE2/2336 ' : ''}CUE and BIN mounted as D: exposes its movie, opens, seeks and plays` : 'a Video CD DAT opens, seeks and plays'} before continuing the chapter`, async ({ page }, info) => {
    test.setTimeout(120000)
    const failures: unknown[] = [], pictures: unknown[] = [], errors: string[] = [], directory = resolve('out/verification/video-tracks'),
      reference = JSON.parse(readFileSync(resolve(directory, 'vcd-reference.json'), 'utf8')) as {
        complete: boolean; commit: string; fixtures: { file: string; bytes: number; sha256: string; normalizedVideoTimes: number[] }[]
      }, file = 'legacy-vcd#opening.DAT', entry = reference.fixtures.find(item => item.file === file)!, bytes = readFileSync(resolve(directory, file)),
      mounted = disc ? vcdDiscInput(disc) : undefined, moviePath = mounted ? 'D:/MPEGAV/AVSEQ01.DAT' : file,
      inputImage = mounted?.files.find(file => file.name.endsWith('.bin')),
      times = mounted ? mounted.manifest.readback.normalizedVideoTimes : entry.normalizedVideoTimes
    expect(reference.complete).toBe(true); expect(entry).toBeDefined()
    if (process.env.GITHUB_SHA) expect(reference.commit).toBe(process.env.GITHUB_SHA)
    expect(bytes.length).toBe(entry.bytes); expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry.sha256)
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
    const capture = async (time: number) => {
      const sample = await canvas.evaluate(node => (window as unknown as ProbeWindow).handoffReadbacks.capture(
        document.querySelector<HTMLVideoElement>('video[data-video-id]')!, node as HTMLCanvasElement))
      pictures.push({ time, media: sample.media, paint: sample.paint })
      expect(sample.media.paused).toBe(true); expect(sample.media.seeking).toBe(false)
      expect(sample.media.position).toBe(time); expect([sample.media.width, sample.media.height]).toEqual([352, 288])
      let expected = 0
      for (const [frame, pts] of times.entries()) if (pts <= time + 1e-6) expected = frame
      expect(legacyFrameCode(sample.media.pixels, 352, 288)).toBe(expected)
      expect([sample.paint.width, sample.paint.height]).toEqual([352, 352])
      expect(sample.paint.pixels.slice(0, 352 * 288 * 4)).toEqual(sample.media.pixels)
    }
    let played: { time: number; audio: VideoAudioObservation }[] = []
    try {
      if (mounted) {
        await page.locator('#project-mode').selectOption('root')
        await page.locator('#cdda-discs').fill('D=' + mounted.files.find(file => file.name.endsWith('.cue'))!.name)
      }
      await page.locator('#files').setInputFiles([
        { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("vcd.tjs","savedata/vcd.cjs",false,true,false);Scripts.execStorage("savedata/vcd.cjs");'
          : 'Scripts.execStorage("vcd.tjs");') },
        { name: 'vcd.tjs', mimeType: 'text/plain', buffer: Buffer.from(videoCdGameSource(moviePath)) },
        ...(mounted ? mounted.files : [{ name: file, mimeType: 'application/octet-stream', buffer: bytes }]),
      ])
      await expect(page.getByText('vcd-open:352:288:25:1:1', { exact: true })).toBeVisible({ timeout: 90000 })
      await expect(page.getByText('vcd-ready:0:pause', { exact: true })).toBeVisible()
      const opening = await observeVideoSeekRegistrations(page)
      expect(opening.dropped).toBe(0)
      expect(opening.events.some(event => event.event === 'frame' && event.presentedFrames! > 0 &&
        event.mediaTime! >= 0 && event.mediaTime! < times[1]!)).toBe(true)
      await capture(0); await click(0)
      await expect(page.getByText('vcd-seek:2000:50:pause', { exact: true })).toBeVisible(); await capture(2)
      if ((await page.locator('#sound-toggle').textContent()) === '开启声音') await page.locator('#sound-toggle').click()
      await click(1); await expect(page.getByText('vcd-play:play', { exact: true })).toBeVisible()
      await expect(async () => {
        const activate = page.getByRole('button', { name: '播放视频', exact: true })
        if (await activate.isVisible()) await activate.click({ timeout: 500 })
        expect(await page.locator('video[data-video-id]').evaluate(video => !(video as HTMLVideoElement).paused)).toBe(true)
      }).toPass({ timeout: 15000 })
      played = await page.evaluate(async () => {
        const video = document.querySelector<HTMLVideoElement>('video[data-video-id]')!, probe = window as unknown as { videoAudioObservation(): VideoAudioObservation },
          rows: { time: number; audio: VideoAudioObservation }[] = [], end = performance.now() + 4500
        while (performance.now() < end && rows.length < 96) {
          if (!video.paused) rows.push({ time: video.currentTime, audio: probe.videoAudioObservation() })
          await new Promise(resolve => setTimeout(resolve, 50))
        }
        return rows
      })
      for (const [low, high, hz] of [[.8, 1.3, 440], [1.95, 2.45, 660], [3.15, 3.65, 880]] as const) {
        const phase = played.filter(row => row.time >= low && row.time <= high)
        expect(phase.length).toBeGreaterThanOrEqual(2)
        for (const row of phase) {
          expect(row.audio.graphs).toHaveLength(1); expect(row.audio.graphs[0]!.peak).toBeGreaterThan(.04)
          expect(Math.abs(row.audio.graphs[0]!.frequency - hz)).toBeLessThan(30)
        }
      }
      await click(2); await expect(page.getByText('vcd-chapter:1:stop', { exact: true })).toBeVisible()
      const chapter = await canvas.evaluate(node => {
        const context = new OffscreenCanvas(352, 352).getContext('2d')!; context.drawImage(node as HTMLCanvasElement, 0, 0)
        return [...context.getImageData(0, 0, 352, 288).data]
      })
      expect(chapter).toEqual(Array.from({ length: 352 * 288 }, () => [32, 128, 64, 255]).flat())
      await expect.poll(async () => (await observeVideoAudio(page)).graphs[0]?.peak ?? 0).toBeLessThan(.005)
      await info.attach('video-cd-chapter', { body: await canvas.screenshot(), contentType: 'image/png' })
    } catch (error) { failures.push(error) }
    try {
      await info.attach('video-cd-pictures.json.gz', { contentType: 'application/gzip', body: gzipSync(JSON.stringify(pictures)) })
      await info.attach('video-cd-observations', { contentType: 'application/json', body: JSON.stringify({
        file: moviePath, inputObject: inputImage?.name ?? file,
        inputSha256: mounted ? mounted.manifest.files.find(file => file.name === inputImage!.name)!.sha256 : entry.sha256,
        disc: mounted?.manifest,
        played, media: await observeVideoMedia(page), registrations: await observeVideoSeekRegistrations(page),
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
