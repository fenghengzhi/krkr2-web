import { readFileSync } from 'node:fs'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { test, expect, observeVideoFrames } from '../helpers/video-presentation-browser.ts'
import { installVideoSeekRegistrations, observeVideoSeekRegistrations } from '../helpers/video-seek-registration.ts'
import { installHandoffReadbacks, type ProbeWindow } from '../helpers/video-handoff-capture.ts'
import type { VideoMessage } from '../../src/protocol/video.ts'
import { installVideoAudioProbe, observeVideoAudio, observeVideoMedia, type VideoAudioObservation } from '../helpers/video-audio-probe.ts'
import { legacyFrameCode, legacyVideoCases, windowsMediaCases, windows9Cases, vc1Cases, quickTimeCases, quickTimeAppleCases, mpeg2XvidCases, aviAdpcmCases, classicAviCases, legacyVideoColors, legacyVideoGame } from '../helpers/legacy-video-game.ts'

interface ConvertedOpen {
  name: string; bytes: number; mime: string; signature?: string; sha256?: string; error?: string
  converted: boolean
  timeline: { frames: number; first: number; frameDuration: number; duration: number; audioStreams: number; videoStreams: number }
}
interface PreparedLayer {
  count: number; token: number; delivery: number; position: number; pixels: number[]
  readback: ReturnType<ProbeWindow['handoffReadbacks']['readProduction']>
}
type ObservedWindow = Window & {
  legacyConvertedOpens(): Promise<ConvertedOpen[]>
  legacyPreparedLayer(video: HTMLVideoElement): PreparedLayer | undefined
  videoAudioObservation(): VideoAudioObservation
}

