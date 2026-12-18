import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { MAX_SAVE_FILES } from '../../src/engine/ports/saves.ts'
import { evaluate } from '../helpers/browser-expression.ts'

type Backup = { format: string; gameId: string; version: number; files: Array<{ path: string; base64: string }> }
const script = (text: string) => ({ name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(text) })
async function download(page: Page, button: string) {
  const pending = page.waitForEvent('download')
  await page.locator(button).click()
  const result = await pending
  expect(await result.failure()).toBeNull()
  return JSON.parse(await readFile((await result.path())!, 'utf8')) as Backup
}

test('filtering, refreshing and cancelling export preserve exact save choices while a running game writes', async ({ page }, info) => {
  test.setTimeout(90000)
  const game = script(`System.exitOnNoWindowStartup=false;
    function writeSlot(n,v){[v].save(System.dataPath+"slot-"+n+".txt","utf-8");return n;}
    for(var n=0;n<26;n++) writeSlot(n,"data-"+n);
    ["extra"].save("gallery.txt","utf-8");Debug.message("export-ready");`)
  const files = page.locator('#export-file-selection'), choose = page.locator('#choose-export-files')
  const confirm = page.locator('#export-selected'), search = files.getByRole('searchbox')
  const box = (i: number) => files.getByRole('checkbox', { name: 'savedata/slot-' + i + '.txt', exact: true })
  const downloads: string[] = []
  page.on('download', item => downloads.push(item.suggestedFilename()))
  await page.goto('/')
  await expect(choose).toBeDisabled()
  await page.locator('#files').setInputFiles(game)
  await expect(page.getByText('export-ready', { exact: true })).toBeVisible()
  await expect(page.locator('#save-status')).toContainText('27 个存档文件，已保存')
  const initial = await download(page, '#export-saves')
  await choose.click()
  await expect(files.getByRole('checkbox')).toHaveCount(20)
  await expect(confirm).toBeDisabled()
  await box(2).check()
  await files.getByRole('button', { name: '下一页' }).click()
  await box(25).check()
  await search.fill('SLOT-24.')
  await files.getByRole('button', { name: '全选匹配项' }).click()
  await expect(page.locator('#export-summary')).toContainText('已选 3 / 27')
  await evaluate(page, 'writeSlot(25,"next-25")', '25')
  await confirm.click()
  await expect(page.locator('#logs .error').last()).toContainText('存档已更改')
  await expect(page.locator('#export-summary')).toContainText('存档已更改')
  expect(downloads).toEqual(['krkr2-saves.json'])
  await choose.click()
  await expect(confirm).toBeDisabled()
  await search.fill('slot-25.')
  await box(25).check()
  await search.fill('slot-2.')
  await box(2).check()
  await evaluate(page, 'writeSlot(3,"next-3")', '3')
  const selected = await download(page, '#export-selected')
  expect(selected.gameId).toBe(initial.gameId)
  expect(selected.files.map(row => row.path)).toEqual(['savedata/slot-2.txt', 'savedata/slot-25.txt'])
  expect(selected.files[0]).toEqual(initial.files.find(row => row.path === 'savedata/slot-2.txt'))
  expect(Buffer.from(selected.files[1]!.base64, 'base64').toString()).toContain('next-25')
  await expect(files).toBeHidden()
  await info.attach('updated-selection.json', { body: JSON.stringify(selected), contentType: 'application/json' })

  await choose.click()
  await box(0).check()
  await page.locator('#save-format').selectOption('native')
  await expect(files).toBeHidden()
  await choose.click()
  await expect(page.locator('#export-summary')).toContainText('已选 0 / 26')
  await expect(confirm).toBeDisabled()
  await search.fill('gallery')
  await expect(files.getByRole('checkbox')).toHaveCount(0)
  await page.locator('#cancel-export').click()
  await expect(files).toBeHidden()
  await choose.click()
  await files.getByRole('button', { name: '全选', exact: true }).click()
  await expect(confirm).toBeEnabled()
  await page.locator('#stop').click()
  await expect(page.locator('#status')).toHaveText('待机')
  await expect(files).toBeHidden()
  await expect(choose).toBeDisabled()
  expect(downloads).toHaveLength(2)
})

