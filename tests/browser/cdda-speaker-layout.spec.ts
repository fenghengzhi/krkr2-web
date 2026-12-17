import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { surroundCddaGame } from '../helpers/cdda-disc.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, beginPhaseCapture,
  endPhaseCapture, attachPhaseCapture, nativePhasePosition } from '../helpers/web-phase-vocoder.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(backend + '/' + (binary ? 'bytecode' : 'source') +
    ': CD menu keeps central dialogue balanced across speaker changes, looping and the next song', async ({ page }, info) => {
    test.setTimeout(90000)
    const errors: string[] = [], failures: unknown[] = []
    page.on('pageerror', error => errors.push(error.message))
    await observeNativePhaseMixer(page)
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    try {
      await page.locator('#files').setInputFiles({ name: 'data.xp3', mimeType: 'application/octet-stream',
        buffer: xp3Fixture(surroundCddaGame(binary, true), { compressed: true }).bytes })
      await expect(page.getByText('disc-loop-menu-ready', { exact: true })).toBeVisible({ timeout: 30000 })
      if (await page.locator('#sound-toggle').textContent() === '开启声音') await page.locator('#sound-toggle').click()
      await expect(page.locator('#sound-status')).toHaveText('声音已开启。')
      const play = await pointerPixel(page.locator('#stage canvas[data-window-id]'), 58, 30)
      await page.mouse.click(play.x, play.y)
      await expect(page.getByText('disc-loop:1', { exact: true })).toBeVisible()
      await evaluate(page, '[cd.totalTime,cd.channels,cd.bits].join("|")', '2000|2|16')
      await openPhaseCapture(page)
      await evaluate(page, '(cd.paused=true,cdSeek(1500))', '66150')
      await evaluate(page, '(cd.paused=false,cd.status)', 'play')
      const before = (await nativePhasePosition(page)).snapshot
      await beginPhaseCapture(page, 2.1, { positionVoiceOnComplete: before.id })
      const capture = await endPhaseCapture(page), [left, right] = capture.channels
      await attachPhaseCapture(info, 'disc-center-and-pregap', capture, { before, firstMask: 0x107, secondMask: 0xb })
      expect(capture.completionPosition?.observation?.snapshot.status).toBe('play')
      expect(capture.completionPosition?.observation?.snapshot.looping).toBe(true)
      expect(left.length).toBe(Math.ceil(2.1 * capture.sampleRate))
      expect(right.length).toBe(left.length)
      const center = Math.fround(.35355339)
      let dialogue = 0, gap = 0, transitions = 0
      for (let i = 0; i < left.length; i++) {
        const l = left[i], r = right[i]
        if (l === center && r === center) dialogue++
        else if (l === -.5 && r === .125) gap++
        else {
          // The device resampler may interpolate the two endpoint samples.
          const fraction = (center - l) / (center + .5)
          if (!(fraction >= 0 && fraction <= 1 && Math.abs(r - (center + fraction * (.125 - center))) < 1e-6))
            throw new Error('Unexpected CD speaker output at ' + i + ': ' + l + ',' + r)
          transitions++
        }
      }
      expect(dialogue).toBeGreaterThan(.98 * capture.sampleRate)
      expect(gap).toBeGreaterThan(.98 * capture.sampleRate)
      expect(transitions).toBeLessThanOrEqual(8)
      for (const [song, channels, l, r] of [[3, 3, .25, -.25], [1, 4, .25, .25]]) {
        await evaluate(page, 'cdOpen("D:' + song + '")', 'stop,1000,0,' + channels + ',16')
        await evaluate(page, 'cdPlay(true)', 'play')
        await beginPhaseCapture(page, .1)
        const clip = await endPhaseCapture(page)
        await attachPhaseCapture(info, 'disc-speakers-' + song, clip)
        expect(clip.channels[0]).toEqual(Array(Math.ceil(.1 * clip.sampleRate)).fill(l))
        expect(clip.channels[1]).toEqual(Array(Math.ceil(.1 * clip.sampleRate)).fill(r))
      }
      expect(errors).toEqual([])
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try { await info.attach('cd-layout-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }) }
    catch (error) { failures.push(error) }
    try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length) throw new AggregateError(failures, 'CD speaker playback or cleanup failed', { cause: failures[0] })
  })
