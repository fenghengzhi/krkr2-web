import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { eventActionGameSource, eventActionStory } from '../helpers/event-actions.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: original KAG follows a timed event route and restores its bookmark without replaying the countdown`, async ({ page }, info) => {
    test.setTimeout(150000)
    const failures: unknown[] = [], observations: unknown[] = [], errors: string[] = [],
      { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 }),
      canvas = page.locator('#stage canvas[data-window-id]'),
      original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url)),
      game = `var customRouteEvents=${binary};\n` + eventActionGameSource,
      completedEvents = '1|1|onTimer,onFire|1,1|1|1'
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const state = async (value: string) => {
      await expect.poll(() => read('eventRouteState()'), { timeout: 15000 }).toBe(value)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    }, ready = async () => {
      await expect(page.getByText('event-route-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      const exit = page.locator('.leave-fullscreen'); if (await exit.isVisible()) await exit.click()
      await expect(canvas).toHaveCount(1)
      await expect(canvas).toHaveAttribute('width', '640'); await expect(canvas).toHaveAttribute('height', '480')
      await state('menu|0||0|*menu|2|0')
      expect(await read('eventRouteEvents()')).toBe('none')
      expect(await read('eventRouteOptions()')).toBe('none')
    }, chapter = async (choice: number, visits: number, events = completedEvents) => {
      await state(`chapter|${choice}|COURIER ROUTE ${choice}|${visits}|*chapter|3|0`)
      expect(await read('eventRouteEvents()')).toBe(events)
      expect(await read('eventRouteOptions()')).toBe(events === 'none' ? 'none' : 'String|String|String|400|0|1')
      if (binary && events !== 'none')
        expect(await read('[eventRoute.timer.__eventId,eventRoute.trigger.__eventId,eventRoute.timer.__actionName,eventRoute.trigger.__actionName].join("|")'))
          .toBe('313|313|game|game')
    }, backup = async (label: string) => {
      await page.locator('#save-format').selectOption('backup')
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 10000 }), page.locator('#export-saves').click(),
      ])
      expect(await download.failure()).toBeNull()
      const path = await download.path(); expect(path).not.toBeNull()
      const bytes = await readFile(path!), data = JSON.parse(bytes.toString()) as {
        gameId: string; files: { path: string; base64: string }[]
      }, file = data.files.find(file => file.path === 'savedata/eventroute0.kdt')
      await info.attach(label, { body: bytes, contentType: 'application/json' })
      expect(data.gameId).not.toBe(''); expect(file).toBeDefined()
      const slot = Buffer.from(file!.base64, 'base64')
      expect(slot.toString('utf16le')).toContain('eventChoice')
      expect(slot.toString('utf16le')).toContain('*chapter')
      if (binary) {
        const compiled = data.files.find(file => file.path === 'savedata/event-route.cjs')
        expect(compiled).toBeDefined()
        expect(Buffer.from(compiled!.base64, 'base64').toString('ascii', 0, 4)).toBe('TJS2')
      }
      observations.push({ backup: label, gameId: data.gameId, slotBytes: slot.length,
        slotSha256: createHash('sha256').update(slot).digest('hex') })
      return { gameId: data.gameId, slot }
    }
    try {
      expect(createHash('sha256').update(original).digest('hex'))
        .toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
      const wide = (source: string) => Buffer.from('\ufeff' + source, 'utf16le')
      await page.locator('#files').setInputFiles([
        { name: 'kag3_template.xp3', mimeType: 'application/octet-stream', buffer: original },
        { name: 'first.ks', mimeType: 'text/plain', buffer: wide(eventActionStory) },
        { name: 'event-route.tjs', mimeType: 'text/plain', buffer: wide(game) },
        { name: 'AfterInit2.tjs', mimeType: 'text/plain', buffer: wide(binary
          ? 'Scripts.compileStorage("event-route.tjs",System.dataPath+"event-route.cjs",false,true,false);Scripts.execStorage(System.dataPath+"event-route.cjs");'
          : 'Scripts.execStorage("event-route.tjs");') },
      ])
      await ready()
      // Only this real story link starts the author countdown. Its ordinary
      // Timer action queues AsyncTrigger; neither callback is called by tests.
      await clickLink(0, '*wait'); await chapter(7, 1)
      await info.attach('event-selected-chapter', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await clickLink(0, '*save'); await chapter(7, 2)
      expect(await read('eventRouteStored()')).toBe('7|*chapter')
      const saved = await backup('event-route-saved.json')
      await clickLink(1, '*change'); await chapter(99, 3)
      await clickLink(2, '*load'); await chapter(7, 4)
      expect(await read('eventRouteStored()')).toBe('7|*chapter')
      const loaded = await backup('event-route-loaded.json')
      expect(loaded.gameId).toBe(saved.gameId); expect(loaded.slot.equals(saved.slot)).toBe(true)
      await info.attach('event-route-before-restart-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      await page.locator('#clear-log').click()
      await expect(page.getByText('event-route-ready', { exact: true })).toHaveCount(0)
      await page.locator('#restart').click(); await ready()
      const reopened = await backup('event-route-reopened.json')
      expect(reopened.gameId).toBe(saved.gameId); expect(reopened.slot.equals(saved.slot)).toBe(true)
      // The fresh game has never constructed a countdown. The original KAG
      // Load link alone restores chapter 7 from the unchanged saved bytes.
      await clickLink(1, '*load'); await chapter(7, 1, 'none')
      expect(await read('eventRouteStored()')).toBe('7|*chapter')
      await info.attach('event-restored-chapter', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    for (const report of [
      () => info.attach('event-route-author-source', { body: game + '\n' + eventActionStory, contentType: 'text/plain' }),
      async () => info.attach('event-route-observations', { body: JSON.stringify({ backend, binary, observations, errors,
        logs: await page.locator('#logs').innerText(),
        scope: 'Unmodified original KAG. A real link starts an author Timer; action(event) disables its delivered target and queues AsyncTrigger, whose distinct event selects the chapter. Exact callback counts/order/targets, story state, real Save/Change/Load, and fresh same-game restart preserve the same native bookmark bytes without replaying either event. Console expressions only observe.' }, null, 2), contentType: 'application/json' }),
    ]) try { await report() } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(canvas).toHaveCount(0)
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'KAG timed event route or cleanup failed', { cause: failures[0] })
  })
