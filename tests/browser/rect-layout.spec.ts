import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { evaluate } from '../helpers/browser-expression.ts'
import { rectLayoutChecks, rectLayoutSource } from '../helpers/rect-layout.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'

const scene = rectLayoutSource + String.raw`
var captionWindow=new Window();captionWindow.caption="Route map";captionWindow.setInnerSize(240,96);
var captionLayer=new Layer(captionWindow,null),captionClicks=0,captionAccepted=0;
captionWindow.add(captionLayer);captionLayer.setSize(240,96);captionLayer.type=ltOpaque;
captionLayer.holdAlpha=false;captionLayer.fillRect(0,0,240,96,0xff102030);
captionLayer.font.height=20;captionLayer.font.face="narrow.ttf";captionLayer.font.faceIsFileName=true;
var caption=makeCaption(captionLayer);
captionLayer.drawText(12,12,"AV",0xffffff);
captionLayer.onMouseDown=function(x,y,button,shift){
 global.captionClicks++;
 var r=global.caption.area;
 if(r.includedPos(x,y)){
  global.captionAccepted++;
  global.captionLayer.fillRect(r.left,r.top,r.width,r.height,0xff20b060);
 }
 global.Debug.message("caption-click-"+global.captionClicks+"-"+global.captionAccepted);
};
function captionResult(){
 var a=global.caption.area;
 return [boxText(global.caption.original),boxText(a),global.caption.metadata,
  a.includedPos(16,14),a.includedPos(27,27),a.includedPos(28,14),a.includedPos(16,28)].join("|");
}
captionWindow.visible=true;captionWindow.update();
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: text choice uses clipped native glyph bounds after the game replaces Rect`, async ({ page }, info) => {
    test.setTimeout(90000)
    const game = await launchWindowAttention(page, backend, binary, scene, [
      { name: 'narrow.ttf', mimeType: 'font/ttf', buffer: await readFile('tests/fixtures/font/narrow.ttf') },
    ])
    const canvas = game.surface('Route map').locator('canvas[data-window-id]'), failures: unknown[] = []
    try {
      await evaluate(page, 'captionResult()', '0,2,18,16|16,14,28,28|chapter-7|1|1|0|0')
      for (const row of rectLayoutChecks) await evaluate(page, row.call, row.expected)
      await expect(canvas).toHaveJSProperty('width', 240)
      await expect(canvas).toHaveJSProperty('height', 96)
      await canvas.scrollIntoViewIfNeeded()
      const pixels = () => canvas.evaluate(element => {
        const ctx = new OffscreenCanvas(240, 96).getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(element as HTMLCanvasElement, 0, 0)
        return Array.from(ctx.getImageData(10, 10, 24, 24).data)
      })
      const before = await pixels()
      expect(before.some((v, i) => i % 4 === 0 && v > 16)).toBe(true)
      // The left part of the painted glyph is outside the clipped choice.
      for (const [click, x, accepted] of [[1, 13, 0], [2, 31, 0], [3, 21, 1]] as const) {
        const box = await canvas.boundingBox()
        if (!box) throw new Error('No caption canvas')
        await canvas.click({ position: { x: x * box.width / 240, y: 20 * box.height / 96 } })
        await expect(page.getByText(`caption-click-${click}-${accepted}`, { exact: true })).toBeVisible()
        if (!accepted) expect(await pixels()).toEqual(before)
      }
      const after = before.map((v, index) => {
        const x = 10 + Math.floor(index / 4) % 24, y = 10 + Math.floor(index / 96)
        return x >= 16 && x < 28 && y >= 14 && y < 28 ? [32, 176, 96, 255][index % 4]! : v
      })
      await expect.poll(pixels).toEqual(after)
      await info.attach('selected-caption', { body: await canvas.screenshot(), contentType: 'image/png' })
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try { await game.stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Text hit rectangle or cleanup failed', { cause: failures[0] })
  })
