import { test, expect } from '@playwright/test'
import { layerPanelFocusGame } from '../helpers/layer-panel-focus.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: closing nested options returns the keyboard to the panel's Continue choice`, async ({ page }, info) => {
    test.setTimeout(60000)
    const failures: unknown[] = []
    let game: Awaited<ReturnType<typeof launchWindowAttention>> | undefined
    try {
      await page.setViewportSize({ width: 1100, height: 800 })
      game = await launchWindowAttention(page, backend, binary, layerPanelFocusGame)
      const surface = game.surface('Options return'), canvas = surface.locator('canvas[data-window-id]'),
        keyboard = surface.locator('.game-text-input')
      const open = async (state: string) => {
        await canvas.scrollIntoViewIfNeeded()
        const point = await pointerPixel(canvas, 200, 24)
        await page.mouse.click(point.x, point.y)
        await expect(keyboard).toBeFocused()
        await expect(page.getByText('panel-open:' + state, { exact: true })).toBeVisible()
      }
      // The child would redirect a Tab search to Options. Hiding its ancestor
      // must instead call the panel's search handler and select Continue.
      await open('0|0|field|1|1|1||0')
      await page.keyboard.press('Escape')
      await expect(page.getByText('panel-closed:0|0|continue|0|1|1|panel|0', { exact: true })).toBeVisible()
      await expect(keyboard).toBeFocused()
      await info.attach('hidden-options-return', { body: await canvas.screenshot(), contentType: 'image/png' })
      await page.keyboard.press('Enter')
      await expect(page.getByText('panel-chapter:1|1|continue|0|1|1|panel|0', { exact: true })).toBeVisible()

      // The same normal interaction disables the panel this time. Its visible
      // child still cannot retain focus or steal Enter from the next chapter.
      await open('1|1|field|1|1|1|panel|0')
      await page.keyboard.press('Escape')
      await expect(page.getByText('panel-closed:1|1|continue|1|0|1|panel,panel|0', { exact: true })).toBeVisible()
      await expect(keyboard).toBeFocused()
      await info.attach('disabled-options-return', { body: await canvas.screenshot(), contentType: 'image/png' })
      await page.keyboard.press('Enter')
      await expect(page.getByText('panel-chapter:1|2|continue|1|0|1|panel,panel|0', { exact: true })).toBeVisible()
      await expect(page.locator('#logs')).not.toContainText('panel-wrong:')
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try { await info.attach('panel-focus-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }) }
    catch (error) { failures.push(error) }
    try {
      if (game) await game.stop()
      else if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Options focus return or cleanup failed', { cause: failures[0] })
  })
