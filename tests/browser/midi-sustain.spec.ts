import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { midiSustainFiles, midiSustainSource } from '../helpers/midi-sustain.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, beginPhaseCapture,
  endPhaseCapture, attachPhaseCapture, nativePhasePosition } from '../helpers/web-phase-vocoder.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: a long music passage keeps its pedal-held melody until the player releases it`, async ({ page }, info) => {
    test.setTimeout(60000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = [],
      files = midiSustainFiles(), source = midiSustainSource + '\nsustainMenu();'
    page.on('pageerror', (error) => errors.push(error.message))
    await observeNativePhaseMixer(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const canvas = page.locator('.game-window').filter({
      has: page.locator('.game-window-title', { hasText: /^Long MIDI passage$/ }),
    }).locator('canvas[data-window-id]')
    let voiceId: number | undefined
    const click = async (x: number, marker: string) => {
      await canvas.scrollIntoViewIfNeeded()
      const point = await pointerPixel(canvas, x, 30)
      await page.mouse.click(point.x, point.y)
      await expect(page.getByText(marker, { exact: true })).toHaveCount(1)
      observations.push({ input: 'real game click', point, marker })
    }
    const capture = async (name: string, seconds: number) => {
      const before = await nativePhasePosition(page, voiceId)
      voiceId = before.snapshot.id
      await beginPhaseCapture(page, seconds, { positionVoiceOnComplete: before.snapshot.id })
      const output = await endPhaseCapture(page), metrics = await attachPhaseCapture(info, name, output, { before }),
        after = output.completionPosition?.observation?.snapshot
      observations.push({ name, before, after, metrics })
      expect(output.completionPosition?.error).toBeUndefined(); expect(after).toBeDefined()
      expect(output.channels).toHaveLength(2)
      expect(output.channels[0]).toHaveLength(Math.ceil(output.sampleRate * seconds))
      expect(output.channels[1]).toEqual(output.channels[0])
      expect(metrics.every((channel) => channel.nonfinite === 0)).toBe(true)
      return { output, metrics, before: before.snapshot, after: after! }
    }
    const audible = (heard: Awaited<ReturnType<typeof capture>>) => {
      expect(heard.after.status).toBe('play'); expect(heard.after.paused).toBe(false)
      expect(heard.after.position).toBeGreaterThan(heard.before.position)
      for (const channel of heard.metrics) {
        expect(channel.rms).toBeGreaterThan(.01)
        expect(Math.abs(channel.spectrum.peakHz - 440)).toBeLessThanOrEqual(1)
      }
    }
    try {
      await page.locator('#files').setInputFiles([
        { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("sustain.tjs","savedata/sustain.cjs",false,true,false);Scripts.execStorage("savedata/sustain.cjs");'
          : 'Scripts.execStorage("sustain.tjs");') },
        { name: 'sustain.tjs', mimeType: 'text/plain', buffer: Buffer.from(source) },
        ...Object.entries(files).map(([name, bytes]) => ({ name, mimeType: 'audio/midi', buffer: Buffer.from(bytes) })),
      ])
      await expect(page.getByText('sustain-ready', { exact: true })).toBeVisible()
      await expect(canvas).toBeVisible(); await expect(canvas).toHaveJSProperty('width', 240)
      await expect(canvas).toHaveJSProperty('height', 60)
      if (await page.locator('#sound-toggle').textContent() === '开启声音') await page.locator('#sound-toggle').click()
      await expect(page.locator('#sound-status')).toHaveText('声音已开启。')
      await openPhaseCapture(page)
      await expect.poll(async () => (await nativePhasePosition(page)).snapshot.position).toBeGreaterThan(8820)
      const opening = await capture('sustain-opening', .5); audible(opening)
      // This is the existing Web game position API, not an assertion that
      // stock MIDISoundBuffer implements seek. It reaches a note already
      // older than thirty seconds without adding a real-time wait to CI.
      await click(40, 'sustain-later')
      const later = await capture('sustain-after-31-seconds', .5); audible(later)
      expect(later.before.position).toBeGreaterThanOrEqual(1367100)
      expect(Math.abs(later.metrics[0]!.rms / opening.metrics[0]!.rms - 1)).toBeLessThan(.01)
      await click(120, 'sustain-release')
      await capture('sustain-pedal-release-tail', 1)
      const silent = await capture('sustain-released', .1)
      expect(silent.after.status).toBe('play')
      expect(silent.after.position).toBeGreaterThan(silent.before.position)
      for (const channel of silent.output.channels) expect(channel.every((sample) => sample === 0)).toBe(true)
      await click(200, 'sustain-replay')
      await expect.poll(async () => (await nativePhasePosition(page)).snapshot.position).toBeGreaterThan(8820)
      const replay = await capture('sustain-replayed', .5); audible(replay)
      expect(Math.abs(replay.metrics[0]!.rms / opening.metrics[0]!.rms - 1)).toBeLessThan(.01)
      await expect(page.locator('.game-text-input')).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(page.getByText('sustain-stopped', { exact: true })).toHaveCount(1)
      const stopped = await capture('sustain-stopped-output', .1)
      expect(stopped.after.status).toBe('stop')
      for (const channel of stopped.output.channels) expect(channel.every((sample) => sample === 0)).toBe(true)
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try {
      await info.attach('midi-sustain-game', { contentType: 'application/json', body: JSON.stringify({
        source, observations, errors, logs: await page.locator('#logs').innerText(),
        files: Object.entries(files).map(([name, bytes]) => ({ name, bytes: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex') })),
        scope: 'Real Worklet output from game buttons; the independent continuously held-key score is compared sample-for-sample in Node. Public Web seek shortens this browser route; Windows device timbre is not asserted.',
      }, null, 2) })
    } catch (error) { failures.push(error) }
    try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机'); await expect(canvas).toHaveCount(0)
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'MIDI sustain game or cleanup failed', { cause: failures[0] })
  })
