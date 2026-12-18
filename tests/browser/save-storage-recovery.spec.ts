import { expect, test, type Page } from '@playwright/test'
import { exportSystemSaves, prepareSystemPage, stopSystemPage } from '../helpers/web-system-core.ts'

const game = {
  name: 'startup.tjs',
  mimeType: 'text/plain',
  buffer: Buffer.from(`System.exitOnNoWindowStartup=false;
    var count=0;
    if(Storages.isExistentStorage("savedata/counter.txt")) count=int([].load("savedata/counter.txt")[0]);
    count++; [string(count)].save("savedata/counter.txt","z"); Debug.message("persistent-count="+count);`),
}

type Fault = 'recover' | 'SecurityError' | 'UnknownError' | 'none'
type FaultState = { opens: number; closed: string[] }
async function injectStorage(page: Page) {
  let fault: Fault = 'none'
  await page.addInitScript(() => {
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      constructor(input: string | URL, options?: WorkerOptions) {
        const url = new URL(input, location.href)
        if (url.pathname.includes('/assets/session.worker-'))
          url.searchParams.set('test-storage', crypto.randomUUID())
        super(url, options)
      }
    }
  })
  await page.context().route('**/assets/session.worker-*.js*', async (route) => {
    const response = await route.fetch()
    const source = `(() => {
      const mode = ${JSON.stringify(fault)};
      const state = self.storageInjection = { opens: 0, closed: [] };
      const open = IDBFactory.prototype.open, transaction = IDBDatabase.prototype.transaction;
      IDBFactory.prototype.open = function (...args) {
        if (args[0] === 'krkr2-web') {
          const attempt = ++state.opens;
          if (mode === 'recover' && attempt === 1) throw new DOMException('Transient open', 'UnknownError');
          if (mode === 'SecurityError' || mode === 'UnknownError')
            throw new DOMException('Unavailable on attempt ' + attempt, mode);
        }
        return open.apply(this, args);
      };
      IDBDatabase.prototype.transaction = function (...args) {
        if (mode === 'recover' && this.name === 'krkr2-web' && args[1] === 'readwrite' && !state.closed.length) {
          state.closed.push(args[1]);
          this.close();
        }
        return transaction.apply(this, args);
      };
    })();`
    await route.fulfill({
      response, headers: { ...response.headers(), 'cache-control': 'no-store' },
      body: source + '\n' + await response.text(),
    })
  })
  return (next: Fault) => { fault = next }
}

for (const backend of ['asyncify', 'jspi']) {
  test(backend + ': reconnecting before the first read and write preserves progress across reloads', async ({
    page,
  }, info) => {
    test.setTimeout(90000)
    const inject = await injectStorage(page)
    const setup = await prepareSystemPage(page, backend)
    for (const count of [1, 2, 3]) {
      if (count > 1) await page.reload()
      inject(count === 2 ? 'recover' : 'none')
      await page.locator('#files').setInputFiles(game)
      await expect(page.getByText('persistent-count=' + count, { exact: true })).toBeVisible()
      await expect(page.locator('#save-status')).toContainText('1 个存档文件，已保存')
      await expect(page.locator('#logs .error')).toHaveCount(0)
      if (count === 2) {
        const state = await setup.workers.at(-1)!.worker.evaluate(() =>
          (self as unknown as { storageInjection: FaultState }).storageInjection)
        await info.attach('storage-reconnections', { body: JSON.stringify(state), contentType: 'application/json' })
        expect(state).toEqual({ opens: 3, closed: ['readwrite'] })
      }
      await stopSystemPage(page, setup.errors)
    }
  })
}

