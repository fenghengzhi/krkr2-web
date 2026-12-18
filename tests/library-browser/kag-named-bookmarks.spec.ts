import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect } from '../helpers/library-browser.ts'
import { namedBookmarkSource, namedBookmarkStory } from '../helpers/kag-named-bookmarks.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { directoryMember, distributionZip, member } from '../helpers/deflated-distribution.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { chooseImportDirectory, dropImportDirectory, removeImportDirectory } from '../helpers/game-import-drop.ts'

for (const container of ['zip', 'drop', 'picker'] as const) for (const backend of ['asyncify', 'jspi'] as const)
  test(`${backend}: stock KAG first saves a named bookmark into an empty ${container === 'zip' ? 'ZIP directory' : container === 'drop' ? 'dropped directory' : 'chosen directory'} and reads it after library reopen`, async ({ page }, info) => {
    test.setTimeout(180000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = [],
      binary = backend === 'jspi', author = namedBookmarkSource(false, ''),
      { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 }),
      original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url)),
      wide = (text: string) => Buffer.from('\ufeff' + text, 'utf16le'),
      prefix = 'Release/', saveRoot = prefix + 'savedata/', emptyDirectory = saveRoot + 'Chapters/',
      unwrittenDirectory = saveRoot + 'Unwritten/',
      filename = '旅のしおり.kdt', slotPath = emptyDirectory + filename, publicSlot = 'game://./' + slotPath,
      empty = directoryMember(emptyDirectory, !binary),
      files = [
        { name: prefix + 'data.xp3', bytes: original },
        { name: prefix + 'patch.xp3', bytes: xp3Fixture({ 'first.ks': wide(namedBookmarkStory) }).bytes },
        { name: prefix + 'named-bookmarks.tjs', bytes: wide(author) },
        { name: prefix + 'Override2.tjs', bytes: wide(binary
          ? 'Scripts.compileStorage(System.exePath+"named-bookmarks.tjs",System.dataPath+"named-bookmarks.cjs",false,true,false);Scripts.execStorage(System.dataPath+"named-bookmarks.cjs");'
          : 'Scripts.execStorage(System.exePath+"named-bookmarks.tjs");') },
        { name: prefix + 'AfterInit2.tjs', bytes: wide('Debug.message("named-bookmarks-ready");') },
      ], archive = container === 'zip' ? distributionZip([...files.map(file => member(file.name, file.bytes)), empty]) : undefined,
      title = 'Empty bookmark folder ' + backend + (container === 'zip' ? '' : ' ' + container), canvas = page.locator('#stage canvas[data-window-id]'),
      item = page.locator('.library-game').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    let droppedDirectory: string | undefined, phase = 'initial launch', sequence = 0
    // Keep the lifecycle trace in the runner process. A crashed renderer
    // cannot supply #logs, a final screenshot or Worker state on demand.
    const started = Date.now(), lifecycle: unknown[] = []
    const record = (event: string, details: unknown = null) => {
      lifecycle.push({ ms: Date.now() - started, phase, event, details })
    }
    page.on('worker', worker => {
      const id = ++sequence
      record('worker', { id, script: worker.url().split('/').at(-1) })
      worker.on('close', () => record('worker closed', id))
    })
    page.on('crash', () => record('page crashed'))
    page.on('domcontentloaded', () => record('document ready'))
    page.on('pageerror', error => { errors.push(error.message); record('page error', error.message) })
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const state = (value: number, visits: number, opening = false) => expect.poll(() => read('namedState()'), { timeout: 15000 })
      .toBe(opening ? `0|TITLE|${visits}|*title|1|0|1` : `${value}|CHAPTER ${value}|${visits}|*checkpoint|2|0|1`)
    const ready = async () => {
      await expect(page.getByText('named-bookmarks-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      record('AfterInit2.tjs ready')
      const exit = page.locator('.leave-fullscreen'); if (await exit.isVisible()) await exit.click()
      await expect(page.locator('#status')).toHaveText('运行中')
      await expect(page.locator('#project-status')).toContainText('Release/data.xp3>')
      await expect(canvas).toHaveCount(1)
      await expect(canvas).toHaveJSProperty('width', 640); await expect(canvas).toHaveJSProperty('height', 480)
      expect(await read('[System.exePath,System.dataPath].join("|")')).toBe('game://./Release/|game://./Release/savedata/')
      await state(0, 1, true)
    }, open = async (save: boolean) => {
      const top = page.locator('#game-menus summary').filter({ hasText: /^Save\/Load$/ }), group = top.locator('..')
      await top.click(); await group.getByRole('button', { name: save ? /^Save/ : /^Load/ }).click()
      const dialog = page.getByRole('dialog', { name: save ? 'Place Bookmark' : 'Follow Bookmark', exact: true })
      await expect(dialog).toBeVisible()
      await expect(page.locator('.game-window[data-window-id]')).toHaveAttribute('data-blocked', 'true')
      return dialog
    }, closed = async () => {
      await expect(page.locator('.game-system-dialog')).toHaveCount(0)
      await expect(page.locator('.game-window[data-window-id]')).toHaveAttribute('data-blocked', 'false')
    }, backup = async (label: string, saved: boolean) => {
      await page.locator('#save-format').selectOption('backup')
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('#export-saves').click()])
      expect(await download.failure()).toBeNull()
      const path = await download.path(); expect(path).not.toBeNull()
      const bytes = await readFile(path!), data = JSON.parse(bytes.toString()) as {
        gameId: string; files: Array<{ path: string; base64: string }>
      }, inFolder = data.files.filter(file => file.path.startsWith(emptyDirectory)),
        slot = inFolder.find(file => file.path === slotPath), body = slot && Buffer.from(slot.base64, 'base64')
      expect(data.gameId).not.toBe('')
      expect(inFolder.map(file => file.path)).toEqual(saved ? [slotPath] : [])
      expect(data.files.filter(file => file.path.startsWith(unwrittenDirectory))).toEqual([])
      if (saved) {
        expect(body).toBeDefined()
        expect(body!.toString('utf16le')).toContain('namedValue'); expect(body!.toString('utf16le')).toContain('*checkpoint')
      }
      if (binary) {
        const compiled = data.files.find(file => file.path === saveRoot + 'named-bookmarks.cjs')
        expect(compiled).toBeDefined(); expect(Buffer.from(compiled!.base64, 'base64').toString('ascii', 0, 4)).toBe('TJS2')
      }
      await info.attach(label, { body: bytes, contentType: 'application/json' })
      return { gameId: data.gameId, slot: body }
    }, stop = async () => {
      if (await page.locator('.game-system-dialog').count())
        await page.locator('.game-system-dialog [data-action="stop"]').click()
      else if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机'); await expect(canvas).toHaveCount(0)
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    }
    try {
      expect(createHash('sha256').update(original).digest('hex')).toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
      expect(files.some(file => file.name.startsWith(emptyDirectory))).toBe(false)
      expect([empty.size, empty.packed.length, empty.crc, empty.method]).toEqual([0, 0, 0, 0])
      await page.locator('#project-mode').selectOption('auto')
      if (container === 'zip')
        await page.locator('#files').setInputFiles({ name: 'NamedBookmarks.zip', mimeType: 'application/zip', buffer: archive! })
      else {
        const inputs = files.map(file => ({ path: file.name, bytes: file.bytes })), directories = [emptyDirectory, unwrittenDirectory],
          selected = container === 'drop' ? await dropImportDirectory(page, inputs, '#game-file-import', directories)
            : await chooseImportDirectory(page, inputs, directories)
        droppedDirectory = selected.name; observations.push({ [container]: selected })
        if ('calls' in selected) {
          expect(selected.calls).toBe(1); expect(selected.synchronous).toBe(true)
          expect(selected.prevented).toBe(true); expect(selected.overPrevented).toBe(true)
        }
        expect(selected.directories).toEqual(directories.map(path => ({ path, children: [] })))
        expect(selected.files).toEqual(files.map(file => ({ path: file.name, bytes: file.bytes.length })))
      }
      await ready()
      const pristine = await backup('named-empty-before-first-save.json', false)
      expect(await read(`int(Storages.isExistentStorage(${JSON.stringify(publicSlot)}))`)).toBe('0')
      await clickLink(0, '*seven'); await state(7, 2)
      const save = await open(true)
      await expect(save.getByLabel('目录', { exact: true })).toHaveValue('game://./' + saveRoot)
      if (container !== 'zip') {
        await save.getByRole('button', { name: 'Unwritten/', exact: true }).click()
        await expect(save.getByLabel('目录', { exact: true })).toHaveValue('game://./' + unwrittenDirectory)
        await expect(save.locator('.storage-selector')).toHaveAttribute('aria-busy', 'false')
        await expect(save.locator('.storage-selector-file')).toHaveCount(0)
        await save.getByLabel('目录', { exact: true }).selectOption('game://./' + saveRoot)
      }
      await save.getByRole('button', { name: 'Chapters/', exact: true }).click()
      await expect(save.getByLabel('目录', { exact: true })).toHaveValue('game://./' + emptyDirectory)
      await expect(save.locator('.storage-selector')).toHaveAttribute('aria-busy', 'false')
      await expect(save.locator('.storage-selector-file')).toHaveCount(0)
      await expect(save.getByText('此目录没有符合类型的文件。', { exact: true })).toBeVisible()
      await save.getByLabel('文件名', { exact: true }).fill('旅のしおり')
      await save.getByRole('button', { name: '保存', exact: true }).click()
      await closed(); await state(7, 2)
      expect(await read('kag.lastSaveDataNameGlobal')).toBe(publicSlot)
      expect(await read(`namedStored(${JSON.stringify(publicSlot)})`)).toBe('7|*checkpoint')
      const saved = await backup('named-empty-first-bookmark.json', true)
      expect(saved.gameId).toBe(pristine.gameId)
      record('exported bookmark', { gameId: saved.gameId, bytes: saved.slot!.length,
        sha256: createHash('sha256').update(saved.slot!).digest('hex') })
      await clickLink(0, '*ninety'); await state(99, 3)
      await page.locator('#library-title').fill(title); await page.locator('#save-library').click()
      await expect(item).toBeVisible(); await expect(page.locator('#cancel-library')).toBeHidden()
      phase = 'stop after library save'
      await stop()
      record('stopped', { workers: page.workers().length })
      if (droppedDirectory) {
        await removeImportDirectory(page, droppedDirectory)
        observations.push({ removedDropSourceBeforeReload: droppedDirectory }); droppedDirectory = undefined
      }
      phase = 'reload'
      await page.reload()
      expect(await page.locator('#files').evaluate(node => (node as HTMLInputElement).files?.length ?? 0)).toBe(0)
      phase = 'library reopen'
      await item.getByRole('button', { name: '启动', exact: true }).click()
      record('launch clicked')
      await ready()
      const reopened = await backup('named-empty-library-reopened.json', true)
      expect(reopened.gameId).toBe(saved.gameId); expect(reopened.slot).toEqual(saved.slot)
      const load = await open(false), folder = load.getByLabel('目录', { exact: true }),
        entry = load.getByRole('button', { name: filename, exact: true })
      // Stock KAG may start at its save root or the last directory recorded
      // in its system variables. Revisit the folder through the actual picker.
      expect([saveRoot, emptyDirectory].map(path => 'game://./' + path)).toContain(await folder.inputValue())
      await folder.selectOption('game://./' + saveRoot)
      if (container !== 'zip') {
        await load.getByRole('button', { name: 'Unwritten/', exact: true }).click()
        await expect(folder).toHaveValue('game://./' + unwrittenDirectory)
        await expect(load.locator('.storage-selector')).toHaveAttribute('aria-busy', 'false')
        await expect(load.locator('.storage-selector-file')).toHaveCount(0)
        await expect(load.getByText('此目录没有符合类型的文件。', { exact: true })).toBeVisible()
        await folder.selectOption('game://./' + saveRoot)
      }
      await load.getByRole('button', { name: 'Chapters/', exact: true }).click()
      await expect(folder).toHaveValue('game://./' + emptyDirectory)
      await entry.click(); await expect(load.getByLabel('文件名', { exact: true })).toHaveValue(filename)
      await expect(load).toBeVisible()
      await entry.dblclick(); await closed(); await state(7, 2)
      record('bookmark followed')
      expect(await read(`namedStored(${JSON.stringify(publicSlot)})`)).toBe('7|*checkpoint')
      const loaded = await backup('named-empty-library-loaded.json', true)
      expect(loaded.gameId).toBe(saved.gameId); expect(loaded.slot).toEqual(saved.slot)
      await info.attach('named-empty-restored-chapter', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    for (const report of [
      () => info.attach('named-empty-author', { body: author + '\n' + namedBookmarkStory, contentType: 'text/plain' }),
      () => info.attach('named-empty-observations', { body: JSON.stringify({ backend, binary, container, observations, errors, lifecycle,
        archive: archive && { bytes: archive.length, sha256: createHash('sha256').update(archive).digest('hex'),
          files: files.map(file => file.name), emptyDirectory: { name: empty.name, size: empty.size, method: empty.method,
            compressedBytes: empty.packed.length, attributes: empty.attributes, madeBy: empty.madeBy } },
        scope: 'Unmodified original KAG, empty ZIP entry or native OPFS directory with no placeholder file, real Save menu navigation and first named bookmark, then library refresh/reopen and real Load with the same complete bookmark bytes. Directory drop uses a test-authored DragEvent/accessor; the real Choose Folder button calls a controlled native-picker slot with cancel then a real OPFS handle. Neither claims an OS file-manager gesture. The source tree is removed after library save and Stop, while a never-written sibling directory must survive library reopening.' }, null, 2), contentType: 'application/json' }),
      async () => info.attach('named-empty-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }),
    ]) try { await report() } catch (error) { failures.push(error) }
    try { await stop() } catch (error) { failures.push(error) }
    if (droppedDirectory) try { await removeImportDirectory(page, droppedDirectory) } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Named bookmark in an empty game directory or library cleanup failed', { cause: failures[0] })
  })
