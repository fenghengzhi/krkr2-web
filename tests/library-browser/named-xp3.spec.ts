import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect } from '../helpers/library-browser.ts'
import { combinedLauncherObserver, combinedLauncherStory } from '../helpers/combined-launcher.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'ZIP bytecode observer' : 'bare source observer'}: a named XP3 boots original KAG automatically, can be selected beside another version and restores its library bookmark`, async ({ page }, info) => {
    test.setTimeout(150000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = [],
      { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 }),
      original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url)),
      wide = (text: string) => Buffer.from('\ufeff' + text, 'utf16le'),
      patch = xp3Fixture({ 'first.ks': wide(combinedLauncherStory) }, { compressed: true }),
      alternateSource = String.raw`
var namedOtherWindow=new Window();namedOtherWindow.caption="Other named XP3";
namedOtherWindow.setInnerSize(160,50);namedOtherWindow.visible=true;
var namedOtherLayer=new Layer(namedOtherWindow,null);namedOtherWindow.add(namedOtherLayer);
namedOtherLayer.setSize(160,50);namedOtherLayer.fillRect(0,0,160,50,0xff224466);namedOtherLayer.visible=true;
Debug.message("alternate-named-archive-ready");
`, alternate = xp3Fixture({ 'startup.tjs': wide(alternateSource) }, { compressed: true }),
      files = [
        { name: 'Novel.xp3', buffer: original }, { name: 'patch.xp3', buffer: patch.bytes },
        { name: 'combined-observer.tjs', buffer: wide(combinedLauncherObserver) },
        { name: 'AfterInit2.tjs', buffer: wide(binary
          ? 'Scripts.compileStorage(System.exePath+"combined-observer.tjs",System.dataPath+"combined-observer.cjs",false,true,false);Scripts.execStorage(System.dataPath+"combined-observer.cjs");'
          : 'Scripts.execStorage(System.exePath+"combined-observer.tjs");') },
      ], inputs = (other: boolean) => {
        const entries = [...files, ...(other ? [{ name: 'Alternate.xp3', buffer: alternate.bytes }] : [])]
        return binary ? [{ name: 'Game.zip', mimeType: 'application/zip', buffer: distributionZip(
          entries.map(file => member('Release/' + file.name, file.buffer))) }]
          : entries.map(file => ({ ...file, mimeType: 'application/octet-stream' }))
      }, initialFiles = inputs(false), versionFiles = inputs(true), prefix = binary ? 'Release/' : '',
      base = 'game://./' + prefix, saveDirectory = prefix + 'savedata/',
      paths = [base, base + 'savedata/', base + 'Novel.xp3>startup.tjs', base + 'patch.xp3>first.ks'].join('|'),
      title = `Named XP3 ${backend} ${binary ? 'ZIP' : 'bare'}`,
      canvas = page.locator('#stage canvas[data-window-id]'),
      item = page.locator('.library-game').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const ready = async () => {
      await expect(page.getByText('combined-launcher-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      const exit = page.locator('.leave-fullscreen'); if (await exit.isVisible()) await exit.click()
      await expect(page.locator('#status')).toHaveText('运行中')
      await expect(page.locator('#project-status')).toContainText(prefix + 'Novel.xp3>')
      await expect(canvas).toHaveCount(1)
      await expect(canvas).toHaveJSProperty('width', 640); await expect(canvas).toHaveJSProperty('height', 480)
      expect(await read('[System.exePath,System.dataPath,Storages.getPlacedPath("startup.tjs"),Storages.getPlacedPath("first.ks")].join("|")')).toBe(paths)
    }, state = async (progress: number, visits: number, choice = false) => {
      await expect.poll(() => read('combinedState()'), { timeout: 15000 }).toBe(choice
        ? `0|LAUNCHER READY|${visits}|*choice|2|0`
        : `${progress}|PATCH ROUTE ${progress}|${visits}|*checkpoint|3|0`)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    }, backup = async (name: string) => {
      await page.locator('#save-format').selectOption('backup')
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('#export-saves').click()])
      expect(await download.failure()).toBeNull()
      const path = await download.path(); expect(path).not.toBeNull()
      const bytes = await readFile(path!), saved = JSON.parse(bytes.toString()) as {
        gameId: string; files: Array<{ path: string; base64: string }>
      }, entry = saved.files.find(file => file.path === saveDirectory + 'combined0.kdt')
      expect(entry).toBeDefined(); expect(saved.gameId).not.toBe('')
      const slot = Buffer.from(entry!.base64, 'base64')
      expect(slot.toString('utf16le')).toContain('combinedProgress'); expect(slot.toString('utf16le')).toContain('*checkpoint')
      expect(saved.files.every(file => !file.path.includes('>'))).toBe(true)
      if (binary) {
        const compiled = saved.files.find(file => file.path === saveDirectory + 'combined-observer.cjs')
        expect(compiled).toBeDefined(); expect(Buffer.from(compiled!.base64, 'base64').toString('ascii', 0, 4)).toBe('TJS2')
      }
      observations.push({ backup: name, gameId: saved.gameId, slotBytes: slot.length,
        slotSha256: createHash('sha256').update(slot).digest('hex') })
      await info.attach(name, { body: bytes, contentType: 'application/json' })
      return { gameId: saved.gameId, slot }
    }, stop = async () => {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机'); await expect(canvas).toHaveCount(0)
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    }
    try {
      expect(createHash('sha256').update(original).digest('hex')).toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
      await page.locator('#project-mode').selectOption('auto')
      await page.locator('#entry').fill('startup.tjs')
      await page.locator('#project-exe-directory').fill(''); await page.locator('#project-executable').fill('')
      await page.locator('#files').setInputFiles(initialFiles)
      await ready(); await state(0, 1, true)
      observations.push({ stage: 'automatic', paths })
      await stop(); await page.locator('#clear-log').click()
      // This second package has a genuine different entry, not a broken
      // negative control. Select it relative to the chosen program directory.
      await page.locator('#project-exe-directory').fill(prefix)
      await page.locator('#project-executable').fill('Alternate.xp3')
      await page.locator('#files').setInputFiles(versionFiles)
      await expect(page.getByText('alternate-named-archive-ready', { exact: true })).toBeVisible({ timeout: 30000 })
      await expect(canvas).toHaveCount(1)
      await expect(canvas).toHaveJSProperty('width', 160); await expect(canvas).toHaveJSProperty('height', 50)
      expect(await read('System.exePath+"|"+Storages.getPlacedPath("startup.tjs")')).toBe(base + '|' + base + 'Alternate.xp3>startup.tjs')
      await expect(page.locator('#logs .error')).toHaveCount(0)
      await info.attach('alternate-named-xp3-window', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await stop(); await page.locator('#clear-log').click()
      await page.locator('#project-exe-directory').fill('')
      await page.locator('#project-executable').fill(binary ? 'Game.zip>Release/Novel.xp3' : 'Novel.xp3')
      await page.locator('#files').setInputFiles(versionFiles)
      await ready(); await state(0, 1, true)
      await clickLink(0, '*selected'); await state(7, 2)
      await clickLink(0, '*save'); await state(7, 3)
      expect(await read('combinedStoredState()')).toBe('7|*checkpoint')
      const saved = await backup('named-xp3-before-library.json')
      await clickLink(1, '*change'); await state(99, 4)
      // Exercise a second traversal of the paused KAG stack in this VM.
      // Reading the checkpoint must leave the exported bookmark unchanged.
      await clickLink(2, '*load'); await state(7, 5)
      expect(await read('combinedStoredState()')).toBe('7|*checkpoint')
      const live = await backup('named-xp3-live-load.json')
      expect(live.gameId).toBe(saved.gameId); expect(live.slot.equals(saved.slot)).toBe(true)
      await clickLink(1, '*change'); await state(99, 6)
      await page.locator('#project-executable').fill('Alternate.xp3')
      await page.locator('#library-title').fill(title); await page.locator('#save-library').click()
      await expect(item).toBeVisible(); await expect(page.locator('#cancel-library')).toBeHidden()
      await stop(); await page.reload()
      expect(await page.locator('#files').evaluate(node => (node as HTMLInputElement).files?.length ?? 0)).toBe(0)
      await page.locator('#project-mode').selectOption('root')
      await page.locator('#project-root').fill('unrelated/')
      await page.locator('#project-exe-directory').fill('unrelated/')
      await page.locator('#project-executable').fill('Alternate.xp3')
      await item.getByRole('button', { name: '启动', exact: true }).click()
      await ready(); await state(0, 1, true)
      const reopened = await backup('named-xp3-after-library.json')
      expect(reopened.gameId).toBe(saved.gameId); expect(reopened.slot.equals(saved.slot)).toBe(true)
      expect(await read('combinedStoredState()')).toBe('7|*checkpoint')
      await clickLink(1, '*load'); await state(7, 2)
      await clickLink(1, '*change'); await state(99, 3)
      await clickLink(2, '*load'); await state(7, 4)
      expect(await read('combinedStoredState()')).toBe('7|*checkpoint')
      await info.attach('named-xp3-restored-kag', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) {
      failures.push(error)
      try {
        observations.push(await page.evaluate(() => ({
          stage: 'failure',
          status: document.querySelector('#status')?.textContent,
          progress: document.querySelector<HTMLElement>('#console-wait')?.dataset.progress,
          disabled: document.querySelector<HTMLButtonElement>('#evaluate')?.disabled,
          errors: Array.from(document.querySelectorAll('#logs .error'), node => node.textContent),
        })))
      } catch (observationError) { failures.push(observationError) }
    }
    for (const report of [
      () => info.attach('named-xp3-observations', { body: JSON.stringify({ backend, binary, observations, errors,
        inputs: versionFiles.map(({ name, buffer }) => ({ name, bytes: buffer.length,
          sha256: createHash('sha256').update(buffer).digest('hex') })), originalSha256: createHash('sha256').update(original).digest('hex'),
        scope: 'Automatic bare or ZIP-contained Novel.xp3 startup, an independently playable same-directory Alternate.xp3 selected via the program directory, explicit Novel selection, original KAG patch and AfterInit2 discovery, repeated story loads in the live and reopened game, unchanged bookmark bytes after live load and refresh. Only the authored observer is compiled.' }, null, 2), contentType: 'application/json' }),
      () => info.attach('named-xp3-authored-source', { body: combinedLauncherObserver + '\n' + combinedLauncherStory + '\n' + alternateSource,
        contentType: 'text/plain' }),
      async () => info.attach('named-xp3-logs', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }),
    ]) try { await report() } catch (error) { failures.push(error) }
    try { await stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Named XP3 game or library cleanup failed', { cause: failures[0] })
  })
