import { test, expect } from '@playwright/test'
import { combinedLauncherDistribution, combinedLauncherPaths } from '../helpers/combined-launcher.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { evaluate } from '../helpers/browser-expression.ts'

for (const backend of ['asyncify', 'jspi']) {
  test(`${backend}: retry a combined release after the collection misses startup.tjs without choosing the ZIP again`, async ({ page }, info) => {
    test.setTimeout(90000)
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const mode = page.locator('#project-mode'), retry = page.getByRole('button', { name: '自动识别并重试' })
    const fixture = await combinedLauncherDistribution(false, false, true, 'low')
    try {
      await expect(mode).toHaveValue('collection')
      await expect(retry).toHaveCount(0)
      await page.locator('#files').setInputFiles({ name: 'combined-edition.zip', mimeType: 'application/zip', buffer: fixture.bytes })
      await expect(retry).toBeVisible()
      await expect(page.locator('#status')).toHaveText('运行失败')
      await expect(page.locator('#logs')).toContainText('Resource not found: startup.tjs')
      await expect(mode).toHaveValue('collection')
      await expect(page.locator('#stage canvas[data-window-id]')).toHaveCount(0)
      await expect(page.locator('#files')).toHaveValue('')
      await retry.click()
      await expect(mode).toHaveValue('auto')
      await expect(retry).toHaveCount(0)
      await expect(page.getByText('combined-launcher-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      await evaluate(page, 'combinedPaths()', combinedLauncherPaths)
      await evaluate(page, 'System.getArgument("-memusage")+"|"+System.graphicCacheLimit', 'low|0')
      await expect(page.locator('#stage canvas[data-window-id]')).toHaveCount(1)
      await expect(page.locator('#logs')).not.toContainText('Wrong tools sample')
      expect(errors).toEqual([])
    } finally {
      await info.attach('zip-entry-retry', { contentType: 'application/json',
        body: JSON.stringify({ input: fixture.evidence, mode: await mode.inputValue(),
          logs: await page.locator('#logs').innerText(), errors }) })
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    }
  })
}

test('a ZIP entry retry cannot outlive a custom script or a new file selection', async ({ page }) => {
  await page.goto('/?backend=asyncify')
  const retry = page.locator('#retry-zip-project'), input = page.locator('#files')
  const zip = { name: 'manual.ZIPX', mimeType: 'application/zip',
    buffer: distributionZip([member('manual.tjs', 'Debug.message("manual-start");')]) }
  await input.setInputFiles(zip)
  await expect(retry).toBeVisible()
  await page.locator('#entry').fill('manual.tjs')
  await expect(retry).toBeHidden()
  await page.locator('#restart').click()
  await expect(page.getByText('manual-start', { exact: true })).toBeVisible()
  await expect(page.locator('#project-mode')).toHaveValue('collection')
  await page.locator('#entry').fill('startup.tjs')
  await input.setInputFiles(zip)
  await expect(retry).toBeVisible()
  await input.setInputFiles({ name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from('Debug.message("other-start");') })
  await expect(page.getByText('other-start', { exact: true })).toBeVisible()
  await expect(retry).toBeHidden()
  await expect(page.locator('#project-mode')).toHaveValue('collection')
  if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
})

test('local ZIP choices preserve quoted edition names and expire on an entry edit or file change', async ({ page }) => {
  test.setTimeout(90000)
  await page.goto('/?backend=asyncify')
  const input = page.locator('#files'), mode = page.locator('#project-mode'), entry = page.locator('#entry')
  const choices = page.locator('#distribution-choices'), buttons = choices.getByRole('button')
  const edition = (name: string) => distributionZip([member('Story/startup.tjs',
    'System.exitOnNoWindowStartup=false;Debug.message("edition-' + name + '");')])
  const full = '作品/“春”或“雪”.zip', trial = '作品/体験版.zipx'
  const box = { name: 'Box.zip', mimeType: 'application/zip', buffer: distributionZip([
    member('Games.zip', distributionZip([member(trial, edition('trial')), member(full, edition('full'))])),
  ]) }
  await mode.selectOption('auto')
  await input.setInputFiles(box)
  await expect(buttons).toHaveText(['Box.zip>Games.zip>' + trial, 'Box.zip>Games.zip>' + full])
  await entry.fill('boot.tjs')
  await expect(buttons).toHaveCount(0)
  await entry.fill('startup.tjs')
  await page.locator('#restart').click()
  await choices.getByRole('button', { name: 'Box.zip>Games.zip>' + full, exact: true }).click()
  await expect(buttons).toHaveCount(0)
  await expect(page.getByText('edition-full', { exact: true })).toBeVisible({ timeout: 30000 })
  await expect(page.locator('#logs')).not.toContainText('edition-trial')
  await expect(page.locator('#project-executable')).toHaveValue('Box.zip>Games.zip>' + full)
  await page.locator('#project-executable').fill('')
  await input.setInputFiles(box)
  await expect(buttons).toHaveCount(2)
  await input.setInputFiles({ name: 'Unrelated.zip', mimeType: 'application/zip', buffer: edition('new') })
  await expect(page.getByText('edition-new', { exact: true })).toBeVisible({ timeout: 30000 })
  await expect(buttons).toHaveCount(0)
  if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
  await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
})
