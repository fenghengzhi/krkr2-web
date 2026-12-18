import { test, expect } from '@playwright/test'
import { layerTransferCases, layerTransferSource } from '../helpers/layer-transfers.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'

const program = layerTransferSource + String.raw`
transferWindow.caption="Gallery cards";transferWindow.innerSunken=false;
transferWindow.setInnerSize(96,64);
transferWindow.drawDevice.preferredDrawer=Window.PassThroughDrawDevice.dtDrawDib;
transferWindow.drawDevice.recreate();
var transferPage=0,transferCard=new Layer(transferWindow,transferRoot);
transferWindow.add(transferCard);
transferInput.visible=false;transferOutput.visible=false;transferCard.visible=false;
transferRoot.face=dfAlpha;transferRoot.holdAlpha=false;
function showTransferPage(){
 var src=global.transferInput,group=global.transferCard,dst=global.transferRoot,page=global.transferPage;
 var colors=[0xff247caa,0xffdc8842,0xff80bc58],types=[ltBinder,ltEffect,ltFilter];
 src.setImageSize(24,24);src.setSize(24,24);src.setClip();src.face=dfAlpha;
 src.fillRect(0,0,12,24,colors[page]);src.fillRect(12,0,12,24,colors[(page+1)%3]);
 group.type=types[page];group.assignImages(src);
 src.fillRect(0,0,24,24,0xff00ff00);
 dst.setClip();dst.fillRect(0,0,96,64,0xff102030);
 dst.fillRect(32,48,32,12,0xffe0d8c0);
 dst.setClip(7,18,80,19);
 dst.operateRect(4,16,group,0,0,24,24);
 dst.operateStretch(36,16,24,24,group,6,0,12,24);
 dst.operateAffine(group,0,0,24,24,true,0,1,-1,0,91,16);
 dst.setClip();dst.update();global.transferWindow.update();
 Debug.message("gallery-card:"+page+":"+src.getMainPixel(0,0));
}
transferRoot.onClick=function(x,y){
 if(x>=32 && x<64 && y>=48 && y<60){
  global.transferPage=(global.transferPage+1)%3;
  global.showTransferPage();
 }
};
transferWindow.visible=true;
`

// Compare all pixels including the cleared margins using independently
// positioned color bars, without the engine's clipping or raster functions.
function mismatch(frame: Awaited<ReturnType<typeof canvasPixels>>, phase: number) {
  if (frame.width !== 96 || frame.height !== 64) return [frame.width, frame.height]
  const colors = [0x247caa, 0xdc8842, 0x80bc58], first = colors[phase]!, last = colors[(phase + 1) % 3]!
  for (let y = 0; y < 64; y++) for (let x = 0; x < 96; x++) {
    let rgb = x >= 32 && x < 64 && y >= 48 && y < 60 ? 0xe0d8c0 : 0x102030
    if (y >= 18 && y < 37) {
      if (x >= 7 && x < 28) rgb = x < 16 ? first : last
      if (x >= 36 && x < 60) rgb = x < 48 ? first : last
      if (x >= 68 && x < 87) rgb = y < 28 ? first : last
    }
    const at = 4 * (96 * y + x), data = frame.rgba
    if (data[at] !== rgb >>> 16 || data[at + 1] !== (rgb >>> 8 & 255) ||
        data[at + 2] !== (rgb & 255) || data[at + 3] !== 255)
      return [x, y, rgb, ...data.slice(at, at + 4)]
  }
  return null
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  test(`${backend}/${binary ? 'bytecode' : 'source'}: borrowed gallery art survives redraws, clipping and a quarter turn`, async ({ page }, info) => {
    test.setTimeout(90000)
    const game = await launchWindowAttention(page, backend, binary, program)
    const canvas = game.surface('Gallery cards').locator('canvas[data-window-id]')
    try {
      await expect(canvas).toBeVisible()
      // Draw the gallery independently of whether the SDK diagnostics agree.
      await evaluate(page, '(showTransferPage(),transferPage)', '0')
      for (let phase = 0; phase < 3; phase++) {
        if (phase) {
          const point = await pointerPixel(canvas, 48, 54)
          await page.mouse.click(point.x, point.y)
        }
        await expect(page.getByText('gallery-card:' + phase + ':65280', { exact: true })).toBeVisible()
        let captured: Awaited<ReturnType<typeof canvasPixels>> | undefined
        try {
          await expect.poll(async () => {
            captured = await canvasPixels(canvas)
            return mismatch(captured, phase)
          }).toBeNull()
        } finally {
          if (captured) await info.attach('gallery-' + phase + '.rgba', {
            body: Buffer.from(captured.rgba), contentType: 'application/octet-stream',
          })
        }
        await info.attach('gallery-' + phase, { body: await canvas.screenshot(), contentType: 'image/png' })
      }
      for (const { id, expected } of layerTransferCases) await evaluate(page, `layerTransferRun("${id}")`, expected)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } finally {
      try {
        await info.attach('layer-transfer-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      } finally {
        await game.stop()
      }
    }
  })
}
