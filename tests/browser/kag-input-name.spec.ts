import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { inputNameSource, inputNameStory } from '../helpers/kag-input-name.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: original KAG replaces a default hero name and restores its saved chapter`, async ({ page }, info) => {
    test.setTimeout(180000)
    const failures: unknown[] = [], observations: unknown[] = [], errors: string[] = [],
      { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 }),
      canvas = page.locator('#stage canvas[data-window-id]'),
      original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url))
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const ready = async () => {
      await expect(page.getByText('input-name-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      const exit = page.locator('.leave-fullscreen'); if (await exit.isVisible()) await exit.click()
      await expect(canvas).toHaveCount(1)
      await expect.poll(() => read('inputNameState()'), { timeout: 15000 }).toBe('DEFAULT||0|*menu|2|0')
    }, chapter = (name: string, visits: number) => expect.poll(() => read('inputNameState()'), { timeout: 15000 })
      .toBe(`${name}|HELLO ${name}|${visits}|*chapter|3|0`),
      typeName = async (caption: string, initial: string, replacement: string, confirm = true) => {
        const dialog = page.getByRole('dialog', { name: caption, exact: true }), input = dialog.getByLabel('输入内容', { exact: true })
        await expect(dialog).toBeVisible(); await expect(input).toHaveValue(initial); await expect(input).toBeFocused()
        const selection = await input.evaluate((node: HTMLInputElement) => [node.selectionStart, node.selectionEnd])
        expect(selection).toEqual([0, initial.length])
        // Actual character keys replace the initially selected name. Do not
        // use fill(), a scripted selection, or Select All to prepare this edit.
        await page.keyboard.type(replacement)
        await expect(input).toHaveValue(replacement)
        observations.push({ caption, initial, replacement, selection, confirm })
        await info.attach(`name-dialog-${observations.length}`, { body: await dialog.screenshot({ timeout: 5000 }), contentType: 'image/png' })
        await page.keyboard.press(confirm ? 'Enter' : 'Escape', { delay: 150 })
        await expect(dialog).toHaveCount(0)
      }, backup = async (label: string) => {
        await page.locator('#save-format').selectOption('backup')
        const waiting = page.waitForEvent('download', { timeout: 10000 })
        await page.locator('#export-saves').click()
        const download = await waiting; expect(await download.failure()).toBeNull()
        const path = await download.path(); expect(path).not.toBeNull()
        const bytes = await readFile(path!), data = JSON.parse(bytes.toString()) as { files: { path: string; base64: string }[] },
          file = data.files.find(file => file.path === 'savedata/inputhero0.kdt')
        expect(file).toBeDefined()
        const slot = Buffer.from(file!.base64, 'base64')
        expect(slot.toString('utf16le')).toContain('ALICE'); expect(slot.toString('utf16le')).toContain('*chapter')
        if (binary) {
          const observer = data.files.find(file => file.path === 'savedata/input-name.cjs')
          expect(observer).toBeDefined(); expect(Buffer.from(observer!.base64, 'base64').toString('ascii', 0, 4)).toBe('TJS2')
        }
        await info.attach(label, { body: bytes, contentType: 'application/json' })
        return slot
      }
    try {
      expect(createHash('sha256').update(original).digest('hex')).toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
      const wide = (source: string) => Buffer.from('\ufeff' + source, 'utf16le')
      await page.locator('#files').setInputFiles([
        { name: 'kag3_template.xp3', mimeType: 'application/octet-stream', buffer: original },
        { name: 'first.ks', mimeType: 'text/plain', buffer: wide(inputNameStory) },
        { name: 'input-name.tjs', mimeType: 'text/plain', buffer: wide(inputNameSource) },
        { name: 'AfterInit2.tjs', mimeType: 'text/plain', buffer: wide(binary
          ? 'Scripts.compileStorage("input-name.tjs","savedata/input-name.cjs",false,true,false);Scripts.execStorage("savedata/input-name.cjs");'
          : 'Scripts.execStorage("input-name.tjs");') },
      ])
      await ready()
      await clickLink(0, '*name'); await typeName('Hero name', 'DEFAULT', 'ALICE'); await chapter('ALICE', 1)
      await clickLink(0, '*save'); await chapter('ALICE', 2)
      expect(await read('inputNameStored()')).toBe('ALICE|*chapter')
      const saved = await backup('input-name-saved.json')
      await clickLink(1, '*rename'); await typeName('Rename hero', 'ALICE', 'BOB'); await chapter('BOB', 3)
      await clickLink(2, '*load'); await chapter('ALICE', 4)
      await clickLink(1, '*rename'); await typeName('Rename hero', 'ALICE', 'CANCELLED', false); await chapter('ALICE', 5)
      expect((await backup('input-name-after-cancel.json')).equals(saved)).toBe(true)
      await info.attach('input-name-before-restart-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      await page.locator('#clear-log').click(); await expect(page.getByText('input-name-ready', { exact: true })).toHaveCount(0)
      await page.locator('#restart').click(); await ready()
      await clickLink(1, '*load'); await chapter('ALICE', 1)
      expect(await read('inputNameStored()')).toBe('ALICE|*chapter')
      expect((await backup('input-name-after-restart.json')).equals(saved)).toBe(true)
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    for (const report of [
      () => info.attach('input-name-author-source', { body: inputNameSource + '\n' + inputNameStory, contentType: 'text/plain' }),
      async () => info.attach('input-name-observations', { body: JSON.stringify({ backend, binary, observations, errors,
        logs: await page.locator('#logs').innerText(),
        scope: 'Original KAG input tag, real dialog typing/Enter/Escape and story hyperlinks. Default text must be initially selected; typing ALICE reaches an exact-name branch. Native KAG Save/Load and fresh restart retain the same bookmark bytes. No VM evaluation occurs while a modal input is active.' }, null, 2), contentType: 'application/json' }),
    ]) try { await report() } catch (error) { failures.push(error) }
    try { await page.keyboard.up('Enter'); await page.keyboard.up('Escape') } catch (error) { failures.push(error) }
    try {
      const modalStop = page.locator('.game-system-dialog').getByRole('button', { name: '停止游戏', exact: true })
      if (await modalStop.isVisible()) await modalStop.click({ timeout: 5000 })
      else if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Original KAG input name or cleanup failed', { cause: failures[0] })
  })
