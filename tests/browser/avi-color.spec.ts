import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { expect, test } from '@playwright/test'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { legacyFrameCode, legacyVideoColors, legacyVideoGame } from '../helpers/legacy-video-game.ts'
import { movieColorDeclaration } from '../helpers/legacy-video-colors.ts'
import { installHandoffReadbacks, type ProbeWindow } from '../helpers/video-handoff-capture.ts'
import { installVideoAudioProbe, observeVideoAudio } from '../helpers/video-audio-probe.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'

interface MovieReference {
  complete: boolean
  fixtures: { file: string; sha256: string; videoTag: string; checks: { frame: number; color: number[] }[] }[]
}

// Give each AVI its own game. The multi-file controls also exercise sound
// and looping, but a failure on a preceding movie can prevent reaching AVI.
for (const [name, group, tag] of [['legacy-xvid.avi', 'mpeg2-xvid', 'XVID'], ['legacy-div3.avi', 'avi-adpcm', 'DIV3']] as const)
for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}/${tag}: an XP3 cutscene preserves untagged SD colors in both Layers`, async ({ page }, info) => {
    test.setTimeout(150000)
    const errors: string[] = [], failures: unknown[] = [], samples: unknown[] = [], images: unknown[] = [],
      directory = resolve('out/verification/video-tracks'), file = 'movie/' + name,
      manifest = JSON.parse(readFileSync(resolve(directory, group + '-reference.json'), 'utf8')) as MovieReference,
      source = manifest.fixtures.find(item => item.file === name)!, bytes = readFileSync(resolve(directory, name))
    expect(manifest.complete).toBe(true)
    expect(source.videoTag).toBe(tag)
    expect(source.sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
    expect(source.checks).toHaveLength(100)
    page.on('pageerror', error => errors.push(error.message))
    await installHandoffReadbacks(page)
    await installVideoAudioProbe(page)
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
        if (movie.type !== 'video/mp4' || movie.size > 2 * 1024 * 1024) throw new Error('Unexpected AVI conversion')
        return new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onerror = () => reject(reader.error)
          reader.onload = () => resolve(String(reader.result).split(',')[1]!)
          reader.readAsDataURL(movie)
        })
      })
      const mp4 = Buffer.from(data, 'base64'), color = movieColorDeclaration(mp4)
      converted = { bytes: mp4.length, sha256: createHash('sha256').update(mp4).digest('hex'), color }
      expect(color).toEqual({ type: 'nclx', primaries: 1, transfer: 1, matrix: 6, fullRange: false })
      for (const [action, frame, phase] of [[0, 0, 0], [1, 25, 0], [2, 50, 1], [3, 80, 2]] as const) {
        if (action) {
          const point = await pointerPixel(canvas, action * 50 + 24, 84)
          await page.mouse.click(point.x, point.y)
          await expect(page.getByText(`legacy-action:0:${action}:pause`, { exact: true })).toBeVisible()
        }
        const value = await canvas.evaluate(node => {
          const video = document.querySelector<HTMLVideoElement>('video[data-video-id]')!
          if (!video.paused || video.seeking || video.readyState < 2) throw new Error('Unsettled movie clock')
          return (window as unknown as ProbeWindow).handoffReadbacks.capture(video, node as HTMLCanvasElement)
        })
        images.push({ frame, media: value.media, layers: value.paint })
        const offset = (32 * 96 + 48) * 4, center = value.media.pixels.slice(offset, offset + 4),
          decoded = source.checks.find(check => check.frame === frame)!.color
        samples.push({ frame, time: value.media.position, center, decoded, authored: legacyVideoColors[phase] })
        expect(value.dropped).toBe(0)
        expect(value.media.position).toBeCloseTo(frame / 25, 6)
        expect(legacyFrameCode(value.media.pixels)).toBe(frame)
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
      }
      expect(errors).toEqual([])
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try {
      await info.attach('avi-colors', { contentType: 'application/json',
        body: JSON.stringify({ name, tag, input: source.sha256, converted, samples, errors, logs: await page.locator('#logs').innerText() }) })
      await info.attach('avi-images.json.gz', { contentType: 'application/gzip', body: gzipSync(JSON.stringify(images)) })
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
    if (failures.length) throw new AggregateError(failures, 'AVI colors or cleanup failed', { cause: failures[0] })
  })
