import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { evaluate } from '../helpers/browser-expression.ts'

test('a cross-edition selection keeps exact IndexedDB names across pages and never copies a partial stale batch', async ({ page }, info) => {
  test.setTimeout(90000)
  const errors: string[] = [], evidence: unknown[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  const gameId = 'game-' + 'a'.repeat(64),
    script = 'System.exitOnNoWindowStartup=false; ["latest"].save("savedata/route.txt","utf-8"); Debug.message("transfer-selection-ready");'
  await page.locator('#files').setInputFiles({ name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(script) })
  await expect(page.getByText('transfer-selection-ready', { exact: true })).toBeVisible()
  const pause = page.locator('#pause'), folder = page.locator('#transfer-directory'), pick = page.locator('#transfer-file-selection'),
    search = pick.getByRole('searchbox'), summary = page.locator('#transfer-summary'), result = page.locator('#transfer-status'),
    confirm = page.locator('#confirm-save-transfer'), overwrite = page.locator('#transfer-replace'),
    file = (name: string) => pick.getByRole('checkbox', { name, exact: true })
  const exportFiles = async () => {
    const pending = page.waitForEvent('download')
    await page.locator('#export-saves').click()
    const download = await pending
    const value = JSON.parse(await readFile((await download.path())!, 'utf8')) as {
      gameId: string; files: { path: string; base64: string }[]
    }
    evidence.push(value)
    return value
  }
  // A legacy namespace can contain both spellings of a file. Deliberately
  // include unreadable bytes in an unrelated slot and no profile record.
  const changeSource = (remove: boolean) => page.evaluate(async ({ gameId, remove }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('krkr2-web', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('saves', 'readwrite'), store = tx.objectStore('saves'),
          save = (path: string, value: string) => store.put({ gameId, path, updatedAt: 10, bytes: new TextEncoder().encode(value) })
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error)
        if (remove) {
          store.delete([gameId, 'Saves/cards/23.txt'])
          save('Saves/cards/00-new.txt', 'new slot after enumeration')
          save('Saves/cards/23.TXT', 'different source key')
        } else {
          for (let n = 0; n < 24; n++) save('Saves/cards/' + String(n).padStart(2, '0') + '.txt', 'card ' + n)
          save('Saves/dup/slot.txt', 'first')
          save('saves/dup/slot.txt', 'second')
          save('Saves/Route.txt', 'upper')
          save('saves/route.txt', 'lower')
          save('Saves.old/route.txt', 'other directory')
          store.put({ gameId, path: 'Saves/corrupt.dat', updatedAt: 10, bytes: 'bad value' })
        }
      })
    } finally { db.close() }
  }, { gameId, remove })
  const open = async () => {
    await page.locator('#open-save-transfer').click()
    await page.locator('#transfer-source').selectOption(gameId)
    await folder.selectOption('Saves/')
    await page.locator('#choose-transfer-files').click()
    await expect(confirm).toBeDisabled()
  }
  try {
    await pause.click()
    await expect(page.locator('#status')).toHaveText('已暂停')
    const before = await exportFiles()
    expect(before.gameId).not.toBe(gameId)
    await changeSource(false)
    await open()
    await expect(pick.getByRole('checkbox')).toHaveCount(20)
    await search.fill('dup/slot')
    await expect(file('Saves/dup/slot.txt')).toBeVisible()
    await expect(file('saves/dup/slot.txt')).toBeVisible()
    await search.fill('')
    await file('cards/00.txt').check()
    await pick.getByRole('button', { name: '下一页' }).click()
    await file('cards/23.txt').check()
    await expect(summary).toContainText('已选 2 / 29')
    await changeSource(true)
    await confirm.click()
    await expect(result).toContainText('来源存档已更改')
    evidence.push(await result.innerText())
    expect(await exportFiles()).toEqual(before)
    await pick.getByRole('button', { name: '清空' }).click()
    await search.fill('ROUTE')
    await expect(pick.getByRole('checkbox')).toHaveCount(2)
    await pick.getByRole('button', { name: '全选匹配项' }).click()
    await confirm.click()
    await expect(result).toContainText('存档路径重复')
    evidence.push(await result.innerText())
    expect(await exportFiles()).toEqual(before)
    await file('Route.txt').uncheck()
    await search.fill('cards/00')
    await file('cards/00.txt').check()
    await expect(summary).toContainText('已选 2 / 29')
    await overwrite.check()
    await confirm.click()
    await expect(result).toContainText('已复制 2 个文件，保留 0 个同名文件')
    const copied = await exportFiles()
    expect(copied.files).toHaveLength(2)
    expect(copied.files).toEqual(expect.arrayContaining([
      { path: 'savedata/route.txt', base64: Buffer.from('lower').toString('base64') },
      { path: 'savedata/cards/00.txt', base64: Buffer.from('card 0').toString('base64') },
    ]))
    await pause.click()
    await expect(pick).toBeHidden()
    await expect(pick.locator('input[type=checkbox]')).toHaveCount(0)
    await evaluate(page, '[].load("savedata/route.txt","utf-8")[0]', 'lower')
    await evaluate(page, '[].load("savedata/cards/00.txt","utf-8")[0]', 'card 0')
    await pause.click()
    await open()
    await expect(summary).toContainText('已选 0 / 30')
    await expect(overwrite).not.toBeChecked()
    await expect(search).toHaveValue('')
    expect(errors).toEqual([])
  } finally {
    await info.attach('cross-edition-files', { contentType: 'application/json', body: JSON.stringify({ evidence, errors }) })
    if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
  }
})
