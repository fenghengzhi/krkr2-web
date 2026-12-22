import { test, expect } from '../helpers/library-browser.ts'
import { prepareOffline } from '../helpers/offline-browser.ts'
import { pwaServer } from '../helpers/pwa-server.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { bzip2GameInput } from '../helpers/bzip2-game.ts'
import { lzmaGameInput } from '../helpers/lzma-game.ts'

for (const format of ['BZIP2', 'XZ', 'PPMd'] as const)
test(`an offline player opens a${format === 'XZ' ? 'n' : ''} ${format} KAG release for the first time and saves the selected chapter`, async ({ page }, info) => {
  test.setTimeout(150000)
  const server = await pwaServer(), observations: unknown[] = [], errors: string[] = [], failures: unknown[] = []
  const { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 })
  page.on('pageerror', error => errors.push(error.message))
  try {
    const release = format === 'BZIP2' ? await bzip2GameInput(false)
      : await lzmaGameInput(false, format === 'XZ' ? 'xz' : 'ppmd')
    await page.goto(server.url + '?backend=asyncify')
    await prepareOffline(page)
    await server.close()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.locator('#offline-panel')).toHaveAttribute('data-ready', 'true')
    // First use of the codec is in this offline page and its new worker.
    await page.locator('#project-mode').selectOption('auto')
    await page.locator('#entry').fill('boot.tjs')
    const name = format === 'BZIP2' ? release.name : 'offline-episode.zipx'
    await page.locator('#files').setInputFiles({ name, mimeType: release.mimeType, buffer: release.bytes })
    await expect(page.getByText('custom-entry-game-ready', { exact: true })).toBeVisible({ timeout: 45000 })
    const fullscreen = page.locator('.leave-fullscreen')
    if (await fullscreen.isVisible()) await fullscreen.click()
    await expect.poll(() => read('customState()'), { timeout: 15000 }).toBe('0|CUSTOM ENTRY|1|*choice|2|0')
    await clickLink(0, '*selected')
    await expect.poll(() => read('customState()'), { timeout: 15000 }).toBe('7|CHAPTER 7|2|*checkpoint|3|0')
    await clickLink(0, '*save')
    await expect.poll(() => read('customState()'), { timeout: 15000 }).toBe('7|CHAPTER 7|3|*checkpoint|3|0')
    expect(await read('customStored()')).toBe('7|*checkpoint')
    if (format !== 'BZIP2') {
      await clickLink(1, '*change')
      await expect.poll(() => read('customState()'), { timeout: 15000 }).toBe('99|CHAPTER 99|4|*checkpoint|3|0')
      await clickLink(2, '*load')
      await expect.poll(() => read('customState()'), { timeout: 15000 }).toBe('7|CHAPTER 7|5|*checkpoint|3|0')
    }
    await expect(page.locator('#logs .error')).toHaveCount(0)
    expect(errors).toEqual([])
  } catch (error) { failures.push(error) }
  try {
    await info.attach(`offline-${format.toLowerCase()}-chapter`, { contentType: 'application/json',
      body: JSON.stringify({ observations, errors, log: await page.locator('#logs').innerText({ timeout: 5000 }) }) })
  } catch (error) { failures.push(error) }
  try {
    const stop = page.locator('#stop')
    if (await stop.isVisible() && await stop.isEnabled()) await stop.press('Enter', { timeout: 5000 })
    await expect(page.locator('#stage canvas[data-window-id]')).toHaveCount(0)
    await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
  } catch (error) { failures.push(error) }
  await server.close()
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, `Offline ${format} game or cleanup failed`, { cause: failures[0] })
})