for (const group of [
  { label: 'legacy MPEG and AVI', cases: legacyVideoCases, reference: 'legacy-video-reference.json' },
  { label: 'MPEG-2 program streams and Xvid AVI with MP3', cases: mpeg2XvidCases, reference: 'mpeg2-xvid-reference.json' },
  { label: 'Windows Media WMV and ASF', cases: windowsMediaCases, reference: 'windows-media-reference.json' },
  { label: 'QuickTime Animation and MPEG-4 Part 2', cases: quickTimeCases, reference: 'quicktime-reference.json' },
  { label: 'QuickTime RPZA with IMA4 and H.264 with PCM or G.711', cases: quickTimeAppleCases, reference: 'quicktime-reference.json' },
  { label: 'Windows Media 9', cases: windows9Cases, reference: 'wmv9-reference.json' },
  { label: 'VC-1 Advanced Profile with WMA Professional', cases: vc1Cases, reference: 'vc1-reference.json' },
  { label: 'MS Video 1 and DivX 3 AVI with ADPCM or G.711 sound', cases: aviAdpcmCases, reference: 'avi-adpcm-reference.json' },
  { label: 'MP42 and RLE8/4 AVI with A-law or PCM sound', cases: classicAviCases, reference: 'avi-classic-reference.json' },
]) for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: ${group.label} movies play authored pictures and timed sound through ordinary VideoOverlay controls`, async ({ page }, info) => {
    test.setTimeout(240000)
    const cases = group.cases, legacyVideoGameSource = legacyVideoGame(cases),
      failures: unknown[] = [], errors: string[] = [], readings: unknown[] = [], traces: unknown[] = []
    let sequence = 0, failedCapture: unknown
    page.on('pageerror', (error) => errors.push(error.message))
    await installVideoSeekRegistrations(page)
    await observeVideoFrames(page)
    await installHandoffReadbacks(page)
    await installVideoAudioProbe(page)
    // Observe the real Video.open and the image sent to both game Layers.
    // A private readback during the final rewind can replace the last CPU
    // sample without publishing another frame to the Worker.
    await page.addInitScript(() => {
      const NativeChannel = MessageChannel, opens: ConvertedOpen[] = [], pending: Promise<void>[] = []
      const prepared = new WeakMap<HTMLVideoElement, PreparedLayer>(), post = MessagePort.prototype.postMessage
      ;(window as unknown as ObservedWindow).legacyPreparedLayer = video => prepared.get(video)
      MessagePort.prototype.postMessage = function (this: MessagePort, ...args: unknown[]) {
        const message = args[0] as VideoMessage | undefined
        if (message?.type === 'event' && message.event?.type === 'frame') {
          const event = message.event
          if (event.prepareToken && event.pixels && event.pixels.data.length === 96 * 64 * 4) {
            const video = document.querySelector<HTMLVideoElement>(`video[data-video-id="${event.id}"]`)
            if (video) prepared.set(video, {
              count: (prepared.get(video)?.count ?? 0) + 1, token: event.prepareToken, delivery: message.serial,
              position: event.snapshot.position, pixels: [...event.pixels.data],
              readback: (window as unknown as ProbeWindow).handoffReadbacks.readProduction(video.currentSrc || video.src),
            })
          }
        }
        Reflect.apply(post, this, args)
      }
      window.MessageChannel = new Proxy(NativeChannel, { construct(target, args, newTarget) {
        const channel = Reflect.construct(target, args, newTarget) as MessageChannel
        for (const port of [channel.port1, channel.port2]) port.addEventListener('message', ({ data }) => {
          const command = data?.command, blob = command?.bytes?.blob
          if (command?.op !== 'open' || typeof command.settings?.enabledVideoStream !== 'number' ||
              !(blob instanceof Blob) || !/^legacy-/.test(command.name)) return
          if (opens.length >= 16) return
          const timeline = command.timeline, row: ConvertedOpen = { name: command.name, bytes: blob.size, mime: blob.type,
            converted: command.converted === true,
            timeline: { frames: timeline?.times?.length, first: timeline?.times?.[0], frameDuration: timeline?.frameDuration,
              duration: timeline?.duration, audioStreams: timeline?.audioStreams, videoStreams: timeline?.videoStreams } }
          opens.push(row)
          pending.push((async () => {
            const bytes = await blob.arrayBuffer(), header = new Uint8Array(bytes, 0, Math.min(8, bytes.byteLength))
            row.signature = String.fromCharCode(...header.subarray(4, 8))
            row.sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((v) => v.toString(16).padStart(2, '0')).join('')
          })().catch((error: unknown) => { row.error = String(error) }))
        })
        return channel
      } })
      ;(window as unknown as ObservedWindow).legacyConvertedOpens = async () => { await Promise.all(pending); return opens.map((row) => ({ ...row })) }
    })
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const canvas = page.locator('.game-window').filter({ has: page.locator('.game-window-title', { hasText: /^Legacy movie player$/ }) }).locator('canvas[data-window-id]'),
      directory = resolve('out/verification/video-tracks')
    let manifest: unknown
    const read = async (expression: string) => {
      const prefix = `legacy-read-${++sequence}:`
      await expect(page.locator('#evaluate')).toBeEnabled()
      await page.evaluate((source) => {
        const input = document.querySelector<HTMLInputElement>('#expression')!, button = document.querySelector<HTMLButtonElement>('#evaluate')!
        if (button.disabled) throw new Error('Legacy movie observer is unavailable')
        input.focus({ preventScroll: true }); input.value = source; button.click()
      }, `${JSON.stringify(prefix)}+string(Scripts.eval(${JSON.stringify(expression)}))`)
      const line = page.locator('#logs p span').filter({ hasText: new RegExp('^' + prefix) }).last()
      await expect(line).toBeVisible({ timeout: 5000 })
      return ((await line.textContent()) ?? '').slice(prefix.length)
    }
    const click = async (action: number) => {
      await canvas.scrollIntoViewIfNeeded({ timeout: 5000 })
      const box = await canvas.boundingBox(); expect(box).not.toBeNull()
      await canvas.click({ position: { x: ((action % 4) * 50 + 24) * box!.width / 200,
        y: (84 + Math.floor(action / 4) * 28) * box!.height / 128 }, timeout: 5000 })
    }
    const activate = async () => {
      await canvas.scrollIntoViewIfNeeded({ timeout: 5000 })
      await enableGameSound(page)
      await expect(async () => {
        const button = page.getByRole('button', { name: '播放视频', exact: true })
        if (await button.isVisible()) await button.click({ timeout: 500 })
        expect(await page.locator('video[data-video-id]').evaluate((video) => !(video as HTMLVideoElement).paused)).toBe(true)
      }).toPass({ timeout: 15000 })
    }
    const capture = async (phase: string, frame: number, sourceTimes: number[], prepared = false, position = frame * 40) => {
      let expectedSourceFrame = 0
      for (const [index, time] of sourceTimes.entries()) if (time <= position / 1000 + 1e-6) expectedSourceFrame = index
      const sample = await canvas.evaluate((node, prepared) => {
        const canvas = node as HTMLCanvasElement,
          video = document.querySelector<HTMLVideoElement>(`video[data-video-id][data-window-id="${canvas.dataset.windowId}"]`)
        if (!video || video.readyState < 2 || !video.paused || video.seeking) throw new Error('Legacy movie capture requires a settled paused decoder')
        return { ...(window as unknown as ProbeWindow).handoffReadbacks.capture(video, canvas),
          delivered: prepared ? (window as unknown as ObservedWindow).legacyPreparedLayer(video) : undefined,
          duration: video.duration, seekable: Array.from({ length: video.seekable.length }, (_, i) =>
            [video.seekable.start(i), video.seekable.end(i)]) }
      }, prepared)
      const digest = (pixels: readonly number[]) => createHash('sha256').update(Uint8Array.from(pixels)).digest('hex'),
        compact = { phase, clockFrame: frame, requestedPosition: position, expectedSourceFrame, prepared, dropped: sample.dropped,
          sourceStartSeconds: sourceTimes[0], expectedFrameStartSeconds: sourceTimes[expectedSourceFrame],
          nextFrameStartSeconds: sourceTimes[expectedSourceFrame + 1], mediaDuration: sample.duration, seekable: sample.seekable,
          media: { position: sample.media.position, paused: sample.media.paused, seeking: sample.media.seeking,
            width: sample.media.width, height: sample.media.height, sha256: digest(sample.media.pixels), frame: -1 },
          production: sample.production && { position: sample.production.position, width: sample.production.width,
            height: sample.production.height, sha256: digest(sample.production.pixels), frame: -1, center: [] as number[] },
          delivered: sample.delivered && { count: sample.delivered.count, token: sample.delivered.token,
            delivery: sample.delivered.delivery, position: sample.delivered.position, frame: legacyFrameCode(sample.delivered.pixels),
            sha256: digest(sample.delivered.pixels) },
          layers: [] as { left: number; sha256: string }[] }
      readings.push(compact)
      try {
      expect(sample.dropped).toBe(0); expect(sample.production).toBeDefined()
      if (prepared) expect(sample.delivered).toBeDefined()
      expect([sample.media.width, sample.media.height]).toEqual([96, 64])
      expect(sample.media.position).toBe(position / 1000)
      compact.media.frame = legacyFrameCode(sample.media.pixels)
      const actual = prepared ? sample.delivered!.pixels : sample.production!.pixels,
        displayedFrame = legacyFrameCode(actual), colorPhase = displayedFrame < 40 ? 0 : displayedFrame < 70 ? 1 : 2,
        at = (32 * 96 + 48) * 4
      compact.production!.frame = legacyFrameCode(sample.production!.pixels)
      compact.production!.center = sample.production!.pixels.slice(at, at + 4)
      if (prepared) {
        expect(sample.delivered!.count).toBe(1)
        expect(sample.delivered!.token).toBeGreaterThan(0)
        expect(sample.delivered!.readback?.source).toBe(sample.production!.source)
        expect(sample.delivered!.readback?.pixels).toEqual(actual)
        expect(displayedFrame).toBeLessThan(40)
        expect(sample.production!.pixels).toEqual(compact.production!.frame === displayedFrame ? actual : sample.media.pixels)
      } else { expect(displayedFrame).toBe(expectedSourceFrame); expect(actual).toEqual(sample.media.pixels) }
      for (let channel = 0; channel < 3; channel++)
        expect(Math.abs(actual[at + channel]! - legacyVideoColors[colorPhase]![channel]!)).toBeLessThanOrEqual(32)
      const white = (16 * 96 + 16 + colorPhase * 32) * 4
      for (let channel = 0; channel < 3; channel++) expect(actual[white + channel]).toBeGreaterThan(190)
      expect(actual[at + 3]).toBe(255)
      expect([sample.paint.width, sample.paint.height]).toEqual([200, 128])
      for (const left of [0, 104]) {
        const layer: number[] = []
        for (let y = 0; y < 64; y++) layer.push(...sample.paint.pixels.slice((y * 200 + left) * 4, (y * 200 + left + 96) * 4))
        compact.layers.push({ left, sha256: digest(layer) })
        // Same actual decoded frame, not equality to the lossy source codec.
        expect(layer, phase + ' bound Layer at ' + left).toEqual(actual)
      }
      // Save both Layer hashes even if the subsequent silent rewind left
      // the paused decoder on a different picture.
      expect(compact.media.frame).toBe(expectedSourceFrame)
      return displayedFrame
      } catch (error) {
        // Keep one complete failed readback, not every successful redundant
        // CPU/GPU copy from every movie/frame in the regular report.
        failedCapture ??= { phase, sample }
        throw error
      }
    }
    try {
      const rawManifest = readFileSync(resolve(directory, group.reference)), parsed = JSON.parse(rawManifest.toString('utf8')) as {
        complete: boolean; fixtures: { file: string; aliases: string[]; bytes: number; sha256: string; normalizedVideoTimes: number[] }[]
      }
      manifest = parsed; expect(parsed.complete).toBe(true)
      const inputs = cases.map((item) => {
        const buffer = readFileSync(resolve(directory, item.file)), source = parsed.fixtures.find((f) => f.file === item.file || f.aliases.includes(item.file))!
        expect(source).toBeDefined(); expect(buffer.length).toBe(source.bytes)
        expect(createHash('sha256').update(buffer).digest('hex')).toBe(source.sha256)
        return { name: item.file, mimeType: 'application/octet-stream', buffer }
      })
      await page.locator('#files').setInputFiles([
        { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("legacy-game.tjs",System.dataPath+"legacy-game.cjs",false,true,false);Scripts.execStorage(System.dataPath+"legacy-game.cjs");'
          : 'Scripts.execStorage("legacy-game.tjs");') },
        { name: 'legacy-game.tjs', mimeType: 'text/plain', buffer: Buffer.from(legacyVideoGameSource) }, ...inputs,
      ])
      for (const [index, item] of cases.entries()) {
        if (index) await click(0)
        await expect(page.getByText(`legacy-ready:${index}:${item.file}`, { exact: true })).toBeVisible({ timeout: 90000 })
        await expect(canvas).toBeVisible()
        const meta = (await read('[legacyMovie.originalWidth,legacyMovie.originalHeight,legacyMovie.fps,legacyMovie.numberOfFrame,legacyMovie.totalTime,legacyMovie.numberOfAudioStream,legacyMovie.numberOfVideoStream].join("|")')).split('|').map(Number)
        const duration = await page.locator('video[data-video-id]').evaluate((video) => (video as HTMLVideoElement).duration),
          source = parsed.fixtures.find((f) => f.file === item.file || f.aliases.includes(item.file))!
        expect(await read('legacyOpenClock')).toBe('0|0')
        expect(source.normalizedVideoTimes).toHaveLength(100)
        if (item.file === 'legacy-wmv1.wmv') expect(source.normalizedVideoTimes[0]).toBeGreaterThan(0)
        expect(meta.slice(0, 3)).toEqual([96, 64, 25]); expect(meta[3]).toBe(Math.floor(duration * 25 + .5))
        expect(meta[4]).toBe(Math.floor(duration * 1000)); expect(meta[4]).toBeGreaterThanOrEqual(3950); expect(meta[4]).toBeLessThanOrEqual(4150)
        expect(meta.slice(5)).toEqual([item.audio ? 1 : 0, 1])
        const opens = await page.evaluate(() => (window as unknown as ObservedWindow).legacyConvertedOpens())
        expect(opens).toHaveLength(index + 1)
        const opened = opens[index]!
        expect(opened.converted).toBe(true)
        expect(opened.error).toBeUndefined(); expect(opened.signature).toBe('ftyp'); expect(opened.mime).toBe('video/mp4')
        expect(opened.sha256).not.toBe(createHash('sha256').update(inputs[index]!.buffer).digest('hex'))
        expect(opened.timeline.frames).toBe(100); expect(opened.timeline.frameDuration).toBe(40)
        expect(opened.timeline.audioStreams).toBe(item.audio ? 1 : 0)
        readings.push({ file: item.file, meta, opened })
        expect((await observeVideoAudio(page)).liveUrls).toBe(1)
        await capture(item.file + '-opened', 0, source.normalizedVideoTimes)
        for (const [action, frame] of [[1, 25], [2, 50], [3, 80]] as const) {
          await click(action)
          await expect(page.getByText(`legacy-action:${index}:${action}:pause`, { exact: true })).toBeVisible()
          expect(await read('legacyMovie.frame+"|"+legacyMovie.position')).toBe(`${frame}|${frame * 40}`)
          await capture(item.file + '-seek-' + frame, frame, source.normalizedVideoTimes)
        }
        if (group.cases === vc1Cases) {
          // The public frame counter rounds at exactly the boundary of the
          // last, short interval. Read back both layers in both directions.
          for (const [request, frame, position, marker] of [
            ['frame=99', 99, 3960, 98], ['position=3980', 100, 3980, 99], ['position=3970', 99, 3970, 98],
          ] as const) {
            expect(await read('(legacyMovie.' + request + ',legacyMovie.frame+"|"+legacyMovie.position)')).toBe(frame + '|' + position)
            expect(await capture(item.file + '-' + request, frame, source.normalizedVideoTimes, false, position)).toBe(marker)
          }
        }
        await click(4)
        await expect(page.getByText(`legacy-action:${index}:4:play`, { exact: true })).toBeVisible()
        await expect(async () => {
          const button = page.getByRole('button', { name: '播放视频', exact: true })
          if (await button.isVisible()) await button.click({ timeout: 500 })
          expect(await read('legacyState()')).toBe(`${index}|pause|0|0|1|0`)
        }).toPass({ timeout: 20000 })
        const first = await capture(item.file + '-prepared', 0, source.normalizedVideoTimes, true), events = (await read('legacyEvents.join("|")')).split('|'),
          returned = events.indexOf('return:play'), frameEvent = events.findIndex((event) => event.startsWith('frame:')),
          period = events.findIndex((event) => event.startsWith('period:2:'))
        expect(returned).toBeGreaterThanOrEqual(0); expect(frameEvent).toBeGreaterThan(returned); expect(period).toBeGreaterThan(frameEvent)
        expect(events.filter((event) => event.startsWith('period:2:'))).toEqual([`period:2:play:${first}:${first}`])
        traces.push({ file: item.file, prepare: events })
        // The callback can report pause at zero even when the silent rewind
        // failed and only the DOM clock was reset during cleanup.
        expect(await page.locator('#logs').innerText()).not.toContain('Video opening seek presentation timed out')
        await info.attach(item.file + '-prepared', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
        const preparedMedia = await observeVideoMedia(page)
        expect(preparedMedia.videos).toHaveLength(1)
        const preparedVideo = preparedMedia.videos[0]!
        expect(preparedVideo.paused).toBe(true)
        expect(preparedVideo.position).toBe(0)
        if (item.file === 'legacy-part2.mp4') expect(opened.timeline.first).toBe(0)
        await click(5)
        // Activation may wait for the media controls to disappear. Start
        // collecting in parallel so that wait cannot hide the first lead-in.
        const [played] = await Promise.all([canvas.evaluate(async (node, checkLoop) => {
          const stage = node as HTMLCanvasElement, video = document.querySelector<HTMLVideoElement>('video[data-video-id]')!,
            sample = new OffscreenCanvas(stage.width, stage.height), context = sample.getContext('2d', { willReadFrequently: true })!,
            records: { time: number; paused: boolean; color: number[]; audio: VideoAudioObservation }[] = [], startBy = performance.now() + 15000
          while (video.paused && performance.now() < startBy)
            await new Promise(resolve => setTimeout(resolve, 10))
          const end = performance.now() + 6000
          let reachedEnd = false, looped = false
          // Retain the original six-second capture. Also observe the second
          // opening even when reloading the decoder takes an extra moment.
          while (records.length < 200 && performance.now() < end + 4000) {
            if (performance.now() >= end && (!checkLoop || looped && video.currentTime >= 1.4)) break
            if (video.currentTime >= 3.3) reachedEnd = true
            if (reachedEnd && video.currentTime < 1) looped = true
            context.drawImage(stage, 0, 0)
            records.push({ time: video.currentTime, paused: video.paused, color: [...context.getImageData(48, 32, 1, 1).data],
              audio: (window as unknown as ObservedWindow).videoAudioObservation() })
            await new Promise((resolve) => setTimeout(resolve, 50))
          }
          return records
        }, item.audio), activate()])
        readings.push({ file: item.file, played })
        const resumed = await observeVideoMedia(page)
        expect(resumed.dropped).toBe(0)
        expect(resumed.videos).toHaveLength(1)
        expect(resumed.videos[0]!.identity).toBe(preparedVideo.identity)
        expect(resumed.videos[0]!.source).toBe(preparedVideo.source)
        const afterPrepare = resumed.events.slice(preparedMedia.events.length)
          .filter(event => event.identity === preparedVideo.identity)
        const firstPlayback = afterPrepare.findIndex(event => event.event === 'playing')
        expect(firstPlayback).toBeGreaterThanOrEqual(0)
        const fresh = afterPrepare.slice(0, firstPlayback).filter(event => event.event === 'loadeddata')
        traces.push({ file: item.file, first: opened.timeline.first, afterPrepare: afterPrepare.slice(0, firstPlayback + 1) })
        expect(fresh, item.file + ' reloads before prepared playback').toHaveLength(item.audio ? 1 : 0)
        const intervals = item.audioOffset ? [[1.05, 1.35, 0, 440], [2.15, 2.55, 1, 660], [3.35, 3.65, 2, 880]] as const
          : [[.75, 1.3, 0, 440], [1.9, 2.45, 1, 660], [3.1, 3.65, 2, 880]] as const
        for (const [low, high, color, frequency] of intervals) {
          const phase = played.filter((sample) => sample.time >= low && sample.time <= high && !sample.paused)
          expect(phase.length, item.file + ' clock interval ' + low).toBeGreaterThanOrEqual(2)
          for (const sample of phase) {
            for (let channel = 0; channel < 3; channel++)
              expect(Math.abs(sample.color[channel]! - legacyVideoColors[color][channel]!)).toBeLessThanOrEqual(32)
            expect(sample.audio.graphs).toHaveLength(1)
            const graph = sample.audio.graphs[0]!
            expect(graph.state).toBe('running')
            if (item.audio) { expect(graph.peak).toBeGreaterThan(.04); expect(Math.abs(graph.frequency - frequency)).toBeLessThan(30) }
            else expect(graph.peak).toBeLessThan(.00001)
          }
        }
        if (item.audio) {
          // Delayed PS/ASF audio must still be silent after the unshifted
          // source would be audible: the real +0.3s offset cannot be discarded.
          const low = item.audioOffset ? .55 : .18, high = item.audioOffset ? .7 : .35
          const lastScene = played.findIndex(sample => sample.time >= 3.3)
          const replay = played.findIndex((sample, i) => i > lastScene && sample.time < 1)
          expect(lastScene).toBeGreaterThanOrEqual(0)
          expect(replay).toBeGreaterThan(lastScene)
          const [start, end] = intervals[0]
          const openings = [played.slice(0, replay), played.slice(replay)].map((pass, index) => {
            const head = pass.filter(sample => !sample.paused)
            const silent = head.filter(sample => sample.time >= low && sample.time <= high)
            const firstTone = head.find(sample => (sample.audio.graphs[0]?.peak ?? 0) > .04)
            return { pass: index ? 'loop' : 'after prepare', silent,
              toneSamples: head.filter(sample => sample.time >= start && sample.time <= end).length,
              firstTone: firstTone && { time: firstTone.time, graph: firstTone.audio.graphs[0] } }
          })
          traces.push({ file: item.file, replay, openings })
          for (const { pass, silent, toneSamples } of openings) {
            const label = item.file + ' ' + pass
            expect(silent.length, label + ' silent lead-in').toBeGreaterThanOrEqual(2)
            for (const sample of silent) {
              expect(sample.audio.graphs, label).toHaveLength(1)
              expect(sample.audio.graphs[0]!.peak, label + ' at ' + sample.time).toBeLessThan(.005)
            }
            expect(toneSamples, label + ' first tone').toBeGreaterThanOrEqual(2)
          }
          const loops = (await read('legacyLoops()')).split('|')
          expect(loops).toHaveLength(1)
          expect(loops[0]).toMatch(/^period:0:play:/)
          expect((await observeVideoAudio(page)).liveUrls).toBe(1)
          traces.push({ file: item.file, replay, loops })
        }
        await click(7)
        await expect(page.getByText(`legacy-action:${index}:7:stop`, { exact: true })).toBeVisible()
        const stopped = await read('legacyMovie.__videoStatus+"|"+legacyMovie.frame+"|"+legacyMovie.position')
        expect(stopped.startsWith('stop|')).toBe(true)
        await page.waitForTimeout(200)
        expect(await read('legacyMovie.__videoStatus+"|"+legacyMovie.frame+"|"+legacyMovie.position')).toBe(stopped)
        expect(await page.locator('video[data-video-id]').evaluate((video) => (video as HTMLVideoElement).paused)).toBe(true)
        expect((await observeVideoAudio(page)).graphs[0]!.peak).toBeLessThan(.00001)
        await expect(page.locator('#logs .error')).toHaveCount(0)
      }
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    for (const report of [
      () => info.attach('legacy-video-evidence', { body: JSON.stringify({ backend, binary, manifest, readings, traces, errors, failedCapture }), contentType: 'application/json' }),
      () => info.attach('legacy-video-authored-game', { body: legacyVideoGameSource, contentType: 'text/plain' }),
      async () => info.attach('legacy-video-runtime', { body: JSON.stringify({ opens: await page.evaluate(() => (window as unknown as ObservedWindow).legacyConvertedOpens()),
        registrations: await observeVideoSeekRegistrations(page),
        media: await observeVideoMedia(page), audio: await observeVideoAudio(page), logs: await page.locator('#logs').innerText() }), contentType: 'application/json' }),
    ]) try { await report() } catch (error) { failures.push(error) }
    try {
      const modal = page.locator('dialog[open]:visible').getByRole('button', { name: '停止游戏', exact: true })
      if (await modal.count()) await modal.last().press('Enter', { timeout: 5000 })
      else if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(page.locator('video,.video-plane,.game-window')).toHaveCount(0)
      await expect.poll(() => page.workers().filter((worker) => /session\.worker|transcode/.test(worker.url())).length).toBe(0)
      const remaining = await observeVideoAudio(page)
      expect(remaining.graphs).toHaveLength(0); expect(remaining.liveUrls).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Legacy movie decoding, playback or cleanup failed', { cause: failures[0] })
  })
