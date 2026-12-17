import { expect, test } from '@playwright/test'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { overtureFiles, overtureSource } from '../helpers/wave-buffers.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, nativePhasePosition,
  beginPhaseCapture, endPhaseCapture, attachPhaseCapture } from '../helpers/web-phase-vocoder.ts'

for (const backend of ['asyncify', 'jspi']) for (const compiled of [false, true])
  test(`${backend}/${compiled ? 'compiled' : 'source'}: the shipped Wave buffers select both the audible overture and its chapter colors`,
    async ({ page }, info) => {
      test.setTimeout(90000)
      const errors: string[] = [], failures: unknown[] = [], l1 = compiled ? 375 : 250,
        expected = compiled ? ['dawn', 'moon'] : ['dusk', 'moon'], canvas = page.locator('#stage canvas[data-window-id]')
      page.on('pageerror', error => errors.push(error.message))
      await observeNativePhaseMixer(page)
      await page.goto(`/?backend=${backend}`)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      try {
        await page.locator('#project-mode').selectOption('auto')
        const files = { ...overtureFiles(), 'overture.tjs': overtureSource, 'startup.tjs': compiled
          ? 'Scripts.compileStorage("overture.tjs",System.dataPath+"overture.cjs",false,true,false);Scripts.execStorage(System.dataPath+"overture.cjs");overtureMenu();'
          : 'Scripts.execStorage("overture.tjs");overtureMenu();' }
        await page.locator('#files').setInputFiles([
          { name: 'Story.exe', mimeType: 'application/octet-stream', buffer: Buffer.from([77, 90]) },
          { name: 'Story.cf', mimeType: 'text/plain', buffer: Buffer.from(`wsl1len=${l1}\r\nwsl2len=250\r\n`) },
          { name: 'data.xp3', mimeType: 'application/octet-stream', buffer: xp3Fixture(files).bytes },
        ])
        await expect(page.getByText(`overture-ready:play|1|0|0|${l1 / 125}`, { exact: true })).toBeVisible({ timeout: 30000 })
        if (await page.locator('#sound-toggle').textContent() === '开启声音') await page.locator('#sound-toggle').click()
        await expect(page.locator('#sound-status')).toHaveText('声音已开启。')
        await openPhaseCapture(page)
        const queued = (await nativePhasePosition(page)).snapshot
        expect(queued).toMatchObject({ waveL1Units: l1 / 125, waveL2Units: 2, status: 'play', paused: true, position: 0 })
        const point = await pointerPixel(canvas, 50, 30)
        await beginPhaseCapture(page, 2)
        await page.mouse.click(point.x, point.y)
        await expect(page.getByText('overture-playing', { exact: true })).toBeVisible()
        const output = await endPhaseCapture(page)
        await attachPhaseCapture(info, 'overture', output, { queued, l1, expected })
        const left = output.channels[0]!, right = output.channels[1]!, first = left.findIndex(value => Math.abs(value) > .002)
        expect(first).toBeGreaterThanOrEqual(0)
        expect(left.length - first).toBeGreaterThan(output.sampleRate * .49)
        for (const [time, tone] of [[.08, 400], [.32, compiled ? 800 : 1200], [.43, 1200]] as const) {
          const begin = first + Math.round(time * output.sampleRate), frames = Math.round(.04 * output.sampleRate)
          const magnitudes = [200, 400, 800, 1200].map(frequency => {
            let re = 0, im = 0
            for (let i = 0; i < frames; i++) {
              const sample = left[begin + i]!, angle = 2 * Math.PI * frequency * i / output.sampleRate
              if (!Number.isFinite(sample) || right[begin + i] !== -sample / 2) throw new Error(`Stereo mismatch at ${begin + i}`)
              re += Math.cos(angle) * sample; im += Math.sin(angle) * sample
            }
            return { frequency, amplitude: 2 * Math.hypot(re, im) / frames }
          })
          for (const { frequency, amplitude } of magnitudes) {
            if (frequency === tone) expect(amplitude).toBeGreaterThan(.20)
            else expect(amplitude).toBeLessThan(.01)
          }
        }
        expect(output.events.flatMap(({ message }) => message.type === 'event' && message.event.type === 'label' &&
          message.event.id === queued.id && message.event.label && !message.event.label.startsWith(':')
          ? [message.event.label] : []).slice(0, 2)).toEqual(expected)
        await expect(page.getByText('overture-route:' + expected.join(','), { exact: true })).toBeVisible()
        await expect.poll(async () => {
          const { rgba, width } = await canvasPixels(canvas)
          return [50, 150].map(x => rgba.slice((30 * width + x) * 4, (30 * width + x) * 4 + 4))
        }).toEqual([compiled ? [224, 156, 44, 255] : [32, 72, 152, 255], [32, 72, 152, 255]])
        await info.attach('overture-chapter', { body: await canvas.screenshot(), contentType: 'image/png' })
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } catch (error) { failures.push(error) }
      try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
      try {
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
        await expect(page.locator('#status')).toHaveText('待机')
        await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
        expect(errors).toEqual([])
      } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'Overture playback or cleanup failed', { cause: failures[0] })
    })
