import { test, expect, type Page } from '@playwright/test'
import { deferred, httpServer, type HttpFixture } from '../helpers/http-server.ts'
import { remoteArchive } from '../helpers/remote-archive.ts'
import { evaluate } from '../helpers/browser-expression.ts'

async function launch(page: Page, url: string, saved: boolean, cache = true, manifest = false) {
  await expect(page.locator('#remote-cache')).not.toBeChecked()
  if (cache) await page.locator('#remote-cache').check()
  if (manifest) await page.locator('#remote-kind').selectOption('manifest')
  await page.locator('#remote-url').fill(url)
  await page.locator('#load-url').click()
  await expect(page.locator('#logs')).toContainText(`zip-ready:42:${saved ? 1 : 0}`)
  await expect(page.locator('#evaluate')).toBeEnabled()
  if (cache) await expect(page.locator('#remote-cache-status')).not.toBeEmpty()
  await evaluate(page, 'asset.getMainPixel(0,0)', String(0x336699))
}

// Read the production database. Damage a payload without changing its length
// or digest, or seed cold records to exercise real eviction without a 128 MiB download.
async function records(page: Page, action: 'read' | 'damage' | 'fill' = 'read') {
  return page.evaluate((mode) => new Promise<{ keys: string[]; count: number }>((resolve, reject) => {
    const request = indexedDB.open('krkr2-web-remote-cache', 1)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction(['state', 'blocks'], 'readwrite')
      db.close()
      const state = tx.objectStore('state'), blocks = tx.objectStore('blocks')
      const index = state.get('index')
      const count = blocks.count()
      tx.onabort = () => reject(tx.error)
      tx.oncomplete = () => resolve({ keys: index.result.keys, count: count.result })
      index.onsuccess = () => {
        const keys: string[] = index.result.keys
        if (mode === 'damage') {
          const key = keys.find((value) => value.endsWith(':0'))!
          const block = blocks.get(key)
          block.onsuccess = () => {
            block.result.bytes[0] ^= 0xff
            blocks.put(block.result, key)
          }
        } else if (mode === 'fill') {
          const order = [...keys]
          while (order.length < 512) {
            const key = '0'.repeat(64) + ':' + order.length
            blocks.put({ bytes: Uint8Array.of(0), digest: 'dummy' }, key)
            order.push(key)
          }
          state.put({ ...index.result, keys: order }, 'index')
        }
      }
    }
  }), action)
}

for (const backend of ['asyncify', 'jspi']) {
  test(`${backend}: opt-in remote XP3 revalidates, repairs damaged blocks and preserves saves on clear`, async ({ page }, info) => {
    test.setTimeout(120_000)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const file = { bytes: remoteArchive('xp3'), etag: '"v1"', cacheControl: 'public, max-age=3600' }
    const server = await httpServer({ '/game.xp3': file })
    const url = server.url + '/game.xp3?token=sample'
    const phases: unknown[] = []
    const play = async (name: string, saved: boolean, cache = true) => {
      if (phases.length) await page.reload()
      const start = server.requests.length
      await launch(page, url, saved, cache)
      const requests = server.requests.slice(start).filter((r) => r.method === 'GET')
      phases.push({ name, requests, status: await page.locator('#remote-cache-status').innerText() })
      expect(requests[0]?.range).toBe('bytes=0-0')
      return requests.slice(1)
    }
    try {
      expect((await play('default', false, false)).length).toBeGreaterThan(0)
      expect((await play('cold', true)).length).toBeGreaterThan(0)
      await expect(page.locator('#remote-cache-status')).toContainText('复用 0 B')
      const initial = await records(page)
      expect(initial.count).toBeGreaterThan(1)
      expect(initial.keys).toHaveLength(initial.count)
      expect(initial.keys.every((key) => /^[a-f0-9]{64}:\d+$/.test(key))).toBe(true)
      expect(await play('warm', true)).toEqual([])
      await expect(page.locator('#remote-cache-status')).toContainText('写入 0 B')
      await records(page, 'damage')
      const repair = await play('repair', true)
      expect(repair.map((request) => request.range)).toEqual(['bytes=0-262143'])
      expect(repair[0]!.match).toBe(file.etag)
      expect(await play('repaired', true)).toEqual([])
      await page.locator('#clear-remote-cache').click()
      await expect(page.locator('#remote-cache-status')).toContainText('已清空')
      expect(await records(page)).toEqual({ keys: [], count: 0 })
      expect((await play('after clear', true)).length).toBeGreaterThan(0)
      file.etag = '"v2"'
      const changed = await play('new version', false)
      expect(changed.length).toBeGreaterThan(0)
      expect(changed.every((request) => request.match === file.etag)).toBe(true)
    } finally {
      await server.close()
      await info.attach('remote-cache-requests', { body: JSON.stringify(phases, null, 2), contentType: 'application/json' })
    }
  })
}

