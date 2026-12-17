import { expect, test } from '@playwright/test'
import { adpcmCodecs, adpcmGame, adpcmReference, discOutputWindow } from '../helpers/cdda-ima.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { observeNativePhaseMixer, nativePhasePosition, openPhaseCapture, closePhaseCapture,
  beginPhaseCapture, endPhaseCapture, attachPhaseCapture } from '../helpers/web-phase-vocoder.ts'

function amplitude(samples: ArrayLike<number>, rate: number, frequency: number) {
  let real = 0, imaginary = 0
  for (let at = 0; at < samples.length; at++) {
    const angle = at * 2 * Math.PI * frequency / rate
    real += samples[at]! * Math.cos(angle); imaginary += samples[at]! * Math.sin(angle)
  }
  return 2 * Math.hypot(real, imaginary) / samples.length
}
for (const codec of adpcmCodecs) for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: ${codec} WAVE CD buttons select stereo and mono phrases, seek, pause and stop actual audio`, async ({ page }, info) => {
    test.setTimeout(90000)
    const errors: string[] = [], failures: unknown[] = [], observations: unknown[] = []
    let serial = 0, capturing = false, voiceId: number | undefined
    page.on('pageerror', error => errors.push(error.message))
    await observeNativePhaseMixer(page); await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const reference = adpcmReference(codec), canvas = page.locator('#stage canvas[data-window-id]'),
      prefix = codec === 'IMA' ? 'ima' : 'ms-adpcm',
      click = async (action: number, status = 'play', paused = 0) => {
        const point = await pointerPixel(canvas, (action - 1) % 3 * 106 + 50, action <= 3 ? 28 : 88)
        await page.mouse.click(point.x, point.y)
        await expect(page.getByText(`ima-action:${++serial}:${action}:${status}:${paused}`, { exact: true })).toBeVisible()
      }, silence = async (phase: string) => {
        await expect.poll(() => page.locator('#sound-level').evaluate(node => (node as HTMLMeterElement).value)).toBe(0)
        await beginPhaseCapture(page, .1)
        const capture = await endPhaseCapture(page)
        await attachPhaseCapture(info, phase, capture)
        for (const channel of capture.channels) expect(channel).toEqual(Array(Math.ceil(capture.sampleRate * .1)).fill(0))
      }, listen = async (track: number, phase: string) => {
        const item = reference.record.variants.find(v => v.name === (track === 3 ? 'mono.wav' : 'stereo-tail.wav'))!,
          raw = reference.decoded.get(item.name)!, inspection = await nativePhasePosition(page), before = inspection.snapshot,
          start = track === 2 ? 88200 : 0, frames = track === 2 ? item.frames - start : 88200
        voiceId = before.id
        expect(before.status).toBe('play'); expect(before.paused).toBe(false); expect(before.looping).toBe(true)
        expect(before.sampleRate).toBe(44100); expect(before.sampleCount).toBe(frames)
        expect(before.channels).toBe(item.channels); expect(before.bits).toBe(16)
        await beginPhaseCapture(page, .25, { positionVoiceOnComplete: before.id })
        const capture = await endPhaseCapture(page), after = capture.completionPosition?.observation?.snapshot,
          metrics = await attachPhaseCapture(info, `${prefix}-${track}-${phase}`, capture), spectra: unknown[] = []
        expect(capture.completionPosition?.error).toBeUndefined(); expect(after).toBeDefined()
        expect(after!.status).toBe('play'); expect(after!.position).toBeGreaterThanOrEqual(0); expect(after!.position).toBeLessThan(frames)
        expect(after!.epoch).toBe(before.epoch); expect(after!.id).toBe(before.id)
        expect(capture.channels).toHaveLength(2)
        const cursor = (serial: number) => {
          for (const { message } of [...capture.gapEvents!, ...capture.events])
            if (message.type === 'reply' && message.serial === serial && message.renderCursor)
              return message.renderCursor
          throw new Error('Missing real mixer render cursor for inspect ' + serial)
        }, initial = cursor(inspection.serial), final = cursor(capture.completionPosition!.requestSerial),
          length = Math.ceil(capture.sampleRate * .25), firstFrame = capture.endFrame - length,
          positionAt = (frame: number) =>
            (initial.sourcePosition + (frame - initial.outputFrame) * 44100 / capture.sampleRate) % frames,
          from = positionAt(firstFrame), wrapped = from + (length - 1) * 44100 / capture.sampleRate >= frames,
          clockError = Math.abs(positionAt(final.outputFrame) - final.sourcePosition)
        observations.push({ track, phase, before, after, metrics, spectra,
          initial, final, firstFrame, from, wrapped, clockError })
        expect(initial.outputFrame).toBeLessThanOrEqual(firstFrame)
        expect(final.outputFrame).toBeGreaterThanOrEqual(capture.endFrame)
        expect(Math.floor(initial.sourcePosition)).toBe(before.position)
        expect(Math.floor(final.sourcePosition)).toBe(after!.position)
        expect(Math.min(clockError, Math.abs(frames - clockError))).toBeLessThan(.00001)
        for (let channel = 0; channel < 2; channel++) {
          const actual = capture.channels[channel]!,
            expected = discOutputWindow(raw, item.channels, channel, start, frames, from, capture.sampleRate, length),
            midTrack = discOutputWindow(raw, item.channels, channel, start, frames, 11025, 44100, 11025)
          expect(actual).toHaveLength(length)
          expect(metrics[channel]!.nonfinite).toBe(0); expect(metrics[channel]!.audibleSeconds).toBeGreaterThan(.23)
          let maxError = 0, index = -1
          for (let i = 0; i < length; i++) {
            const error = Math.abs(actual[i]! - expected[i]!)
            if (error > maxError) { maxError = error; index = i }
          }
          spectra.push({ channel, maxError, index, actual: actual[index], reference: expected[index] })
          for (const hz of [440, 550, 880]) {
            // A 44137-frame loop cuts the 880 Hz tone between cycles.
            // Retain the old middle-of-track comparison separately.
            const value = amplitude(actual, capture.sampleRate, hz), wanted = amplitude(expected, capture.sampleRate, hz),
              middle = amplitude(midTrack, 44100, hz)
            spectra.push({ channel, hz, value, wanted, middle })
            expect(Math.abs(value - wanted), `${track}/${phase}/${channel}/${hz}`).toBeLessThan(.006)
            if (!wrapped) expect(Math.abs(value - middle)).toBeLessThan(.006)
          }
          expect(maxError, `${track}/${phase}/${channel}/sample-${index}`).toBeLessThan(.000001)
        }
        if (track === 3) expect(capture.channels[0]).toEqual(capture.channels[1])
      }
    try {
      await page.locator('#project-mode').selectOption('auto')
      await page.locator('#files').setInputFiles({ name: 'data.xp3', mimeType: 'application/octet-stream',
        buffer: xp3Fixture(adpcmGame(codec, binary, reference.files)).bytes })
      await expect(page.getByText('ima-ready', { exact: true })).toBeVisible()
      if (await page.locator('#sound-toggle').textContent() === '开启声音') await page.locator('#sound-toggle').click()
      await expect(page.locator('#sound-status')).toHaveText('声音已开启。')
      for (const track of [2, 1, 3]) {
        await click(track)
        if (!capturing) { await openPhaseCapture(page); capturing = true }
        await listen(track, 'opening')
        await click(5); await listen(track, track === 2 ? 'seek-and-short-tail-loop' : 'seek')
        if (track === 1) {
          await click(4, 'play', 1)
          const paused = (await nativePhasePosition(page, voiceId)).snapshot
          await silence(prefix + '-paused')
          expect((await nativePhasePosition(page, voiceId)).snapshot.position).toBe(paused.position)
          await click(4); await listen(track, 'resume')
        }
      }
      await click(6, 'stop'); await silence(prefix + '-stopped')
      expect((await nativePhasePosition(page, voiceId)).snapshot.status).toBe('stop')
      await info.attach(prefix + '-cue-menu', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try { await info.attach(prefix + '-cue-observations', { body: JSON.stringify({ record: reference.record, observations, errors,
      logs: await page.locator('#logs').innerText() }, null, 2), contentType: 'application/json' }) } catch (error) { failures.push(error) }
    try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter(w => w.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, codec + ' CD game or cleanup failed', { cause: failures[0] })
  })
