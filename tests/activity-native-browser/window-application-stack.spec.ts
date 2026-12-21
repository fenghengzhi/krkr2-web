import type { Page } from '@playwright/test'
import { test, expect } from '../helpers/native-activity-browser.ts'
import { observeApplication } from '../helpers/system-application-browser.ts'
import { launchBooking } from '../helpers/web-fullscreen-bookmark.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  const mode = backend + (binary ? '/bytecode' : '/source')
  test(mode + ' trusted Chromium tab switch preserves a fullscreen confirmation and its keyboard route', async ({ native, baseURL }, info) => {
    test.setTimeout(90000)
    const { page } = native
    await observeApplication(page)
    await page.goto(`${baseURL}/?backend=${backend}`)
    // Isolate application deactivation from optional background suspension.
    await page.locator('#pause-background').uncheck()
    const game = await launchBooking(page, backend, binary, true)
    let other: Page | undefined
    try {
      await page.bringToFront()
      await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true)
      await game.open()
      const before = await page.evaluate(() => window.systemApplicationEvidence)
      other = await page.context().newPage()
      await other.setContent('<button>Other tab</button>')
      await other.bringToFront()
      await other.getByRole('button').click()
      await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(false)
      await game.away()
      await page.bringToFront()
      await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true)
      // Issue the confirmation key without a new click in the game.
      await game.back()
      const proof = await page.evaluate(() => window.systemApplicationEvidence)
      const events = proof.events.slice(before.events.length).filter(row => row.trusted && row.windowTarget)
      expect(events.some(row => row.type === 'blur' && !row.focused)).toBe(true)
      expect(events.some(row => row.type === 'focus' && row.focused)).toBe(true)
      expect(proof.messages.slice(before.messages.length).map(row => row.active)).toEqual([false, true])
      expect(proof.dropped).toBe(0)
    } finally {
      await info.attach('trusted-fullscreen-focus', { contentType: 'application/json',
        body: JSON.stringify({ focus: await page.evaluate(() => window.systemApplicationEvidence),
          logs: await page.locator('#logs').textContent() }) })
      await other?.close()
      await page.bringToFront()
      await game.stop()
    }
  })
}
