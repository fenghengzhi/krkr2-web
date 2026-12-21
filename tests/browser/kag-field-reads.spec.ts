import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { integerStartup } from '../helpers/integer-saves.ts'
import { kagFieldExpected, kagFieldFiles, kagFieldGame } from '../helpers/kag-field-reads.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { exportSystemSaves, prepareSystemPage, stopSystemPage } from '../helpers/web-system-core.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const windows = process.env.KRKR_KAG_SDK_IMPORT === '1'
const bookings = ['day', 'night'] as const

async function importBookings(page: Page) {
  const dir = 'out/verification/native-eri/kag'
  const reference = JSON.parse(await readFile(dir + '/comparison.json', 'utf8'))
  expect(reference.commit).toBe(process.env.GITHUB_SHA)
  expect(reference.run).toBe(process.env.GITHUB_RUN_ID)
  const entries = await Promise.all(bookings.map(async name => {
    const id = 'fields-' + name, buffer = await readFile(dir + '/game/' + id + '.tjs')
    expect(createHash('sha256').update(buffer).digest('hex')).toBe(reference.routeHashes[id])
    expect(reference.results.find((row: { id: string }) => row.id === id)?.found).toEqual([kagFieldExpected[id]])
    return { name: name + '.kdt', mimeType: 'application/octet-stream', buffer }
  }))
  await page.locator('#save-format').selectOption('native')
  await page.locator('#pause').click()
  await expect(page.locator('#status')).toHaveText('已暂停')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#import-saves').click()])
  expect(await chooser.element().getAttribute('id')).toBe('native-save-files')
  await chooser.setFiles(entries)
  await expect(page.getByText('存档已导入，请通过游戏的读档功能恢复进度', { exact: true })).toBeVisible()
  await expect(page.locator('#status')).toHaveText('已暂停')
  await page.locator('#pause').click()
  await expect(page.locator('#status')).toHaveText('运行中')
  return entries.map(file => file.buffer)
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(backend + '/' + (binary ? 'bytecode' : 'source') + (windows ? ': Windows' : ': Web') +
    ' train tickets retain their route through a write-only KAG field and XP3 reopen', async ({ page }, info) => {
    test.setTimeout(120000)
    const { errors, workers } = await prepareSystemPage(page, backend)
    const game = { name: 'hill-railway.xp3', mimeType: 'application/octet-stream', buffer: xp3Fixture({
      ...kagFieldFiles, 'startup.tjs': integerStartup(binary), 'route.tjs': kagFieldGame,
    }, { compressed: true }).bytes }
    const canvas = page.locator('#stage canvas[data-window-id]')
    let originals: Buffer[] | undefined
    for (const reopen of [false, true]) {
      if (reopen) await page.reload()
      try {
        await page.locator('#files').setInputFiles(game)
        await expect(page.getByText('desk-ready', { exact: true })).toBeVisible({ timeout: 25000 })
        if (!reopen && windows) originals = await importBookings(page)
        const loading = reopen || windows
        for (const name of reopen ? [...bookings].reverse() : bookings) {
          const night = name === 'night', expected = kagFieldExpected['fields-' + name]!
          const point = await pointerPixel(canvas, night ? 264 : 88, loading ? 114 : 70)
          await page.mouse.click(point.x, point.y)
          await expect(page.getByText((loading ? 'loaded-' : 'booked-') + expected, { exact: true })).toBeVisible()
          await evaluate(page, 'deskState', expected)
          await expect.poll(() => canvas.evaluate(node => {
            const context = new OffscreenCanvas(1, 1).getContext('2d')!
            context.drawImage(node as HTMLCanvasElement, 8, 8, 1, 1, 0, 0, 1, 1)
            return Array.from(context.getImageData(0, 0, 1, 1).data)
          })).toEqual(night ? [71, 59, 119, 255] : [22, 94, 86, 255])
          await info.attach((reopen ? 'reopen-' : 'first-') + name, { body: await canvas.screenshot(), contentType: 'image/png' })
        }
        await page.locator('#save-format').selectOption('backup')
        const { files } = await exportSystemSaves(page)
        const slots = bookings.map(name => Buffer.from(files.find(file => file.path === 'savedata/' + name + '.kdt')!.base64, 'base64'))
        if (originals) expect(slots).toEqual(originals)
        else originals = slots
        if (!reopen) for (const [index, bytes] of slots.entries()) {
          for (const word of ['fields-depot.ks', 'fields-desk.ks', '*gate', index ? 'NORTH' : 'SOUTH'])
            expect(bytes.toString('utf16le')).toContain(word)
          await info.attach(bookings[index] + '.kdt', { body: bytes, contentType: 'application/octet-stream' })
        }
      } finally {
        await info.attach(reopen ? 'reopen-log' : 'first-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
        await stopSystemPage(page, errors)
        await expect.poll(() => workers.map(worker => worker.closed)).toEqual(reopen ? [true, true] : [true])
      }
    }
  })
