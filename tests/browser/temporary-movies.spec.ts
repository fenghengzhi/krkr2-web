import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { test, expect } from '../helpers/library-browser.ts'
import { transformWithOxc } from 'vite'
import { temporaryMovieDatabase } from '../../src/backends/files/indexeddb-movies.ts'
import { temporaryMovieDirectory } from '../../src/backends/files/temporary-movies.ts'

// As with actual directory-drop handles, WebKit needs an isolated persistent
// profile for real OPFS access. Keep this component's worker host empty so no
// application or service worker shares its storage during the lifecycle check.
async function serveMovieWorker(page: Page, entry: string) {
  const modules = new Set([entry, 'src/backends/files/temporary-movies.ts',
    'src/backends/files/indexeddb-movies.ts', 'src/engine/scheduler/control.ts'])
  await page.context().route('**/__movie-test/**', async (route) => {
    const path = new URL(route.request().url()).pathname.slice('/__movie-test/'.length)
    if (!modules.has(path)) return route.fulfill({ status: 404 })
    const compiled = await transformWithOxc(await readFile(path, 'utf8'), path)
    await route.fulfill({ contentType: 'text/javascript', body: compiled.code })
  })
  await page.route('**/temporary-movie-storage.html', (route) => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><title>Temporary movie storage</title>',
  }))
  await page.goto('/temporary-movie-storage.html')
}

test('temporary movie storage keeps a live movie through recovery and removes cancelled, failed and abandoned copies', async ({ page }, info) => {
  const entry = 'tests/helpers/temporary-movie-worker.ts'
  await serveMovieWorker(page, entry)
  const result = await page.evaluate(async (entry) => {
    const worker = new Worker('/__movie-test/' + entry, { type: 'module' })
    try {
      return await new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => resolve(data)
        worker.onerror = (event) => reject(new Error(event.message || 'Temporary movie worker failed'))
        worker.postMessage('start')
      })
    } finally { worker.terminate() }
  }, entry)
  await info.attach('temporary-movie-storage-result', { body: JSON.stringify(result), contentType: 'application/json' })
  expect(result).toEqual({ denied: expect.stringMatching(/大型影片.*存储空间.*storage unavailable.*database unavailable/),
    preservedCause: true, deniedReads: 0, rescan: { later: false, active: true },
    live: true, orphan: false, count: 3, preserved: [7, 23, 199],
    shortRead: expect.stringContaining('invalid range'), cancellation: 'AbortError', afterCancellation: ['unrelated'] })
})

