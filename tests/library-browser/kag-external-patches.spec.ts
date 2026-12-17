import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect } from '../helpers/library-browser.ts'
import { combinedLauncherDistribution, combinedLauncherPaths, combinedLauncherStory } from '../helpers/combined-launcher.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) for (const packaged of [false, true])
  test(`${backend}/${binary ? 'bytecode observer' : 'source observer'}: original KAG chooses the selected external patch2 story${packaged ? ' from ZIP updates' : ''} and preserves it with its bookmark after library refresh`, async ({ page }, info) => {
    test.setTimeout(150000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = [],
      { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 }),
      fixture = await combinedLauncherDistribution(binary), wide = (text: string) => Buffer.from('\ufeff' + text, 'utf16le'),
      lowerStory = combinedLauncherStory.replace('LAUNCHER READY', 'LOWER EXTERNAL PATCH').replace('PATCH ROUTE ', 'LOWER ROUTE '),
      upperStory = combinedLauncherStory.replace('LAUNCHER READY', 'EXTERNAL PATCH TWO').replace('PATCH ROUTE ', 'PATCH TWO ROUTE '),
      skippedStory = combinedLauncherStory.replace('LAUNCHER READY', 'UNUSED PATCH FOUR').replace('PATCH ROUTE ', 'UNUSED FOUR ROUTE '),
      lower = xp3Fixture({ 'first.ks': wide(lowerStory), 'external-only.tjs': wide('"external-one"') }, { compressed: true }),
      upper = xp3Fixture({ 'first.ks': wide(upperStory), 'winner.tjs': wide('"external-two"') }, { compressed: true }),
      skipped = xp3Fixture({ 'first.ks': wide(skippedStory), 'winner.tjs': wide('"external-four"') }, { compressed: true }),
      updates = packaged ? [
        { name: 'Routes.zip', mimeType: 'application/zip', buffer: distributionZip([
          member('Other/patch2.xp3', skipped.bytes), member('中文/patch2.xp3.002', upper.bytes.subarray(9)),
          member('中文/patch2.xp3.001', upper.bytes.subarray(0, 9)), member('private.tjs', '42'),
          member('Tools/startup.tjs', 'throw "Wrong project";'),
        ]) },
        { name: 'Update.zipx', mimeType: 'application/zip', buffer: distributionZip([
          member('Files/patch4.xp3', skipped.bytes), member('Files/patch.xp3', lower.bytes),
        ]) },
      ] : [
        { name: 'patch.xp3', mimeType: 'application/octet-stream', buffer: lower.bytes },
        { name: 'patch2.xp3', mimeType: 'application/octet-stream', buffer: upper.bytes },
        { name: 'patch4.xp3', mimeType: 'application/octet-stream', buffer: skipped.bytes },
      ],
      inputs = [{ name: 'Game.zip', mimeType: 'application/zip', buffer: fixture.bytes }, ...updates],
      formOrder = packaged ? ['update.zipx', 'Routes.zip>中文/patch2.xp3'] : ['patch4.xp3', 'patch2.xp3', 'patch.xp3'],
      frozen = packaged ? ['Routes.zip>中文/patch2.xp3', 'Update.zipx>Files/patch.xp3', 'Update.zipx>Files/patch4.xp3']
        : ['patch.xp3', 'patch2.xp3', 'patch4.xp3'],
      title = `External KAG patches ${backend} ${binary ? 'compiled' : 'source'}${packaged ? ' ZIP' : ''}`,
      canvas = page.locator('#stage canvas[data-window-id]'),
      item = page.locator('.library-game').filter({ has: page.getByRole('heading', { name: title, exact: true }) }),
      expectedPaths = combinedLauncherPaths.replace('Release/patch.xp3>', 'Release/patch2.xp3>')
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const ready = async () => {
      await expect(page.getByText('combined-launcher-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      const exit = page.locator('.leave-fullscreen'); if (await exit.isVisible()) await exit.click()
      await expect(page.locator('#status')).toHaveText('运行中')
      await expect(page.locator('#project-status')).toContainText('Release/Game.exe>')
      await expect(canvas).toHaveCount(1)
      await expect(canvas).toHaveJSProperty('width', 640); await expect(canvas).toHaveJSProperty('height', 480)
      expect(await read('combinedPaths()')).toBe(expectedPaths)
      // The selected patch.xp3 replaces the installed package of that name,
      // while stock Initialize gives numbered patch2 higher story priority.
      expect(await read('Scripts.evalStorage(System.exePath+"patch.xp3>external-only.tjs")')).toBe('external-one')
      // There is deliberately no patch3. Patch4 remains explicitly readable,
      // but stock Initialize must stop registering at the missing number.
      expect(await read('[int(Storages.isExistentStorage(System.exePath+"patch4.xp3>first.ks")),' +
        'Scripts.evalStorage(System.exePath+"patch4.xp3>winner.tjs")].join("|")')).toBe('1|external-four')
      expect(await read('Scripts.evalStorage("winner.tjs")')).toBe('external-two')
      expect(await read('Storages.getPlacedPath("winner.tjs")')).toBe('game://./Release/patch2.xp3>winner.tjs')
      if (packaged) {
        expect(await read('int(Storages.isExistentStorage("private.tjs"))')).toBe('0')
        expect(await read('int(Storages.isExistentStorage("game://./Routes.zip"))')).toBe('0')
      }
    }, state = async (progress: number, visits: number, choice = false) => {
      await expect.poll(() => read('combinedState()'), { timeout: 15000 }).toBe(choice
        ? `0|EXTERNAL PATCH TWO|${visits}|*choice|2|0`
        : `${progress}|PATCH TWO ROUTE ${progress}|${visits}|*checkpoint|3|0`)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    }, backup = async (name: string) => {
      await page.locator('#save-format').selectOption('backup')
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('#export-saves').click()])
      expect(await download.failure()).toBeNull()
      const path = await download.path(); expect(path).not.toBeNull()
      const bytes = await readFile(path!), saved = JSON.parse(bytes.toString()) as {
        gameId: string; files: Array<{ path: string; base64: string }>
      }, entry = saved.files.find(file => file.path === 'Release/Profiles/combined0.kdt')
      expect(entry).toBeDefined(); expect(saved.gameId).not.toBe('')
      const slot = Buffer.from(entry!.base64, 'base64')
      expect(slot.toString('utf16le')).toContain('combinedProgress')
      expect(slot.toString('utf16le')).toContain('*checkpoint')
      expect(saved.files.some(file => /(?:^|\/)patch\d*\.xp3$/i.test(file.path))).toBe(false)
      expect(saved.files.some(file => file.path.includes('>') || file.path.includes('WrongProfiles/'))).toBe(false)
      if (binary) {
        const compiled = saved.files.find(file => file.path === 'Release/Profiles/combined-observer.cjs')
        expect(compiled).toBeDefined(); expect(Buffer.from(compiled!.base64, 'base64').toString('ascii', 0, 4)).toBe('TJS2')
      }
      await info.attach(name, { body: bytes, contentType: 'application/json' })
      observations.push({ backup: name, gameId: saved.gameId, slotBytes: slot.length,
        slotSha256: createHash('sha256').update(slot).digest('hex') })
      return { gameId: saved.gameId, slot }
    }, stop = async () => {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机'); await expect(canvas).toHaveCount(0)
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    }
    try {
      await page.locator('#project-mode').selectOption('auto')
      await page.locator('#project-exe-directory').fill(''); await page.locator('#project-executable').fill('')
      // The file list and form deliberately have different orders. Neither
      // order may substitute for original KAG's numbered-patch registration.
      await page.locator('#project-patches').fill(formOrder.join('\n'))
      await page.locator('#files').setInputFiles(inputs)
      await ready(); await state(0, 1, true)
      await clickLink(0, '*selected'); await state(7, 2)
      await clickLink(0, '*save'); await state(7, 3)
      expect(await read('combinedStoredState()')).toBe('7|*checkpoint')
      const saved = await backup('external-patches-before-library.json')
      await info.attach('external-patch-selected-chapter', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await clickLink(1, '*change'); await state(99, 4)
      // This textbox describes the next import, not the current game's
      // frozen selection. Saving must retain all currently selected files.
      await page.locator('#project-patches').fill('missing-next-import/patch9.xp3')
      await page.locator('#library-title').fill(title); await page.locator('#save-library').click()
      await expect(item).toBeVisible(); await expect(page.locator('#cancel-library')).toBeHidden()
      await expect(item).toContainText('外置补丁：' + frozen.join('、'))
      await state(99, 4)
      await stop(); await page.reload()
      expect(await page.locator('#files').evaluate(node => (node as HTMLInputElement).files?.length ?? 0)).toBe(0)
      await page.locator('#project-mode').selectOption('root'); await page.locator('#project-root').fill('Release/Tools/')
      await page.locator('#project-patches').fill('patch.xp3')
      await item.getByRole('button', { name: '启动', exact: true }).click()
      await ready(); await state(0, 1, true)
      const reopened = await backup('external-patches-after-library.json')
      expect(reopened.gameId).toBe(saved.gameId); expect(reopened.slot.equals(saved.slot)).toBe(true)
      expect(await read('combinedStoredState()')).toBe('7|*checkpoint')
      await clickLink(1, '*load'); await state(7, 2)
      expect(await read('combinedPaths()')).toBe(expectedPaths)
      await info.attach('external-patch-restored-chapter', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    for (const report of [
      () => info.attach('external-patch-inputs', { body: JSON.stringify({ original: fixture.evidence,
        external: inputs.slice(1).map(({ name, buffer }) => ({ name, bytes: buffer.length,
          sha256: createHash('sha256').update(buffer).digest('hex') })), formOrder, frozen, packaged,
        lowerStory, upperStory, skippedStory,
        scope: 'Original KAG system unchanged. Game.zip with three external XP3s, loose or selected from two ZIP updates. Stock numbered patch priority selects patch2 and stops at absent patch3. Patch4 remains explicitly readable but cannot supply the story. Story links save and load. OPFS reopen restores the selected patches and exact bookmark bytes despite different next-import settings.' }, null, 2), contentType: 'application/json' }),
      () => info.attach('external-patch-observations', { body: JSON.stringify({ observations, errors }, null, 2), contentType: 'application/json' }),
      async () => info.attach('external-patch-logs', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }),
    ]) try { await report() } catch (error) { failures.push(error) }
    try { await stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Original KAG external patches or library cleanup failed', { cause: failures[0] })
  })
