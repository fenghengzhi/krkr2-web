import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect } from '../helpers/library-browser.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { xp3PathArchive, xp3PathExpected, xp3PathGameSource } from '../helpers/xp3-path-game.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) for (const extended of [false, true])
  test(`${backend}/${binary ? 'bytecode and zlib' : 'source and stored'}${extended ? '/extended index' : ''}: original KAG reads XP3 member separators and segment flags, then restores the same library bookmark`, async ({ page }, info) => {
    test.setTimeout(180000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = [],
      { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 }),
      original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url)),
      patch = await xp3PathArchive(binary, extended), wide = (text: string) => Buffer.from('\ufeff' + text, 'utf16le'),
      files = [
        { name: 'data.xp3', buffer: original }, { name: 'patch.xp3', buffer: patch.bytes },
        { name: 'path-observer.tjs', buffer: wide(xp3PathGameSource) },
        { name: 'AfterInit2.tjs', buffer: wide(binary
          ? 'Scripts.compileStorage(System.exePath+"path-observer.tjs",System.dataPath+"path-observer.cjs",false,true,false);Scripts.execStorage(System.dataPath+"path-observer.cjs");'
          : 'Scripts.execStorage(System.exePath+"path-observer.tjs");') },
      ], title = `XP3 paths ${backend} ${binary ? 'zlib' : 'stored'}${extended ? ' extended' : ''}`,
      canvas = page.locator('#stage canvas[data-window-id]'),
      item = page.locator('.library-game').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const state = (value: number, visits: number, choice = false) => expect.poll(() => read('combinedState()'), { timeout: 15000 })
      .toBe(choice ? `0|LAUNCHER READY|${visits}|*choice|3|0` : `${value}|PATCH ROUTE ${value}|${visits}|*checkpoint|4|0`),
      ready = async () => {
        await expect(page.getByText('xp3-path-game-ready:' + xp3PathExpected, { exact: true })).toBeVisible({ timeout: 45000 })
        const exit = page.locator('.leave-fullscreen'); if (await exit.isVisible()) await exit.click()
        await expect(page.locator('#status')).toHaveText('运行中')
        await expect(canvas).toHaveCount(1)
        await expect(canvas).toHaveJSProperty('width', 640); await expect(canvas).toHaveJSProperty('height', 480)
        expect(await read('[System.exePath,System.dataPath].join("|")')).toBe('game://./|game://./savedata/')
        expect(await read('xp3PathRead(System.exePath+"patch.xp3>")')).toBe(xp3PathExpected)
        await state(0, 1, true)
      }, backup = async (label: string) => {
        await page.locator('#save-format').selectOption('backup')
        const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('#export-saves').click()])
        expect(await download.failure()).toBeNull()
        const path = await download.path(); expect(path).not.toBeNull()
        const bytes = await readFile(path!), data = JSON.parse(bytes.toString()) as {
          gameId: string; files: Array<{ path: string; base64: string }>
        }, row = data.files.find(file => file.path === 'savedata/combined0.kdt')
        expect(row).toBeDefined(); expect(data.gameId).not.toBe('')
        const slot = Buffer.from(row!.base64, 'base64'), text = slot.toString('utf16le')
        expect(text).toContain('combinedProgress'); expect(text).toContain('*checkpoint'); expect(text).toContain('opening.ks')
        if (binary) {
          const compiled = data.files.find(file => file.path === 'savedata/path-observer.cjs')
          expect(compiled).toBeDefined(); expect(Buffer.from(compiled!.base64, 'base64').toString('ascii', 0, 4)).toBe('TJS2')
        }
        await info.attach(label, { body: bytes, contentType: 'application/json' })
        return { gameId: data.gameId, slot }
      }, stop = async () => {
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
        await expect(page.locator('#status')).toHaveText('待机'); await expect(canvas).toHaveCount(0)
        await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker'))).toHaveLength(0)
      }
    try {
      expect(createHash('sha256').update(original).digest('hex')).toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
      expect(patch.evidence.indexOffsets).toHaveLength(1)
      expect(patch.evidence.segmentFlags).toBe(binary ? 33 : 32)
      if (extended) {
        const large = patch.evidence.extended!
        expect(large.expanded).toBeGreaterThan(64 * 1024 * 1024)
        expect(large.packed).toBeGreaterThan(65536)
        expect(large.offset).toBe(patch.evidence.indexOffsets[0])
        expect(createHash('sha256').update(files[1]!.buffer).digest('hex')).toBe(large.sha256)
      }
      await page.locator('#project-mode').selectOption('auto')
      await page.locator('#files').setInputFiles(files.map(file => ({ ...file, mimeType: 'application/octet-stream' })))
      await ready()
      await clickLink(0, '*selected'); await state(7, 2)
      await clickLink(0, '*save'); await state(7, 3)
      expect(await read('combinedStoredState()')).toBe('7|*checkpoint')
      const saved = await backup('xp3-path-first-bookmark.json')
      await clickLink(1, '*change'); await state(99, 4)
      // This link reads the member authored with an internal double separator.
      await clickLink(3, '*menu'); await state(0, 5, true)
      await clickLink(1, '*selected'); await state(7, 6)
      await clickLink(1, '*change'); await state(99, 7)
      const unchanged = await backup('xp3-path-after-rooted-route.json')
      expect(unchanged.gameId).toBe(saved.gameId); expect(unchanged.slot).toEqual(saved.slot)
      await page.locator('#library-title').fill(title); await page.locator('#save-library').click()
      await expect(item).toBeVisible(); await expect(page.locator('#cancel-library')).toBeHidden()
      await stop(); await page.reload()
      expect(await page.locator('#files').evaluate(node => (node as HTMLInputElement).files?.length ?? 0)).toBe(0)
      await item.getByRole('button', { name: '启动', exact: true }).click()
      await ready()
      const reopened = await backup('xp3-path-library-bookmark.json')
      expect(reopened.gameId).toBe(saved.gameId); expect(reopened.slot).toEqual(saved.slot)
      await clickLink(2, '*load'); await state(7, 2)
      expect(await read('combinedStoredState()')).toBe('7|*checkpoint')
      await info.attach('xp3-path-restored-chapter', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    for (const report of [
      () => info.attach('xp3-path-input', { body: JSON.stringify({ backend, binary, patch: patch.evidence,
        observations, errors, scope: 'Unmodified KAG template with one XP3 index and literal leading/backslash/double member separators and segment high bit 0x20. Real normal/rooted archive chapter links, first bookmark, library refresh and unchanged-bookmark Load. No continued-index visibility assumption.' }, null, 2), contentType: 'application/json' }),
      async () => info.attach('xp3-path-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }),
    ]) try { await report() } catch (error) { failures.push(error) }
    try { await stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'XP3 path gameplay or cleanup failed', { cause: failures[0] })
  })