for (const recovery of ['IndexedDB', 'OPFS'] as const)
test(`${recovery} reclaims a dead worker's IndexedDB movie parts while keeping live files`, async ({ page }, info) => {
  const entry = 'tests/helpers/temporary-indexed-movie-worker.ts'
  await serveMovieWorker(page, entry)
  const restore = recovery === 'OPFS'
  test.skip(restore && !await page.evaluate(() => typeof indexedDB.databases === 'function'), 'Cannot list existing databases')
  const result = await page.evaluate(async ({ entry, database, directory, restore }) => {
    type Opened = { file: File; reads: number[][]; denials: number }
    const start = () => new Worker('/__movie-test/' + entry, { type: 'module' })
    const first = start(), writing = start(), next = start()
    function send<T>(worker: Worker, command: string) {
      return new Promise<T>((resolve, reject) => {
        worker.onerror = (event) => reject(new Error(event.message || 'Failed movie worker'))
        worker.onmessage = ({ data }) => data.error ? reject(new Error(command + ' ' + data.error)) : resolve(data)
        worker.postMessage(command)
      })
    }
    let connection: IDBDatabase | undefined
    try {
      const { file, reads, denials } = await send<Opened>(first, 'open')
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(database)
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      connection = db
      const inventory = () => new Promise<{ names: string[]; keys: [string, number][] }>((resolve, reject) => {
        const transaction = db.transaction(['movies', 'parts'])
        const names = transaction.objectStore('movies').getAllKeys(), keys = transaction.objectStore('parts').getAllKeys()
        transaction.onabort = () => reject(transaction.error)
        transaction.oncomplete = () => resolve({ names: names.result as string[], keys: keys.result as [string, number][] })
      })
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(['movies', 'parts'], 'readwrite')
        transaction.onabort = () => reject(transaction.error)
        transaction.oncomplete = () => resolve()
        transaction.objectStore('movies').add(true, 'unrelated')
        transaction.objectStore('parts').add(new Blob(['keep']), ['unrelated', 0])
      })
      const partial = await send(writing, 'partial')
      const before = await inventory()
      const abandoned = before.names.find((name) => name !== file.name && name !== 'unrelated')
      if (!abandoned) throw new Error('No marker during a pending read')
      const faults = []
      for (const mode of ['short', 'provider', 'abort', 'cancel']) {
        const fault = await send<{ reads: number; aborted: number; errorText: string }>(next, mode)
        faults.push({ ...fault, unchanged: JSON.stringify(await inventory()) === JSON.stringify(before) })
      }
      writing.terminate()
      // Wait for actual worker termination before starting the recovery scan.
      await navigator.locks.request(directory + '/' + abandoned, () => {})
      const other = await send<Opened>(next, restore ? 'restore' : 'open'), after = await inventory()
      let opfsSize = 0
      if (restore) {
        const root = await navigator.storage.getDirectory(), folder = await root.getDirectoryHandle(directory)
        opfsSize = (await (await folder.getFileHandle(other.file.name)).getFile()).size
      }
      const block = 1024 * 1024
      const sample = async (start: number) => [...new Uint8Array(await file.slice(start, start + 5).arrayBuffer())]
      const samples = [await sample(block - 2), await sample(2 * block - 2)]
      const sealed = await new Promise<File>((resolve, reject) => {
        const request = db.transaction(['movies']).objectStore('movies').get(file.name)
        request.onerror = () => reject(request.error)
        request.onsuccess = () => resolve(request.result)
      })
      const sealedSamples = await Promise.all([block - 2, 2 * block - 2].map(async at =>
        [...new Uint8Array(await sealed.slice(at, at + 5).arrayBuffer())]))
      const released = await send(first, 'release'), remaining = await inventory()
      const closed = await send(next, 'close'), final = await inventory()
      const offsets = (rows: typeof before, name: string) => rows.keys.filter(([id]) => id === name).map(([, at]) => at)
      return { size: file.size, reads, samples, partial, faults, released, closed, final, opfsSize,
        denials: [denials, other.denials], sealed: { file: sealed instanceof File, size: sealed.size,
          sameName: sealed.name === file.name, samples: sealedSamples },
        before: { count: before.names.length, first: offsets(before, file.name), writing: offsets(before, abandoned) },
        after: { count: after.names.length, first: offsets(after, file.name), next: offsets(after, other.file.name),
          orphan: after.names.includes(abandoned), leftover: offsets(after, abandoned) },
        remaining: { count: remaining.names.length, released: offsets(remaining, file.name), next: offsets(remaining, other.file.name) } }
    } finally {
      first.terminate()
      writing.terminate()
      next.terminate()
      connection?.close()
    }
  }, { entry, database: temporaryMovieDatabase, directory: temporaryMovieDirectory, restore })
  await info.attach('indexed-movie-storage-result', { body: JSON.stringify(result), contentType: 'application/json' })
  const block = 1024 * 1024, full = [0, block, block * 2]
  expect(result).toEqual({
    size: 2 * block + 3, reads: [[0, block], [block, block], [2 * block, 3]], samples: [[20, 20, 21, 21, 21], [21, 21, 22, 22, 22]],
    denials: [1, restore ? 4 : 5], sealed: { file: true, size: 2 * block + 3, sameName: true,
      samples: [[20, 20, 21, 21, 21], [21, 21, 22, 22, 22]] },
    partial: { writing: true }, before: { count: 3, first: full, writing: [0] },
    faults: [/invalid range/, /^original failure$/, /IndexedDB.*(transaction aborted|AbortError)/, /AbortError/].map((error, index) =>
      ({ reads: 2, aborted: index === 2 ? 1 : 0, errorText: expect.stringMatching(error), unchanged: true })),
    opfsSize: restore ? 2 * block + 3 : 0,
    after: { count: restore ? 2 : 3, first: full, next: restore ? [] : full, orphan: false, leftover: [] },
    released: { released: true }, remaining: { count: restore ? 1 : 2, released: [], next: restore ? [] : full },
    closed: { closed: true }, final: { names: ['unrelated'], keys: [['unrelated', 0]] },
  })
})

