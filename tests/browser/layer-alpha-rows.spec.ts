import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { layerAlphaRows, layerAlphaSource, additiveFrameMismatch } from '../helpers/layer-alpha-rows.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'

const source = layerAlphaSource + `
rowWin.caption="Alpha rows";rowWin.borderStyle=bsNone;rowWin.innerSunken=false;
rowWin.setInnerSize(16,1);rowWin.drawDevice.preferredDrawer=Window.PassThroughDrawDevice.dtDrawDib;
rowWin.drawDevice.recreate();rowWin.visible=true;
var rowPanel;
function displayAlphaRow(){
 rowRoot.face=dfAlpha;rowRoot.fillRect(0,0,16,1,0xff000000);
 rowPanel=new Layer(rowWin,rowRoot);rowWin.add(rowPanel);rowPanel.type=ltAlpha;rowPanel.setSize(8,1);
 rowPanel.fillRect(0,0,8,1,0x7fff0000);rowPanel.opacity=129;rowPanel.visible=true;
 rowWin.update();return rowWin.drawDevice.drawer;
}`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  test(`${backend}/${binary ? 'bytecode' : 'source'}: software Window presents stock alpha scanlines and captures their masks`, async ({ page }, info) => {
    test.setTimeout(90000)
    const game = await launchWindowAttention(page, backend, binary, source)
    try {
      for (const { id, expected } of layerAlphaRows)
        await evaluate(page, `layerAlphaRun("${id}")`, expected)
      await evaluate(page, 'displayAlphaRow()', '1')
      const canvas = game.surface('Alpha rows').locator('canvas[data-window-id]')
      const red = [62, 62, 62, 62, 62, 62, 63, 63, 0, 0, 0, 0, 0, 0, 0, 0]
      await expect.poll(() => canvas.evaluate((node) => {
        const surface = node as HTMLCanvasElement, out = new OffscreenCanvas(surface.width, surface.height)
        const ctx = out.getContext('2d')!
        ctx.drawImage(surface, 0, 0)
        return [surface.width, surface.height, ...ctx.getImageData(0, 0, surface.width, surface.height).data]
      })).toEqual([16, 1, ...red.flatMap((r) => [r, 0, 0, 255])])
      await evaluate(page, '(layerAdditiveMenu(),0)', '0')
      const glow = game.surface('Transparent glow stamps').locator('canvas[data-window-id]')
      for (let phase = 0; phase < 4; phase++) {
        if (phase) { const point = await pointerPixel(glow, 160, 96); await page.mouse.click(point.x, point.y) }
        await expect(page.getByText(`additive-game:${phase}:2113632:255`, { exact: true })).toBeVisible()
        let captured: Awaited<ReturnType<typeof canvasPixels>> | undefined
        await expect.poll(async () => {
          captured = await canvasPixels(glow)
          return additiveFrameMismatch(Uint8Array.from(captured.rgba), captured.width, captured.height, phase)
        }).toBeNull()
        await info.attach(`glow-stamps-${phase}-rgba`, { body: Buffer.from(captured!.rgba), contentType: 'application/octet-stream' })
        await info.attach(`glow-stamps-${phase}`, { body: await glow.screenshot(), contentType: 'image/png' })
      }
    } finally { await game.stop() }
  })
}
