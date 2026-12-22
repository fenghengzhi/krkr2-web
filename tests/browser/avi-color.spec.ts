import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { expect, test } from '@playwright/test'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { legacyFrameCode, legacyVideoColors, legacyVideoGame } from '../helpers/legacy-video-game.ts'
import { movieAvcConfiguration, movieColorDeclaration } from '../helpers/legacy-video-colors.ts'
import { installHandoffReadbacks, type ProbeWindow } from '../helpers/video-handoff-capture.ts'
import { installVideoAudioProbe, observeVideoAudio, observeVideoMedia } from '../helpers/video-audio-probe.ts'
import { installVideoSeekRegistrations, observeVideoSeekRegistrations } from '../helpers/video-seek-registration.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import type { WindowSurfaceReply } from '../../src/protocol/surfaces.ts'

type PictureResult = Extract<WindowSurfaceReply, { type: 'pictureResult' }>
type PictureWindow = ProbeWindow & { pictureResults: PictureResult[] }

interface MovieReference {
  complete: boolean
  fixtures: { file: string; sha256: string; videoTag: string; bitmapDepth?: number; compression?: number
    normalizedVideoTimes: number[]; checks: { frame: number; color: number[] }[] }[]
}

// Load each movie in its own game. The existing multi-file tests require
// all preceding playback and audio checks to succeed before the next open.
for (const [name, group, tag] of [
  ['legacy-xvid.avi', 'mpeg2-xvid', 'XVID'], ['legacy-div3.avi', 'avi-adpcm', 'DIV3'],
  ['legacy-mp42.avi', 'avi-classic', 'MP42'], ['legacy-rle4.avi', 'avi-classic', 'RLE4'],
  ['legacy-rle8.avi', 'avi-classic', 'RLE8'],
  ['legacy-wmv1.wmv', 'windows-media', 'WMV1'], ['legacy-wmv2.wmv', 'windows-media', 'WMV2'],
  ['legacy-vc1.wmv', 'vc1', 'WVC1'], ['legacy-part2.mp4', 'quicktime', 'mp4v'],
  ['legacy-avc-pcm.mov', 'quicktime', 'avc1'], ['legacy-avc-pcm-alaw.mov', 'quicktime', 'avc1'],
] as const)
for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}/${tag}${tag === 'avc1' ? '/' + name : ''}: an XP3 cutscene preserves untagged SD colors in both Layers`, async ({ page }, info) => {
    test.setTimeout(150000)
    const errors: string[] = [], failures: unknown[] = [], samples: unknown[] = [], images: unknown[] = [],
      directory = resolve('out/verification/video-tracks'), file = 'movie/' + name,
      manifest = JSON.parse(readFileSync(resolve(directory, group + '-reference.json'), 'utf8')) as MovieReference,
      source = manifest.fixtures.find(item => item.file === name)!, bytes = readFileSync(resolve(directory, name))
    expect(manifest.complete).toBe(true)
    const palette = tag === 'RLE4' || tag === 'RLE8'
    if (palette) expect([source.bitmapDepth, source.compression]).toEqual(tag === 'RLE4' ? [4, 2] : [8, 1])
    else expect(source.videoTag).toBe(tag)
    expect(source.sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
    expect(source.checks).toHaveLength(100)
    expect(source.normalizedVideoTimes).toHaveLength(100)
    expect(source.normalizedVideoTimes.every(Number.isFinite)).toBe(true)
    page.on('pageerror', error => errors.push(error.message))
    await installVideoSeekRegistrations(page)
    await installHandoffReadbacks(page)
    await installVideoAudioProbe(page)
    await page.addInitScript(() => {
      const post = MessagePort.prototype.postMessage, results: PictureResult[] = []
      ;(window as unknown as PictureWindow).pictureResults = results
      MessagePort.prototype.postMessage = function (this: MessagePort, ...args: unknown[]) {
        const message = args[0] as WindowSurfaceReply | undefined
        if (message?.type === 'pictureResult') results.push({ ...message })
        Reflect.apply(post, this, args)
      }
    })
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    let converted: unknown
    try {
      await page.locator('#project-mode').selectOption('auto')
      await page.locator('#files').setInputFiles({ name: 'data.xp3', mimeType: 'application/octet-stream',
        buffer: xp3Fixture({ 'startup.tjs': binary
          ? 'Scripts.compileStorage("scene.tjs",System.dataPath+"scene.cjs",false,true,false);Scripts.execStorage(System.dataPath+"scene.cjs");'
          : 'Scripts.execStorage("scene.tjs");', 'scene.tjs': legacyVideoGame([{ file }]), [file]: bytes },
        { compressed: true }).bytes })
      await expect(page.getByText('legacy-ready:0:' + file, { exact: true })).toBeVisible({ timeout: 90000 })
      const canvas = page.locator('canvas[data-window-id]')
      await expect(canvas).toBeVisible()
      const data = await page.locator('video[data-video-id]').evaluate(async element => {
        const video = element as HTMLVideoElement
        if (!video.currentSrc.startsWith('blob:')) throw new Error('Expected a converted local movie')
        const movie = await (await fetch(video.currentSrc)).blob()
        if (movie.type !== 'video/mp4' || movie.size > 2 * 1024 * 1024) throw new Error('Unexpected cutscene conversion')
        return new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onerror = () => reject(reader.error)
          reader.onload = () => resolve(String(reader.result).split(',')[1]!)
          reader.readAsDataURL(movie)
        })
      })
      const mp4 = Buffer.from(data, 'base64'), color = movieColorDeclaration(mp4)
      converted = { bytes: mp4.length, sha256: createHash('sha256').update(mp4).digest('hex'), color }
      expect(color).toEqual({ type: 'nclx', primaries: 1, transfer: palette ? 13 : 1, matrix: 6, fullRange: false })
      if (tag === 'avc1') expect(movieAvcConfiguration(mp4)).toEqual(movieAvcConfiguration(bytes))
      const route = [[0, 0, 0], [1, 25, 0], [2, 50, 1], [3, 80, 2]] as const
      const steps = tag === 'XVID' || tag === 'WVC1' || group === 'avi-classic' ? [...route, route[1], route[2]] : route
      const clicks = new Map<number, number>()
      let previousSerial = 0
      for (const [action, frame, phase] of steps) {
        if (action) {
          const point = await pointerPixel(canvas, action * 50 + 24, 84)
          await page.mouse.click(point.x, point.y)
          const index = clicks.get(action) ?? 0, log = page.getByText(`legacy-action:0:${action}:pause`, { exact: true })
          await expect(index ? log.nth(index) : log).toBeVisible()
          clicks.set(action, index + 1)
        }
        const value = await canvas.evaluate(node => {
          const video = document.querySelector<HTMLVideoElement>('video[data-video-id]')!
          if (!video.paused || video.seeking || video.readyState < 2) throw new Error('Unsettled movie clock')
          const observed = window as unknown as PictureWindow
          return { ...observed.handoffReadbacks.capture(video, node as HTMLCanvasElement),
            windowId: Number(node.getAttribute('data-window-id')), receipts: observed.pictureResults.splice(0) }
        })
        // Some ASF streams have sound before picture zero. Compare with
        // the independent source picture at the requested game clock.
        let picture = 0
        for (const [i, time] of source.normalizedVideoTimes.entries()) if (time <= frame / 25 + 1e-6) picture = i
        if (group === 'avi-adpcm' || group === 'avi-classic' || group === 'mpeg2-xvid' || group === 'quicktime') expect(picture).toBe(frame)
        images.push({ frame, picture, media: value.media, layers: value.paint, production: value.production, receipts: value.receipts })
        const offset = (32 * 96 + 48) * 4, center = value.media.pixels.slice(offset, offset + 4),
          decoded = source.checks.find(check => check.frame === picture)!.color
        samples.push({ frame, picture, pts: source.normalizedVideoTimes[picture], time: value.media.position,
          center, decoded, authored: legacyVideoColors[phase], receipts: value.receipts })
        expect(value.dropped).toBe(0)
        expect(value.media.position).toBeCloseTo(frame / 25, 6)
        expect(legacyFrameCode(value.media.pixels)).toBe(picture)
        expect(value.production?.pixels).toEqual(value.media.pixels)
        expect(center[3]).toBe(255)
        for (let channel = 0; channel < 3; channel++) {
          expect(Math.abs(center[channel]! - legacyVideoColors[phase][channel]!)).toBeLessThanOrEqual(32)
          expect(Math.abs(center[channel]! - decoded[channel]!)).toBeLessThanOrEqual(32)
        }
        expect([value.paint.width, value.paint.height]).toEqual([200, 128])
        for (const x of [0, 104]) {
          const layer: number[] = []
          for (let y = 0; y < 64; y++) {
            const start = (y * 200 + x) * 4
            layer.push(...value.paint.pixels.slice(start, start + 96 * 4))
          }
          expect(layer).toEqual(value.media.pixels)
        }
        if (action && (tag === 'XVID' || tag === 'WVC1' || group === 'avi-classic')) {
          expect(value.receipts).toMatchObject([{ windowId: value.windowId, matched: true }])
          expect(value.receipts[0]!.serial).toBeGreaterThan(previousSerial)
          expect([1, 2, 3, 4]).toContain(value.receipts[0]!.attempts)
        }
        previousSerial = value.receipts.at(-1)?.serial ?? previousSerial
      }
      expect(errors).toEqual([])
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try {
      const prefix = name.endsWith('.avi') ? 'avi' : 'cutscene'
      await info.attach(prefix + '-colors', { contentType: 'application/json',
        body: JSON.stringify({ name, tag, input: source.sha256, converted, samples, errors,
          logs: await page.locator('#logs').innerText(), media: await observeVideoMedia(page),
          registrations: await observeVideoSeekRegistrations(page) }) })
      await info.attach(prefix + '-images.json.gz', { contentType: 'application/gzip', body: gzipSync(JSON.stringify(images)) })
    } catch (error) { failures.push(error) }
    try {
      const modal = page.locator('dialog[open]:visible').getByRole('button', { name: '停止游戏', exact: true })
      if (await modal.count()) await modal.last().press('Enter')
      else if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(page.locator('video,.video-plane,.game-window')).toHaveCount(0)
      await expect.poll(() => page.workers().filter(worker => /session\.worker|transcode/.test(worker.url())).length).toBe(0)
      expect(await observeVideoAudio(page)).toMatchObject({ liveUrls: 0, graphs: [] })
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Cutscene colors or cleanup failed', { cause: failures[0] })
  })
