import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect } from '../helpers/library-browser.ts'
import { readGameConsole } from '../helpers/kag-game-controls.ts'
import { combinedLauncherDistribution, combinedLauncherPaths, combinedLauncherStory, combinedLauncherObserver } from '../helpers/combined-launcher.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { centralRecords } from '../helpers/zip-fixtures.ts'

for (const backend of ['asyncify', 'jspi', 'auto']) for (const memory of ['normal', 'low'] as const) for (const binary of [false, true]) {
  const recovery = backend === 'auto'
  if (recovery && memory !== 'low') continue
  test(`${backend}/${memory === 'low' ? 'low memory/' : ''}${binary ? 'bytecode observer' : 'source observer'}: a combined game beside installer and tools restores its clicked KAG route from the library`, async ({ page }, info) => {
    test.setTimeout(150000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = []
    let sequence = 0, started = 0, stage = ''
    // Keep the last launch stage in the test process even if WebContent
    // exits before the page can return its console or timing information.
    const record = (event: string, details?: unknown) => observations.push({ stage, event, details, time: Date.now() })
    page.on('worker', worker => {
      if (!worker.url().includes('session.worker')) return
      record('session-created')
      worker.on('close', () => record('session-closed'))
    })
    page.on('response', response => {
      if (!response.url().includes('/wasm/tjs-')) return
      const path = new URL(response.url()).pathname
      if (/\/wasm\/tjs-(?:jspi|asyncify)-.*\.(?:mjs|wasm)$/.test(path))
        record('runtime-response', { path, status: response.status() })
    })
    page.on('crash', () => record('page-crashed'))
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', message => {
      if (message.text().startsWith('combined-session:')) record('worker-progress', message.text())
    })
    await page.addInitScript(() => {
      // Read only the real Worker messages. Never start a port or hold a
      // reply. A module response alone cannot show that linking succeeded.
      window.MessageChannel = new Proxy(MessageChannel, {
        construct(target, args, newTarget) {
          const channel = Reflect.construct(target, args, newTarget) as MessageChannel
          let lastState = ''
          channel.port1.addEventListener('message', ({ data }) => {
            if (!data || !Number.isSafeInteger(data.generation) || !Number.isSafeInteger(data.sequence)) return
            const prefix = 'combined-session:' + data.generation + '/' + data.sequence + '/'
            if (data.type === 'script-backend-linked') console.debug(prefix + 'linked-' + data.backend)
            if (data.type === 'state' && data.snapshot?.state && lastState !== data.snapshot.state) {
              lastState = data.snapshot.state
              console.debug(prefix + lastState + '-' + data.snapshot.backend)
            }
          })
          return channel
        },
      })
    })
    await page.goto(`/?backend=${backend}`)
    test.skip((backend === 'jspi' || recovery) && !await page.evaluate(() => 'Suspending' in WebAssembly && 'promising' in WebAssembly), 'JSPI unavailable')
    const messageMap = recovery ? 'System.inform("Continue to the chapter shelf.","Combined startup");' : undefined
    const fixture = await combinedLauncherDistribution(binary, false, true, memory),
      collection = await combinedLauncherDistribution(binary, true, true, memory, 'auto', messageMap),
      title = `Combined KAG ${backend} ${binary ? 'compiled' : 'source'}`,
      item = page.locator('.library-game').filter({ has: page.getByRole('heading', { name: title, exact: true }) }),
      canvas = page.locator('#stage canvas[data-window-id]')
    const begin = (name: string) => {
      stage = name
      started = performance.now()
      record('begin')
    }
    const startupPrompt = page.getByRole('dialog', { name: 'Combined startup', exact: true })
    const confirm = async (runtime: 'JSPI' | 'ASYNCIFY') => {
      await expect(startupPrompt).toBeVisible({ timeout: 30000 })
      await expect(page.locator('#runtime-info')).toContainText(runtime)
      record('startup-confirmed', runtime)
      await startupPrompt.getByRole('button', { name: '确定', exact: true }).click()
    }
    const read = async (expression: string): Promise<string> => {
      const prefix = `combined-read-${++sequence}:`
      const sent = performance.now()
      try {
        const { value, latency } = await readGameConsole(page, expression, prefix, 5000)
        if (observations.length < 384)
          observations.push({ stage, prefix, expression, value, replyMs: latency, elapsedMs: performance.now() - sent })
        return value
      } catch (error) {
        observations.push({ stage, prefix, expression, elapsedMs: performance.now() - sent, error: String(error) })
        throw error
      }
    }
    const ready = async () => {
      await expect(page.getByText('combined-launcher-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      observations.push({ stage, readyMs: performance.now() - started })
      const exit = page.locator('.leave-fullscreen')
      if (await exit.isVisible()) await exit.click()
      await expect(page.locator('#status')).toHaveText('运行中')
      await expect(page.locator('#project-status')).toContainText('Release/Game.exe>')
      await expect(canvas).toHaveCount(1)
      await expect(canvas).toHaveAttribute('width', '640'); await expect(canvas).toHaveAttribute('height', '480')
      expect(await read('combinedPaths()')).toBe(combinedLauncherPaths)
      if (memory === 'low') expect(await read('[System.getArgument("-memusage"),System.getArgument("-gclim"),System.graphicCacheLimit].join("|")')).toBe('low|auto|0')
    }
    const state = async (progress: number, visits: number, choice = false) => {
      await expect.poll(() => read('combinedState()'), { timeout: 15000 }).toBe(choice
        ? `0|LAUNCHER READY|${visits}|*choice|2|0`
        : `${progress}|PATCH ROUTE ${progress}|${visits}|*checkpoint|3|0`)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    }
    const clickLink = async (index: number, target: string) => {
      const parts = (await read(`(function(){var m=kag.current,l=m.links[${index}];
        var x=l.x[0]+(l.w[0]>>1),y=l.y[0]+(l.h[0]>>1);
        if(!l.fixed[0]){x+=m.lineLayerOriginX+m.getLineLayerLeftOffset();y+=m.lineLayerOriginY+m.getLineLayerTopOffset();}
        for(var p=m;p!==null;p=p.parent){x+=p.left;y+=p.top;}
        return [x,y,l.w[0],l.h[0],l.target,int(m.selProcessLock)].join("|");})()`)).split('|')
      expect(parts).toHaveLength(6); expect(parts[4]).toBe(target); expect(parts[5]).toBe('0')
      const [x, y, width, height] = parts.slice(0, 4).map(Number)
      expect(width).toBeGreaterThan(0); expect(height).toBeGreaterThan(0)
      expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(640)
      expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThan(480)
      await canvas.scrollIntoViewIfNeeded({ timeout: 5000 })
      const box = await canvas.boundingBox(); expect(box).not.toBeNull()
      observations.push({ click: target, point: [x, y], box })
      await canvas.click({ position: { x: x! * box!.width / 640, y: y! * box!.height / 480 }, timeout: 5000 })
    }
    const backup = async (label: string) => {
      await page.locator('#save-format').selectOption('backup')
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('#export-saves').click()])
      expect(await download.failure()).toBeNull()
      const path = await download.path(); expect(path).not.toBeNull()
      const bytes = await readFile(path!), value = JSON.parse(bytes.toString()) as { gameId: string; files: { path: string; base64: string }[] }
      await info.attach(label, { body: bytes, contentType: 'application/json' })
      const slot = value.files.find((file) => file.path === 'Release/Profiles/combined0.kdt')
      expect(slot).toBeDefined(); expect(value.files.some((file) => file.path.includes('>') || file.path.includes('WrongProfiles/'))).toBe(false)
      const slotBytes = Buffer.from(slot!.base64, 'base64')
      expect(slotBytes.length).toBeGreaterThan(100)
      expect(slotBytes.toString('utf16le')).toContain('combinedProgress')
      expect(slotBytes.toString('utf16le')).toContain('*checkpoint')
      if (binary) {
        const compiled = value.files.find((file) => file.path === 'Release/Profiles/combined-observer.cjs')
        expect(compiled).toBeDefined(); expect(Buffer.from(compiled!.base64, 'base64').toString('ascii', 0, 4)).toBe('TJS2')
      }
      observations.push({ backup: label, gameId: value.gameId, slotBytes: slotBytes.length,
        slotSha256: createHash('sha256').update(slotBytes).digest('hex') })
      return { gameId: value.gameId, slotBytes }
    }
    const stop = async () => {
      if (recovery && await startupPrompt.isVisible())
        await startupPrompt.getByRole('button', { name: '停止游戏', exact: true }).click()
      else if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
    }
    try {
      for (const game of [fixture, collection]) {
        const records = centralRecords(game.bytes).records
        expect(records.map(record => record.name)).toEqual(game.evidence.zipEntryNames)
        expect(records[0]!.name).toBe('./')
        expect(game.bytes.readUInt32LE(records[0]!.at + 38)).toBe(((0x41ed << 16) | 0x10) >>> 0)
        expect(records.some(record => record.name === './Release/Game.exe')).toBe(true)
      }
      await page.locator('#project-mode').selectOption('auto')
      await page.locator('#project-exe-directory').fill(''); await page.locator('#project-executable').fill('')
      begin('auto')
      await page.locator('#files').setInputFiles({ name: 'combined-edition.zip', mimeType: 'application/zip', buffer: fixture.bytes })
      await ready(); await state(0, 1, true)
      // Keep the original automatic launch, then import the same release as
      // a player-selected inner program beside documentation and another game.
      // Only the chosen Game.exe may supply configuration, patches and saves.
      await stop(); await page.locator('#clear-log').click()
      await page.locator('#project-executable').fill('game.exe')
      begin('executable')
      await page.locator('#files').setInputFiles([
        { name: 'combined-edition.zip', mimeType: 'application/zip', buffer: fixture.bytes },
        { name: 'Readme.txt', mimeType: 'text/plain', buffer: Buffer.from('Choose Game.exe inside the release.') },
        { name: 'Manual.zip', mimeType: 'application/zip', buffer: distributionZip([
          member('Release/Manual.txt', 'Release manual'), member('Release/Setup.exe', 'MZ ordinary manual utility'),
          member('Release/Tools/startup.tjs', 'throw new Exception("A manual example was selected");'),
        ]) },
        { name: 'Bonus.zip', mimeType: 'application/zip', buffer: distributionZip([
          member('Bonus/startup.tjs', 'throw new Exception("An unrelated bonus game was selected");'),
        ]) },
      ])
      await ready(); await state(0, 1, true)
      // The directory field must resolve inside the same release beside
      // documents, and not select the identically named folder in Manual.zip.
      // Preserve the preceding named-program route before starting this one.
      await info.attach('combined-program-selection-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      await stop(); await page.locator('#clear-log').click()
      await page.locator('#project-executable').fill('')
      await page.locator('#project-exe-directory').fill('release/')
      begin('directory')
      await page.locator('#restart').click()
      await ready(); await state(0, 1, true)
      // Keep the earlier inner-directory route, then choose both an outer
      // package and the game inside it. The other edition in this ZIP and the
      // same directory in another ZIP must not replace the selected game.
      await info.attach('combined-directory-selection-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      await stop(); await page.locator('#clear-log').click()
      await page.locator('#project-executable').fill(binary ? 'game://./Collection.zip' : 'Collection.zip')
      begin('collection')
      await page.locator('#files').setInputFiles([
        { name: 'Collection.zip', mimeType: 'application/zip', buffer: collection.bytes },
        { name: 'Other.zip', mimeType: 'application/zip', buffer: distributionZip([
          member('Release/data/startup.tjs', 'throw new Exception("A different package was selected");'),
        ]) },
        { name: 'Readme.txt', mimeType: 'text/plain', buffer: Buffer.from('Choose Collection.zip and its Release/ program directory.') },
      ])
      if (recovery) await confirm('JSPI')
      await ready(); await state(0, 1, true)
      await clickLink(0, '*selected'); await state(7, 2)
      await clickLink(0, '*save'); await state(7, 3)
      expect(await read('combinedStoredState()')).toBe('7|*checkpoint')
      const saved = await backup('combined-slot-before-library.json')
      await info.attach('combined-saved-route', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await clickLink(1, '*change'); await state(99, 4)
      await page.locator('#library-title').fill(title); await page.locator('#save-library').click()
      await expect(item).toBeVisible(); await expect(page.locator('#cancel-library')).toBeHidden()
      await stop(); await page.reload()
      if (recovery) {
        begin('interrupted-library-start')
        await item.getByRole('button', { name: '启动', exact: true }).click()
        await expect(startupPrompt).toBeVisible({ timeout: 30000 })
        await expect(page.locator('#runtime-info')).toContainText('JSPI')
        await expect(page.getByText('combined-launcher-ready', { exact: true })).toHaveCount(0)
        // Lose the document while the VM is suspended in msgmap.tjs.
        // A fresh page must wait for the player to launch this title again.
        await page.reload()
        await expect(item).toBeVisible()
        await expect(page.locator('#status')).toHaveText('待机')
        await expect(startupPrompt).toHaveCount(0)
      }
      // Library reopen must use its recorded package and launcher, rather
      // than the unrelated selection intended for the next import.
      await page.locator('#project-mode').selectOption('root')
      await page.locator('#project-root').fill('Release/Tools/')
      await page.locator('#project-exe-directory').fill('Release/')
      await page.locator('#project-executable').fill('Setup.exe')
      begin('library')
      await item.getByRole('button', { name: '启动', exact: true }).click()
      if (recovery) {
        await confirm('ASYNCIFY')
        await expect(page.locator('#logs')).toContainText('上次 JSPI 启动未完成')
        await expect(page.locator('#backend')).toHaveValue('auto')
      }
      await ready(); await state(0, 1, true)
      expect(await read('combinedStoredState()')).toBe('7|*checkpoint')
      const restored = await backup('combined-slot-after-library.json')
      expect(restored.gameId).toBe(saved.gameId); expect(restored.slotBytes.equals(saved.slotBytes)).toBe(true)
      await clickLink(1, '*load'); await state(7, 2)
      await info.attach('combined-restored-route', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      expect(await read('combinedPaths()')).toBe(combinedLauncherPaths)
      if (recovery) {
        await stop()
        await page.locator('#clear-log').click()
        begin('normal-library-start')
        await item.getByRole('button', { name: '启动', exact: true }).click()
        await confirm('JSPI')
        await ready(); await state(0, 1, true)
        await expect(page.locator('#logs')).not.toContainText('上次 JSPI 启动未完成')
        expect(await read('combinedStoredState()')).toBe('7|*checkpoint')
      }
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    const reports = [
      () => info.attach('combined-launcher-observations', { body: JSON.stringify({ backend, binary, memory, messageMap, stage,
        input: fixture.evidence, collection: collection.evidence, observations, errors,
        scope: 'ZIP with an explicit ./ root directory, nested relative directories and ./Release/ file names. Automatic multi-EXE startup followed by choosing its inner Game.exe, its program directory beside manuals, and an explicit multi-game ZIP plus inner directory beside a second package. Original KAG route/save/load link clicks, exact normalized launcher/configuration/storage paths, unchanged bookmark bytes and persistent-library reopen. Only the authored observer is compiled; no native EXE executes.' }, null, 2), contentType: 'application/json' }),
      () => info.attach('combined-launcher-input', { body: fixture.bytes, contentType: 'application/zip' }),
      () => info.attach('combined-collection-input', { body: collection.bytes, contentType: 'application/zip' }),
      () => info.attach('combined-launcher-authored-source', { body: combinedLauncherStory + '\n' + combinedLauncherObserver, contentType: 'text/plain' }),
      async () => info.attach('combined-launcher-logs', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }),
    ]
    for (const report of reports) try { await report() } catch (error) { failures.push(error) }
    try { await stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Combined KAG library route or cleanup failed', { cause: failures[0] })
  })
}
