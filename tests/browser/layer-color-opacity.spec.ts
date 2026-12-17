import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { layerColorOpacityFrame, layerColorOpacitySource, layerColorOpacityStates } from '../helpers/layer-color-opacity.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: restoring a shaded chapter across zero opacity keeps its pixels and Continue button working`, async ({ page }, info) => {
    test.setTimeout(90000)
    const failures: unknown[] = [], observations: unknown[] = [],
      game = await launchWindowAttention(page, backend, binary, layerColorOpacitySource + `
colorOpacityMenu();
Debug.message("chapter-hit="+(colorOpacityRoot.getLayerAt(40,130)===colorOpacityButton)+",button-mask="+
 (colorOpacityButton.imageWidth>40 && colorOpacityButton.imageHeight>30 ? colorOpacityButton.getMaskPixel(40,30) : -1));
`),
      canvas = game.surface('Chapter fade').locator('canvas[data-window-id]')
    let captured: Awaited<ReturnType<typeof canvasPixels>> | undefined
    try {
      await expect(canvas).toHaveJSProperty('width', 320); await expect(canvas).toHaveJSProperty('height', 160)
      for (let phase = 0; phase < 3; phase++) {
        if (phase) {
          await evaluate(page, '[colorOpacityButton.getMaskPixel(40,30),colorOpacityVeil.getMaskPixel(40,30),' +
            'int(colorOpacityRoot.getLayerAt(40,130)===colorOpacityButton)].join("|")', '255|1|1')
          const point = await pointerPixel(canvas, 40, 130)
          observations.push({ phase, click: point, target: await canvas.evaluate((element, point) => {
            const hit = document.elementFromPoint(point.x, point.y)
            return { reachedCanvas: hit === element, tag: hit?.tagName, className: hit?.className,
              canvas: element.getBoundingClientRect().toJSON() }
          }, point) })
          await page.mouse.click(point.x, point.y)
        }
        await expect(page.getByText((phase ? 'color-opacity:' : 'color-opacity-ready:') + layerColorOpacityStates[phase],
          { exact: true })).toBeVisible()
        await evaluate(page, 'colorOpacityState()', layerColorOpacityStates[phase]!)
        const expected = layerColorOpacityFrame(phase)
        await expect.poll(async () => {
          const image = captured = await canvasPixels(canvas)
          if (image.width !== 320 || image.height !== 160) return { dimensions: [image.width, image.height] }
          if (image.bounds.width !== 320 || image.bounds.height !== 160) return { cssDimensions: [image.bounds.width, image.bounds.height] }
          for (let at = 0; at < expected.length; at++) if (image.rgba[at] !== expected[at])
            return { at, expected: expected[at], actual: image.rgba[at] }
          return null
        }).toBeNull()
        observations.push({ phase, state: layerColorOpacityStates[phase], width: captured!.width, height: captured!.height,
          bounds: captured!.bounds, devicePixelRatio: captured!.devicePixelRatio })
        await info.attach('chapter-opacity-' + phase, { body: await canvas.screenshot({ scale: 'css', timeout: 5000 }), contentType: 'image/png' })
        await info.attach('chapter-opacity-' + phase + '-rgba', { body: Buffer.from(captured!.rgba), contentType: 'application/octet-stream' })
      }
      await evaluate(page, 'colorOpacityLetterButton()', '255|0|1')
      const hole = await page.getByText(/^chapter-letter-hole:\d+,\d+,\d+$/).innerText()
      const [x, y, strokeX] = hole.slice('chapter-letter-hole:'.length).split(',').map(Number) as [number, number, number]
      await expect.poll(async () => {
        const image = await canvasPixels(canvas)
        if (!image) return false
        const red = (at: number) => image.rgba[((100 + y) * image.width + at) * 4]
        return red(x) === red(300) && red(x)! < 16 && red(strokeX) === 255
      }).toBe(true)
      const point = await pointerPixel(canvas, x, 100 + y)
      await page.mouse.click(point.x, point.y)
      await expect(page.getByText(`chapter-letter-click:${x},${y}`, { exact: true })).toBeVisible()
      await evaluate(page, 'colorOpacityStory', 'LETTER SELECTED')
      observations.push({ unheldLetterHole: { x, y }, click: point })
      await evaluate(page, 'colorOpacitySpaceButton()', '0|255|1|255|0|1')
      const target = await page.getByText(/^chapter-space-target:\d+$/).innerText(),
        gap = Number(target.slice('chapter-space-target:'.length))
      await expect.poll(async () => {
        const image = await canvasPixels(canvas)
        let left = false, right = false
        for (let row = 100; row < 160; row++) for (let col = 0; col < 320; col++) {
          const red = image.rgba[(row * 320 + col) * 4]!
          if (col === gap && (red >= 16 || red !== image.rgba[(row * 320 + 300) * 4])) return false
          if (red >= 96) {
            left ||= col < gap
            right ||= col > gap
          }
        }
        return left && right
      }).toBe(true)
      const gapPoint = await pointerPixel(canvas, gap, 124)
      await page.mouse.click(gapPoint.x, gapPoint.y)
      await expect(page.getByText(`chapter-space-click:${gap},24`, { exact: true })).toBeVisible()
      await evaluate(page, 'colorOpacityStory', 'SPACED LABEL SELECTED')
      observations.push({ partialOpacityTextGap: { x: gap, y: 24 }, click: gapPoint })
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try {
      await info.attach('chapter-opacity-observations', { contentType: 'application/json', body: JSON.stringify({
        source: layerColorOpacitySource, observations, logs: await page.locator('#logs').innerText(),
        failures: failures.map((error) => error instanceof Error ? error.message : String(error)),
        scope: 'Two real Layer button clicks at (40,130) restore then continue a chapter. Public reads require local (40,30) mask 255, veil mask 1 and the correct target. Screenshots and complete scene RGBA bytes cover opacity 96,32,-32. A click inside the O counter selects the letter. The final click selects a half-opacity label through the gap between two visible letters. Its shadow and blank spaces must leave the gap mask intact.' }, null, 2) })
    } catch (error) { failures.push(error) }
    try { await game.stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Chapter opacity or cleanup failed', { cause: failures[0] })
  })