test('a second tab can fill the same game without losing a rejected autosave or committing half of it', async ({ page, context }, info) => {
  test.setTimeout(150000)
  const game = script(`System.exitOnNoWindowStartup=false;
    ["original"].save("savedata/slot.txt","utf-8");
    function updateBoth(){["changed"].save("savedata/slot.txt","utf-8");
      ["rescue"].save("savedata/extra.txt","utf-8");return 1;}
    Debug.message("tab-ready");`)
  const start = async (tab: Page) => {
    await tab.goto('/')
    await tab.locator('#files').setInputFiles(game)
    await expect(tab.getByText('tab-ready', { exact: true })).toBeVisible()
    await expect(tab.locator('#save-status')).toContainText('1 个存档文件，已保存')
  }
  await start(page)
  const before = await download(page, '#export-saves'), other = await context.newPage()
  try {
    await start(other)
    const complete = { ...before, files: Array.from({ length: MAX_SAVE_FILES - 1 }, (_, i) => ({
      path: 'savedata/pages/' + i, base64: 'Bw==',
    })) }
    await other.locator('#pause').click()
    const picker = other.waitForEvent('filechooser')
    await other.locator('#import-saves').click()
    await (await picker).setFiles({ name: 'pages.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(complete)) })
    await expect(other.locator('#logs')).toContainText('存档已导入', { timeout: 60000 })
    await expect(other.locator('#save-status')).toContainText(MAX_SAVE_FILES + ' 个存档文件，已保存')
  } finally { await other.close() }
  await page.bringToFront()
  await expect(page.locator('#evaluate')).toBeEnabled()
  await page.locator('#expression').fill('updateBoth()')
  await page.locator('#evaluate').click()
  await expect(page.locator('#logs')).toContainText('存档文件数量超过限制', { timeout: 30000 })
  await expect(page.locator('#save-status')).toContainText('2 个等待保存，另有 1 个日志文件待写入')
  const all = await download(page, '#export-saves')
  expect(all.gameId).toBe(before.gameId)
  expect(all.files.map(file => file.path).sort()).toEqual(['savedata/extra.txt', 'savedata/krkr.console.log', 'savedata/slot.txt'])
  const pending = (name: string) => Buffer.from(all.files.find(file => file.path === 'savedata/' + name)!.base64, 'base64')
  expect(pending('slot.txt').toString()).toContain('changed')
  expect(pending('krkr.console.log').toString('utf16le')).toContain('存档文件数量超过限制')
  await info.attach('pending-all.json', { body: JSON.stringify(all), contentType: 'application/json' })
  await page.locator('#choose-export-files').click()
  await page.locator('#export-file-selection').getByRole('checkbox', { name: 'savedata/extra.txt', exact: true }).check()
  const recovered = await download(page, '#export-selected')
  expect(recovered.files.map(file => file.path)).toEqual(['savedata/extra.txt'])
  expect(Buffer.from(recovered.files[0]!.base64, 'base64').toString()).toContain('rescue')
  expect(Buffer.from(recovered.files[0]!.base64, 'base64')).toEqual(pending('extra.txt'))
  await info.attach('pending-save.json', { body: JSON.stringify(recovered), contentType: 'application/json' })
  const stored = await page.evaluate(async gameId => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('krkr2-web', 1)
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    try {
      return await new Promise<{ count: number; old: string; extra: boolean }>((resolve, reject) => {
        const tx = db.transaction('saves', 'readonly'), store = tx.objectStore('saves')
        const count = store.index('game').count(gameId), slot = store.get([gameId, 'savedata/slot.txt'])
        const extra = store.get([gameId, 'savedata/extra.txt'])
        tx.onabort = () => reject(tx.error)
        tx.oncomplete = () => resolve({ count: count.result, old: new TextDecoder().decode(slot.result.bytes), extra: !!extra.result })
      })
    } finally { db.close() }
  }, before.gameId)
  expect(stored.count).toBe(MAX_SAVE_FILES)
  expect(stored.old).toContain('original')
  expect(stored.extra).toBe(false)
  await info.attach('competing-tab.json', { body: JSON.stringify(stored), contentType: 'application/json' })
})
