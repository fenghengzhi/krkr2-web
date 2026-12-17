import { readFile } from 'node:fs/promises'
import { test, expect } from '../helpers/library-browser.ts'
import { transformWithOxc } from 'vite'

// As with actual directory-drop handles, WebKit needs an isolated persistent
// profile for real OPFS access. Keep this component's worker host empty so no
// application or service worker shares its storage during the lifecycle check.
test('temporary movie storage keeps a live movie through recovery and removes cancelled, failed and abandoned copies', async ({ page }, info) => {
  const entry = 'tests/helpers/temporary-movie-worker.ts'
  const modules = new Set([entry, 'src/backends/files/temporary-movies.ts', 'src/engine/scheduler/control.ts'])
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
  expect(result).toEqual({ denied: expect.stringMatching(/大型影片.*存储空间.*storage unavailable/), preservedCause: true,
    live: true, orphan: false, count: 3, preserved: [7, 23, 199],
    shortRead: expect.stringContaining('invalid range'), cancellation: 'AbortError', afterCancellation: ['unrelated'] })
})
