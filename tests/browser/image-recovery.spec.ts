import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { recoveryGame } from '../helpers/image-recovery.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { exportSystemSaves, prepareSystemPage, stopSystemPage } from '../helpers/web-system-core.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(backend + '/' + (binary ? 'bytecode' : 'source') + ': the mirrored hit map still selects the marked KAG chapter after a failed mask load',
    async ({ page }, info) => {
      test.setTimeout(90000)
      const { errors, workers } = await prepareSystemPage(page, backend)
      const game = { name: 'island-map.xp3', mimeType: 'application/octet-stream',
        buffer: xp3Fixture(recoveryGame(binary), { compressed: true }).bytes }
      const canvas = page.locator('#stage canvas[data-window-id]')
      const observe = async (state: string) => {
        await expect(page.getByText('island-' + state, { exact: true })).toBeVisible({ timeout: 25000 })
        await evaluate(page, 'mapState', state)
      }
      const click = async (x: number) => {
        const point = await pointerPixel(canvas, x, 60)
        await page.mouse.click(point.x, point.y)
      }
      const strip = async () => {
        const { width, height, rgba } = await canvasPixels(canvas)
        const pixel = (x: number, y: number) => {
          const start = 4 * (y * width + x)
          return rgba.slice(start, start + 4)
        }
        return [width, height, pixel(68, 44), pixel(68, 45), pixel(142, 60), pixel(165, 60), pixel(142, 81)]
      }
      const port = [42, 134, 108, 255], sea = [20, 45, 66, 255]
      let saved: Buffer | undefined, preview: Buffer | undefined
      for (const [i, reopen] of [false, true].entries()) {
        if (reopen) await page.reload()
        try {
          await page.locator('#files').setInputFiles(game)
          if (!reopen) {
            await observe('mask|96|128|7')
            // A 128-pixel fill on scanline 0 must not reach scanline 1.
            await expect.poll(strip).toEqual([216, 104, [246, 232, 204, 255], [49, 84, 114, 255], [239, 180, 72, 255], sea, sea])
            await info.attach('island-map', { body: await canvas.screenshot(), contentType: 'image/png' })
            await click(68)
            await observe('miss')
            await evaluate(page, 'mapClicks.join(",")', 'water')
            await click(142)
            await observe('saved|EAST|96|0')
            await evaluate(page, 'mapClicks.join(",")', 'water,7')
            await evaluate(page, 'mapSaveFault', 'preview-bad-mode')
            await evaluate(page, 'mapResizeState', '112/40/120/32')
          } else {
            await observe('loaded|EAST|96|0')
            await evaluate(page, 'mapClicks.count', '0')
          }
          await expect.poll(strip).toEqual([216, 104, port, port, port, sea, sea])
          await evaluate(page, 'mapPreviewState', '96/32/1/1/1')
          // The top right shows the saved strip's right half, including the
          // original gold marker even though the live strip has changed.
          await expect.poll(async () => {
            const { width, rgba } = await canvasPixels(canvas)
            const sample = (x: number) => {
              const start = (6 * width + x) * 4
              return rgba.slice(start, start + 4)
            }
            return [sample(164), sample(192)]
          }).toEqual([[49, 84, 114, 255], [239, 180, 72, 255]])
          await page.locator('#save-format').selectOption('backup')
          const { files } = await exportSystemSaves(page)
          if (binary) expect(files.some(file => file.path === 'savedata/map.cjs')).toBe(true)
          const bmp = Buffer.from(files.find(file => file.path === 'savedata/island-preview.bmp')!.base64, 'base64')
          expect(bmp.toString('ascii', 0, 2)).toBe('BM')
          expect([bmp.readInt32LE(18), bmp.readInt32LE(22), bmp.readUInt16LE(28)]).toEqual([96, 32, 32])
          if (reopen) expect(bmp).toEqual(preview)
          else preview = bmp
          await info.attach('island-chapter-' + i, { body: await canvas.screenshot(), contentType: 'image/png' })
          const bytes = Buffer.from(files.find(file => file.path === 'savedata/island.kdt')!.base64, 'base64')
          if (reopen) expect(bytes).toEqual(saved)
          else {
            for (const key of ['island.ks', '*east']) expect(bytes.toString('utf16le')).toContain(key)
            saved = bytes
            await info.attach('island-bookmark', { body: bytes, contentType: 'application/octet-stream' })
          }
        } finally {
          await info.attach('island-log-' + i, { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
          await stopSystemPage(page, errors)
          await expect.poll(() => workers.map(worker => worker.closed)).toEqual(Array(i + 1).fill(true))
        }
      }
    })
