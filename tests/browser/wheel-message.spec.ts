import { expect, test } from '@playwright/test'
import { readGameConsole } from '../helpers/kag-game-controls.ts'
import { expectAttentionAnchor, launchWindowAttention } from '../helpers/web-window-attention.ts'
import { wheelWindow } from '../helpers/wheel-message.ts'

interface WheelSample {
  x: number
  y: number
  delta: number
  unit: number
  height: number
  trusted: boolean
  consumed: boolean
}
type Observed = HTMLElement & { wheelSample?: WheelSample }

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: message wheel delivers the observed screen point while IME hints stay with the browser`, async ({ page }, info) => {
    test.setTimeout(90000)
    const game = await launchWindowAttention(page, backend, binary, wheelWindow),
      surface = game.surface('Wheel message'), canvas = surface.locator('canvas[data-window-id]'),
      text = surface.locator('textarea.game-text-input'), failures: unknown[] = [], observations: unknown[] = []
    let sequence = 0
    const read = async (expression: string) => {
      const { value } = await readGameConsole(page, expression, `wheel-read-${++sequence}:`, 10000, false)
      observations.push({ expression, value })
      return value
    }
    try {
      const exit = page.locator('.leave-fullscreen')
      if (await exit.isVisible()) await exit.click()
      await expect(canvas).toBeVisible()
      await canvas.focus()
      await expect(text).toBeFocused()
      await expectAttentionAnchor(surface, .25, .3)
      expect(await text.getAttribute('inputmode')).toBeNull()
      expect(await read('System.getArgument("-wheel")+"|"+int(wheelRoot.imeMode==imDisable)')).toBe('none|1')
      await canvas.evaluate(element => {
        element.addEventListener('wheel', event => {
          const sample = event as WheelEvent
          ;(element as Observed).wheelSample = { x: sample.screenX, y: sample.screenY,
            delta: sample.deltaY, unit: sample.deltaMode, height: element.clientHeight,
            trusted: sample.isTrusted, consumed: sample.defaultPrevented }
        }, { passive: true, once: true })
      })
      await canvas.hover({ position: { x: 63, y: 39 } })
      await page.mouse.wheel(0, -120)
      const sample = await canvas.evaluate(async element => {
        for (let i = 0; i < 120 && !(element as Observed).wheelSample; i++)
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
        return (element as Observed).wheelSample
      })
      expect(sample).toBeDefined()
      observations.push(sample)
      expect(sample!.trusted).toBe(true)
      expect(sample!.consumed).toBe(true)
      const delta = Math.trunc(-sample!.delta * (sample!.unit === 1 ? 40 : sample!.unit === 2 ? sample!.height : 1))
      expect(delta).toBeGreaterThan(0)
      const expected = ['window', 'layer'].map(role =>
        [role, 0, delta, Math.trunc(sample!.x), Math.trunc(sample!.y)].join('|')).join(',')
      await expect.poll(() => read('wheelRows.join(",")'), { timeout: 15000 }).toBe(expected)
      await canvas.focus()
      await expect(text).toBeFocused()
      await page.keyboard.insertText('雪の庭')
      await expect.poll(() => read('wheelText')).toBe('雪の庭')
      expect(await read('(wheelRoot.imeMode=imOpen,wheelRoot.imeMode)')).toBe('2')
      await expectAttentionAnchor(surface, .25, .3)
      expect(await text.getAttribute('inputmode')).toBeNull()
      // The player disabled programmatic IME control before creating its
      // first Window. A new Layer mode can move the caret without retiring
      // the unfinished edit. Observe the new anchor before committing.
      await expect(text).toBeFocused()
      await text.evaluate(node => {
        node.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
        ;(node as HTMLTextAreaElement).value = 'はな'
        node.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', isComposing: true, bubbles: true }))
      })
      expect(await read('(wheelRoot.imeMode=imHira,wheelRoot.setAttentionPos(40,45),wheelRoot.imeMode)')).toBe('6')
      await expectAttentionAnchor(surface, .125, .25)
      await expect(text).toBeFocused()
      await expect(text).toHaveValue('はな')
      expect(await text.getAttribute('inputmode')).toBeNull()
      expect(await text.getAttribute('lang')).toBeNull()
      await text.evaluate(node => {
        node.dispatchEvent(new CompositionEvent('compositionend', { data: '花', bubbles: true }))
        ;(node as HTMLTextAreaElement).value = '花'
        node.dispatchEvent(new InputEvent('input', { inputType: 'insertFromComposition', bubbles: true }))
      })
      await expect.poll(() => read('wheelText')).toBe('雪の庭花')
      await expect(text).toHaveValue('')
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try {
      await info.attach('wheel-screen-and-text', { body: JSON.stringify({ backend, binary, observations,
        scope: 'Trusted browser wheel, DOM caret, inputmode attribute and committed text. No OS IME window observation.' }, null, 2),
        contentType: 'application/json' })
    } catch (error) { failures.push(error) }
    try { await game.stop() } catch (error) { failures.push(error) }
    if (failures.length) throw new AggregateError(failures, 'Wheel message, committed text or cleanup failed', { cause: failures[0] })
  })
