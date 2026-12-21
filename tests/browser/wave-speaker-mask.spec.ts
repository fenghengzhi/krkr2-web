import { expect, test } from '@playwright/test'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { waveMaskCases, waveMaskFiles, waveMaskSource } from '../helpers/wave-speaker-mask.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, beginPhaseCapture,
  collectPhaseEvents, attachPhaseCapture, nativePhasePosition, type CapturedPhaseAudio } from '../helpers/web-phase-vocoder.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: surround music buttons keep center dialogue balanced, distinguish back speakers and omit the LFE plane`, async ({ page }, info) => {
    test.setTimeout(90000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = []
    const selections: { index: number; before: number; selected?: number; labelsAtClick?: number }[] = []
    let deliveredEvents = 0, deliveredLabels = 0
    const recordEvents = (output: CapturedPhaseAudio) => {
      const range = output.eventRange
      expect(range).toBeDefined(); expect(range!.gapStart).toBe(deliveredEvents)
      expect(range!.start - range!.gapStart).toBe(output.gapEvents!.length)
      expect(range!.end - range!.start).toBe(output.events.length)
      const labels: (string | undefined)[] = []
      for (const { message } of [...output.gapEvents!, ...output.events])
        if (message.type === 'event' && message.event.type === 'label') {
          labels.push(message.event.label)
        }
      // Check every name in order, without writing a Playwright step for
      // each of the 500 labels per second in the two-millisecond loop.
      expect(labels).toEqual(Array(labels.length).fill('phrase'))
      deliveredLabels += labels.length
      deliveredEvents = range!.end
    }
    page.on('pageerror', (error) => errors.push(error.message))
    await observeNativePhaseMixer(page); await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const journal = await collectPhaseEvents(page)
    const canvas = page.locator('.game-window').filter({ has: page.locator('.game-window-title', { hasText: /^Surround music$/ }) }).locator('canvas[data-window-id]'),
      click = async (x: number) => {
        const point = await pointerPixel(canvas, x, 30), box = await canvas.boundingBox()
        if (!box) throw new Error('Surround sound button is outside the game')
        await canvas.click({ position: { x: point.x - box.x, y: point.y - box.y }, timeout: 5000 })
      },
      silence = async (label: string) => {
        await expect.poll(() => page.locator('#sound-level').evaluate((node) => (node as HTMLMeterElement).value)).toBe(0)
        await beginPhaseCapture(page, .1); const output = await journal.end()
        await attachPhaseCapture(info, label, output)
        recordEvents(output)
        expect(output.channels).toHaveLength(2)
        for (const channel of output.channels) {
          expect(channel).toHaveLength(Math.ceil(output.sampleRate * .1))
          expect(channel).toEqual(Array(channel.length).fill(0))
        }
      }
    let capturing = false
    try {
      await page.locator('#files').setInputFiles([
        { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("mask-music.tjs","savedata/mask-music.cjs",false,true,false);Scripts.execStorage("savedata/mask-music.cjs");maskMenu();'
          : 'Scripts.execStorage("mask-music.tjs");maskMenu();') },
        { name: 'mask-music.tjs', mimeType: 'text/plain', buffer: Buffer.from(waveMaskSource) },
        ...Object.entries(waveMaskFiles()).map(([name, bytes]) => ({ name, mimeType: name.endsWith('.wav') ? 'audio/wav' : 'text/plain', buffer: Buffer.from(bytes) })),
      ])
      await expect(page.getByText('mask-menu-ready', { exact: true })).toBeVisible(); await expect(canvas).toBeVisible()
      await canvas.evaluate(node => {
        const presses: { type: string; x: number; y: number; trusted: boolean; at: number }[] = []
        Reflect.set(window, 'speakerPresses', presses)
        for (const type of ['pointerdown', 'pointerup'])
          node.addEventListener(type, event => {
            if (event instanceof PointerEvent && presses.length < 64)
              presses.push({ type, x: event.offsetX, y: event.offsetY, trusted: event.isTrusted, at: performance.now() })
          }, { capture: true, passive: true })
      })
      await enableGameSound(page)
      const select = async (index: number) => {
        const entry = waveMaskCases[index]!
        const step: (typeof selections)[number] = { index, before: await page.evaluate(() => performance.now()) }
        selections.push(step)
        await click(38)
        await expect(page.getByText(`mask-selected:${index}:${entry.name}`, { exact: true })).toBeVisible()
        step.selected = await page.evaluate(() => performance.now())
        const changing = page.getByText(new RegExp(`^mask-changing:${index}:\\d+$`))
        await expect(changing).toHaveCount(1)
        step.labelsAtClick = Number((await changing.innerText()).split(':')[2])
        if (index === 1) expect(step.labelsAtClick).toBeGreaterThan(0)
        await evaluate(page, 'maskMusic.channels+"|"+maskMusic.status', `${entry.row.length}|play`)
      }
      for (const [index, entry] of waveMaskCases.entries()) {
        // The center loop produces 500 labels/s. Leave it by clicking the
        // next button immediately after its final recording's mixer reply.
        if (index !== 1) await select(index)
        if (!capturing) { await openPhaseCapture(page); capturing = true }
        const capture = async (label: string, seconds = .25, afterReply?: () => Promise<void>) => {
          const before = (await nativePhasePosition(page)).snapshot
          expect(before.status).toBe('play'); expect(before.channels).toBe(entry.row.length)
          await beginPhaseCapture(page, seconds, { positionVoiceOnComplete: before.id })
          const barrier = afterReply && await journal.barrier()
          // Preserve the recording even if the input or its script fails.
          const inputErrors: unknown[] = []
          try { await afterReply?.() } catch (error) { inputErrors.push(error) }
          const output = await journal.end(), metrics = await attachPhaseCapture(info, label, output,
            { mask: entry.mask, namedInput: entry.name, stereoAmplitude: entry.stereo, barrier }), after = output.completionPosition?.observation?.snapshot
          recordEvents(output)
          if (barrier) {
            expect(output.eventRange!.end).toBe(barrier.end)
            expect(output.barrierAt).toBe(barrier.at)
          }
          if (inputErrors.length) throw inputErrors[0]
          expect(output.completionPosition?.error).toBeUndefined(); expect(after).toBeDefined()
          expect(after!.id).toBe(before.id); expect(after!.status).toBe('play')
          expect(output.channels).toHaveLength(2)
          for (const channel of [0, 1]) {
            const samples = output.channels[channel]!, amplitude = Math.fround(entry.stereo[channel]!)
            expect(samples).toHaveLength(Math.ceil(output.sampleRate * seconds))
            let peak = 0
            for (let frame = 0; frame < samples.length; frame++) {
              const value = samples[frame]!
              if (!Number.isFinite(value) || Math.abs(value) > amplitude || (amplitude === 0 && value !== 0))
                throw new Error(`${label}: speaker ${channel}, frame ${frame}: ${value}, amplitude ${amplitude}`)
              peak = Math.max(peak, Math.abs(value))
            }
            expect(peak).toBe(amplitude)
            if (amplitude) expect(Math.abs(metrics[channel]!.spectrum.peakHz - 1000)).toBeLessThanOrEqual(2)
          }
          if (entry.stereo[0] === entry.stereo[1]) expect(output.channels[0]).toEqual(output.channels[1])
          observations.push({ label, before, after, metrics, barrier, transfer: output.bulkTransfer })
          return output
        }
        if (index === 0) {
          await capture(entry.name, .25, async () => {
            await click(118); await expect(page.getByText('mask-paused:1', { exact: true })).toBeVisible()
          })
          await silence('paused-center')
          await click(118); await expect(page.getByText('mask-paused:0', { exact: true })).toBeVisible()
          await click(198); await expect(page.getByText('mask-seek:0', { exact: true })).toBeVisible()
          // Exercise the streamed gap even on a fast runner. Every event is
          // checked by recordEvents and retained with the next recording.
          const sent = journal.transfers.length
          await expect.poll(() => journal.transfers.length).toBeGreaterThan(sent)
          const phrase = await capture('center-through-distant-SLI-phrase', 1.25, async () => {
            await evaluate(page, 'maskLabels>0 && maskMusic.samplePosition>=8184 && maskMusic.samplePosition<8200', '1')
            await select(1)
          })
          const { start, end } = phrase.eventRange!
          expect(phrase.events.filter(({ message }) => message.type === 'event' && message.event.type === 'label')
            .length).toBeGreaterThanOrEqual(512)
          expect(journal.transfers.some(row => row.start >= start && row.end <= end)).toBe(true)
          expect(journal.transfers.some(row => row.end > start && row.start < end && row.messages < 256)).toBe(true)
          const transport = await journal.inspect()
          expect(transport.peak).toBeLessThanOrEqual(4096)
          // This loop may only yield singletons on small output quanta.
          // The coincident-label game checks exact packet sizes separately.
          expect(transport.largestPacket).toBeLessThanOrEqual(128)
          observations.push({ stage: 'center-labels', transport })
        } else if (entry.stereo[0] === 0 && entry.stereo[1] === 0) await silence(entry.name)
        else await capture(entry.name)
      }
      expect(selections.map(step => step.index)).toEqual(waveMaskCases.map((_, index) => index))
      await info.attach('surround-music-menu', { body: await canvas.screenshot(), contentType: 'image/png' })
      await evaluate(page, '(maskMusic.stop(),maskMusic.status)', 'stop'); await silence('stopped-music')
      expect(deliveredLabels).toBeGreaterThan(0)
      expect(journal.transfers.length).toBeGreaterThan(0)
      expect(journal.transfers.every(row => row.end <= deliveredEvents)).toBe(true)
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try { await info.attach('wave-mask-observations', { body: JSON.stringify({ observations, errors, selections, deliveredEvents, deliveredLabels,
      eventTransfers: journal.transfers, buffered: await journal.inspect(),
      presses: await page.evaluate(() => Reflect.get(window, 'speakerPresses')),
      logs: await page.locator('#logs').innerText() }, null, 2), contentType: 'application/json' }) }
    catch (error) { failures.push(error) }
    try { if (capturing) await closePhaseCapture(page) } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Declared Wave speakers or cleanup failed', { cause: failures[0] })
  })
