import { expect, test } from '@playwright/test'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { loadVorbisChain, vorbisChainFiles } from '../helpers/vorbis-chain.ts'
import { vorbisAmplitude } from '../helpers/vorbis-speakers.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, beginPhaseCapture,
  endPhaseCapture, attachPhaseCapture, nativePhasePosition } from '../helpers/web-phase-vocoder.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: the game previews three differently encoded passages from one compressed XP3 song`,
    async ({ page }, info) => {
      test.setTimeout(120000)
      const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = []
      const { short, surround } = loadVorbisChain()
      const references = [...short.map(link => link.stereo), surround.stereo]
      page.on('pageerror', error => errors.push(error.message))
      await observeNativePhaseMixer(page)
      await page.goto(`/?backend=${backend}`)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      const canvas = page.locator('.game-window').filter({
        has: page.locator('.game-window-title', { hasText: /^Opening music$/ }),
      }).locator('canvas[data-window-id]')
      const click = async (index: number, marker: string) => {
        const point = await pointerPixel(canvas, 38 + index * 80, 30)
        await page.mouse.click(point.x, point.y)
        await expect(page.getByText(marker, { exact: true })).toBeVisible()
      }
      const capture = async (index: number, label: string) => {
        const before = (await nativePhasePosition(page)).snapshot
        expect([before.status, before.paused, before.sampleRate, before.channels, before.sampleCount])
          .toEqual(['play', false, 48000, 2, 192000])
        await beginPhaseCapture(page, .4, { positionVoiceOnComplete: before.id })
        const output = await endPhaseCapture(page), metrics = await attachPhaseCapture(info, label, output, { before })
        const after = output.completionPosition?.observation?.snapshot, spectra: unknown[] = []
        observations.push({ label, before, after, metrics, spectra })
        expect(output.completionPosition?.error).toBeUndefined()
        expect(after?.id).toBe(before.id); expect(after?.status).toBe('play')
        expect(after!.position).toBeGreaterThanOrEqual(4800 + index * 48000)
        expect(after!.position).toBeLessThanOrEqual(43200 + index * 48000)
        expect(output.channels).toHaveLength(2)
        for (const { message } of [...output.gapEvents!, ...output.events])
          if (message.type === 'event' && message.event.type === 'error') throw new Error(message.event.message)
        const offset = 12000 - (index === 2 ? surround.decodedStart : 2400)
        for (const [channel, actual] of output.channels.entries()) {
          const expected = references[index]![channel]!.subarray(offset, offset + 19200)
          expect(expected).toHaveLength(19200); expect(actual).toHaveLength(Math.ceil(output.sampleRate * .4))
          expect(metrics[channel]!.nonfinite).toBe(0)
          for (const hz of [375, 500, 750, 1125, 1250, 1500, 1875]) {
            const reference = vorbisAmplitude(expected, 48000, hz), measured = vorbisAmplitude(actual, output.sampleRate, hz)
            spectra.push({ channel, hz, reference, measured })
            expect(Math.abs(measured - reference), `${label} channel ${channel}, ${hz} Hz`).toBeLessThan(.003)
          }
        }
        return before.id
      }
      try {
        await page.locator('#files').setInputFiles(Object.entries(vorbisChainFiles(binary, true)).map(([name, value]) =>
          ({ name, mimeType: typeof value === 'string' ? 'text/plain' : 'application/octet-stream',
            buffer: typeof value === 'string' ? Buffer.from(value) : value })))
        await expect(page.getByText('chain-menu-ready', { exact: true })).toBeVisible()
        await expect(canvas).toBeVisible()
        if (await page.locator('#sound-toggle').textContent() === '开启声音') await page.locator('#sound-toggle').click()
        await expect(page.locator('#sound-status')).toHaveText('声音已开启。')
        await click(0, 'chain-part:1'); await openPhaseCapture(page)
        await capture(0, 'intro-mono')
        await click(2, 'chain-part:3'); await capture(2, 'hall-surround')
        await click(1, 'chain-part:2'); const id = await capture(1, 'duet-stereo')
        await click(3, 'chain-paused:1')
        const paused = (await nativePhasePosition(page, id)).snapshot
        expect(paused.paused).toBe(true)
        await expect.poll(() => page.locator('#sound-level').evaluate(node => (node as HTMLMeterElement).value)).toBe(0)
        await beginPhaseCapture(page, .2)
        const quiet = await endPhaseCapture(page)
        await attachPhaseCapture(info, 'duet-paused', quiet)
        expect(quiet.channels).toHaveLength(2)
        for (const channel of quiet.channels) {
          expect(channel).toHaveLength(Math.ceil(quiet.sampleRate * .2))
          expect(channel.every(value => value === 0)).toBe(true)
        }
        expect((await nativePhasePosition(page, id)).snapshot.position).toBe(paused.position)
        await click(3, 'chain-paused:0'); expect(await capture(1, 'duet-resumed')).toBe(id)
        await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
      } catch (error) { failures.push(error) }
      try {
        await info.attach('vorbis-chain', { contentType: 'application/json',
          body: JSON.stringify({ observations, errors, logs: await page.locator('#logs').innerText() }, null, 2) })
      } catch (error) { failures.push(error) }
      try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
      try {
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
        await expect(page.locator('#status')).toHaveText('待机'); await expect(canvas).toHaveCount(0)
        await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
        expect(errors).toEqual([])
      } catch (error) { failures.push(error) }
      if (failures.length) throw new AggregateError(failures, 'Chained Ogg game or cleanup failed', { cause: failures[0] })
    })
