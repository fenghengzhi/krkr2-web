import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { postedKagSource } from '../helpers/window-post-input.ts'
import { kagButtonPicture } from '../helpers/kag-button-picture.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode observer' : 'source observer'}: original KAG padKeyMap posts a real mouse-key click into its Layer tree`, async ({ page }, info) => {
    test.setTimeout(90000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = [],
      original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url))
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    try {
      expect(createHash('sha256').update(original).digest('hex'))
        .toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
      await info.attach('posted-kag-observer', { body: postedKagSource, contentType: 'text/plain' })
      await page.locator('#files').setInputFiles([
        { name: 'kag3_template.xp3', mimeType: 'application/octet-stream', buffer: original },
        { name: 'posted-observer.tjs', mimeType: 'text/plain', buffer: Buffer.from(postedKagSource) },
        { name: 'AfterInit2.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("posted-observer.tjs","savedata/posted-observer.cjs",false,true,false);Scripts.execStorage("savedata/posted-observer.cjs");'
          : 'Scripts.execStorage("posted-observer.tjs");') },
      ])
      await expect(page.getByText('posted-kag-observer-ready', { exact: true })).toBeVisible({ timeout: 30000 })
      await expect(page.locator('#evaluate')).toBeEnabled()
      const exit = page.locator('.leave-fullscreen')
      if (await exit.isVisible()) await exit.click()
      // Only game-owned configuration and the test's button are added. In
      // particular MainWindow.action/onKeyDown and Window.postInputEvent are
      // never replaced or invoked directly by this harness.
      await evaluate(page, '(preparePostedKag(),[kag.padKeyMap[VK_F8],kag.useMouseKey,postedKagCount,postedKagButton.getMainPixel(16,12)].join(","))',
        '13,1,0,' + 0x204080)
      const surface = page.locator('.game-window[data-window-id]'), canvas = surface.locator('canvas[data-window-id]')
      await expect(surface).toHaveCount(1)
      await canvas.scrollIntoViewIfNeeded()
      // Observe the transferred canvas independently of the compositor and
      // the Layer. Stay four logical pixels inside every edge of the button.
      const button = (rgba: number[], budget = 0) => canvas.evaluate((node, { rgba, budget }) => {
        const source = node as HTMLCanvasElement
        const context = new OffscreenCanvas(24, 16).getContext('2d', { willReadFrequently: true })!
        context.imageSmoothingEnabled = false
        const sample = () => {
          context.clearRect(0, 0, 24, 16)
          context.drawImage(source, -24, -24, 640, 480)
          const bytes = context.getImageData(0, 0, 24, 16).data, at = (8 * 24 + 12) * 4
          return { at: performance.now(), width: source.width, height: source.height,
            box: source.getBoundingClientRect().toJSON(), scroll: [window.scrollX, window.scrollY],
            scale: window.devicePixelRatio, center: [...bytes.slice(at, at + 4)],
            difference: bytes.findIndex((byte, i) => byte !== rgba[i % 4]) }
        }
        // In the Firefox trace, resolving the second locator took 8.2 s.
        // Observe successive paints of the same surface inside the page.
        const first = sample()
        let last = first, attempts = 1
        const result = () => ({ ...last, attempts, first })
        if (!budget || first.difference === -1) return result()
        return new Promise<ReturnType<typeof result>>((resolve, reject) => {
          const read = () => {
            try {
              if (performance.now() - first.at < budget && source.isConnected) {
                last = sample()
                attempts++
                if (last.difference !== -1) { frame = requestAnimationFrame(read); return }
              }
              clearTimeout(deadline)
              resolve(result())
            } catch (error) { clearTimeout(deadline); reject(error) }
          }
          let frame = requestAnimationFrame(read)
          const deadline = window.setTimeout(() => { cancelAnimationFrame(frame); resolve(result()) }, budget)
        })
      }, { rgba, budget })
      const blue = [32, 64, 128, 255], red = [200, 60, 20, 255]
      try {
        const pixels = await button(blue, 12_000)
        observations.push({ stage: 'ready', pixels })
        expect(pixels).toMatchObject({ center: blue, difference: -1 })
      } catch (error) {
        failures.push(error)
        try {
          await info.attach('posted-kag-before-click', { body: await canvas.screenshot({ timeout: 3000 }), contentType: 'image/png' })
        } catch (capture) { observations.push({ stage: 'before-click', error: String(capture) }) }
      }
      const size = await canvas.evaluate((el) => ({ width: (el as HTMLCanvasElement).width, height: (el as HTMLCanvasElement).height })),
        box = await canvas.boundingBox()
      expect(box).not.toBeNull()
      expect(size.width).toBeGreaterThan(0); expect(size.height).toBeGreaterThan(0)
      // KAG's original logical primary is 640x480; use the actual displayed
      // canvas projection. Merely move/focus, so only F8's posted path can click.
      await page.mouse.move(box!.x + box!.width * 36 / 640, box!.y + box!.height * 32 / 480)
      await canvas.focus()
      await expect(surface.locator('.game-text-input')).toBeFocused()
      await page.keyboard.press('F8')
      await expect(page.getByText('posted-kag-click:1', { exact: true })).toBeVisible()
      let screenshot: Buffer | undefined, mismatch: Buffer | undefined
      try {
        const clicked = await button(red, 12000)
        observations.push({ stage: 'delivered', pixels: clicked })
        expect(clicked).toMatchObject({ center: red, difference: -1 })
        await expect.poll(async () => {
          const { png, ...picture } = await kagButtonPicture(canvas, 36, 32, red)
          screenshot = png
          if (!picture.screenshot.stable || picture.screenshot.difference !== -1 || picture.screenshot.center.some((byte, i) => byte !== red[i]) ||
              picture.before.difference !== -1 || picture.after.difference !== -1) mismatch ??= png
          observations.push({ stage: 'clicked', ...picture })
          return picture
        }).toMatchObject({ screenshot: { stable: true, center: red, difference: -1 },
          before: { center: red, difference: -1 }, after: { center: red, difference: -1 } })
      } catch (error) { failures.push(error) }
      if (mismatch) await info.attach('posted-kag-first-mismatch', { body: mismatch, contentType: 'image/png' })
      if (screenshot) await info.attach('posted-kag-real-click', { body: screenshot, contentType: 'image/png' })
      await evaluate(page, '[postedKagCount,postedKagButton.getMainPixel(16,12),System.getKeyState(VK_RETURN),System.getKeyState(VK_LBUTTON)].join(",")',
        '1,' + 0xc83c14 + ',0,0')
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try {
      await info.attach('posted-kag-pixels', { body: JSON.stringify(observations), contentType: 'application/json' })
      await info.attach('posted-kag-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
    }
    catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Original KAG posted input or cleanup failed', { cause: failures[0] })
  })
