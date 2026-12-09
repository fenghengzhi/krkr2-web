import { test, expect } from '@playwright/test'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { imageAdaptiveFrame, imageAdaptiveSource } from '../helpers/image-adaptive-key.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: real portrait buttons show adaptive colour transparency, mask replacement and a reloaded image slot`, async ({ page }, info) => {
    const failures: unknown[] = [], game = await launchWindowAttention(page, backend, binary, imageAdaptiveSource + '\nadaptiveGameOpen();'),
      canvas = game.surface('Adaptive portrait').locator('canvas[data-window-id]')
    try {
      for (let phase = 0; phase < 3; phase++) {
        if (phase) {
          const point = await pointerPixel(canvas, 110, 85)
          await page.mouse.click(point.x, point.y)
        }
        await expect(page.getByText(`adaptive-game:${phase}:${phase ? 255 : 0}:0`, { exact: true })).toBeVisible()
        const expected = [...imageAdaptiveFrame(phase)]
        let actual: Awaited<ReturnType<typeof canvasPixels>> | undefined
        await expect.poll(async () => {
          actual = await canvasPixels(canvas)
          return [actual.width, actual.height, ...actual.rgba]
        }).toEqual([220, 100, ...expected])
        await info.attach(`adaptive-portrait-${phase}-rgba`, { body: Buffer.from(actual!.rgba), contentType: 'application/octet-stream' })
        await info.attach(`adaptive-portrait-${phase}`, { body: await canvas.screenshot(), contentType: 'image/png' })
      }
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try { await game.stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Adaptive portrait or cleanup failed', { cause: failures[0] })
  })
