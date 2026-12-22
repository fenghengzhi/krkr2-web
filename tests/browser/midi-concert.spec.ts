import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { concertFiles } from '../helpers/midi-concert.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { attachPhaseCapture, beginPhaseCapture, closePhaseCapture, endPhaseCapture,
  nativePhasePosition, observeNativePhaseMixer, openPhaseCapture } from '../helpers/web-phase-vocoder.ts'
import { exportSystemSaves, prepareSystemPage, stopSystemPage } from '../helpers/web-system-core.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

// Half a second contains an exact number of cycles for every part.
// Combine both output gains to cancel the pan angle, keeping the
// direction check separate from the velocity measurement.
function amplitude(samples: readonly number[], rate: number, frequency: number) {
  let real = 0, imaginary = 0
  for (const [i, value] of samples.entries()) {
    const phase = 2 * Math.PI * frequency * i / rate
    real += value * Math.cos(phase)
    imaginary += value * Math.sin(phase)
  }
  return 2 * Math.hypot(real, imaginary) / samples.length
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: an XP3 concert keeps its melody at the voice limit and restores only the score`,
    async ({ page }, info) => {
      test.setTimeout(120000)
      await observeNativePhaseMixer(page)
      const { workers, errors } = await prepareSystemPage(page, backend)
      const game = { name: 'concert.xp3', mimeType: 'application/octet-stream',
        buffer: xp3Fixture(concertFiles(binary, true), { compressed: true }).bytes }
      const canvas = page.locator('#stage canvas[data-window-id]')
      const click = async (x: number, label: string) => {
        const point = await pointerPixel(canvas, x, 66)
        await page.mouse.click(point.x, point.y)
        await expect(page.getByText('concert-' + label, { exact: true })).toBeVisible()
      }
      const capture = async (stage: string, key: boolean) => {
        await expect.poll(async () => (await nativePhasePosition(page)).snapshot.position).toBeGreaterThan(4410)
        const before = await nativePhasePosition(page)
        expect(before.snapshot.status).toBe('play')
        await beginPhaseCapture(page, .5, { positionVoiceOnComplete: before.snapshot.id })
        const output = await endPhaseCapture(page)
        const metrics = await attachPhaseCapture(info, stage, output, { before, key })
        expect(output.completionPosition?.error).toBeUndefined()
        expect(output.completionPosition!.observation!.snapshot.position).toBeGreaterThan(before.snapshot.position)
        expect(output.channels).toHaveLength(2)
        expect(metrics.every(channel => !channel.nonfinite)).toBe(true)
        const parts = [[440, 32768], [880, 51492], [220, key ? 16384 : 0]].map(([hz, strike]) => {
          const [left, right] = output.channels.map(data => amplitude(data, output.sampleRate, hz))
          return { hz, left, right, actual: Math.hypot(left, right), expected: .15 * (strike / 65535) ** 2 }
        })
        await info.attach(stage + '-parts', { contentType: 'application/json', body: JSON.stringify(parts) })
        for (const part of parts) {
          expect(Math.abs(part.actual - part.expected)).toBeLessThan(.000002)
          if (part.hz === 880) expect(part.right).toBeGreaterThan(100 * part.left)
          else expect(part.right).toBeLessThan(.000002)
        }
      }
      let bookmark: Buffer | undefined
      for (const reopen of [false, true]) {
        if (reopen) await page.reload()
        let open = false
        try {
          await page.locator('#files').setInputFiles(game)
          await expect(page.getByText('concert-Play-play', { exact: true })).toBeVisible({ timeout: 25000 })
          await enableGameSound(page)
          await openPhaseCapture(page)
          open = true
          if (reopen) {
            await click(280, 'Resume-play')
            await capture('restored-duet', false)
            await evaluate(page, 'int(concert.samplePosition>concertFrame)', '1')
          } else {
            await capture('duet', false)
            await click(120, 'Key-play')
            const pressed = (await nativePhasePosition(page)).snapshot.position
            await expect.poll(async () => (await nativePhasePosition(page)).snapshot.position)
              .toBeGreaterThan(Math.max(44100, pressed + 4410))
            await capture('live-key', true)
            await click(200, 'Save-stop')
          }
          await evaluate(page, 'int(Scripts.evalStorage(concertSlot).sample===concertFrame && concertFrame>44100)', '1')
          await page.locator('#save-format').selectOption('backup')
          const { files } = await exportSystemSaves(page)
          const saved = Buffer.from(files.find(item => item.path === 'savedata/concert.kdt')!.base64, 'base64')
          if (bookmark) expect(saved).toEqual(bookmark)
          else {
            bookmark = saved
            await info.attach('concert.kdt', { contentType: 'application/octet-stream', body: saved })
          }
          await expect(page.locator('#logs .error')).toHaveCount(0)
        } finally {
          try { if (open) await closePhaseCapture(page) }
          finally {
            await stopSystemPage(page, errors)
            await expect.poll(() => workers.map(worker => worker.closed)).toEqual(reopen ? [true, true] : [true])
          }
        }
      }
    })
