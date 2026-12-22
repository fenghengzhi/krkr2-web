import { test, expect, type Page } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { initialRoutes, launchTripFiles, lockTicket, resumedRoutes, savedTrip, ticketFormat } from '../helpers/launch-trip.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'

async function stopTrip(page: Page) {
  const modalStop = page.getByRole('dialog').getByRole('button', { name: '停止游戏', exact: true })
  if (await modalStop.count()) await modalStop.click()
  else if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
  await expect(page.locator('#status')).toHaveText('待机')
  await expect(page.locator('.game-text-input')).toHaveCount(0)
  await expect(page.locator('#logs .error')).toHaveCount(0)
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  test(backend + (binary ? '/bytecode' : '/source') + ' two tabs contend for the same game, then reload the saved bonus route', async ({ page, context }) => {
    test.setTimeout(90000)
    const url = '/?backend=' + backend
    await page.goto(url)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const files = Object.entries(launchTripFiles(binary)).map(([name, source]) =>
      ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(source) }))
    const other = await context.newPage(), errors: string[] = []
    for (const tab of [page, other]) tab.on('pageerror', error => errors.push(error.message))
    const canvas = page.locator('.game-window[aria-label="Bonus route"] canvas[data-window-id]')
    const openPass = async () => {
      await expect(canvas).toHaveJSProperty('width', 200)
      const point = await pointerPixel(canvas, 84, 42)
      await page.mouse.click(point.x, point.y)
      const dialog = page.getByRole('dialog', { name: 'Boarding pass', exact: true })
      await expect(dialog).toContainText('Passenger for EAST')
      await expect(dialog.getByRole('textbox')).toHaveValue('Mio')
      return dialog
    }
    const logs = page.locator('#logs')
    try {
      await page.bringToFront()
      if (binary) await page.locator('#project-mode').selectOption('auto')
      await page.locator('#files').setInputFiles(files)
      if (!binary) {
        // A loose selection keeps its original collection namespace until
        // the player explicitly chooses the program that reads krkr.cf.
        await expect(logs).toContainText('ticket-routes:|||1|0')
        await expect(page.locator('#project-mode')).toHaveValue('collection')
        await expect(page.locator('#launcher-config')).toHaveValue('krkr.exe')
        await expect(page.locator('#launch-config')).toBeEnabled()
        await page.locator('#launch-config').click()
      }
      await expect(logs).toContainText('ticket-routes:' + initialRoutes)
      await expect(page.locator('#project-mode')).toHaveValue('auto')
      await expect(page.locator('#launch-config')).toBeHidden()
      await expect(page.locator('#launch-config')).toBeDisabled()
      await evaluate(page, 'System.exeName', 'game://./krkr.exe')
      await other.goto(url)
      await other.bringToFront()
      await other.locator('#project-mode').selectOption('auto')
      await other.locator('#files').setInputFiles(files)
      await expect(other.locator('#logs')).toContainText('trip-in-use')
      await expect(other.locator('.game-window')).toHaveCount(0)
      await evaluate(other, 'System.createAppLock(tripLock)', '0')
      await page.bringToFront()
      await openPass()
      await page.keyboard.press('Escape')
      await expect(logs).toContainText('ticket-cancelled:0')
      await expect(logs).not.toContainText('ticket-serial:')
      const dialog = await openPass()
      await dialog.getByRole('textbox').fill('Mio 雪')
      await dialog.getByRole('button', { name: '确定', exact: true }).click()
      await expect(logs).toContainText('ticket-saved:1|' + savedTrip)
      const serial = (await logs.innerText()).match(/ticket-serial:([0-9a-f-]+)/)?.[1] ?? ''
      expect(serial).toMatch(ticketFormat)
      await evaluate(page, 'System.getArgument("-route")', 'opening=WEST')
      await evaluate(page, '(function(){invalidate global.tripWindow;return System.exitOnWindowClose;})()', '0')
      await expect(canvas).toHaveCount(0)
      await expect(page.locator('#stop')).toBeEnabled()
      await other.bringToFront()
      await evaluate(other, lockTicket(serial), '0')
      await page.bringToFront()
      await stopTrip(page)
      await other.bringToFront()
      await evaluate(other, 'System.createAppLock(tripLock)', '1')
      await evaluate(other, 'System.createAppLock(tripLock)', '0')
      await evaluate(other, lockTicket(serial), '1')
      await evaluate(other, lockTicket(serial), '0')
      await stopTrip(other)

      await page.bringToFront()
      await page.reload()
      await page.locator('#project-mode').selectOption('auto')
      await page.locator('#files').setInputFiles(files)
      await expect(logs).toContainText('ticket-routes:' + resumedRoutes)
      await expect(logs).toContainText('ticket-resumed:' + savedTrip)
      await evaluate(page, 'tripTicket', serial)
      await evaluate(page, lockTicket(serial), '0')
      await expect(canvas).toBeVisible()
      await evaluate(page, 'readJourney()', savedTrip)
      await stopTrip(page)
      if (!binary) {
        await page.locator('#project-mode').selectOption('collection')
        await page.locator('#restart').click()
        await expect(logs).toContainText('ticket-routes:|||1|0')
        await evaluate(page, 'int(Storages.isExistentStorage(System.dataPath+"journey.kdt"))', '0')
        await stopTrip(page)
      }
      expect(errors).toEqual([])
    } finally {
      await other.close()
      if (await page.locator('#stop').isEnabled()) await stopTrip(page)
    }
  })
}
