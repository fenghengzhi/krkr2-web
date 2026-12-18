import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { integerStartup } from '../helpers/integer-saves.ts'
import { flagExpected, flagGame, routeFlagFiles } from '../helpers/kag-route-flags.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const nativeImport = process.env.KRKR_KAG_SDK_IMPORT === '1'

async function windowsSlots() {
  const dir = 'out/verification/native-eri/kag'
  const native = JSON.parse(await readFile(dir + '/comparison.json', 'utf8'))
  expect(native.commit).toBe(process.env.GITHUB_SHA)
  expect(native.run).toBe(process.env.GITHUB_RUN_ID)
  const slots = []
  for (const [name, code] of [['east', 37], ['west', 38]] as const) {
    const id = 'flags-' + name
    const buffer = await readFile(dir + '/game/' + id + '.tjs')
    expect(createHash('sha256').update(buffer).digest('hex')).toBe(native.routeHashes[id])
    expect(native.results.find((row: { id: string }) => row.id === id)?.found).toEqual([flagExpected(code)])
    slots.push({ name: name + '.kdt', mimeType: 'application/octet-stream', buffer })
  }
  return slots
}

for (const backend of ['asyncify', 'jspi']) for (const bytecode of [false, true])
  test(backend + '/' + (bytecode ? 'bytecode' : 'source') +
    (nativeImport ? ': import two Windows KAG branches' : ': choose two KAG branches') +
    ', reopen the same XP3 and follow the saved flags back to the caller', async ({ page }, info) => {
    test.setTimeout(nativeImport ? 120000 : 90000)
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const file = { name: 'crossing.xp3', mimeType: 'application/octet-stream',
      buffer: xp3Fixture({ ...routeFlagFiles, 'route.tjs': flagGame, 'startup.tjs': integerStartup(bytecode) },
        { compressed: true }).bytes }
    const canvas = page.locator('#stage canvas[data-window-id]')
    const slots = nativeImport ? await windowsSlots() : undefined
    try {
      for (const reopening of [false, true]) {
        if (reopening) await page.reload()
        await page.locator('#files').setInputFiles(file)
        await expect(page.getByText('river-ready', { exact: true })).toBeVisible({ timeout: 20000 })
        await expect(canvas).toHaveCount(1)
        await evaluate(page, 'flagState', 'ready')
        if (slots && !reopening) {
          await page.locator('#save-format').selectOption('native')
          await expect(page.locator('#import-saves')).toBeDisabled()
          await page.locator('#pause').click()
          await expect(page.locator('#status')).toHaveText('已暂停')
          const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#import-saves').click()])
          expect(await chooser.element().getAttribute('id')).toBe('native-save-files')
          await chooser.setFiles(slots)
          await expect(page.getByText('存档已导入，请通过游戏的读档功能恢复进度', { exact: true })).toBeVisible()
          await expect(page.locator('#status')).toHaveText('已暂停')
          await page.locator('#pause').click()
          await expect(page.locator('#status')).toHaveText('运行中')
        }
        const loading = reopening || nativeImport
        for (const code of reopening ? [38, 37] : [37, 38]) {
          await canvas.scrollIntoViewIfNeeded()
          const box = await canvas.boundingBox()
          expect(box).not.toBeNull()
          await page.mouse.click(box!.x + box!.width * (code === 37 ? 0.25 : 0.75),
            box!.y + box!.height * (loading ? 108 : 66) / 132)
          const event = (loading ? 'loaded-' : 'saved-') + flagExpected(code)
          await expect(page.getByText(event, { exact: true })).toBeVisible()
          await evaluate(page, 'flagState', flagExpected(code))
          await expect.poll(() => canvas.evaluate(element => {
            const source = element as HTMLCanvasElement
            const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
            ctx.drawImage(source, 8, 12, 1, 1, 0, 0, 1, 1)
            return Array.from(ctx.getImageData(0, 0, 1, 1).data)
          })).toEqual(code === 37 ? [36, 98, 82, 255] : [153, 73, 40, 255])
          await info.attach((reopening ? 'restored-' : slots ? 'imported-' : 'saved-') + code,
            { body: await canvas.screenshot(), contentType: 'image/png' })
        }
        if (slots) {
          await page.locator('#save-format').selectOption('backup')
          const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export-saves').click()])
          expect(await download.failure()).toBeNull()
          const bytes = await readFile((await download.path())!)
          await info.attach('windows-flags-' + (reopening ? 'reopened' : 'imported') + '.json',
            { body: bytes, contentType: 'application/json' })
          const backup = JSON.parse(bytes.toString()) as { files: { path: string; base64: string }[] }
          for (const slot of slots) {
            const stored = backup.files.filter(file => file.path === 'savedata/' + slot.name)
            expect(stored).toHaveLength(1)
            expect(Buffer.from(stored[0]!.base64, 'base64')).toEqual(slot.buffer)
          }
        }
        await expect(page.locator('#logs .error')).toHaveCount(0)
        await page.locator('#stop').press('Enter')
        await expect(page.locator('#status')).toHaveText('待机')
        await expect(canvas).toHaveCount(0)
        await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
      }
      expect(errors).toEqual([])
    } finally {
      await info.attach('river-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
    }
  })
