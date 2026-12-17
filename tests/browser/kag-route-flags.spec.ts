import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { integerStartup } from '../helpers/integer-saves.ts'
import { flagExpected, flagGame, routeFlagFiles } from '../helpers/kag-route-flags.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

for (const backend of ['asyncify', 'jspi']) for (const bytecode of [false, true])
  test(backend + '/' + (bytecode ? 'bytecode' : 'source') +
    ': choose two KAG branches, reopen the same XP3 and follow the saved flags back to the caller', async ({ page }, info) => {
    test.setTimeout(90000)
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const file = { name: 'crossing.xp3', mimeType: 'application/octet-stream',
      buffer: xp3Fixture({ ...routeFlagFiles, 'route.tjs': flagGame, 'startup.tjs': integerStartup(bytecode) },
        { compressed: true }).bytes }
    const canvas = page.locator('#stage canvas[data-window-id]')
    try {
      for (const reopening of [false, true]) {
        if (reopening) await page.reload()
        await page.locator('#files').setInputFiles(file)
        await expect(page.getByText('river-ready', { exact: true })).toBeVisible({ timeout: 20000 })
        await expect(canvas).toHaveCount(1)
        await evaluate(page, 'flagState', 'ready')
        for (const code of reopening ? [38, 37] : [37, 38]) {
          await canvas.scrollIntoViewIfNeeded()
          const box = await canvas.boundingBox()
          expect(box).not.toBeNull()
          await page.mouse.click(box!.x + box!.width * (code === 37 ? 0.25 : 0.75),
            box!.y + box!.height * (reopening ? 108 : 66) / 132)
          const event = (reopening ? 'loaded-' : 'saved-') + flagExpected(code)
          await expect(page.getByText(event, { exact: true })).toBeVisible()
          await evaluate(page, 'flagState', flagExpected(code))
          await expect.poll(() => canvas.evaluate(element => {
            const source = element as HTMLCanvasElement
            const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
            ctx.drawImage(source, 8, 12, 1, 1, 0, 0, 1, 1)
            return Array.from(ctx.getImageData(0, 0, 1, 1).data)
          })).toEqual(code === 37 ? [36, 98, 82, 255] : [153, 73, 40, 255])
          await info.attach((reopening ? 'restored-' : 'saved-') + code,
            { body: await canvas.screenshot(), contentType: 'image/png' })
        }
        await expect(page.locator('#logs .error')).toHaveCount(0)
        await page.locator('#stop').press('Enter')
        await expect(page.locator('#status')).toHaveText('待机')
        await expect(canvas).toHaveCount(0)
      }
      expect(errors).toEqual([])
    } finally {
      await info.attach('river-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
    }
  })
