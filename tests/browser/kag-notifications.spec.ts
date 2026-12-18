import { test, expect } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { lanternFiles, lanternStates, lanternTicket } from '../helpers/kag-lantern.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: an XP3 ship signal saves the active caller, returns and restores the boarding page`,
    async ({ page }, info) => {
      test.setTimeout(90000)
      const errors: string[] = [], pages: unknown[] = []
      page.on('pageerror', e => errors.push(e.message))
      await page.goto('/?backend=' + backend)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      const canvas = page.locator('#stage canvas[data-window-id]')
      const sample = () => canvas.evaluate(node => {
        const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
        ctx.drawImage(node as HTMLCanvasElement, 306, 98, 1, 1, 0, 0, 1, 1)
        return [...ctx.getImageData(0, 0, 1, 1).data]
      })
      try {
        await page.locator('#files').setInputFiles({
          name: 'last-ferry.xp3', mimeType: 'application/octet-stream',
          buffer: xp3Fixture(lanternFiles(binary, true), { compressed: true }).bytes,
        })
        for (const [index, expected] of lanternStates.entries()) {
          if (index) await canvas.click()
          await expect(page.getByText('ferry-' + index + '-' + expected, { exact: true })).toBeVisible({ timeout: 15000 })
          await evaluate(page, 'lanternState()', expected)
          if (index === 1 || index === 3) await evaluate(page, 'lanternSaved()', lanternTicket)
          const color = index === 0 ? [25, 54, 89, 255] : index % 2 ? [33, 92, 73, 255] : [134, 83, 37, 255]
          await expect.poll(sample).toEqual(color)
          pages.push({ index, expected, pixel: await sample() })
          if (index === 1 || index === 3) await info.attach(index === 1 ? 'boarding' : 'restored',
            { body: await canvas.screenshot(), contentType: 'image/png' })
        }
        await expect(page.getByText('light.ks : jumped to : *signal', { exact: true })).toHaveCount(2)
        await expect(page.getByText('tide.ks : returned to : *board line offset 3', { exact: true })).toHaveCount(2)
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally {
        await info.attach('ferry-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
        await expect(page.locator('#status')).toHaveText('待机')
        await expect(canvas).toHaveCount(0)
        await expect.poll(() => page.workers().some(worker => worker.url().includes('session.worker'))).toBe(false)
        await info.attach('ferry-pages', { body: JSON.stringify({ backend, binary, errors, pages }), contentType: 'application/json' })
        expect(errors).toEqual([])
      }
    })
