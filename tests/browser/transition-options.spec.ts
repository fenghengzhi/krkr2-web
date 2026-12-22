import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { sessionTransitionChecks, sessionTransitionFiles } from '../helpers/session-transition-options.ts'
import { postcardFiles, postcardSource } from '../helpers/transition-postcards.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  test(`${backend}/${binary ? 'bytecode' : 'source'}: Layer transition options, callbacks and recovery through the Worker`, async ({ page }, info) => {
    test.setTimeout(90000)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const errors: string[] = [], failures: unknown[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    try {
      await page.locator('#files').setInputFiles(Object.entries(sessionTransitionFiles(binary)).map(([name, data]) => ({
        name, mimeType: typeof data === 'string' ? 'text/plain' : 'application/octet-stream',
        buffer: typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data),
      })))
      await expect(page.getByText('transition-options-ready', { exact: true })).toBeVisible()
      for (let start = 0; start < sessionTransitionChecks.length; start += 4) {
        const group = sessionTransitionChecks.slice(start, start + 4)
        await evaluate(page, `[${group.map((check) => check.call).join(',')}].join(" / ")`,
          group.map((check) => check.expected).join(' / '))
      }
      await evaluate(page, '(transitionOptionClose(),int(!isvalid transitionWindow))', '1')
      await expect(page.locator('#logs .error')).toHaveCount(0)
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try { await info.attach('transition-options-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }) }
    catch (error) { failures.push(error) }
    try {
      await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Worker transition options and cleanup failed', { cause: failures[0] })
  })

  test(`${backend}/${binary ? 'bytecode' : 'source'}: turn a postcard with both stamps and resume at the harbor`, async ({ page }, info) => {
    test.setTimeout(90000)
    const game = await launchWindowAttention(page, backend, binary, postcardSource,
      Object.entries(postcardFiles).map(([name, body]) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(body) })))
    const canvas = game.surface('Postcards').locator('canvas[data-window-id]')
    const click = async (x: number, y: number) => {
      const point = await pointerPixel(canvas, x, y)
      await page.mouse.click(point.x, point.y)
    }
    // Each stamp is a separate Layer. At half time the incoming stamp
    // starts at column 40 and the outgoing one at 100.
    const picture = async (blueColumns: 0 | 80 | 160 | 'lighthouse') => {
      await expect.poll(async () => {
        const { width, height, rgba } = await canvasPixels(canvas)
        if (width !== 160 || height !== 80) return { width, height }
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          let rgb = 0x217650
          if (blueColumns !== 'lighthouse') {
            const night = x < blueColumns, localX = night ? x + 160 - blueColumns : x - blueColumns
            const stamp = y >= 20 && y < 40 && (night ? localX >= 120 && localX < 140 : localX >= 20 && localX < 40)
            rgb = night ? (stamp ? 0xd0f0ff : 0x2070b0) : (stamp ? 0xffd060 : 0xa04020)
          }
          const i = (y * width + x) * 4
          if (rgba[i] !== (rgb >>> 16) || rgba[i + 1] !== ((rgb >>> 8) & 255) ||
            rgba[i + 2] !== (rgb & 255) || rgba[i + 3] !== 255)
            return { x, y, expected: rgb.toString(16), actual: rgba.slice(i, i + 4) }
        }
        return null
      }, { timeout: 10000 }).toBeNull()
    }
    for (const restore of [false, true]) {
      if (restore) await game.reopen()
      try {
        if (!restore) {
          await picture(0)
          await click(32, 60)
          await expect(page.getByText('postcard-middle:T:0', { exact: true })).toBeVisible()
          await picture(80)
          await info.attach('postcard-halfway', { body: await canvas.screenshot(), contentType: 'image/png' })
          await click(132, 60)
          await expect(page.getByText('postcard-saved:QUAY:1', { exact: true })).toBeVisible()
          await expect(page.locator('#save-status')).toContainText(`${binary ? 2 : 1} 个存档文件，已保存`)
        } else await expect(page.getByText('postcard-loaded:1:QUAY', { exact: true })).toBeVisible()
        await picture(160)
        await click(130, 30)
        await expect(page.getByText('postcard-return:LIGHTHOUSE:0', { exact: true })).toBeVisible()
        await picture('lighthouse')
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally { await game.stop() }
    }
  })
}
