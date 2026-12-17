import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { cddaGame, mixedCddaGame } from '../helpers/cdda-disc.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, beginPhaseCapture,
  endPhaseCapture, attachPhaseCapture, nativePhasePosition } from '../helpers/web-phase-vocoder.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: packaged CUE tracks play through CDDASoundBuffer and the AudioWorklet`, async ({ page }, info) => {
    test.setTimeout(60000)
    const errors: string[] = [], failures: unknown[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await observeNativePhaseMixer(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    await page.locator('#project-mode').selectOption('auto')
    try {
      await page.locator('#files').setInputFiles({ name: 'data.xp3', mimeType: 'application/octet-stream',
        buffer: xp3Fixture(cddaGame(binary, true)).bytes })
      await expect(page.getByText('disc-player-ready', { exact: true })).toBeVisible()
      await expect(page.getByText('disc-loop-menu-ready', { exact: true })).toBeVisible()
      await evaluate(page, 'cdOpen("2")', 'stop,1000,0,2,16')
      await evaluate(page, 'cdSeek(500)', '22050')
      if ((await page.locator('#sound-toggle').textContent()) === '开启声音') await page.locator('#sound-toggle').click()
      await expect(page.locator('#sound-status')).toHaveText('声音已开启。')
      await evaluate(page, 'cdPlay(true)', 'play')
      const meter = page.locator('#sound-level')
      await expect.poll(() => meter.evaluate((el) => Number((el as HTMLElement).dataset.maxPeak))).toBeGreaterThan(0.3)
      await evaluate(page, 'cdOpen("D:1")', 'stop,2000,0,2,16')
      await evaluate(page, 'cdSeek(1950)', '85995')
      await evaluate(page, 'cdPlay(false)', 'play')
      await expect.poll(() => meter.getAttribute('data-stream-voices')).toBe('1')
      await evaluate(page, 'cdOpen("audio/disc.wav")', 'stop,3000,0,2,16')
      const canvas = page.locator('.game-window').filter({ has: page.locator('.game-window-title', { hasText: /^CD music loop$/ }) }).locator('canvas[data-window-id]'),
        play = await pointerPixel(canvas, 58, 30)
      await page.mouse.click(play.x, play.y)
      await expect(page.getByText('disc-loop:1', { exact: true })).toBeVisible()
      await openPhaseCapture(page)
      const before = (await nativePhasePosition(page)).snapshot
      expect(before.looping).toBe(true); expect(before.status).toBe('play')
      await beginPhaseCapture(page, 2.2, { positionVoiceOnComplete: before.id })
      const loop = await endPhaseCapture(page)
      await attachPhaseCapture(info, 'real-valued-CD-loop', loop, { before, trackSeconds: 1 })
      expect(loop.channels).toHaveLength(2)
      expect(loop.channels[0]).toHaveLength(Math.ceil(loop.sampleRate * 2.2))
      expect(loop.channels[0]).toEqual(Array(loop.channels[0]!.length).fill(-0.5))
      expect(loop.channels[1]).toEqual(Array(loop.channels[0]!.length).fill(0.375))
      expect(loop.completionPosition?.error).toBeUndefined()
      expect(loop.completionPosition?.observation?.snapshot.status).toBe('play')
      expect(loop.completionPosition?.observation?.snapshot.looping).toBe(true)
      const finish = await pointerPixel(canvas, 178, 30)
      await page.mouse.click(finish.x, finish.y)
      await expect(page.getByText('disc-finish-cycle:0', { exact: true })).toBeVisible()
      await expect(page.getByText('disc-cycle-complete', { exact: true })).toHaveCount(1)
      await evaluate(page, 'cd.status+"|"+cd.looping', 'stop|0')
      await beginPhaseCapture(page, .1)
      const stopped = await endPhaseCapture(page)
      await attachPhaseCapture(info, 'final-CD-cycle-completed', stopped)
      for (const plane of stopped.channels) expect(plane).toEqual(Array(plane.length).fill(0))
      await expect(page.getByText('disc-cycle-complete', { exact: true })).toHaveCount(1)
      expect(errors).toEqual([])
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try { await info.attach('cdda-player-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }) }
    catch (error) { failures.push(error) }
    try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
    try {
      await page.locator('#stop').dispatchEvent('click')
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'CDDA packaged playback or cleanup failed', { cause: failures[0] })
  })

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: game CD music crosses a mono rip, silent sector and stereo pregap without playing the next song`, async ({ page }, info) => {
    test.setTimeout(90000)
    const failures: unknown[] = [], errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await observeNativePhaseMixer(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    try {
      await page.locator('#project-mode').selectOption('auto')
      await page.locator('#files').setInputFiles({ name: 'data.xp3', mimeType: 'application/octet-stream',
        buffer: xp3Fixture(mixedCddaGame(binary, true), { compressed: true }).bytes })
      await expect(page.getByText('disc-loop-menu-ready', { exact: true })).toBeVisible({ timeout: 30000 })
      if (await page.locator('#sound-toggle').textContent() === '开启声音') await page.locator('#sound-toggle').click()
      await expect(page.locator('#sound-status')).toHaveText('声音已开启。')
      const canvas = page.locator('#stage canvas[data-window-id]'), play = await pointerPixel(canvas, 58, 30)
      await page.mouse.click(play.x, play.y)
      await expect(page.getByText('disc-loop:1', { exact: true })).toBeVisible()
      await evaluate(page, '[cd.totalTime,cd.channels,cd.bits].join("|")', '2000|2|16')
      await openPhaseCapture(page)
      await evaluate(page, '(cd.paused=true,cdSeek(1500))', '66150')
      await evaluate(page, '(cd.paused=false,cd.status)', 'play')
      const before = (await nativePhasePosition(page)).snapshot
      await beginPhaseCapture(page, 2.2, { positionVoiceOnComplete: before.id })
      const loop = await endPhaseCapture(page)
      await attachPhaseCapture(info, 'mixed-rips-loop', loop, { before, monoRate: 32000, stereoRate: 48000 })
      expect(loop.completionPosition?.observation?.snapshot.status).toBe('play')
      expect(loop.completionPosition?.observation?.snapshot.looping).toBe(true)
      expect(loop.channels).toHaveLength(2)
      const [left, right] = loop.channels
      expect(left).toHaveLength(Math.ceil(loop.sampleRate * 2.2)); expect(right).toHaveLength(left!.length)
      let mono = 0, stereo = 0, gaps = 0, edges = 0
      for (let i = 0; i < left!.length; i++) {
        const l = left![i]!, r = right![i]!
        if (l === .25 && r === .25) mono++
        else if (l === -.5 && r === .375) stereo++
        else if (l === 0 && r === 0) gaps++
        else {
          if (!(l >= -.5 && l <= .25 && r >= 0 && r <= .375)) throw new Error(`Unexpected adjacent song at ${i}: ${l},${r}`)
          edges++
        }
      }
      expect(mono).toBeGreaterThan(.97 * loop.sampleRate)
      expect(stereo).toBeGreaterThan(.98 * loop.sampleRate)
      expect(gaps).toBeGreaterThan(.012 * loop.sampleRate)
      expect(gaps).toBeLessThan(.028 * loop.sampleRate)
      expect(edges).toBeLessThanOrEqual(10)
      await evaluate(page, 'cdOpen("D:3")', 'stop,1000,0,2,16')
      await evaluate(page, 'cdPlay(true)', 'play')
      await beginPhaseCapture(page, .15)
      const next = await endPhaseCapture(page)
      await attachPhaseCapture(info, 'mixed-rips-next-song', next)
      expect(next.channels[0]).toEqual(Array(Math.ceil(next.sampleRate * .15)).fill(.75))
      expect(next.channels[1]).toEqual(Array(Math.ceil(next.sampleRate * .15)).fill(-.75))
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
    try {
      await page.locator('#stop').dispatchEvent('click')
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length) throw new AggregateError(failures, 'Mixed-rate CD playback or cleanup failed', { cause: failures[0] })
  })
