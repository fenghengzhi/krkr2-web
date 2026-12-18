import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { lookupFont } from '../helpers/vertical-lookups.ts'

const source = String.raw`
var desk=new Window();desk.caption="Vertical dialogue";desk.setInnerSize(320,224);
var pageLayer=new Layer(desk,null);desk.add(pageLayer);pageLayer.setSize(320,224);
pageLayer.type=ltOpaque;pageLayer.holdAlpha=false;pageLayer.font.getList(0);
var turn=0,slot=System.dataPath+"column.png";
function paintColumn(x,face,value,style){
 var f=pageLayer.font;
 f.face=face;f.height=40;f.angle=2700;f.underline=!!(style&1);f.strikeout=!!(style&2);
 pageLayer.drawText(x,12,value,0xffffff,255,false);
 return f.getTextWidth(value);
}
function paintPage(){
 if(turn==4)System.doCompact();
 if(turn==5){
  pageLayer.loadImages(slot,clNone);desk.update();Debug.message("column-loaded");return;
 }
 var style=turn&3;
 pageLayer.fillRect(0,0,320,224,0xff102030);
 var a=paintColumn(64,"@Krkr Vertical vert","漢A、（ぁ",style);
 var b=paintColumn(144,"@Krkr Vertical vrt2","漢A、（ぁ",style);
 var gap="　",c=paintColumn(224,"@sans-serif",gap+gap+gap+gap,style);
 var d=paintColumn(304,"@sans-serif","漢A、（",style);
 pageLayer.fillRect(0,208,320,16,0xff305060+style);
 if(turn==3)pageLayer.saveLayerImage(slot,"png");
 desk.update();Debug.message("columns:"+turn+":"+[a,b,c,d].join(","));
}
pageLayer.onClick=function(){global.turn++;global.paintPage();};
paintPage();desk.visible=true;
`

function strokes(pixels: Buffer, x: number, length: number) {
  const columns: number[] = []
  for (let col = 0; col < 80; col++) {
    let count = 0
    for (let y = 12; y < 12 + length; y++)
      if (pixels.readUInt32BE((y * 320 + x + col) * 4) === 0xffffffff) count++
    if (count === length) columns.push(col)
  }
  return columns
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: vertical dialogue keeps continuous rules through punctuation, mixed scripts and PNG restore`,
    async ({ page }, info) => {
      test.setTimeout(90000)
      const game = await launchWindowAttention(page, backend, binary, source, [
        { name: 'flags.ttf', mimeType: 'font/ttf', buffer: lookupFont('wrapped') },
        { name: 'control.ttf', mimeType: 'font/ttf', buffer: await readFile('tests/fixtures/text-layout/vrt2.ttf') },
      ])
      const canvas = game.surface('Vertical dialogue').locator('canvas[data-window-id]')
      const frames: Buffer[] = [], runs: number[][] = [], results: unknown[] = [], failures: unknown[] = []
      try {
        await expect(canvas).toHaveJSProperty('width', 320)
        await expect(canvas).toHaveJSProperty('height', 224)
        let length = 0
        for (let step = 0; step <= 5; step++) {
          if (step) {
            const point = await pointerPixel(canvas, 42, 216)
            await page.mouse.click(point.x, point.y)
          }
          if (step === 5) await expect(page.getByText('column-loaded', { exact: true })).toBeVisible()
          else {
            const marker = page.getByText(new RegExp(`^columns:${step}:184,184,160,[0-9]+$`))
            await expect(marker).toBeVisible()
            length = Number((await marker.innerText()).split(',').at(-1))
            expect(length).toBeGreaterThan(120)
            expect(length).toBeLessThanOrEqual(196)
          }
          const style = step === 5 ? 3 : step & 3
          await expect.poll(async () => {
            const image = await canvasPixels(canvas)
            frames[step] = Buffer.from(image.rgba)
            return frames[step]!.readUInt32BE(4 * (216 * 320 + 3))
          }).toBe(0x305060ff + 256 * style)
          const frame = frames[step]!, blank = strokes(frame, 160, 160), mixed = strokes(frame, 240, length)
          runs.push(blank)
          results.push({ step, length, blank, mixed, sha256: createHash('sha256').update(frame).digest('hex') })
          await info.attach('vertical-page-' + step, { body: await canvas.screenshot({ scale: 'css', timeout: 5000 }), contentType: 'image/png' })
          // The actual font contains reverse extension lookups. The control
          // supplies the same outlines via ordinary vrt2 single substitutions.
          let ink = 0
          for (let y = 0; y < 208; y++) {
            const start = 4 * y * 320
            const actual = frame.subarray(start, start + 320)
            if (!actual.equals(frame.subarray(start + 320, start + 640))) throw new Error(`Vertical font mismatch at page ${step}, row ${y}`)
            for (let at = 0; at < actual.length; at += 4) if (actual[at] === 255) ink++
          }
          expect(ink).toBeGreaterThan(100)
          expect(mixed).toEqual(blank)
          if (style === 0) expect(blank).toEqual([])
          else expect(blank.length).toBeGreaterThan(0)
          if (step === 2) expect(Math.min(...blank)).toBeGreaterThan(Math.max(...runs[1]!))
          if (style === 3) expect(blank).toEqual([...runs[1]!, ...runs[2]!])
          if (step >= 4) expect(frame.equals(frames[style]!)).toBe(true)
        }
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } catch (error) { failures.push(error) }
      try {
        await info.attach('vertical-dialogue', { contentType: 'application/json',
          body: JSON.stringify({ results, logs: await page.locator('#logs').innerText() }, null, 2) })
        if (failures.length && frames.length) await info.attach('last-vertical-frame', {
          body: frames.at(-1)!, contentType: 'application/octet-stream',
        })
      } catch (error) { failures.push(error) }
      try { await game.stop() } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, failures.map(String).join('\n'), { cause: failures[0] })
    })