test('denied or persistently unavailable storage blocks startup and a manual restart reads the old saves', async ({ page }) => {
  test.setTimeout(90000)
  const inject = await injectStorage(page)
  const setup = await prepareSystemPage(page, 'asyncify')
  await page.locator('#files').setInputFiles(game)
  await expect(page.getByText('persistent-count=1', { exact: true })).toBeVisible()
  await expect(page.locator('#save-status')).toContainText('1 个存档文件，已保存')
  await stopSystemPage(page, setup.errors)
  for (const [fault, attempt] of [['SecurityError', 1], ['UnknownError', 2]] as const) {
    inject(fault)
    await page.reload()
    await page.locator('#files').setInputFiles(game)
    await expect(page.locator('#logs')).toContainText('无法读取此游戏的浏览器存档')
    await expect(page.locator('#logs')).toContainText(fault + '）Unavailable on attempt ' + attempt)
    await expect(page.locator('#restart')).toBeEnabled()
    await expect(page.locator('#evaluate')).toBeDisabled()
    await expect(page.locator('#save-status')).not.toContainText('已保存')
    await expect(page.locator('#logs')).not.toContainText('persistent-count=')
    await expect.poll(() => setup.workers.every((worker) => worker.closed)).toBe(true)
  }
  inject('none')
  await page.locator('#restart').click()
  await expect(page.getByText('persistent-count=2', { exact: true })).toBeVisible()
  await stopSystemPage(page, setup.errors)
})

test('a second file write failing halfway through a restore rolls back both files until the user retries', async ({ page }, info) => {
  test.setTimeout(90000)
  const setup = await prepareSystemPage(page, 'asyncify')
  await page.locator('#files').setInputFiles(game)
  await expect(page.getByText('persistent-count=1', { exact: true })).toBeVisible()
  const before = await exportSystemSaves(page)
  await page.locator('#pause').click()
  await expect(page.locator('#status')).toHaveText('已暂停')
  const worker = setup.workers[0]!.worker
  await worker.evaluate(() => {
    const faults: string[] = []
    ;(self as unknown as { writes: string[] }).writes = faults
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
      const record = args[0] as { gameId?: string; path: string }
      if (this.name === 'saves' && this.transaction.db.name === 'krkr2-web' && record.gameId?.startsWith('game-')) {
        faults.push(record.path)
        if (faults.length === 2) throw new DOMException('Second save write failed', 'UnknownError')
      }
      return put.apply(this, args)
    }
  })
  const backup = { ...before, files: [
    { path: 'savedata/counter.txt', base64: 'NAo=' }, { path: 'savedata/route.txt', base64: 'RQo=' },
  ] }
  const restore = async () => {
    const picker = page.waitForEvent('filechooser')
    await page.locator('#import-saves').click()
    await (await picker).setFiles({
      name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
    })
  }
  await restore()
  await expect(page.locator('#logs')).toContainText('Second save write failed')
  await expect(page.locator('#logs')).not.toContainText('存档已导入')
  expect(await exportSystemSaves(page, 'paused')).toEqual(before)
  const readStored = () => page.evaluate(async (gameId) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('krkr2-web', 1)
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    try {
      return await new Promise<{ path: string; base64: string }[]>((resolve, reject) => {
        const tx = db.transaction('saves', 'readonly')
        const records = tx.objectStore('saves').index('game').getAll(gameId)
        tx.onabort = () => reject(tx.error)
        tx.oncomplete = () => resolve(records.result.map(({ path, bytes }) =>
          ({ path, base64: btoa(String.fromCharCode(...bytes)) })))
      })
    } finally { db.close() }
  }, before.gameId)
  const stored = await readStored()
  expect(stored).toEqual(before.files)
  const writes = () => worker.evaluate(() => (self as unknown as { writes: string[] }).writes)
  const paths = backup.files.map((file) => file.path)
  expect(await writes()).toEqual(paths)
  await restore()
  await expect(page.locator('#logs')).toContainText('存档已导入')
  expect(await exportSystemSaves(page, 'paused')).toEqual(backup)
  const committed = await readStored()
  expect(committed).toEqual(backup.files)
  const attempts = await writes()
  expect(attempts).toEqual([...paths, ...paths])
  await stopSystemPage(page, setup.errors)
  await page.reload()
  await page.locator('#files').setInputFiles(game)
  await expect(page.getByText('persistent-count=5', { exact: true })).toBeVisible()
  const reopened = await exportSystemSaves(page)
  expect(reopened.gameId).toBe(before.gameId)
  expect(reopened.files.map(file => file.path)).toEqual(paths)
  expect(reopened.files[1]).toEqual(backup.files[1])
  expect(await readStored()).toEqual(reopened.files)
  await info.attach('restore-rollback', {
    body: JSON.stringify({ before, stored, attempts, backup, committed, reopened }), contentType: 'application/json',
  })
  await stopSystemPage(page, setup.errors)
})
