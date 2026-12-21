import { expect, type Page } from '@playwright/test'
import { evaluate } from './browser-expression.ts'
import { bookmarkFiles, fullscreenBookmark } from './fullscreen-bookmark.ts'
import { tripResult } from './kag-return-frames.ts'
import { pointerPixel } from './pointer-pixel.ts'
import { launchWindowAttention } from './web-window-attention.ts'

export async function launchBooking(page: Page, backend: string, binary: boolean, reusePage = false) {
  const game = await launchWindowAttention(page, backend, binary, fullscreenBookmark, bookmarkFiles, reusePage)
  const stage = page.locator('#stage'), logs = page.locator('#logs')
  const station = game.surface('Station'), select = game.surface('Select ticket'), confirm = game.surface('Confirm ticket')
  const input = confirm.locator('.game-text-input')
  const pending = async () => {
    await expect(stage).toHaveClass(/game-desktop-topmost/)
    await expect(stage).toHaveCSS('z-index', '50')
    await expect(station).toHaveClass(/game-window-fullscreen/)
    await expect(station).toHaveAttribute('data-blocked', 'true')
    await expect(select).toHaveAttribute('data-blocked', 'true')
    await expect(confirm).toHaveAttribute('data-blocked', 'false')
    for (const layer of [select, confirm]) {
      await expect(layer).toBeVisible()
      await expect(layer).toHaveCSS('position', 'fixed')
    }
    const [base, parent, child] = await Promise.all([station, select, confirm].map(
      layer => layer.evaluate(node => Number(getComputedStyle(node).zIndex))))
    expect(parent).toBeGreaterThan(base)
    expect(child).toBeGreaterThan(parent)
    await expect(logs).not.toContainText('booking-finished:')
  }
  return {
    async open() {
      const canvas = station.locator('canvas[data-window-id]')
      await expect(canvas).toHaveJSProperty('width', 240)
      const point = await pointerPixel(canvas, 80, 78)
      await page.mouse.click(point.x, point.y)
      await expect(select.locator('.game-text-input')).toBeFocused()
      await page.keyboard.press('b')
      await expect(input).toBeFocused()
      await pending()
    },
    async away() {
      await expect(logs).toContainText('booking:away,1,0,0,1,2')
      await expect(station).toBeVisible()
      for (const layer of [select, confirm]) {
        await expect(layer).toHaveCount(1)
        await expect(layer).toHaveJSProperty('hidden', true)
      }
      await expect(logs).not.toContainText('booking-finished:')
    },
    async back(pageControlFocused = false) {
      await expect(logs).toContainText('booking:back,1,1,1,1,2')
      await pending()
      if (pageControlFocused) {
        await expect(page.locator('#stop')).toBeFocused()
        await confirm.locator('canvas[data-window-id]').click()
      }
      await expect(input).toBeFocused()
      await page.keyboard.press('c')
      await expect(logs).toContainText('booking-finished:1:' + tripResult)
      await expect(stage).not.toHaveClass(/game-desktop-(?:fullscreen|topmost)/)
      await expect(select).toBeHidden()
      await expect(confirm).toBeHidden()
      await expect(station).toHaveAttribute('data-blocked', 'false')
      await evaluate(page, 'bookingTrace.join("|")', 'slot|away,1,0,0,1,2|back,1,1,1,1,2|saved|confirmed|same-call')
      await evaluate(page, 'reopenBooking()', tripResult)
      await expect(logs.locator('.error')).toHaveCount(0)
    },
    async stop() {
      // An assertion can fail while the fullscreen surface covers Stop.
      if (await stage.evaluate(node => node.classList.contains('game-desktop-fullscreen'))) {
        await page.locator('#stop').evaluate(button => (button as HTMLButtonElement).click())
        await game.waitForStopped()
      } else await game.stop()
      await expect(stage).not.toHaveClass(/game-desktop-topmost/)
    },
  }
}
