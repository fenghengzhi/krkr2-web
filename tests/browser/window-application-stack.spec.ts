import { test, expect, type Locator } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { floatingTickets } from '../helpers/fullscreen-bookmark.ts'
import { observeApplication } from '../helpers/system-application-browser.ts'
import { launchBooking } from '../helpers/web-fullscreen-bookmark.ts'
import { clickGame, launchWindowAttention } from '../helpers/web-window-attention.ts'

// Insert an ordinary sibling for one hit test. The application flag raises
// the whole desktop, including the area between its own floating windows.
async function aboveSibling(stage: Locator) {
  await stage.scrollIntoViewIfNeeded()
  return stage.evaluate(node => {
    const rect = node.getBoundingClientRect(), x = rect.left + 20, y = rect.top + 170
    const cover = document.createElement('div')
    cover.style.cssText = `position:fixed;left:${x - 2}px;top:${y - 2}px;width:5px;height:5px;z-index:0`
    node.after(cover)
    try {
      const hit = document.elementFromPoint(x, y)
      if (hit !== cover && !node.contains(hit)) throw new Error('Desktop hit point is obscured')
      return hit !== cover
    } finally { cover.remove() }
  })
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  const mode = backend + (binary ? '/bytecode' : '/source')
  test(mode + ' controlled application signals hide and restore a fullscreen KAG confirmation', async ({ page }, info) => {
    test.setTimeout(90000)
    await observeApplication(page)
    const game = await launchBooking(page, backend, binary)
    try {
      await game.open()
      // In the bytecode control a player control already owns focus when
      // the application leaves. The dialog must not take it back.
      if (binary) {
        await page.locator('#stop').focus()
        await expect(page.locator('#stop')).toBeFocused()
      }
      const before = await page.evaluate(() => window.systemApplicationEvidence.messages.length)
      await page.evaluate(() => window.dispatchEvent(new Event('blur')))
      await game.away()
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await game.back(binary)
      const proof = await page.evaluate(() => window.systemApplicationEvidence)
      expect(proof.messages.slice(before).map(row => row.active)).toEqual([false, true])
      expect(proof.dropped).toBe(0)
    } finally {
      await info.attach('controlled-fullscreen-focus', { contentType: 'application/json',
        body: JSON.stringify(await page.evaluate(() => window.systemApplicationEvidence)) })
      await game.stop()
    }
  })

  test(mode + ' page stacking, pointer hits and the retained keyboard owner are independent', async ({ page }) => {
    test.setTimeout(90000)
    const game = await launchWindowAttention(page, backend, binary, floatingTickets)
    const desk = game.surface('Desk'), first = game.surface('First'), last = game.surface('Last')
    const stage = page.locator('#stage'), logs = page.locator('#logs')
    try {
      expect(await aboveSibling(stage)).toBe(false)
      await evaluate(page, '(System.stayOnTop=true,ticketFirst.stayOnTop)', '0')
      await expect(stage).toHaveCSS('z-index', '1')
      expect(await aboveSibling(stage)).toBe(true)
      await last.locator('canvas[data-window-id]').click()
      await expect(logs).toContainText('ticket-down:Last')
      await clickGame(desk)
      await page.keyboard.press('f')
      await expect(desk).toHaveAttribute('data-focusable', 'false')
      await expect(desk.locator('.game-text-input')).toBeFocused()
      await expect(desk).toHaveAttribute('data-active', 'true')
      await page.keyboard.press('a')
      await expect(logs).toContainText('ticket-key:Desk:65')
      await first.locator('canvas[data-window-id]').click()
      await expect(logs).toContainText('ticket-down:First')
      await expect(first).toHaveAttribute('data-active', 'false')
      await evaluate(page, '(ticketLast.stayOnTop=true,System.stayOnTop=false,ticketLast.stayOnTop)', '1')
      await expect(stage).not.toHaveClass(/game-desktop-topmost/)
      expect(await aboveSibling(stage)).toBe(false)
      await last.locator('canvas[data-window-id]').click()
      await expect(page.getByText('ticket-down:Last', { exact: true })).toHaveCount(2)
      await evaluate(page, '(ticketFirst.visible=true,ticketFirst.visible)', '0')
      await expect(first).toBeHidden()
      await evaluate(page, '(ticketFirst.visible=false,ticketFirst.visible)', '1')
      await expect(first).toBeVisible()
      await evaluate(page, '(System.stayOnTop=true,System.stayOnTop)', '1')
      await expect(stage).toHaveClass(/game-desktop-topmost/)
      await expect(logs.locator('.error')).toHaveCount(0)
    } finally { await game.stop() }
    await expect(stage).not.toHaveClass(/game-desktop-topmost/)
  })
}
