import { expect, type Page, type Frame } from '@playwright/test'
let sequence = 0

/** Asynchronous game callbacks may log after the expression's own result. */
export async function evaluate(page: Page | Frame, expression: string, result: string, submit: 'button' | 'enter' = 'button'): Promise<void> {
  const marker = `test-result-${++sequence}:`
  // The console is a single-line HTML input. Preserve embedded line breaks
  // (including line-comment endings) in a TJS string before native evaluation.
  const value = /[\r\n]/.test(expression) ? `Scripts.eval(${JSON.stringify(expression)})` : expression
  const source = `${JSON.stringify(marker)}+string(${value})`
  // A running state can arrive before startup has finished creating/focusing
  // its Windows. Wait for the console's own readiness before editing it.
  await expect(page.locator('#evaluate')).toBeEnabled()
  await page.locator('#expression').fill(source)
  await expect(page.locator('#expression')).toHaveValue(source)
  if (submit === 'enter') await page.locator('#expression').press('Enter', { timeout: 5000 })
  else await page.locator('#evaluate').click()
  await expect(page.getByText(marker + result, { exact: true })).toBeVisible()
}
