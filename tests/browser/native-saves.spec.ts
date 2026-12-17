import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { expect, test } from '@playwright/test'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { saveBackupParts } from '../helpers/split-zip.ts'
import { kagGameLinkClick } from '../helpers/kag-game-controls.ts'
import { nativeSaveGameSource, nativeSaveStory, nativeSaveZipFiles, nativeSdkResult,
  nativeSdkSaveFiles, nativeSdkSaveReference, saveBytesDigest } from '../helpers/native-saves.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode/ZIP' : 'source/folder'}: native save files preserve KAG thumbnails, SDK macro bookmarks and restored player progress`, async ({ page }, info) => {
    test.setTimeout(180000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = [], imports: unknown[] = []
    let sequence = 0, folder: string | undefined
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const canvas = page.locator('#stage canvas[data-window-id]'), sdk = nativeSdkSaveFiles(),
      original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url)),
      utf16 = (text: string) => Buffer.from('\ufeff' + text, 'utf16le'),
      files = [
        { name: 'kag3_template.xp3', mimeType: 'application/octet-stream', buffer: original },
        { name: 'first.ks', mimeType: 'text/plain', buffer: utf16(nativeSaveStory) },
        { name: 'native-save-game.tjs', mimeType: 'text/plain', buffer: utf16(nativeSaveGameSource) },
        { name: 'AfterInit2.tjs', mimeType: 'text/plain', buffer: utf16(binary
          ? 'Scripts.compileStorage("native-save-game.tjs","savedata/native-save-game.cjs",false,true,false);Scripts.execStorage("savedata/native-save-game.cjs");'
          : 'Scripts.execStorage("native-save-game.tjs");') },
        ...['entry.ks', 'chapter.ks'].map((name) => ({ name, mimeType: 'text/plain', buffer: sdk.get(name)! })),
      ]
    const read = async (expression: string): Promise<string> => {
      const prefix = `native-save-read-${++sequence}:`
      await expect(page.locator('#evaluate')).toBeEnabled()
      await page.evaluate((source) => {
        const input = document.querySelector<HTMLInputElement>('#expression')!, button = document.querySelector<HTMLButtonElement>('#evaluate')!
        if (button.disabled) throw new Error('Native save observer is unavailable')
        input.focus({ preventScroll: true }); input.value = source; button.click()
      }, `${JSON.stringify(prefix)}+string(Scripts.eval(${JSON.stringify(expression)}))`)
      const output = page.locator('#logs p span').filter({ hasText: new RegExp('^' + prefix) }).last()
      await expect(output).toBeVisible({ timeout: 5000 })
      const value = ((await output.textContent()) ?? '').slice(prefix.length)
      if (observations.length < 160) observations.push({ expression, value })
      return value
    }
    const start = async () => {
      await page.locator('#files').setInputFiles(files)
      await expect(page.getByText('native-save-game-ready', { exact: true })).toBeVisible({ timeout: 30000 })
      const exit = page.locator('.leave-fullscreen')
      if (await exit.isVisible()) await exit.click()
      await expect(canvas).toHaveCount(1)
      await expect(page.locator('#status')).toHaveText('运行中')
    }
    const state = async (progress: number, visits: number) => {
      await expect.poll(() => read('nativeSaveState()'), { timeout: 15000 })
        .toBe(`${progress}|CHECKPOINT ${progress}|${visits}|*checkpoint|5|0`)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    }
    // Importing files leaves the current story page and its click protection
    // intact. Approach a repeated Save link through real pointer movement.
    const clickLink = kagGameLinkClick(page, read, observations)
    const download = async (mode: 'backup' | 'native', label: string): Promise<Buffer> => {
      await page.locator('#save-format').selectOption(mode)
      const pending = page.waitForEvent('download', { timeout: 10000 })
      await page.locator('#export-saves').click()
      const result = await pending
      expect(await result.failure()).toBeNull()
      const path = await result.path(); expect(path).not.toBeNull()
      const bytes = await readFile(path!)
      await info.attach(label, { body: bytes, contentType: mode === 'native' ? 'application/zip' : 'application/json' })
      observations.push({ exported: mode, name: result.suggestedFilename(), bytes: bytes.length, sha256: saveBytesDigest(bytes) })
      return bytes
    }
    const pause = async () => {
      await page.locator('#save-format').selectOption('native')
      await expect(page.locator('#import-saves')).toBeDisabled()
      await page.locator('#pause').click()
      await expect(page.locator('#status')).toHaveText('已暂停')
      await expect(page.locator('#import-saves')).toBeEnabled()
    }
    const resume = async () => {
      await page.locator('#pause').click()
      await expect(page.locator('#status')).toHaveText('运行中')
      await expect(page.locator('#import-saves')).toBeDisabled()
    }
    const importFiles = async (selected: { name: string; mimeType: string; buffer: Buffer }[],
      label: 'multiple-raw-native-files' | 'single-native-ZIP') => {
      const marker = page.locator('#logs p span').filter({ hasText: /^存档已导入/ }), before = await marker.count(),
        choosing = page.waitForEvent('filechooser', { timeout: 5000 })
      await page.locator('#import-saves').click()
      const chooser = await choosing
      expect(await chooser.element().getAttribute('id')).toBe('native-save-files')
      await chooser.setFiles(selected)
      if (label === 'single-native-ZIP') {
        // Both the ZIP and ZIPX runs include notes/. Leave the files
        // untouched until the player confirms the root in the same panel.
        expect(selected).toHaveLength(1)
        expect(selected[0]!.name).toMatch(/\.zipx?$/i)
        await expect(page.locator('#save-zip-panel')).toBeVisible()
        await expect(page.getByLabel('ZIP 内的存档目录', { exact: true })).toHaveValue('')
        await expect(marker).toHaveCount(before)
        await page.locator('#import-save-zip-directory').click()
        await expect(page.locator('#save-zip-panel')).toBeHidden()
      }
      await expect(marker).toHaveCount(before + 1)
      imports.push({ mode: label, files: selected.map((file) => ({ name: file.name, bytes: file.buffer.length, sha256: saveBytesDigest(file.buffer) })) })
      await expect(page.locator('#status')).toHaveText('已暂停')
    }
    try {
      expect(saveBytesDigest(original)).toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
      await start(); await state(7, 1)
      await clickLink(0, '*save'); await state(7, 2)
      expect(await read('nativeStoredState()')).toBe('7|*checkpoint')
      const dataPath = (await read('System.dataPath')).replace(/^game:\/\/\.\//, ''),
        backupBytes = await download('backup', 'native-all-files-before.json'),
        backup = JSON.parse(backupBytes.toString()) as { files: { path: string; base64: string }[] },
        zip = await download('native', 'native-data-directory-original.zip'), entries = nativeSaveZipFiles(zip),
        expected = new Map(backup.files.filter((file) => file.path.startsWith(dataPath))
          .map((file) => [file.path.slice(dataPath.length), Buffer.from(file.base64, 'base64')]))
      expect(dataPath).toBe('savedata/')
      expect(backup.files.some((file) => file.path === 'outside-native.txt')).toBe(true)
      expect([...entries.keys()].sort()).toEqual([...expected.keys()].sort())
      for (const [name, bytes] of entries) expect(bytes.equals(expected.get(name)!)).toBe(true)
      expect(entries.has('outside-native.txt')).toBe(false)
      expect([...entries.keys()].some((name) => name.startsWith('savedata/'))).toBe(false)
      const bookmark = entries.get('migration0.bmp'), notes = entries.get('notes/player.txt')
      expect(bookmark).toBeDefined(); expect(notes).toBeDefined()
      expect([...notes!.subarray(0, 5)]).toEqual([0xfe, 0xfe, 2, 0xff, 0xfe])
      expect(notes!.readBigUInt64LE(5)).toBe(BigInt(notes!.length - 21))
      const noteText = inflateSync(notes!.subarray(21), { maxOutputLength: 1024 })
      expect(notes!.readBigUInt64LE(13)).toBe(BigInt(noteText.length))
      expect(noteText.equals(Buffer.from('native-sidecar:7\r\n', 'utf16le'))).toBe(true)
      expect(bookmark!.toString('ascii', 0, 2)).toBe('BM')
      const bmpBytes = 54 + 64 * 3 * 48
      expect([bookmark!.readUInt32LE(2), bookmark!.readUInt32LE(10), bookmark!.readInt32LE(18),
        bookmark!.readInt32LE(22), bookmark!.readUInt16LE(28)]).toEqual([bmpBytes, 54, 64, 48, 24])
      expect(bookmark!.length).toBeGreaterThan(bmpBytes + 2)
      expect([...bookmark!.subarray(bmpBytes, bmpBytes + 2)]).toEqual([255, 254])
      const payload = bookmark!.subarray(bmpBytes).toString('utf16le')
      expect(payload).toContain('nativeProgress'); expect(payload).toContain('*checkpoint')
      await info.attach('native-kag-bookmark-payload.txt', { body: payload, contentType: 'text/plain' })
      if (binary) expect(entries.get('native-save-game.cjs')!.toString('ascii', 0, 4)).toBe('TJS2')

      // Overwrite the actual slot before import: merely changing live f would
      // not distinguish restoration from reading the old database entry.
      await clickLink(1, '*change'); await state(99, 3)
      await clickLink(0, '*save'); await state(99, 4)
      expect(await read('nativeStoredState()')).toBe('99|*checkpoint')
      const newer = nativeSaveZipFiles(await download('native', 'native-before-cancelled-import.zip')),
        format = binary ? 'backup' : 'native', inputId = binary ? 'save-file' : 'native-save-files',
        previous = binary
          ? { name: 'previous-progress.json', mimeType: 'application/json', buffer: backupBytes }
          : { name: 'migration0.bmp', mimeType: 'image/bmp', buffer: bookmark! },
        imported = page.locator('#logs p span').filter({ hasText: /^存档已导入/ }), importCount = await imported.count(),
        choosePrevious = async () => {
          await page.locator('#save-format').selectOption(format)
          const pending = page.waitForEvent('filechooser', { timeout: 5000 })
          await page.locator('#import-saves').click()
          const chooser = await pending
          expect(await chooser.element().getAttribute('id')).toBe(inputId)
          return chooser
        }
      // A choice belongs to this pause, not every later pause of the same
      // game. Playwright retains the real chooser while the player resumes.
      await pause()
      const oldChooser = await choosePrevious()
      await resume(); await state(99, 4); await pause()
      await oldChooser.setFiles(previous)
      await expect(page.locator('#export-saves')).toBeEnabled()
      expect(nativeSaveZipFiles(await download('native', 'native-after-retired-picker.zip'))).toEqual(newer)
      await expect(imported).toHaveCount(importCount)

      // Hold only this actual File's read result. No bytes, save transaction,
      // or VM calls are replaced; a larger file can finish after Resume.
      await page.evaluate(({ id, text }) => {
        const global = window as typeof window & { __saveImportRead?: { entered: boolean; release(): void; dispose(): void } },
          input = document.getElementById(id) as HTMLInputElement
        let release!: () => void, restore = () => {}
        const held = new Promise<void>((resolve) => { release = resolve })
        const change = () => {
          const file = input.files?.[0]
          if (!file) throw new Error('Expected the selected save File')
          const method = text ? 'text' : 'arrayBuffer', old = Object.getOwnPropertyDescriptor(file, method),
            read = file[method].bind(file)
          restore = () => { if (old) Object.defineProperty(file, method, old); else Reflect.deleteProperty(file, method) }
          Object.defineProperty(file, method, { configurable: true, value: async () => {
            const bytes = await read()
            state.entered = true
            await held
            return bytes
          } })
        }
        const state = { entered: false,
          release() { restore(); release() },
          dispose() { input.removeEventListener('change', change, true); restore(); release() } }
        input.addEventListener('change', change, { capture: true, once: true })
        global.__saveImportRead = state
      }, { id: inputId, text: binary })
      await (await choosePrevious()).setFiles(previous)
      await expect.poll(() => page.evaluate(() => (window as typeof window & { __saveImportRead?: { entered: boolean } }).__saveImportRead?.entered)).toBe(true)
      await expect(page.locator('#export-saves')).toBeDisabled()
      await resume(); await state(99, 4)
      await page.locator('#pause').click(); await expect(page.locator('#status')).toHaveText('已暂停')
      await expect(page.locator('#import-saves')).toBeDisabled()
      await page.evaluate(() => (window as typeof window & { __saveImportRead?: { release(): void } }).__saveImportRead?.release())
      await expect(page.locator('#import-saves')).toBeEnabled()
      expect(nativeSaveZipFiles(await download('native', 'native-after-retired-read.zip'))).toEqual(newer)
      await expect(imported).toHaveCount(importCount)
      imports.push({ cancelled: format, points: ['device selection', 'selected File read'],
        sameGame: true, storedChapter: 99, unchangedFiles: [...newer.keys()] })
      await resume(); await state(99, 4)
      expect(await read('nativeStoredState()')).toBe('99|*checkpoint')
      await pause()
      await importFiles([
        { name: 'migration0.bmp', mimeType: 'image/bmp', buffer: bookmark! },
        { name: 'sdk-bookmark.tjs', mimeType: 'application/octet-stream', buffer: sdk.get('native-bookmark.tjs')! },
      ], 'multiple-raw-native-files')
      const restoredBytes = nativeSaveZipFiles(await download('native', 'native-after-raw-import.zip'))
      expect(restoredBytes.get('migration0.bmp')!.equals(bookmark!)).toBe(true)
      expect(restoredBytes.get('sdk-bookmark.tjs')!.equals(sdk.get('native-bookmark.tjs')!)).toBe(true)
      await resume(); await state(99, 4)
      expect(await read('nativeStoredState()')).toBe('7|*checkpoint')
      await clickLink(2, '*load'); await state(7, 5)
      await clickLink(3, '*sdk'); await state(7, 6)
      expect(await read('nativeSdkResult')).toBe(nativeSdkResult)

      // A fresh Worker must use the imported file; game startup initializes f
      // to7, so change it back to99 before invoking the original load tag.
      await page.reload(); await start(); await state(7, 1)
      await clickLink(1, '*change'); await state(99, 2)
      await clickLink(2, '*load'); await state(7, 3)
      await clickLink(3, '*sdk'); await state(7, 4)
      expect(await read('nativeSdkResult')).toBe(nativeSdkResult)

      await clickLink(1, '*change'); await state(99, 5)
      await clickLink(0, '*save'); await state(99, 6)
      expect(await read('nativeStoredState()')).toBe('99|*checkpoint')
      await pause()
      if (binary) await importFiles([{ name: backend === 'asyncify' ? 'native-data.zipx' : 'native-data.zip', mimeType: 'application/zip', buffer: zip }], 'single-native-ZIP')
      else {
        folder = await mkdtemp(join(tmpdir(), 'krkr-native-save-'))
        const selectedRoot = join(folder, 'original-data-directory')
        for (const [name, bytes] of entries) {
          const path = join(selectedRoot, name)
          await mkdir(dirname(path), { recursive: true }); await writeFile(path, bytes)
        }
        const marker = page.locator('#logs p span').filter({ hasText: /^存档已导入/ }), before = await marker.count(),
          choosing = page.waitForEvent('filechooser', { timeout: 5000 })
        await page.locator('#choose-native-save-folder').click()
        const chooser = await choosing
        expect(await chooser.element().getAttribute('id')).toBe('native-save-folder')
        await chooser.setFiles(selectedRoot, { timeout: 15000 })
        await expect(marker).toHaveCount(before + 1)
        imports.push({ mode: 'real-folder', topDirectory: 'original-data-directory', relativeFiles: [...entries.keys()] })
      }
      const after = nativeSaveZipFiles(await download('native', 'native-after-container-import.zip'))
      for (const name of ['migration0.bmp', 'notes/player.txt']) expect(after.get(name)!.equals(entries.get(name)!)).toBe(true)
      expect([...after.keys()].some((name) => name.startsWith('original-data-directory/'))).toBe(false)
      await resume(); await state(99, 6)
      expect(await read('nativeStoredState()')).toBe('7|*checkpoint')
      expect(await read('[].load(System.dataPath+"notes/player.txt")[0]')).toBe('native-sidecar:7')
      expect(await read('[].load("outside-native.txt")[0]')).toBe('outside-data-directory')

      await clickLink(0, '*save'); await state(99, 7)
      expect(await read('nativeStoredState()')).toBe('99|*checkpoint')
      await pause()
      const wrapped = distributionZip([
        ...Array.from(entries, ([name, bytes]) => member('旧版/SaveData/' + name, bytes)),
        member('旧版/SaveData.old/migration0.bmp', 'different slot'),
        member('旧版/Assets/scene.txt', 'game content'),
      ])
      const chooseDirectory = async (mainImport = false, split = false) => {
        const marker = page.locator('#logs p span').filter({ hasText: /^存档已导入/ }), before = await marker.count()
        const prefix = split ? 'volume' : mainImport ? 'main' : 'directory'
        const beforeWrapped = nativeSaveZipFiles(await download('native', `before-${prefix}-wrapped-import.zip`))
        const choosing = page.waitForEvent('filechooser')
        if (mainImport) await page.locator('#import-saves').click()
        else await page.getByRole('button', { name: '从 ZIP 中选择存档目录' }).click()
        const chooser = await choosing
        expect(await chooser.element().getAttribute('id')).toBe(mainImport ? 'native-save-files' : 'save-directory-zip')
        if (!mainImport) expect(await chooser.element().getAttribute('accept')).toContain('.zipx')
        if (split) {
          expect(chooser.isMultiple()).toBe(true)
          const parts = saveBackupParts(wrapped, 'bytes')
          await chooser.setFiles(parts.map(({ path, bytes }) => ({ name: path, mimeType: 'application/octet-stream', buffer: bytes })))
          imports.push({ parts: parts.map(part => ({ name: part.path, sha256: saveBytesDigest(part.bytes) })) })
          await expect(page.locator('#save-zip-summary')).toContainText('3 卷')
        } else await chooser.setFiles({ name: backend === 'asyncify' ? '旧版备份.zipx' : '旧版备份.zip', mimeType: 'application/zip', buffer: wrapped })
        await expect(page.locator('#save-zip-panel')).toBeVisible()
        await expect(marker).toHaveCount(before)
        expect(nativeSaveZipFiles(await download('native', `${prefix}-${mainImport ? 'import' : 'picker'}-still-unmodified.zip`)))
          .toEqual(beforeWrapped)
        const selector = page.getByLabel('ZIP 内的存档目录', { exact: true })
        await selector.selectOption('旧版/')
        await selector.selectOption('旧版/SaveData/')
        await expect(page.locator('#save-zip-summary')).toContainText(`共 ${entries.size} 个文件`)
      }
      await chooseDirectory()
      await resume()
      await expect(page.locator('#save-zip-panel')).toBeHidden()
      expect(await read('nativeStoredState()')).toBe('99|*checkpoint')
      await pause(); await chooseDirectory(true)
      const marker = page.locator('#logs p span').filter({ hasText: /^存档已导入/ }), before = await marker.count()
      await page.getByRole('button', { name: '导入此目录' }).click()
      await expect(marker).toHaveCount(before + 1)
      const selected = nativeSaveZipFiles(await download('native', 'selected-save-directory.zip'))
      expect(selected.get('migration0.bmp')).toEqual(bookmark)
      expect(selected.get('notes/player.txt')).toEqual(entries.get('notes/player.txt'))
      expect([...selected.keys()].some((name) => name.startsWith('旧版/'))).toBe(false)
      imports.push({ mode: 'main-import-selected-desktop-backup-directory', directory: '旧版/SaveData/', sha256: saveBytesDigest(wrapped) })
      await resume()
      expect(await read('nativeStoredState()')).toBe('7|*checkpoint')
      // Re-save the live 99 before importing the three physical volumes.
      // A successful earlier one-file import cannot satisfy this readback.
      await clickLink(0, '*save'); await state(99, 8)
      expect(await read('nativeStoredState()')).toBe('99|*checkpoint')
      await pause(); await chooseDirectory(true, true)
      const beforeParts = await marker.count()
      await page.locator('#import-save-zip-directory').click()
      await expect(marker).toHaveCount(beforeParts + 1)
      const fromParts = nativeSaveZipFiles(await download('native', 'selected-volume-directory.zip'))
      expect(fromParts).toEqual(selected)
      await resume()
      expect(await read('nativeStoredState()')).toBe('7|*checkpoint')
      if (binary) {
        // Preserve local options and sidecars when repairing only the KAG
        // slot. The same named slot in another directory is not a candidate.
        await clickLink(0, '*save'); await state(99, 9)
        expect(await read('nativeStoredState()')).toBe('99|*checkpoint')
        await pause()
        const current = nativeSaveZipFiles(await download('native', 'before-single-slot.zip'))
        expect(current.get('notes/player.txt')).not.toEqual(notes)
        const packed = distributionZip([
          member('Saves/migration0.bmp', bookmark!),
          member('saves/notes/player.txt', notes!),
          ...Array.from({ length: 42 }, (_, index) => member('Saves/Other/' + index + '.kdt', 'unused')),
          member('Other/migration0.bmp', 'wrong slot'),
        ])
        const parts = saveBackupParts(packed, backend === 'asyncify' ? 'zipx' : 'zip')
        const choosing = page.waitForEvent('filechooser')
        await page.locator('#import-saves').click()
        await (await choosing).setFiles(parts.map(({ path, bytes }) => ({ name: path, mimeType: 'application/octet-stream', buffer: bytes })))
        const directory = page.getByLabel('ZIP 内的存档目录', { exact: true }), pick = page.locator('#save-file-selection'),
          apply = page.getByRole('button', { name: '导入所选文件', exact: true }),
          slotChoice = pick.getByRole('checkbox', { name: 'migration0.bmp', exact: true })
        await directory.selectOption('Saves/')
        await page.getByRole('button', { name: '挑选存档文件', exact: true }).click()
        await expect(apply).toBeDisabled()
        await expect(pick.getByRole('checkbox')).toHaveCount(20)
        await slotChoice.check()
        await pick.getByRole('button', { name: '下一页', exact: true }).click()
        await expect(slotChoice).toHaveCount(0)
        await pick.getByRole('button', { name: '上一页', exact: true }).click()
        await expect(slotChoice).toBeChecked()
        await directory.selectOption('Saves/Other/')
        await expect(apply).toBeDisabled()
        await directory.selectOption('Saves/')
        await expect(slotChoice).not.toBeChecked()
        await pick.getByRole('searchbox').fill('MIGRATION')
        await expect(pick.getByRole('checkbox')).toHaveCount(1)
        await pick.getByRole('button', { name: '全选匹配项' }).click()
        await expect(page.locator('#save-zip-summary')).toContainText('已选 1 / 44 个文件')
        await pick.getByRole('searchbox').fill('')
        await expect(slotChoice).toBeChecked()
        await info.attach('single-slot-selection', { body: await pick.screenshot(), contentType: 'image/png' })
        const beforeOne = await marker.count()
        await apply.click()
        await expect(marker).toHaveCount(beforeOne + 1)
        const repaired = nativeSaveZipFiles(await download('native', 'after-single-slot.zip'))
        expect(repaired).toEqual(new Map(current).set('migration0.bmp', bookmark!))
        await resume()
        expect(await read('nativeStoredState()')).toBe('7|*checkpoint')
        expect(await read('[].load(System.dataPath+"notes/player.txt")[0]')).toBe('native-sidecar:99')
      }
      await page.reload(); await start(); await state(7, 1)
      await clickLink(1, '*change'); await state(99, 2)
      await clickLink(2, '*load'); await state(7, 3)
      await canvas.scrollIntoViewIfNeeded({ timeout: 5000 })
      await info.attach('native-restored-kag.png', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await clickLink(4, '*finish')
      await expect(page.getByText('native-save-story-finished:7', { exact: true })).toBeVisible()
      await expect.poll(() => read('nativeSaveState()')).toBe('7|FINISHED|3|*finish|0|0')
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try {
      await page.evaluate(() => {
        const global = window as typeof window & { __saveImportRead?: { dispose(): void } }
        global.__saveImportRead?.dispose(); delete global.__saveImportRead
      })
    } catch (error) { failures.push(error) }
    try {
      await info.attach('native-save-observations.json', { body: JSON.stringify({ backend, binary, observations, imports, errors,
        sdkReference: nativeSdkSaveReference, scope: 'Original KAG Window save/load tags use real link clicks, including slot overwrite, paused native-file/container import and refresh. Fixed original SDK bytes independently restore a KAGParser macro/call snapshot through a game link; this is not claimed to be a Windows MainWindow save.' }, null, 2), contentType: 'application/json' })
      await info.attach('native-save-story.ks', { body: nativeSaveStory, contentType: 'text/plain' })
      await info.attach('native-save-log.txt', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
    } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    try { if (folder) await rm(folder, { recursive: true, force: true }) }
    catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Native save migration or cleanup failed', { cause: failures[0] })
  })
