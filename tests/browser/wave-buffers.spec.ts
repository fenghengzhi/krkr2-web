import { expect, test } from '@playwright/test'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { overtureFiles, overtureSource } from '../helpers/wave-buffers.ts'
import type { PhaseWindow } from '../helpers/phase-capture-page.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, nativePhasePosition,
  beginPhaseCapture, endPhaseCapture, attachPhaseCapture } from '../helpers/web-phase-vocoder.ts'

for (const backend of ['asyncify', 'jspi']) for (const compiled of [false, true]) for (const late of [false, true])
  test(`${backend}/${compiled ? 'compiled' : 'source'}${late ? '/late choice' : ''}: the shipped Wave buffers select both the audible overture and its chapter colors`,
    async ({ page }, info) => {
      test.setTimeout(90000)
      const errors: string[] = [], failures: unknown[] = [], l1 = compiled ? 375 : 250,
        expected = late ? ['dawn', 'sun'] : compiled ? ['dawn', 'moon'] : ['dusk', 'moon'],
        canvas = page.locator('#stage canvas[data-window-id]')
      page.on('pageerror', error => errors.push(error.message))
      await observeNativePhaseMixer(page)
      await page.addInitScript(() => { (globalThis as PhaseWindow).__phasePausedReplies = [] })
      await page.goto(`/?backend=${backend}`)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      try {
        await page.locator('#project-mode').selectOption('auto')
        const startup = compiled
          ? 'Scripts.compileStorage("overture.tjs",System.dataPath+"overture.cjs",false,true,false);Scripts.execStorage(System.dataPath+"overture.cjs");'
          : 'Scripts.execStorage("overture.tjs");'
        const files = { ...overtureFiles(), 'overture.tjs': overtureSource, 'startup.tjs': startup + `overtureMenu(${late});` }
        await page.locator('#files').setInputFiles([
          { name: 'Story.exe', mimeType: 'application/octet-stream', buffer: Buffer.from([77, 90]) },
          { name: 'Story.cf', mimeType: 'text/plain', buffer: Buffer.from(`wsl1len=${l1}\r\nwsl2len=250\r\n`) },
          { name: 'data.xp3', mimeType: 'application/octet-stream', buffer: xp3Fixture(files).bytes },
        ])
        const ready = page.getByText(/^overture-ready:play\|1\|0\|0\|\d+$/)
        await expect(ready).toBeVisible({ timeout: 30000 })
        const line = await ready.innerText()
        const replies = await page.evaluate(() => (globalThis as PhaseWindow).__phasePausedReplies!)
        await info.attach('overture-startup', { body: JSON.stringify({ line, l1, late, replies }), contentType: 'application/json' })
        // StartPlay fills L1 synchronously. Even a paused voice can fill a
        // further unit of L2 every 125 ms before TJS calls flags[1]. Check
        // both observations at their own boundaries, before unlocking audio.
        expect(replies.length).toBeGreaterThanOrEqual(2)
        const firstReply = replies[0]!, units = l1 / 125
        expect(firstReply.snapshot.flags.slice(0, 2)).toEqual([0, units])
        let count = units
        for (const { snapshot, frame, source, rate } of replies) {
          expect(snapshot).toMatchObject({ id: firstReply.snapshot.id, epoch: firstReply.snapshot.epoch, waveL1Units: units,
            waveL2Units: 2, status: 'play', paused: true, position: 0 })
          expect(snapshot.flags[1]).toBeGreaterThanOrEqual(count)
          count = snapshot.flags[1]!
          expect(count).toBeLessThanOrEqual(units + 2)
          if (late) expect(snapshot.flags[0]).toBe(0)
          if (frame !== undefined) {
            expect(source).toBe(0)
            const elapsed = frame - (firstReply.frame ?? 0)
            expect(elapsed).toBeGreaterThanOrEqual((count - units) * Math.floor(rate / 8))
          }
        }
        expect(line).toBe(`overture-ready:play|1|0|0|${count}`)
        if (!late) expect(replies.at(-1)!.snapshot.flags[0]).toBe(1)
        await enableGameSound(page)
        await openPhaseCapture(page)
        const queued = (await nativePhasePosition(page)).snapshot
        expect(queued).toMatchObject({ id: firstReply.snapshot.id, waveL1Units: units, waveL2Units: 2, status: 'play', paused: true, position: 0 })
        expect(queued.flags[1]).toBeGreaterThanOrEqual(count)
        if (late) {
          await expect.poll(async () => {
            const { snapshot } = await nativePhasePosition(page, queued.id)
            return [snapshot.status, snapshot.paused, snapshot.position, snapshot.flags[0], snapshot.flags[1]]
          }, { timeout: 10000 }).toEqual(['play', true, 0, 0, l1 / 125 + 2])
          await beginPhaseCapture(page, .125)
          const silence = await endPhaseCapture(page), held = (await nativePhasePosition(page, queued.id)).snapshot
          await attachPhaseCapture(info, 'overture-paused', silence, { queued, held, l1 })
          expect(silence.channels).toHaveLength(2)
          for (const channel of silence.channels) {
            expect(channel.length).toBeGreaterThan(0)
            expect(channel.every(sample => sample === 0)).toBe(true)
          }
          expect(silence.events.filter(({ message }) => message.type === 'event' &&
            (message.event.type === 'label' || message.event.type === 'ended') && message.event.id === queued.id)).toEqual([])
          expect(held).toMatchObject({ status: 'play', paused: true, position: 0 })
          expect(held.flags.slice(0, 2)).toEqual([0, l1 / 125 + 2])
          await expect(page.locator('#logs')).not.toContainText('overture-route:')
        }
        const point = await pointerPixel(canvas, 50, 30)
        await beginPhaseCapture(page, 2)
        await page.mouse.click(point.x, point.y)
        await expect(page.getByText('overture-playing', { exact: true })).toBeVisible()
        const output = await endPhaseCapture(page)
        await attachPhaseCapture(info, 'overture', output, { queued, l1, expected })
        const left = output.channels[0]!, right = output.channels[1]!, first = left.findIndex(value => Math.abs(value) > .002)
        expect(first).toBeGreaterThanOrEqual(0)
        expect(left.length - first).toBeGreaterThan(output.sampleRate * .49)
        for (const [time, tone] of [[.08, 400], [.32, compiled || late ? 800 : 1200], [.43, late ? 800 : 1200]] as const) {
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
        }).toEqual(expected.map(label => label === 'dawn' || label === 'sun' ? [224, 156, 44, 255] : [32, 72, 152, 255]))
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
