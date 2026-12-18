import { readFile } from 'node:fs/promises'
import { test, expect } from '../helpers/library-browser.ts'
import { nativeSaveZipFiles } from '../helpers/native-saves.ts'
import { saveTransferGame } from '../helpers/save-transfer-game.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'

interface Backup { gameId: string; files: Array<{ path: string; base64: string }> }

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(backend + (binary ? '/bytecode' : '/source') + ' restores a KAG chapter and an adjacent game file without moving or replacing other slots',
    async ({ page }, info) => {
      test.setTimeout(180000)
      const observations: unknown[] = [], errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      await page.goto('/?backend=' + backend)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      const game = await saveTransferGame('new', binary), slot = game.dataDirectory + 'portable0.kdt',
        gallery = game.root + 'gallery-state.txt', notes = game.dataDirectory + 'notes/player.txt',
        title = 'Restore original paths ' + backend + ' ' + binary,
        item = page.locator('.library-game').filter({ has: page.getByRole('heading', { name: title, exact: true }) }),
        { read, clickLink } = kagGameControls(page, observations),
        pick = page.locator('#choose-exact-backup'), panel = page.locator('#save-zip-panel'),
        confirm = page.getByRole('button', { name: '导入所选文件', exact: true }),
        imported = page.locator('#logs p span').filter({ hasText: /^存档已导入/ })
      const ready = async () => {
        await expect(page.getByText('save-transfer-ready:new', { exact: true })).toBeVisible({ timeout: 45000 })
        const exit = page.locator('.leave-fullscreen')
        if (await exit.isVisible()) await exit.click()
        await expect.poll(() => read('transferState()')).toBe('new|0|EDITION new|1|*choice|3|0')
        await expect(pick).toBeDisabled()
      }
      const chapter = (value: number, visits: number) => expect.poll(() => read('transferState()'))
        .toBe(['new', value, 'VALUE ' + value, visits, '*checkpoint', 2, 0].join('|'))
      const write = async (value: number) => {
        await clickLink(value === 7 ? 0 : 1, value === 7 ? '*seven' : '*ninety')
        await chapter(value, 2)
        await clickLink(0, '*save')
        await chapter(value, 3)
        expect(await read('transferStored()')).toBe(value + '|*checkpoint')
        expect(await read(`(function(){var p=System.exePath+"gallery-state.txt";
          ["art-${value}"].save(p,"utf-8");return [].load(p).join("");})()`)).toBe('art-' + value)
      }
      const backup = async (name: string) => {
        const pending = page.waitForEvent('download')
        await page.locator('#export-saves').click()
        const download = await pending, bytes = await readFile((await download.path())!)
        await info.attach(name, { contentType: 'application/json', body: bytes })
        return { name, buffer: bytes, mimeType: 'application/json' }
      }
      const subset = async (original: Backup, native: boolean) => {
        const format = page.locator('#save-format')
        await format.selectOption(native ? 'native' : 'backup')
        await page.locator('#choose-export-files').click()
        const files = page.locator('#export-file-selection'), search = files.getByRole('searchbox')
        await search.fill('portable0')
        await files.getByRole('checkbox', { name: native ? 'portable0.kdt' : slot, exact: true }).check()
        await search.fill('gallery-state')
        if (native) await expect(files.getByRole('checkbox')).toHaveCount(0)
        else await files.getByRole('checkbox', { name: gallery, exact: true }).check()
        await search.clear()
        await expect(files.getByRole('checkbox', { name: native ? 'notes/player.txt' : notes, exact: true })).not.toBeChecked()
        const pending = page.waitForEvent('download')
        await page.locator('#export-selected').click()
        const download = await pending
        expect(await download.failure()).toBeNull()
        const buffer = await readFile((await download.path())!)
        const name = native ? 'chapter-99.zip' : 'chapter-7.json', mimeType = native ? 'application/zip' : 'application/json'
        await info.attach(name, { contentType: mimeType, body: buffer })
        if (native) {
          const archive = nativeSaveZipFiles(buffer)
          expect([...archive.keys()]).toEqual(['portable0.kdt'])
          expect(archive.get('portable0.kdt')!.toString('base64')).toBe(original.files.find(f => f.path === slot)!.base64)
        } else expect(JSON.parse(buffer.toString())).toEqual({ ...original,
          files: original.files.filter(file => file.path === slot || file.path === gallery) })
        await expect(files).toBeHidden()
        await format.selectOption('backup')
        return { name, buffer, mimeType }
      }
      const restore = async (file: { name: string; buffer: Buffer; mimeType: string }, count: number) => {
        const native = file.name.endsWith('.zip')
        await page.locator('#save-format').selectOption(native ? 'native' : 'backup')
        await page.locator('#pause').click()
        const pending = page.waitForEvent('filechooser')
        await page.locator('#import-saves').click()
        const chooser = await pending
        expect(await chooser.element().getAttribute('id')).toBe(native ? 'native-save-files' : 'save-file')
        await chooser.setFiles(file)
        await expect(imported).toHaveCount(count)
        await page.locator('#pause').click()
        await expect(page.locator('#status')).toHaveText('运行中')
      }
      const reopen = async () => {
        await page.locator('#stop').click()
        await expect(page.locator('#status')).toHaveText('待机')
        await expect(page.locator('#stage canvas[data-window-id]')).toHaveCount(0)
        await page.reload()
        await item.getByRole('button', { name: '启动', exact: true }).click()
        await ready()
      }
      const choose = async () => {
        const pending = page.waitForEvent('filechooser')
        await pick.click()
        const chooser = await pending
        expect(await chooser.element().getAttribute('id')).toBe('save-exact-backup')
        return chooser
      }
      try {
        await page.locator('#project-mode').selectOption('auto')
        await page.locator('#files').setInputFiles({ name: 'release.zip', mimeType: 'application/zip', buffer: game.bytes })
        await ready()
        await write(7)
        const saved = await backup('original.json'), original = JSON.parse(saved.buffer.toString()) as Backup
        const selectedSeven = await subset(original, false)
        await page.locator('#library-title').fill(title)
        await page.locator('#save-library').click()
        await expect(item).toBeVisible()
        await expect(page.locator('#cancel-library')).toBeHidden()
        await reopen()
        await write(99)
        const latest = JSON.parse((await backup('new-progress.json')).buffer.toString()) as Backup
        expect(latest.gameId).toBe(original.gameId)
        const selectedNinetyNine = await subset(latest, true)
        const content = (state: Backup, path: string) => state.files.find(file => file.path === path)!.base64
        for (const path of [slot, gallery, notes]) expect(content(latest, path)).not.toBe(content(original, path))

        await page.locator('#pause').click()
        const retired = await choose()
        await page.locator('#pause').click()
        await expect(page.locator('#status')).toHaveText('运行中')
        await page.locator('#pause').click()
        await expect(pick).toBeEnabled()
        await retired.setFiles(saved)
        await expect(panel).toBeHidden()
        await expect(imported).toHaveCount(0)
        const foreign = { ...original, gameId: 'other' }
        await (await choose()).setFiles({ ...saved, buffer: Buffer.from(JSON.stringify(foreign)) })
        await expect(page.locator('#logs .error').last()).toContainText('另一组游戏文件')
        await expect(panel).toBeHidden()
        await page.locator('#clear-log').click()

        await (await choose()).setFiles(saved)
        await expect(panel).toHaveAccessibleName('按原路径恢复本游戏备份')
        await expect(page.locator('#save-zip-directory')).toBeHidden()
        await expect(confirm).toBeDisabled()
        const filter = panel.getByRole('searchbox')
        await filter.fill('PORTABLE0')
        await panel.getByRole('checkbox', { name: slot, exact: true }).check()
        await filter.fill('gallery-state')
        await panel.getByRole('checkbox', { name: gallery, exact: true }).check()
        await filter.clear()
        await expect(panel.getByRole('checkbox', { name: notes, exact: true })).not.toBeChecked()
        await expect(page.locator('#save-zip-summary')).toContainText('已选 2 /')
        await expect(page.locator('#evaluate')).toBeDisabled()
        await confirm.click()
        await expect(imported).toHaveCount(1)
        await expect(panel).toBeHidden()
        const after = JSON.parse((await backup('restored.json')).buffer.toString()) as Backup
        expect(after).toEqual({ ...latest, files: latest.files.map(file => [slot, gallery].includes(file.path)
          ? { ...file, base64: content(original, file.path) } : file) })
        await page.locator('#pause').click()
        await chapter(99, 3)
        await clickLink(1, '*load')
        await chapter(7, 4)
        await reopen()
        await clickLink(2, '*load')
        await chapter(7, 2)
        expect(await read('transferNotes()')).toBe('notes:99')
        expect(await read('[].load(System.exePath+"gallery-state.txt").join("")')).toBe('art-7')
        await expect(page.locator('#logs .error')).toHaveCount(0)
        // After a reload the log is empty. Both imports below use the
        // downloads produced by this actual game, including its live KAG slot.
        await restore(selectedNinetyNine, 1)
        expect(await read('transferStored()')).toBe('99|*checkpoint')
        await clickLink(1, '*load')
        await chapter(99, 3)
        await restore(selectedSeven, 2)
        expect(await read('transferStored()')).toBe('7|*checkpoint')
        await clickLink(1, '*load')
        await chapter(7, 4)
        expect(await read('transferNotes()')).toBe('notes:99')
        await expect(page.locator('#logs .error')).toHaveCount(0)
        await reopen()
        await clickLink(2, '*load')
        await chapter(7, 2)
        expect(await read('transferNotes()')).toBe('notes:99')
        expect(await read('[].load(System.exePath+"gallery-state.txt").join("")')).toBe('art-7')
        await expect(page.locator('#logs .error')).toHaveCount(0)
        expect(errors).toEqual([])
      } finally {
        await info.attach('exact-restore', { body: JSON.stringify({ slot, gallery, notes, observations, errors }),
          contentType: 'application/json' })
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
      }
    })