test('remote manifests stay live, file policy can disable reuse, and storage failure falls back', async ({ page }) => {
  test.setTimeout(100_000)
  const list = { bytes: Buffer.from(JSON.stringify({ version: 1, files: ['game.zip'] })), cacheControl: 'public' }
  const file = { bytes: remoteArchive('zip'), etag: '"v1"', cacheControl: 'no-store' }
  const server = await httpServer({ '/list.json': list, '/game.zip': file })
  try {
    await page.goto('/?backend=asyncify')
    const play = async (saved: boolean) => {
      if (saved) await page.reload()
      const start = server.requests.length
      await launch(page, server.url + '/list.json', saved, true, true)
      const gets = server.requests.slice(start).filter((r) => r.method === 'GET')
      expect(gets[0]).toMatchObject({ path: '/list.json', range: undefined })
      expect(gets[1]).toMatchObject({ path: '/game.zip', range: 'bytes=0-0' })
      return gets.slice(2)
    }
    expect((await play(false)).length).toBeGreaterThan(0)
    await expect(page.locator('#remote-cache-status')).toContainText('没有可缓存')
    file.cacheControl = 'public'
    expect((await play(true)).length).toBeGreaterThan(0)
    expect(await play(true)).toEqual([])
    file.cacheControl = 'no-store'
    expect((await play(true)).length).toBeGreaterThan(0)
    await expect(page.locator('#remote-cache-status')).toContainText('没有可缓存')

    // Simulate an incompatible database left by a newer build. No changes
    // are made to the game's save store or the library database.
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const upgrade = indexedDB.open('krkr2-web-remote-cache', 2)
      upgrade.onerror = () => reject(upgrade.error)
      upgrade.onsuccess = () => { upgrade.result.close(); resolve() }
    }))
    file.cacheControl = 'public'
    expect((await play(true)).length).toBeGreaterThan(0)
    await expect(page.locator('#remote-cache-status')).toContainText('已改用网络读取')
  } finally { await server.close() }
})

test('a hot block survives eviction and clearing in another tab fences late network writes', async ({ page, context }) => {
  test.setTimeout(90_000)
  const file: HttpFixture = { bytes: remoteArchive('xp3'), etag: '"v1"', cacheControl: 'public' }
  const server = await httpServer({ '/game.xp3': file })
  const url = server.url + '/game.xp3'
  const release = deferred(), held = deferred()
  try {
    await page.goto('/?backend=asyncify')
    await launch(page, url, false)
    const initial = await records(page, 'fill')
    await page.reload()
    await page.locator('#pause-background').uncheck()
    await launch(page, url, true)
    const before = await records(page)
    expect(before.count).toBe(512)
    expect(before.keys.slice(-initial.count).sort()).toEqual([...initial.keys].sort())
    await evaluate(page, 'Scripts.evalStorage("late.tjs")', '73')
    const after = await records(page)
    expect(after.count).toBe(512)
    expect(after.keys).toHaveLength(512)
    expect(after.keys).not.toContain(before.keys[0])
    expect(after.keys).toEqual(expect.arrayContaining(initial.keys))

    // Leave the server waiting for a clear in the other tab after the
    // Worker's lookup missed but before it can persist the response.
    await page.locator('#clear-remote-cache').click()
    await expect(page.locator('#remote-cache-status')).toContainText('已清空')
    await page.reload()
    await page.locator('#pause-background').uncheck()
    await launch(page, url, true)
    const other = await context.newPage()
    await other.goto('/?backend=asyncify')
    await page.bringToFront()
    file.intercept = (request, response) => {
      const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? '')
      if (!range || !request.headers['if-match']) return false
      const first = Number(range[1]), last = Number(range[2])
      held.resolve()
      void release.promise.then(() => {
        response.writeHead(206, {
          'Content-Range': `bytes ${first}-${last}/${file.bytes.length}`,
          'Content-Length': last - first + 1,
          'Cache-Control': 'public',
          ETag: '"v1"',
        })
        response.end(file.bytes.subarray(first, last + 1))
      })
      return true
    }
    await Promise.all([
      evaluate(page, 'Scripts.evalStorage("late.tjs")', '73'),
      (async () => {
        await held.promise
        await other.locator('#clear-remote-cache').click()
        await expect(other.locator('#remote-cache-status')).toContainText('已清空')
        release.resolve()
      })(),
    ])
    expect(await records(page)).toEqual({ keys: [], count: 0 })
    await evaluate(page, '(function(){var s=[];s.load("savedata/zip.txt","utf-8");return s[0];})()', 'archive-save')
  } finally {
    release.resolve()
    await server.close()
  }
})
