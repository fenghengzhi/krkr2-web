import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { WasmManifest } from '../../src/backends/script/tjs-wasm/module.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { quoteFiles, quoteSteps } from '../helpers/kag-quote.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { exportSystemSaves, prepareSystemPage, stopSystemPage } from '../helpers/web-system-core.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

function game(binary: boolean) {
  return { name: 'island.xp3', mimeType: 'application/octet-stream',
    buffer: xp3Fixture(quoteFiles(binary, true), { compressed: true }).bytes }
}

for (const prior of [undefined, 1, 2]) test('a stale KAG manifest blocks the first chapter until the matching kernel is available' +
  (prior === undefined ? '' : ` (v${prior})`), async ({ page }) => {
  const { errors, workers } = await prepareSystemPage(page, 'asyncify')
  const hash = createHash('sha256').update(await readFile('.generated/wasm/manifest.json')).digest('hex')
  const matches = (url: URL) => url.pathname === '/wasm/manifest-' + hash.slice(0, 16) + '.json'
  let intercepted = 0
  await page.context().route(matches, async route => {
    try {
      const response = await route.fetch(), manifest = await response.json() as WasmManifest
      expect(manifest.capabilities?.nativeKagDispatch).toBe(3)
      if (prior === undefined) delete manifest.capabilities!.nativeKagDispatch
      else manifest.capabilities!.nativeKagDispatch = prior
      intercepted++
      await route.fulfill({ response, json: manifest })
    } catch (error) { errors.push(String(error)); await route.abort('failed') }
  })
  try {
    await page.locator('#files').setInputFiles(game(false))
    await expect(page.locator('#logs')).toContainText('WASM manifest is missing native KAG dispatch support')
    await expect(page.locator('#logs')).not.toContainText('fare-13')
    await expect(page.locator('#status')).toHaveText('运行失败')
    await expect(page.locator('#choose-files')).toBeEnabled()
    await expect.poll(() => workers.map(worker => worker.closed)).toEqual([true])
    expect(intercepted).toBe(1)
    await page.context().unroute(matches)
    await page.locator('#files').setInputFiles(game(false))
    await expect(page.getByText('fare-' + quoteSteps[0], { exact: true })).toBeVisible({ timeout: 25000 })
    await stopSystemPage(page, errors)
    await expect.poll(() => workers.map(worker => worker.closed)).toEqual([true, true])
  } finally {
    await page.context().unroute(matches)
    if (await page.locator('#stop').isEnabled()) await stopSystemPage(page, errors)
  }
})

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(backend + '/' + (binary ? 'bytecode' : 'source') + ': a saved ticket returns from both ferry routes after nested script reads',
    async ({ page }, info) => {
      test.setTimeout(90000)
      const { errors, workers } = await prepareSystemPage(page, backend)
      const canvas = page.locator('#stage canvas[data-window-id]')
      let original: Buffer | undefined
      try {
        await page.locator('#files').setInputFiles(game(binary))
        for (const [i, expected] of quoteSteps.entries()) {
          if (i) {
            const point = await pointerPixel(canvas, 82, 99)
            await page.mouse.click(point.x, point.y)
          }
          await expect(page.getByText('fare-' + expected, { exact: true })).toBeVisible({ timeout: 25000 })
          await evaluate(page, 'fareState', expected)
          await expect.poll(async () => {
            const frame = await canvasPixels(canvas), offset = (8 * frame.width + 300) * 4
            return [frame.width, frame.height, ...frame.rgba.slice(offset, offset + 4)]
          }).toEqual(i === 1 ? [320, 128, 114, 60, 50, 255] : [320, 128, 25, 86, 79, 255])
          await info.attach('quote-' + i, { body: await canvas.screenshot(), contentType: 'image/png' })
          if (!i) await page.locator('#save-format').selectOption('backup')
          const { files } = await exportSystemSaves(page)
          if (binary) expect(files.some(file => file.path === 'savedata/route.cjs')).toBe(true)
          const ticket = Buffer.from(files.find(file => file.path === 'savedata/fare.kdt')!.base64, 'base64')
          if (original) expect(ticket).toEqual(original)
          else {
            for (const field of ['counter.ks', 'terminal.ks', '*price', '*terminal'])
              expect(ticket.toString('utf16le')).toContain(field)
            original = ticket
            await info.attach('ticket', { body: ticket, contentType: 'application/octet-stream' })
          }
        }
      } finally {
        await info.attach('quote-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
        await stopSystemPage(page, errors)
        await expect.poll(() => workers.map(worker => worker.closed)).toEqual([true])
      }
    })
