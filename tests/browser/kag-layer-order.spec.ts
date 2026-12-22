import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { readScreenshotPng } from '../helpers/screenshot-png.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'

const scene = String.raw`
class OrderMenuLayer extends global.KAGLayer {
 function OrderMenuLayer(win,par){super.KAGLayer(win,par);}
}
var orderGroup,orderHistory,orderButton,orderPartner,orderStart,orderSelected="",orderWithChildren=false;
function orderKagLayer(title,color){
 var layer=new OrderMenuLayer(kag,orderGroup);kag.add(layer);
 layer.name=title;layer.type=ltOpaque;layer.setSize(32,24);
 layer.fillRect(0,0,32,24,color);layer.visible=true;return layer;
}
function orderKagSetup(){
 orderGroup=new Layer(kag,kag.fore.base);kag.add(orderGroup);
 orderGroup.setPos(24,24,32,24);orderGroup.absolute=2100000;orderGroup.visible=true;
 orderHistory=orderKagLayer("history",0xff204080);orderHistory.absolute=2000000;
 orderButton=orderKagLayer("button",0xffc83c14);
 var saved=orderButton.store();
 (Dictionary.saveStruct incontextof saved)(System.dataPath+"menu-layer.tjs");
 return orderKagState();
}
function orderKagState(){
 return orderButton.absolute+","+orderHistory.getLayerAt(16,12).name;
}
function orderKagTransitionSetup(children){
 global.orderWithChildren=children;
 orderPartner=orderKagLayer("partner",0xff2060d0);orderPartner.absolute=2000003;orderPartner.visible=false;
 orderHistory.absolute=2000002;
 orderPartner.onClick=function(x,y){global.orderSelected="partner";f.orderChoice=7;Debug.message("order-route-selected:7");};
 orderStart=new Layer(kag,kag.fore.base);kag.add(orderStart);orderStart.setPos(80,24,120,24);orderStart.setImageSize(120,24);
 orderStart.type=ltOpaque;orderStart.holdAlpha=false;orderStart.fillRect(0,0,120,24,0xff604020);
 orderStart.holdAlpha=true;orderStart.font.height=14;orderStart.drawText(4,4,"Show route",0xffffff);
 orderStart.visible=true;orderStart.absolute=2100000;
 orderStart.onClick=function(x,y){
  this.enabled=false;global.orderButton.beginTransition(%[method:"crossfade",time:100,children:global.orderWithChildren],global.orderPartner);
 };
 orderStart.onMouseUp=function(x,y,button,shift){
  // Click disabled this button and started another panel's transition.
  // The same button must still finish the press before the new link opens.
  global.Debug.message("order-button-up:"+[int(this.enabled),x,y,button,shift].join("|"));
  (global.Layer.onMouseUp incontextof this)(x,y,button,shift);
 };
 return orderKagTransitionState();
}
// MainWindow declares transCount without an initializer. KAGLayer's first
// begin/completion pair converts that void value to a numeric counter.
function orderKagTransitionState(){return [orderButton.absolute,orderHistory.absolute,orderPartner.absolute,
 orderGroup.getLayerAt(16,12).name,int(orderButton.visible),int(orderPartner.visible),
 kag.transCount===void?"void":kag.transCount,global.orderSelected].join("|");}
Debug.message("layer-order-ready");
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: KAG restores the saved depth of a menu layer above the history panel`, async ({ page }, info) => {
    test.setTimeout(90000)
    const observations: unknown[] = [], { read } = kagGameControls(page, observations)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url))
    try {
      await page.locator('#files').setInputFiles([
        { name: 'kag3_template.xp3', mimeType: 'application/octet-stream', buffer: original },
        { name: 'layer-order.tjs', mimeType: 'text/plain', buffer: Buffer.from(scene) },
        { name: 'AfterInit2.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("layer-order.tjs","savedata/layer-order.cjs",false,true,false);Scripts.execStorage("savedata/layer-order.cjs");'
          : 'Scripts.execStorage("layer-order.tjs");') },
      ])
      await expect(page.getByText('layer-order-ready', { exact: true })).toBeVisible({ timeout: 30000 })
      const exit = page.locator('.leave-fullscreen')
      if (await exit.isVisible()) await exit.click()
      const canvas = page.locator('.game-window[data-window-id] canvas[data-window-id]')
      await expect(canvas).toHaveCount(1)
      const checkButton = async (phase: string, rgb: number[]) => {
        const expected = [...rgb, 255]
        let firstMismatch: Buffer | undefined
        // Evaluating a command scrolls the console into view. Bring the
        // game back before the compositor's screenshot request. Also
        // compare the interior of the transferred 32 x 24 menu bitmap.
        try {
          await expect.poll(async () => {
            const paint = await canvas.evaluate(async (node, expected) => {
              const source = node as HTMLCanvasElement
              source.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
              await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
              const ctx = new OffscreenCanvas(24, 16).getContext('2d', { willReadFrequently: true })!
              ctx.imageSmoothingEnabled = false
              ctx.drawImage(source, -28, -28, 640, 480)
              const pixels = ctx.getImageData(0, 0, 24, 16).data, center = (8 * 24 + 12) * 4
              return { width: source.width, height: source.height, bounds: source.getBoundingClientRect().toJSON(),
                scroll: [window.scrollX, window.scrollY], center: [...pixels.slice(center, center + 4)],
                difference: pixels.findIndex((byte, i) => byte !== expected[i % 4]) }
            }, expected)
            const start = Date.now(), png = await canvas.screenshot(), elapsed = Date.now() - start
            const image = readScreenshotPng(png)
            const at = (Math.floor(image.height * 36 / 480) * image.width + Math.floor(image.width * 40 / 640)) * 4
            const center = [...image.rgba.subarray(at, at + 4)]
            if (paint.difference !== -1 || center.some((value, index) => value !== expected[index])) firstMismatch ??= png
            observations.push({ phase, expected, paint, compositor: { center, elapsed, width: image.width, height: image.height } })
            return { center, difference: paint.difference, source: paint.center }
          }).toEqual({ center: expected, difference: -1, source: expected })
        } finally {
          if (firstMismatch) await info.attach('order-first-mismatch-' + phase, { body: firstMismatch, contentType: 'image/png' })
        }
      }
      const steps = [
        { expression: 'orderKagSetup()', state: '2000001,button', rgb: [200,60,20] },
        { expression: '(orderButton.setOptions(%[index:2000000]),orderKagState())', state: '2000000,history', rgb: [32,64,128] },
        { expression: '(orderHistory.absolute=orderHistory.absolute,orderKagState())', state: '2000000,button', rgb: [200,60,20] },
        { expression: '(orderButton.setOptions(%[index:1000]),orderKagState())', state: '1000,history', rgb: [32,64,128] },
        { expression: '(orderButton.restore(Scripts.evalStorage(System.dataPath+"menu-layer.tjs")),orderKagState())', state: '2000001,button', rgb: [200,60,20] },
      ]
      for (const [index, step] of steps.entries()) {
        await evaluate(page, step.expression, step.state)
        await checkButton('step-' + index, step.rgb)
      }
      await info.attach('restored-kag-layer', { body: await canvas.screenshot(), contentType: 'image/png' })
      await evaluate(page, `orderKagTransitionSetup(${binary ? 'true' : 'false'})`,
        '2000001|2000002|2000003|history|1|0|void|')
      const start = await pointerPixel(canvas, 140, 36)
      await page.mouse.click(start.x, start.y)
      await expect(page.getByText('order-button-up:0|60|12|0|0', { exact: true })).toBeVisible()
      // Public KAGLayer.beginTransition/onTransitionCompleted perform the
      // ordinary counter and final exchange; no script stop or ordering fixup.
      await expect.poll(() => read('orderKagTransitionState()'), { timeout: 15000 })
        .toBe('2000001|2000002|2000003|partner|0|1|0|')
      await checkButton('partner', [32, 96, 208])
      const choice = await pointerPixel(canvas, 40, 36)
      await page.mouse.click(choice.x, choice.y)
      await expect(page.getByText('order-route-selected:7', { exact: true })).toBeVisible()
      await evaluate(page, 'orderKagTransitionState()+"|"+f.orderChoice',
        '2000001|2000002|2000003|partner|0|1|0|partner|7')
      await expect(page.locator('#logs p span').filter({ hasText: /^order-button-up:/ })).toHaveCount(1)
      await info.attach('transitioned-kag-layer', { body: await canvas.screenshot(), contentType: 'image/png' })
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } finally {
      try {
        await info.attach('kag-order-observations', { body: JSON.stringify(observations), contentType: 'application/json' })
      } finally {
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
        await expect(page.locator('#status')).toHaveText('待机')
      }
    }
  })
