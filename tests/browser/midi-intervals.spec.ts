import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { midiIntervalFiles } from '../helpers/midi-intervals.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { attachPhaseCapture, beginPhaseCapture, closePhaseCapture, endPhaseCapture,
  nativePhasePosition, observeNativePhaseMixer, openPhaseCapture } from '../helpers/web-phase-vocoder.ts'
import { exportSystemSaves, prepareSystemPage, stopSystemPage } from '../helpers/web-system-core.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(backend + '/' + (binary ? 'bytecode' : 'source') +
    ': the rehearsal score retains half-cycle MIDI spacing through a real XP3 save and restart', async ({ page }, info) => {
    test.setTimeout(120000)
    await observeNativePhaseMixer(page)
    const { workers, errors } = await prepareSystemPage(page, backend)
    const game = { name: 'ensemble.xp3', mimeType: 'application/octet-stream',
      buffer: xp3Fixture(midiIntervalFiles(binary, true), { compressed: true }).bytes }
    const canvas = page.locator('#stage canvas[data-window-id]')
    const click = async (x: number, marker: string) => {
      const point = await pointerPixel(canvas, x, 62)
      await page.mouse.click(point.x, point.y)
      await expect(page.getByText('band-' + marker, { exact: true })).toBeVisible()
    }
    // A nonzero left channel distinguishes phase cancellation from a
    // suspended context, silent asset or missing output. The unison control
    // uses the same real instrument parts, pan and note velocities.
    const record = async (name: string, offset: boolean) => {
      await expect.poll(async () => (await nativePhasePosition(page)).snapshot.position).toBeGreaterThan(4410)
      const before = await nativePhasePosition(page)
      expect(before.snapshot.status).toBe('play')
      await beginPhaseCapture(page, .5, { positionVoiceOnComplete: before.snapshot.id })
      const output = await endPhaseCapture(page)
      const metrics = await attachPhaseCapture(info, name, output, { before, offset })
      const after = output.completionPosition?.observation?.snapshot
      expect(output.completionPosition?.error).toBeUndefined()
      expect(after?.status).toBe('play')
      expect(after!.position).toBeGreaterThan(before.snapshot.position)
      expect(output.channels).toHaveLength(2)
      for (const samples of output.channels) expect(samples).toHaveLength(Math.ceil(output.sampleRate * .5))
      expect(metrics.every(channel => !channel.nonfinite)).toBe(true)
      expect(metrics[0]!.rms).toBeGreaterThan(.01)
      expect(Math.abs(metrics[0]!.spectrum.peakHz - 261.626)).toBeLessThan(1)
      if (offset) expect(metrics[1]!.peak).toBeLessThan(1e-6)
      else {
        expect(metrics[1]!.rms).toBeGreaterThan(.02)
        expect(Math.abs(metrics[1]!.spectrum.peakHz - 440)).toBeLessThanOrEqual(1)
      }
      return after!.position
    }
    let original: Buffer | undefined, reached = 0
    for (const reopen of [false, true]) {
      if (reopen) await page.reload()
      let capturing = false
      try {
        await page.locator('#files').setInputFiles(game)
        await expect(page.getByText('band-Together-play', { exact: true })).toBeVisible({ timeout: 25000 })
        await enableGameSound(page)
        await openPhaseCapture(page)
        capturing = true
        await record(reopen ? 'reopened-unison' : 'initial-unison', false)
        if (reopen) {
          await click(280, 'Load-play')
          await record('restored-offset', true)
        } else {
          await click(120, 'Offset-play')
          reached = await record('live-offset', true)
          await click(200, 'Save-stop')
        }
        const check = 'd.score=="offset.mid" && d.frame===bandSaved && bandSaved>=' + Math.floor(reached) + ' && bandFile==d.score'
        await evaluate(page, '(function(){var d=Scripts.evalStorage(bandSlot);return int(' + check + ');})()', '1')
        if (reopen) await evaluate(page, 'int(bandMusic.samplePosition>bandSaved)', '1')
        await page.locator('#save-format').selectOption('backup')
        const { files } = await exportSystemSaves(page)
        const bytes = Buffer.from(files.find(entry => entry.path === 'savedata/ensemble.kdt')!.base64, 'base64')
        if (original) expect(bytes).toEqual(original)
        else {
          expect(bytes.toString('utf16le')).toContain('offset.mid')
          original = bytes
          await info.attach('ensemble.kdt', { body: bytes, contentType: 'application/octet-stream' })
        }
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally {
        try {
          if (capturing) await closePhaseCapture(page)
          await info.attach(reopen ? 'loaded-log' : 'saved-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
        } finally {
          await stopSystemPage(page, errors)
          await expect.poll(() => workers.map(worker => worker.closed)).toEqual(reopen ? [true, true] : [true])
        }
      }
    }
  })
