import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { labelOrderConfig, labelOrderFiles, labelOrderGameSource, labelOrderStory } from '../helpers/wave-label-order.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, beginPhaseCapture, endPhaseCapture,
  attachPhaseCapture, nativePhasePosition, type CapturedPhaseAudio } from '../helpers/web-phase-vocoder.ts'

function amplitude(samples: ArrayLike<number>, rate: number, frequency: number) {
  let real = 0, imaginary = 0
  for (let at = 0; at < samples.length; at++) {
    const angle = 2 * Math.PI * frequency * at / rate
    real += samples[at]! * Math.cos(angle); imaginary += samples[at]! * Math.sin(angle)
  }
  return 2 * Math.hypot(real, imaginary) / samples.length
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: original KAG starts a replaced SLI chorus label before playing and retains it through pause and resume`, async ({ page }, info) => {
    test.setTimeout(120000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = [],
      { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 }),
      canvas = page.locator('#stage canvas[data-window-id]'),
      original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url)),
      files = labelOrderFiles(true)
    let voiceId: number | undefined, eventsThrough = 0
    page.on('pageerror', error => errors.push(error.message))
    await observeNativePhaseMixer(page); await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const state = async (phase: number, label: string, paused: boolean, status = 'play') => {
      let fields: string[] = []
      await expect.poll(async () => {
        fields = (await read('labelOrderGameState()')).split('|')
        return fields.slice(0, 6).join('|')
      }, { timeout: 15000 }).toBe(`${phase}|${label}|s|${status}|${paused ? 1 : 0}|1000`)
      expect(fields).toHaveLength(7)
      expect(fields[6]).toMatch(/^\d+$/)
      return Number(fields[6])
    }, events = (capture: CapturedPhaseAudio) => {
      const range = capture.eventRange
      expect(range).toBeDefined(); expect(range!.gapStart).toBe(eventsThrough)
      expect(range!.start - range!.gapStart).toBe(capture.gapEvents!.length)
      expect(range!.end - range!.start).toBe(capture.events.length)
      for (const { message } of [...capture.gapEvents!, ...capture.events])
        if (message.type === 'event' && message.event.type === 'error') throw new Error(message.event.message)
      eventsThrough = range!.end
    }, silence = async (name: string) => {
      await expect.poll(() => page.locator('#sound-level').evaluate(node => (node as HTMLMeterElement).value)).toBe(0)
      await beginPhaseCapture(page, .2)
      const capture = await endPhaseCapture(page)
      await attachPhaseCapture(info, name, capture); events(capture)
      expect(capture.channels).toHaveLength(2)
      for (const channel of capture.channels) {
        expect(channel).toHaveLength(Math.ceil(capture.sampleRate * .2))
        expect(channel).toEqual(Array(channel.length).fill(0))
      }
    }, chorus = async (name: string) => {
      const before = (await nativePhasePosition(page, voiceId)).snapshot
      expect(before.id).toBe(voiceId); expect(before.status).toBe('play'); expect(before.paused).toBe(false)
      expect(before.looping).toBe(true)
      expect([before.sampleRate, before.channels, before.sampleCount]).toEqual([48000, 2, 288000])
      expect([before.volume, before.volume2]).toEqual([100000, 100000])
      expect(before.position).toBeGreaterThanOrEqual(48000); expect(before.position).toBeLessThan(144000)
      await beginPhaseCapture(page, .5, { positionVoiceOnComplete: before.id })
      const capture = await endPhaseCapture(page), after = capture.completionPosition?.observation?.snapshot,
        metrics = await attachPhaseCapture(info, name, capture, { before, authorFrequencies: [440, 550],
          rejectedLeftFrequencies: [220, 880], authorAmplitudes: [.25, .125] }), spectra: unknown[] = []
      events(capture)
      expect(capture.completionPosition?.error).toBeUndefined(); expect(after).toBeDefined()
      expect(after!.id).toBe(voiceId); expect(after!.status).toBe('play'); expect(after!.paused).toBe(false)
      expect(after!.position).toBeGreaterThanOrEqual(48000); expect(after!.position).toBeLessThan(144000)
      expect(capture.channels).toHaveLength(2)
      for (const channel of [0, 1]) {
        const samples = capture.channels[channel]!
        expect(samples).toHaveLength(Math.ceil(capture.sampleRate * .5))
        expect(samples.every(Number.isFinite)).toBe(true)
        expect(metrics[channel]!.nonfinite).toBe(0); expect(metrics[channel]!.audibleSeconds).toBeGreaterThan(.4)
        for (const frequency of [220, 440, 550, 880]) {
          const actual = amplitude(samples, capture.sampleRate, frequency),
            expected = frequency === (channel ? 550 : 440) ? (channel ? .125 : .25) : 0
          spectra.push({ channel, frequency, actual, expected })
          expect(Math.abs(actual - expected), `${name}, channel ${channel}, ${frequency} Hz`).toBeLessThan(.005)
        }
      }
      observations.push({ name, before, after, metrics, spectra })
    }
    try {
      expect(createHash('sha256').update(original).digest('hex')).toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
      const wide = (source: string) => Buffer.from('\ufeff' + source, 'utf16le')
      await page.locator('#files').setInputFiles([
        { name: 'kag3_template.xp3', mimeType: 'application/octet-stream', buffer: original },
        { name: 'Override2.tjs', mimeType: 'text/plain', buffer: wide(labelOrderConfig) },
        { name: 'first.ks', mimeType: 'text/plain', buffer: wide(labelOrderStory) },
        { name: 'label-order.tjs', mimeType: 'text/plain', buffer: wide(labelOrderGameSource) },
        { name: 'AfterInit2.tjs', mimeType: 'text/plain', buffer: wide(binary
          ? 'Scripts.compileStorage("label-order.tjs","savedata/label-order.cjs",false,true,false);Scripts.execStorage("savedata/label-order.cjs");'
          : 'Scripts.execStorage("label-order.tjs");') },
        ...Object.entries(files).map(([name, bytes]) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) })),
      ])
      await expect(page.getByText('label-order-game-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      const exit = page.locator('.leave-fullscreen'); if (await exit.isVisible()) await exit.click()
      await expect(canvas).toHaveCount(1)
      if (await page.locator('#sound-toggle').textContent() === '开启声音') await page.locator('#sound-toggle').click()
      await expect(page.locator('#sound-status')).toHaveText('声音已开启。')
      expect(await read('kag.bgm.type')).toBe('Wave')
      await clickLink(0, '*play')
      // Stock BGM resolves labels[start] before Play. paused=true is an
      // ordinary playbgm option and makes its exact first cursor observable.
      expect(await state(1, '*play', true)).toBe(48000)
      await openPhaseCapture(page)
      const initial = (await nativePhasePosition(page)).snapshot
      voiceId = initial.id
      expect(initial.status).toBe('play'); expect(initial.paused).toBe(true); expect(initial.position).toBe(48000)
      expect(initial.looping).toBe(true)
      await silence('kag-chorus-paused-start')
      expect((await nativePhasePosition(page, voiceId)).snapshot.position).toBe(48000)
      await clickLink(0, '*resume'); await state(3, '*resume', false)
      await chorus('kag-chorus-first-resume')
      await clickLink(0, '*pause')
      const pausedPosition = await state(2, '*pause', true), paused = (await nativePhasePosition(page, voiceId)).snapshot
      expect(paused.paused).toBe(true); expect(paused.position).toBe(pausedPosition)
      await silence('kag-chorus-paused-again')
      expect((await nativePhasePosition(page, voiceId)).snapshot.position).toBe(pausedPosition)
      await clickLink(0, '*resume'); await state(3, '*resume', false)
      await chorus('kag-chorus-second-resume')
      await clickLink(1, '*stop'); expect(await state(4, '*stop', false, 'stop')).toBe(0)
      await silence('kag-chorus-stopped')
      expect((await nativePhasePosition(page, voiceId)).snapshot.status).toBe('stop')
      await info.attach('kag-chorus-stopped-game', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    for (const report of [
      () => info.attach('kag-chorus-author-source', { body: [labelOrderConfig, labelOrderGameSource, labelOrderStory].join('\n'),
        contentType: 'text/plain' }),
      () => info.attach('kag-chorus-sli', { body: Buffer.from(files['label-order.wav.sli']!), contentType: 'text/plain' }),
      async () => info.attach('kag-chorus-observations', { body: JSON.stringify({ backend, binary, errors, observations,
        voiceId, eventsThrough, logs: await page.locator('#logs').innerText(),
        scope: 'Unmodified original KAG template and real story hyperlinks; playbgm start=chorus resolves the later file-order duplicate before Play, with exact paused cursor 48000. Independent 440/880 Hz loops never converge. Real Worklet PCM, pause/resume/stop, and retained voice are checked. Only the author observer is compiled in the bytecode variant.' }, null, 2), contentType: 'application/json' }),
    ]) try { await report() } catch (error) { failures.push(error) }
    try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机'); await expect(canvas).toHaveCount(0)
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Original KAG named BGM start or cleanup failed', { cause: failures[0] })
  })
