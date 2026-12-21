import { expect, test } from '@playwright/test'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { flacGame, flacReference, type FlacVariant } from '../helpers/cdda-flac.ts'
import { concertGame, flacSpeakers, speakerFrames, speakerFrequencies, speakerGap, speakerRate } from '../helpers/flac-speakers.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, beginPhaseCapture, endPhaseCapture,
  attachPhaseCapture, nativePhasePosition, type CapturedPhaseAudio } from '../helpers/web-phase-vocoder.ts'

function amplitude(samples: ArrayLike<number>, rate: number, frequency: number) {
  let real = 0, imaginary = 0
  for (let at = 0; at < samples.length; at++) {
    const angle = 2 * Math.PI * frequency * at / rate, value = samples[at]!
    real += value * Math.cos(angle); imaginary += value * Math.sin(angle)
  }
  return 2 * Math.hypot(real, imaginary) / samples.length
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: game buttons play 16-bit and 24-bit FLAC disc tracks with real seek, pause and looping`, async ({ page }, info) => {
    test.setTimeout(150000)
    const errors: string[] = [], failures: unknown[] = [], observations: unknown[] = []
    let capturing = false, voiceId: number | undefined, eventsThrough = 0
    page.on('pageerror', (error) => errors.push(error.message))
    await observeNativePhaseMixer(page); await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const reference = flacReference(), canvas = page.locator('.game-window').filter({
      has: page.locator('.game-window-title', { hasText: /^FLAC CD music$/ }),
    }).locator('canvas[data-window-id]')
    const click = async (x: number, marker: string) => {
      const point = await pointerPixel(canvas, x, 30)
      await page.mouse.click(point.x, point.y)
      await expect(page.getByText(marker, { exact: true })).toBeVisible({ timeout: 15000 })
    }, recordEvents = (capture: CapturedPhaseAudio) => {
      const range = capture.eventRange
      expect(range).toBeDefined(); expect(range!.gapStart).toBe(eventsThrough)
      expect(range!.start - range!.gapStart).toBe(capture.gapEvents!.length)
      expect(range!.end - range!.start).toBe(capture.events.length)
      for (const { message } of [...capture.gapEvents!, ...capture.events])
        if (message.type === 'event' && message.event.type === 'error') throw new Error(message.event.message)
      eventsThrough = range!.end
    }, listen = async (variant: FlacVariant, track: number, phase: 'opening' | 'resume' | 'seek' | 'loop') => {
      const windowName = phase === 'seek' ? ['seek40', 'far88', 'seek3'][track - 1]!
        : track === 2 ? 'track2' : 'opening',
        window = variant.windows.find((row) => row.name === windowName)!, expected = reference.windows.get(window.file)!,
        offset = windowName === 'track2' ? 66150 : 22050,
        before = (await nativePhasePosition(page)).snapshot
      voiceId = before.id
      expect(before.status).toBe('play'); expect(before.paused).toBe(false)
      expect(before.sampleRate).toBe(44100); expect(before.channels).toBe(2); expect(before.bits).toBe(32)
      expect(before.sampleCount).toBe([2116800, 2116937, 264673][track - 1])
      expect(before.looping).toBe(true)
      await beginPhaseCapture(page, .5, { positionVoiceOnComplete: before.id })
      const capture = await endPhaseCapture(page), after = capture.completionPosition?.observation?.snapshot,
        metrics = await attachPhaseCapture(info, `flac-track-${track}-${phase}`, capture,
          { variant: variant.name, track, phase, before, referenceFile: window.file,
            referenceFrames: [window.start + offset, window.start + offset + 22050] })
      recordEvents(capture)
      expect(capture.completionPosition?.error).toBeUndefined(); expect(after).toBeDefined()
      expect(after!.id).toBe(before.id); expect(after!.status).toBe('play'); expect(after!.paused).toBe(false)
      expect(after!.position).toBeGreaterThanOrEqual(0); expect(after!.position).toBeLessThan(after!.sampleCount)
      expect(capture.channels).toHaveLength(2); expect(expected).toHaveLength(2)
      const spectra: unknown[] = []
      observations.push({ variant: variant.name, track, phase, before, after, metrics, spectra })
      for (const channel of [0, 1]) {
        const actual = capture.channels[channel]!, wanted = expected[channel]!.subarray(offset, offset + 22050)
        expect(actual).toHaveLength(Math.ceil(capture.sampleRate * .5)); expect(wanted).toHaveLength(22050)
        expect(actual.every(Number.isFinite)).toBe(true); expect([...wanted].every(Number.isFinite)).toBe(true)
        expect(metrics[channel]!.nonfinite).toBe(0); expect(metrics[channel]!.audibleSeconds).toBeGreaterThan(.4)
        for (const frequency of [330, 440, 550, 660, 770, 880]) {
          const observed = amplitude(actual, capture.sampleRate, frequency), target = amplitude(wanted, 44100, frequency)
          spectra.push({ channel, frequency, observed, expected: target })
          expect(Math.abs(observed - target), `${variant.name}/${track}/${phase}, channel ${channel}, ${frequency} Hz`).toBeLessThan(.005)
        }
      }
      return after!
    }, silence = async (label: string) => {
      await expect.poll(() => page.locator('#sound-level').evaluate((node) => (node as HTMLMeterElement).value)).toBe(0)
      await beginPhaseCapture(page, .2)
      const capture = await endPhaseCapture(page)
      await attachPhaseCapture(info, label, capture); recordEvents(capture)
      expect(capture.channels).toHaveLength(2)
      for (const channel of capture.channels) {
        expect(channel).toHaveLength(Math.ceil(capture.sampleRate * .2))
        expect(channel).toEqual(Array(channel.length).fill(0))
      }
    }
    try {
      await page.locator('#project-mode').selectOption('auto')
      await page.locator('#files').setInputFiles({ name: 'data.xp3', mimeType: 'application/octet-stream',
        buffer: xp3Fixture(flacGame(binary, reference.files)).bytes })
      await expect(page.getByText('flac-ready', { exact: true })).toBeVisible()
      await enableGameSound(page)
      for (const track of [1, 2, 3]) {
        const variant = reference.manifest.variants.find((row) => row.name === (track <= 2 ? 'first' : 'second'))!
        await click(40, `flac-choice:${track}:${track}:play:${[48000, 48003, 6001][track - 1]}`)
        if (!capturing) { await openPhaseCapture(page); capturing = true }
        await listen(variant, track, 'opening')
        if (track === 1) {
          await click(200, 'flac-pause:1:1')
          const paused = (await nativePhasePosition(page, voiceId)).snapshot
          expect(paused.paused).toBe(true)
          await silence('flac-actual-pause')
          expect((await nativePhasePosition(page, voiceId)).snapshot.position).toBe(paused.position)
          await click(200, 'flac-pause:2:0')
          await listen(variant, track, 'resume')
        }
        await click(120, `flac-seek:${track}`)
        const sought = await listen(variant, track, 'seek')
        expect(sought.position).toBeGreaterThanOrEqual((track === 3 ? 3 : 40) * 44100)
        expect(sought.position).toBeLessThan((track === 3 ? 6 : 45) * 44100)
        await click(280, `flac-loop:${track}`)
        await expect.poll(async () => (await nativePhasePosition(page, voiceId)).snapshot.position, { timeout: 5000 }).toBeLessThan(44100)
        const looped = await listen(variant, track, 'loop')
        expect(looped.position).toBeLessThan(3 * 44100)
      }
      await click(360, 'flac-stop:0')
      await evaluate(page, 'flacMusic.status+"|"+flacMusic.samplePosition', 'stop|0')
      await silence('flac-actual-stop')
      expect((await nativePhasePosition(page, voiceId)).snapshot.status).toBe('stop')
      await info.attach('flac-cue-game-menu', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try { await info.attach('flac-cue-game-observations', { body: JSON.stringify({ backend, binary,
      reference: reference.manifest, observations, errors, eventsThrough, logs: await page.locator('#logs').innerText(),
      scope: 'Real CDDASoundBuffer buttons and AudioWorklet output on two lossless FLAC CUE files/three tracks, including the second INDEX01 of one long file. Stereo frequency amplitudes compare with independently decoded FFmpeg windows; 0.005 permits output resampling and asynchronous capture phase. Pause/stop require every captured sample zero. No bit-exact cross-decoder claim.' }, null, 2), contentType: 'application/json' }) }
    catch (error) { failures.push(error) }
    try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机'); await expect(canvas).toHaveCount(0)
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'FLAC disc game or cleanup failed', { cause: failures[0] })
  })

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: concert speakers change at the disc bookmark after a cold restart`, async ({ page }, info) => {
    test.setTimeout(120000)
    const reference = flacSpeakers(), game = xp3Fixture(concertGame(binary, reference.files)).bytes
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await observeNativePhaseMixer(page)
    const canvas = page.locator('.game-window').filter({ has: page.locator('.game-window-title', {
      hasText: /^Concert$/,
    }) }).locator('canvas[data-window-id]')
    const click = async (x: number, message: string) => {
      const at = await pointerPixel(canvas, x, 32)
      await page.mouse.click(at.x, at.y)
      await expect(page.getByText(message, { exact: true })).toBeVisible({ timeout: 15000 })
    }
    const hear = async (role: 'dialogue' | 'balcony' | 'front') => {
      const before = (await nativePhasePosition(page)).snapshot
      expect(before).toMatchObject({ status: 'play', paused: false, sampleRate: speakerRate,
        sampleCount: role === 'front' ? speakerFrames : speakerFrames + speakerGap,
        channels: role === 'front' ? 4 : 2 })
      await beginPhaseCapture(page, .25, { positionVoiceOnComplete: before.id })
      const output = await endPhaseCapture(page)
      const expected = role === 'dialogue' ? [[.0625, 0, .25 * .70710678, 0], [0, .0625, .25 * .70710678, 0]]
        : role === 'balcony' ? [[.0625, 0, .125, 0], [0, .0625, 0, .0625]]
        : [[.0625, 0, 0, 0], [0, .0625, 0, 0]]
      const observed = output.channels.map(channel =>
        speakerFrequencies.map(hz => amplitude(channel, output.sampleRate, hz)))
      await attachPhaseCapture(info, 'concert-' + role, output,
        { before, frequencies: speakerFrequencies, expected, observed, files: reference.info.layouts })
      const after = output.completionPosition?.observation?.snapshot
      expect(after).toMatchObject({ id: before.id, status: 'play', paused: false })
      if (role === 'balcony') {
        expect(before.position).toBeGreaterThanOrEqual(speakerFrames + 12345)
        expect(after!.position).toBeGreaterThan(before.position)
      }
      if (role === 'dialogue') expect(after!.position).toBeLessThan(speakerFrames)
      for (const { message } of [...output.gapEvents!, ...output.events])
        if (message.type === 'event' && message.event.type === 'error') throw new Error(message.event.message)
      expect(output.channels).toHaveLength(2)
      for (const [side, channel] of output.channels.entries()) {
        expect(channel).toHaveLength(Math.ceil(output.sampleRate * .25))
        expect(channel.every(Number.isFinite)).toBe(true)
        for (const [index, hz] of speakerFrequencies.entries())
          expect(Math.abs(observed[side]![index]! - expected[side]![index]!),
            `${role} speaker ${side} at ${hz} Hz`).toBeLessThan(.005)
      }
    }
    for (const restore of [false, true]) {
      await page.goto('/?backend=' + backend)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      let capturing = false
      try {
        await page.locator('#project-mode').selectOption('auto')
        await page.locator('#files').setInputFiles({ name: 'data.xp3', mimeType: 'application/octet-stream', buffer: game })
        await expect(page.getByText('concert-ready', { exact: true })).toBeVisible()
        await enableGameSound(page)
        if (!restore) await click(40, 'concert:1:0:play')
        else await expect(page.getByText('concert:1:541545:play', { exact: true })).toBeVisible()
        await openPhaseCapture(page)
        capturing = true
        if (!restore) {
          await hear('dialogue')
          await click(120, 'concert-saved:541545')
          await expect(page.locator('#save-status')).toContainText(`${binary ? 2 : 1} 个存档文件，已保存`)
          const paused = (await nativePhasePosition(page)).snapshot
          expect(paused).toMatchObject({ paused: true, position: 541545 })
        } else {
          await hear('balcony')
          await click(200, 'concert:3:0:play')
          await hear('front')
        }
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally {
        try { if (capturing) await closePhaseCapture(page) }
        finally {
          if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
          await expect(page.locator('#status')).toHaveText('待机')
          await expect(canvas).toHaveCount(0)
        }
      }
      expect(errors).toEqual([])
    }
  })