test('binary fallback verifies every byte, charges live files and refuses aborted consolidation', async ({ page }, info) => {
  const entry = 'tests/helpers/temporary-indexed-movie-worker.ts'
  await serveMovieWorker(page, entry)
  const result = await page.evaluate(async ({ entry, database }) => {
    const worker = new Worker('/__movie-test/' + entry, { type: 'module' })
    const request = (command: string) => new Promise<{ file: File; previous: string }>((resolve, reject) => {
      worker.onerror = event => reject(new Error(event.message || 'Binary storage worker failed'))
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data)
      worker.postMessage(command)
    })
    let db: IDBDatabase | undefined
    try {
      const { file, previous, ...observed } = await request('binary')
      db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(database)
        open.onupgradeneeded = () => open.transaction!.abort()
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      const inventory = () => new Promise<{ names: number; parts: number[]; same: boolean }>((resolve, reject) => {
        const tx = db!.transaction(['movies', 'parts'])
        const names = tx.objectStore('movies').getAllKeys(), keys = tx.objectStore('parts').getAllKeys(),
          parts = tx.objectStore('parts').getAll()
        tx.onabort = () => reject(tx.error)
        tx.oncomplete = () => resolve({ names: names.result.length,
          same: names.result[0] === file.name && keys.result.every(key => Array.isArray(key) && key[0] === file.name),
          parts: parts.result.map(part => part instanceof ArrayBuffer ? part.byteLength : -1) })
      })
      const active = await inventory(), bytes = new Uint8Array(await file.arrayBuffer())
      let mismatches = 0
      for (let i = 0; i < bytes.length; i++) if (bytes[i] !== ((i * 23 + 39) & 255)) mismatches++
      await request('close')
      return { ...observed, active, final: await inventory(), unique: previous !== file.name,
        bytes: bytes.length, mismatches }
    } finally { db?.close(); worker.terminate() }
  }, { entry, database: temporaryMovieDatabase })
  await info.attach('binary-movie-storage-result', { body: JSON.stringify(result), contentType: 'application/json' })
  const block = 1024 * 1024
  expect(result).toEqual({
    active: { names: 1, same: true, parts: [block, 5] }, final: { names: 0, same: false, parts: [] },
    bytes: block + 5, unique: true, mismatches: 0, input: [[0, block], [block, 5]],
    quota: { reads: 0, error: expect.stringContaining('QuotaExceededError') },
    corrupt: { reads: 2, error: expect.stringContaining('did not round-trip') },
    seal: { reads: 2, error: expect.stringMatching(/合并失败.*(transaction aborted|AbortError)/) },
    stopped: { reads: 2, error: 'AbortError: Execution cancelled' }, cancelledSeals: 1,
    overflow: { reads: 0, error: expect.stringContaining('256 MiB') },
    limit: { reads: 1, error: 'Error: Reached provider' }, restored: { reads: 1, error: 'Error: Reached provider' },
    deniedMarkers: 7, sealAborts: 1, damaged: 1,
  })
})
