import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { chapterFiles, chapterSource } from '../helpers/kag-chapter-cleanup.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { kagMacroSlotExpected } from '../helpers/kag-macro-slots.ts'
import { exportSystemSaves } from '../helpers/web-system-core.ts'

const windows = process.env.KRKR_KAG_SDK_IMPORT === '1'
const slot = 'itinerary.kdt', native = 'slots-clear-bookmark'
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

async function importTicket(page: Page) {
  const dir = 'out/verification/native-eri/kag'
  const report = JSON.parse(await readFile(dir + '/comparison.json', 'utf8'))
  const buffer = await readFile(dir + '/game/' + native + '.tjs')
  expect(report.commit).toBe(process.env.GITHUB_SHA)
  expect(report.run).toBe(process.env.GITHUB_RUN_ID)
  expect(sha(buffer)).toBe(report.routeHashes[native])
  expect(report.results.find((row: { id: string }) => row.id === native)?.found).toEqual([kagMacroSlotExpected[native]])
  await page.locator('#save-format').selectOption('native')
  await page.locator('#pause').click()
  await expect(page.locator('#status')).toHaveText('已暂停')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#import-saves').click()])
  expect(await chooser.element().getAttribute('id')).toBe('native-save-files')
  await chooser.setFiles([{ name: slot, mimeType: 'application/octet-stream', buffer }])
  await expect(page.getByText('存档已导入，请通过游戏的读档功能恢复进度', { exact: true })).toBeVisible()
  await expect(page.locator('#status')).toHaveText('已暂停')
  await page.locator('#pause').click()
  await expect(page.locator('#status')).toHaveText('运行中')
  return buffer
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}/${windows ? 'Windows' : 'Web'}: KAG checks out and restores both nested journeys`, async ({ page }, info) => {
    test.setTimeout(120000)
    const observations: unknown[] = [], errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const { read, clickLink } = kagGameControls(page, observations)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const template = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url))
    expect(sha(template)).toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
    const files = [
      { name: 'kag3_template.xp3', mimeType: 'application/octet-stream', buffer: template },
      ...Object.entries({ ...chapterFiles, 'trip.tjs': chapterSource, 'AfterInit2.tjs': binary
        ? 'Scripts.compileStorage("trip.tjs",System.dataPath+"trip.cjs",false,true,false);Scripts.execStorage(System.dataPath+"trip.cjs");'
        : 'Scripts.execStorage("trip.tjs");' }).map(([name, text]) =>
          ({ name, mimeType: 'text/plain', buffer: Buffer.from('\ufeff' + text, 'utf16le') })),
    ]
    async function state(expected: string) {
      await expect.poll(() => read('travelState()'), { timeout: 15000 }).toBe(expected)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    }
    const route = 'gate:North:0,board:South:1,desk:South:2'
    let saved: Buffer | undefined, gameId: string | undefined
    try {
      for (const reopen of [false, true]) {
        if (reopen) await page.reload()
        await page.locator('#files').setInputFiles(files)
        await expect(page.getByText('itinerary-ready', { exact: true })).toBeVisible({ timeout: 35000 })
        const exit = page.locator('.leave-fullscreen')
        if (await exit.isVisible()) await exit.click()
        await state('menu|STATION|first.ks|*menu|0|2|0|')
        if (!reopen) {
          await clickLink(0, '*reserve')
          await state('lobby|HOTEL South|lobby.ks|*lobby|2|1|0|' + route)
          await clickLink(0, '*checkout')
          await state('counter|RECEIPT 2|counter.ks|*counter|0|1|0|' + route + ',clear:2:0')
          expect(await read('slotClearEvents.join(",")')).toBe('B:2::*checkout')
        }
        if (windows && reopen) saved = await importTicket(page)
        expect(await read('travelStored()')).toBe('slots-hotel.ks|*hotel|2|2|slots-station.ks|North|slots-pier.ks|South')
        await clickLink(reopen ? 1 : 0, '*resume')
        await state('home|HOME North|arrival.ks|*home|0|0|0|desk:South:2,ashore:South:1,receipt:North:0,done:1:0')
        await page.locator('#save-format').selectOption('backup')
        const backup = await exportSystemSaves(page)
        const tickets = backup.files.filter(item => item.path === 'savedata/' + slot)
        expect(tickets).toHaveLength(1)
        const bytes = Buffer.from(tickets[0].base64, 'base64')
        if (binary && !reopen) {
          const program = backup.files.find(item => item.path === 'savedata/trip.cjs')
          expect(program).toBeDefined()
          expect(Buffer.from(program!.base64, 'base64').toString('ascii', 0, 4)).toBe('TJS2')
        }
        if (!reopen) { gameId = backup.gameId; saved = bytes }
        expect(backup.gameId).toBe(gameId)
        expect(bytes.equals(saved!)).toBe(true)
        await info.attach(reopen ? 'reopened-itinerary.kdt' : 'saved-itinerary.kdt',
          { body: bytes, contentType: 'application/octet-stream' })
        await page.locator('#stop').press('Enter')
        await expect(page.locator('#status')).toHaveText('待机')
        await expect(page.locator('.game-window[data-window-id]')).toHaveCount(0)
        await expect.poll(() => page.workers().filter(w => w.url().includes('session.worker')).length).toBe(0)
        expect(errors).toEqual([])
      }
    } finally {
      await info.attach('chapter-observations', { body: JSON.stringify({ observations, errors }), contentType: 'application/json' })
      await info.attach('chapter-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
    }
  })
