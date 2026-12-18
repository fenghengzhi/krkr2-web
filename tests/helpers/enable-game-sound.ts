import { expect, type Frame, type Page } from '@playwright/test'

/** Browser autoplay may finish before a real gesture reaches the control.
 * Only request activation. A muted game must fail the audible-state check. */
export async function enableGameSound(page: Page | Frame, gesture: 'click' | 'enter' = 'click') {
  const enable = page.locator('#sound-enable')
  if (await enable.isVisible()) {
    try {
      if (gesture === 'enter') await enable.press('Enter', { timeout: 3000 })
      else await enable.click({ timeout: 3000 })
    } catch (error) {
      // Losing the target is expected only when the device has already
      // started while Playwright was waiting for an actionable button.
      if (!(error instanceof Error && error.name === 'TimeoutError') || !await enable.isHidden()) throw error
    }
  }
  await expect(page.locator('#sound-status')).toHaveText('声音已开启。')
  await expect(enable).toBeDisabled()
  await expect(page.locator('#sound-toggle')).toHaveText('静音')
}
