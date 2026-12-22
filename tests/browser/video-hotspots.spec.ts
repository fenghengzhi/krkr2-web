import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { test, expect, observeVideoFrames } from '../helpers/video-presentation-browser.ts'
import { installHandoffReadbacks, type ProbeWindow } from '../helpers/video-handoff-capture.ts'
import { installVideoAudioProbe, observeVideoMedia } from '../helpers/video-audio-probe.ts'
import { installVideoSeekRegistrations, observeVideoSeekRegistrations, pendingVideoRequests } from '../helpers/video-seek-registration.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { videoHotspotPlanes, videoHotspotSource } from '../helpers/video-hotspots.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: movie choices retain their province regions and clips after playback, seek and a full loop`, async ({ page }, info) => {
    test.setTimeout(120000)
    const failures: unknown[] = [], errors: string[] = [], readings: unknown[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await installVideoAudioProbe(page)
    await installVideoSeekRegistrations(page)
    await observeVideoFrames(page, { passive: true }); await installHandoffReadbacks(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const canvas = page.locator('.game-window').filter({
      has: page.locator('.game-window-title', { hasText: /^Movie choices$/ }),
    }).locator('canvas[data-window-id]')
    const click = async (x: number, y: number) => {
      const point = await pointerPixel(canvas, x, y)
      await page.mouse.click(point.x, point.y)
    }
    const capture = async (phase: number) => {
      const value = await canvas.evaluate((node) => {
        const canvas = node as HTMLCanvasElement,
          video = document.querySelector<HTMLVideoElement>(`video[data-video-id][data-window-id="${canvas.dataset.windowId}"]`)
        if (!video || video.readyState < 2 || !video.paused || video.seeking)
          throw new Error('Movie choice capture requires its settled paused decoder')
        return (window as unknown as ProbeWindow).handoffReadbacks.capture(video, canvas)
      })
      readings.push({ phase, ...value })
      expect(value.dropped).toBe(0)
      expect(value.reads.cpuRepeated).toEqual(value.reads.cpu)
      expect(value.reads.cpuRedrawn).toEqual(value.reads.cpu)
      expect(value.production?.pixels).toEqual(value.media.pixels)
      expect([value.paint.width, value.paint.height]).toEqual([160, 80])
      for (const left of [0, 80]) {
        const pixels: number[] = []
        for (let y = 0; y < 48; y++) pixels.push(...value.paint.pixels.slice((y * 160 + left) * 4, (y * 160 + left + 64) * 4))
        expect(pixels, `phase ${phase}, whole movie image at ${left}`).toEqual(value.media.pixels)
      }
      await info.attach('movie-choices-' + phase, { body: await canvas.screenshot({ scale: 'css' }), contentType: 'image/png' })
      return value.media.pixels
    }
    try {
      await page.locator('#files').setInputFiles([
        { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("movie-choices.tjs",System.dataPath+"movie-choices.cjs",false,true,false);Scripts.execStorage(System.dataPath+"movie-choices.cjs");'
          : 'Scripts.execStorage("movie-choices.tjs");') },
        { name: 'movie-choices.tjs', mimeType: 'text/plain', buffer: Buffer.from(videoHotspotSource) },
        { name: 'colors.mp4', mimeType: 'video/mp4', buffer: readFileSync(new URL('../fixtures/video/colors.mp4', import.meta.url)) },
      ])
      await expect(page.getByText('movie-choice-ready', { exact: true })).toBeVisible({ timeout: 30000 })
      await expect(canvas).toBeVisible()
      let initial: number[] | undefined
      for (const phase of [0, 1, 2, 3]) {
        if (phase) {
          await click(80, 68)
          await expect(async () => {
            const activation = page.getByRole('button', { name: '播放视频', exact: true })
            if (await activation.isVisible()) await activation.click({ timeout: 500 })
            await expect(page.getByText('movie-choice-done:' + phase, { exact: true })).toHaveCount(1, { timeout: 500 })
          }).toPass({ timeout: 15000 })
        }
        await evaluate(page, 'hpPlanes()', videoHotspotPlanes)
        await evaluate(page, '[hpLeft.width,hpLeft.height,hpRight.width,hpRight.height,hpMovie.__videoStatus].join("|")', '64|48|64|48|pause')
        if (phase === 1) await evaluate(page, 'int(hpFrames>=3)', '1')
        if (phase === 3) await evaluate(page, 'int(hpLoops>=1 && hpFrames>=3)', '1')
        const pixels = await capture(phase)
        if (!phase) initial = pixels
        else if (phase === 2) {
          expect(pixels).not.toEqual(initial)
          // Both the decoder and the two Layers must reach the first
          // blue picture. Agreeing on the preceding green span is wrong.
          expect(pixels.findIndex((value, i) => i % 4 === 3 ? value !== 255 :
            i % 4 === 2 ? value <= 240 : value >= 15)).toBe(-1)
          await evaluate(page, '[hpSelectionFrames.join(","),hpMovie.frame,hpMovie.position].join("|")', '12|12|1000')
        }
        // The same coordinates remain real choices after every decoded frame.
        // A transparent province outside either hotspot still reaches the root.
        await click(8, 8)
        await expect(page.getByText(`movie-choice:${phase + 1}|${phase}|${phase}`, { exact: true })).toBeVisible()
        await click(120, 8)
        await expect(page.getByText(`movie-choice:${phase + 1}|${phase + 1}|${phase}`, { exact: true })).toBeVisible()
        await click(32, 24)
        await expect(page.getByText(`movie-choice:${phase + 1}|${phase + 1}|${phase + 1}`, { exact: true })).toBeVisible()
        await evaluate(page, 'hpChoices()', `${phase + 1}|${phase + 1}|${phase + 1}`)
        await expect(page.locator('#logs .error')).toHaveCount(0)
      }
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try {
      await info.attach('movie-choice-readbacks.json.gz', { body: gzipSync(JSON.stringify(readings)), contentType: 'application/gzip' })
      await info.attach('movie-choice-observations', { body: JSON.stringify({ errors,
        logs: await page.locator('#logs').innerText(), source: videoHotspotSource, media: await observeVideoMedia(page),
        registrations: await observeVideoSeekRegistrations(page),
        scope: 'Real source/bytecode video playback, pause, frame seek and full-loop replay; physical clicks test two independent province regions and their transparent exterior. Both whole Layer images are compared with independent settled decoder pixels, including pixels outside each retained drawing clip.' }), contentType: 'application/json' })
    } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(page.locator('video,.game-window')).toHaveCount(0)
      expect(pendingVideoRequests(await observeVideoSeekRegistrations(page))).toEqual([])
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Movie choices or cleanup failed', { cause: failures[0] })
  })
