import { test, expect, type Page } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { layerPixelCases, layerPixelSource } from '../helpers/layer-pixels.ts'
import { layerControlCases, layerControlSource } from '../helpers/layer-controls.ts'
import { choiceMenuSource, layerHitCases, layerHitSource } from '../helpers/layer-hit.ts'
import { readScreenshotPng } from '../helpers/screenshot-png.ts'
import { inputRoute, inputScenarios, rejoiningInputRoute, stagedInputRoute } from '../helpers/layer-input-route.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'

const scene = String.raw`
var win=new Window();win.visible=true;win.setInnerSize(160,80);
var root=new Layer(win,null);root.setSize(160,80);root.fillRect(0,0,160,80,0xff17202a);
`

async function launch(page: Page, backend: string, binary: boolean, source: string) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`/?backend=${backend}`)
  test.skip(
    backend === 'jspi' && !(await page.evaluate(() => 'Suspending' in WebAssembly)),
    'JSPI unavailable',
  )
  const startup = binary
    ? 'Scripts.compileStorage("browser-province.tjs","savedata/browser-province.cjs",false,true,false);Scripts.execStorage("savedata/browser-province.cjs");'
    : 'Scripts.execStorage("browser-province.tjs");'
  await page.locator('#files').setInputFiles([
    { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(startup) },
    {
      name: 'browser-province.tjs',
      mimeType: 'text/plain',
      buffer: Buffer.from(scene + source + '\nDebug.message("browser-province-ready");'),
    },
  ])
  await expect(page.getByText('browser-province-ready', { exact: true })).toBeVisible()
  await expect(page.locator('#evaluate')).toBeEnabled()
  return async () => {
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    await expect(page.locator('.game-text-input')).toHaveCount(0)
    await expect(page.locator('#logs')).not.toContainText('Worker did not stop in time')
    await expect(page.locator('#logs')).not.toContainText('RPC client has been disposed')
    expect(errors).toEqual([])
  }
}

async function clickCanvas(page: Page, x: number, y: number, result: string) {
  const canvas = page.locator('canvas')
  await expect(canvas).toHaveJSProperty('width', 160)
  await expect(canvas).toHaveJSProperty('height', 80)
  const point = await pointerPixel(canvas, x, y)
  await page.mouse.click(point.x, point.y)
  // Both the target and the primary Layer acknowledge delivery. A miss is
  // proved by the primary's actual callback, not by immediately reading zero.
  await expect(page.getByText(result, { exact: true })).toBeVisible()
}

for (const backend of ['asyncify', 'jspi']) {
  for (const binary of [false, true]) {
    const mode = `${backend}/${binary ? 'bytecode' : 'source'}`

    test(`${mode}: a clicked trail and a keyboard choice return to the saved KAG caller`, async ({ page }, info) => {
      test.setTimeout(60000)
      const game = await launchWindowAttention(page, backend, binary, inputRoute,
        Object.entries(inputScenarios).map(([name, body]) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(body) })))
      const canvas = game.surface('Crossroads').locator('canvas[data-window-id]')
      try {
        await expect(page.getByText('route-ready', { exact: true })).toBeVisible()
        const point = await pointerPixel(canvas, 36, 38)
        await page.mouse.click(point.x, point.y)
        await expect(page.getByText('route-marked:harbor:M', { exact: true })).toBeVisible()
        await page.keyboard.press('ArrowRight')
        await page.keyboard.press('Enter')
        await expect(page.getByText('route-saved:MKR:0', { exact: true })).toBeVisible()
        await expect(page.locator('#save-status')).toContainText(`${binary ? 2 : 1} 个存档文件，已保存`)
        await expect(page.locator('#logs .error')).toHaveCount(0)
        await info.attach('route-choices', { body: await canvas.screenshot(), contentType: 'image/png' })
      } finally { await game.stop() }
      await game.reopen()
      try {
        await expect(page.getByText('route-loaded:TICKET:1', { exact: true })).toBeVisible()
        await expect(page.getByText('route-returned:GROVE:0', { exact: true })).toBeVisible()
        await expect.poll(async () => {
          const { width, height, rgba } = await canvasPixels(canvas)
          if (width !== 160 || height !== 80) return [width, height]
          const expected = [33, 118, 80, 255]
          for (let i = 0; i < rgba.length; i++) if (rgba[i] !== expected[i % 4]) return [i, rgba[i]]
          return null
        }).toBeNull()
        await info.attach('route-after-return', { body: await canvas.screenshot(), contentType: 'image/png' })
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally { await game.stop() }
    })

    for (const menu of [stagedInputRoute, rejoiningInputRoute])
    test(`${mode}: a ${menu === stagedInputRoute ? 'staged' : 'rejoined'} chapter menu keeps the selected button when the cover is dismissed`, async ({ page }, info) => {
      test.setTimeout(60000)
      const game = await launchWindowAttention(page, backend, binary, menu,
        Object.entries(inputScenarios).map(([name, body]) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(body) })))
      const canvas = game.surface('Staged chapters').locator('canvas[data-window-id]')
      const harbor = [36, 100, 162, 255], forest = [33, 118, 80, 255]
      const checkScene = (left: number[], right = left) => expect.poll(async () => {
        const { width, height, rgba } = await canvasPixels(canvas)
        if (width !== 160 || height !== 80) return [width, height]
        for (let i = 0; i < rgba.length; i++) {
          const color = i % (width * 4) < 80 * 4 ? left : right
          if (rgba[i] !== color[i % 4]) return [i, rgba[i]]
        }
        return null
      }).toBeNull()
      try {
        await expect(page.getByText('stage-cover', { exact: true })).toBeVisible()
        await checkScene([19, 32, 51, 255])
        const point = await pointerPixel(canvas, 36, 38)
        await page.mouse.click(point.x, point.y)
        if (menu === rejoiningInputRoute) {
          await expect(page.getByText('stage-waiting:forest', { exact: true })).toBeVisible()
          await checkScene([64, 48, 80, 255])
          await evaluate(page, 'int(stagePanel.parent===null && eastChoice.focused)', '1')
          await canvas.focus()
          await page.keyboard.press('Enter')
          await expect(page.getByText('stage-page:forest', { exact: true })).toBeVisible()
          await evaluate(page, '[stageVisits,stageLeaves,stageSaves,int(stagePanel.parent===cover)].join("|")', '1|0|0|1')
          await canvas.focus()
        }
        await expect(page.getByText('stage-page:forest', { exact: true })).toBeVisible()
        await checkScene(harbor, forest)
        await info.attach('staged-choices', { body: await canvas.screenshot(), contentType: 'image/png' })
        if (binary) await page.keyboard.press('ArrowLeft')
        await page.keyboard.press('Enter')
        await expect(page.getByText('stage-saved:' + (binary ? 'harbor' : 'forest'), { exact: true })).toBeVisible()
        await expect(page.locator('#save-status')).toContainText(`${binary ? 2 : 1} 个存档文件，已保存`)
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally { await game.stop() }
      await game.reopen()
      try {
        await expect(page.getByText(`stage-returned:${binary ? 'PORT' : 'GROVE'}:0`, { exact: true })).toBeVisible()
        await checkScene(binary ? harbor : forest)
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally { await game.stop() }
    })

    test(`${mode}: a choice can consume Return and then allow its parent to commit once`, async ({ page }, info) => {
      // Keep the same Worker and separate TJS turns for all sixteen rows.
      // Negative receiver checks throw many native exceptions on WebKit.
      test.setTimeout(90000)
      const observed: { id: string; elapsedMs: number }[] = [], failures: unknown[] = []
      const started = Date.now()
      const stop = await launch(page, backend, binary, layerControlSource + String.raw`
System.exitOnWindowClose=false;
var choiceTrace="",allowReturn=false;
class ChapterButton extends Layer {
 function ChapterButton(){
  super.Layer(global.win,global.root);setSize(80,40);visible=focusable=true;
  fillRect(0,0,80,40,0xff305070);
 }
 function onKeyDown(k,s,p){super.onKeyDown(k,s,global.allowReturn?p:void);}
 function onKeyUp(k,s,p){
  super.onKeyUp(k,s,global.allowReturn?p:void);
  if(k==13){global.allowReturn=true;global.Debug.message("chapter-key:"+global.choiceTrace);}
 }
}
var choiceButton=new ChapterButton();
win.action=function(e){
 if(e.type!="onKeyDown" && e.type!="onKeyUp")return;
 if(e.key!=13)return;
 if(e.target===global.win)global.choiceTrace+="W";
 if(e.target===global.choiceButton)global.choiceTrace+=e.process===void?"V":e.process?"Y":"N";
};
root.onKeyDown=function(k,s,p){if(k==13 && p)global.choiceTrace+="D";};
root.onKeyUp=function(k,s,p){if(k==13 && p)global.choiceTrace+="U";};
win.focusedLayer=choiceButton;
`)
      try {
        await page.locator('canvas').focus()
        for (const trace of ['WVWV', 'WVWVWYDWYU']) {
          await page.keyboard.press('Enter')
          await expect(page.getByText('chapter-key:' + trace, { exact: true })).toBeVisible()
          observed.push({ id: trace, elapsedMs: Date.now() - started })
        }
        await evaluate(page, 'choiceTrace', 'WVWVWYDWYU')
        for (const row of layerControlCases) {
          await test.step(row.id, () => evaluate(page, `chapterControlObserve("${row.id}")`, row.expected))
          observed.push({ id: row.id, elapsedMs: Date.now() - started })
        }
      } catch (error) { failures.push(error) }
      try { await stop() } catch (error) { failures.push(error) }
      await info.attach('chapter-control-results', {
        contentType: 'application/json', body: JSON.stringify({ started, observed }),
      })
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'Chapter controls and Stop failed', { cause: failures[0] })
    })

    test(`${mode}: overlapping choices use the new stack for painting and the edited region for clicks`, async ({ page }, info) => {
      const stop = await launch(page, backend, binary, 'System.exitOnWindowClose=false;\n' + layerHitSource + choiceMenuSource)
      const canvas = page.locator('canvas')
      const sample = async () => {
        const image = readScreenshotPng(await canvas.screenshot())
        const at = (Math.floor(image.height * 30 / 80) * image.width + Math.floor(image.width * 40 / 160)) * 4
        return [...image.rgba.subarray(at, at + 4)]
      }
      try {
        await expect.poll(sample).toEqual([208, 96, 32, 255])
        await clickCanvas(page, 40, 30, 'choice-click-1:card')
        await evaluate(page, 'menuEdit()', 'card|1|256|0|0|0|1|0|0|16|0|0|0')
        await clickCanvas(page, 40, 30, 'choice-click-2:base')
        await evaluate(page, 'menuReveal()', 'card|base')
        await clickCanvas(page, 40, 30, 'choice-click-3:card')
        await clickCanvas(page, 85, 30, 'choice-click-4:base')
        await evaluate(page, '(menuCard.bringToBack(),menuCard.orderWrites)', '0')
        await expect.poll(sample).toEqual([32, 80, 144, 255])
        await clickCanvas(page, 40, 30, 'choice-click-5:base')
        await evaluate(page, '(menuCard.bringToFront(),menuCard.orderWrites)', '0')
        await expect.poll(sample).toEqual([208, 96, 32, 255])
        await clickCanvas(page, 40, 30, 'choice-click-6:card')
        await info.attach('choice-menu', { body: await canvas.screenshot(), contentType: 'image/png' })
        for (const { id, expected } of layerHitCases) await evaluate(page, `choiceHitObserve("${id}")`, expected)
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally { await stop() }
    })

    test(`${mode}: pixel reads follow result usage and writes stay on the bound Layer`, async ({ page }) => {
      const stop = await launch(page, backend, binary, 'System.exitOnWindowClose=false;\n' + layerPixelSource)
      try {
        for (const { id, expected } of layerPixelCases) await evaluate(page, `pixelObserve("${id}")`, expected)
      } finally { await stop() }
    })

    test(`${mode}: a clicked chapter card keeps its frame and lettering after reopening the game`, async ({ page }, info) => {
      test.setTimeout(60000)
      const program = String.raw`
var chapterSlot=System.dataPath+"chapter-card.bmp",artReads=0;
property artCopy {getter(){global.artReads++;throw new Exception("unexpected property read");}}
var shelfA=new Layer(win,root),shelfB=new Layer(win,root);
win.add(shelfA);win.add(shelfB);
shelfA.type=shelfB.type=ltOpaque;shelfA.holdAlpha=shelfB.holdAlpha=false;
shelfA.setPos(4,12,72,56);shelfA.setImageSize(72,56);shelfA.setClip();
shelfA.fillRect(0,0,72,56,0xff163752);
shelfB.assignImages(shelfA);shelfB.setPos(84,12,72,56);
shelfB.__id=shelfA.__id;
if(Storages.isExistentStorage(chapterSlot)){
 (shelfA.loadImages incontextof shelfB)(chapterSlot);
 Debug.message("chapter-card-restored");
}else Debug.message("chapter-card-new");
shelfB.onClick=function(x,y){
 var a=global.shelfA,b=global.shelfB,clip=a.setClip incontextof b;
 (a.independMainImage incontextof b)(&global.artCopy);
 clip(4,4,64,48);(a.fillRect incontextof b)(0,0,72,56,0xffcc7b31);clip();
 b.font.face="sans-serif";b.font.height=20;
 (a.drawText incontextof b)(10,12,"R",0xffffff,255,&global.artCopy);
 (a.saveLayerImage incontextof b)(global.chapterSlot,"bmp24");
 global.Debug.message("chapter-card-saved-"+global.artReads);
};
shelfA.visible=shelfB.visible=true;
`
      const canvas = page.locator('canvas')
      const waitForCard = async (color: number[]) => {
        await expect.poll(async () => {
          const { rgba, width, height } = readScreenshotPng(await canvas.screenshot())
          const at = (Math.floor(height * 50 / 80) * width + Math.floor(width * 140 / 160)) * 4
          return [...rgba.subarray(at, at + 4)]
        }).toEqual(color)
      }
      const capture = async (label: string) => {
        await waitForCard([204, 123, 49, 255])
        const shot = await canvas.screenshot()
        await info.attach(label, { body: shot, contentType: 'image/png' })
        const { rgba, width, height } = readScreenshotPng(shot)
        const pixel = (x: number, y: number) => {
          const at = (Math.floor(y * height / 80) * width + Math.floor(x * width / 160)) * 4
          return [...rgba.subarray(at, at + 4)]
        }
        expect(pixel(40, 30)).toEqual([22, 55, 82, 255])
        expect(pixel(86, 30)).toEqual([22, 55, 82, 255])
        expect(pixel(140, 50)).toEqual([204, 123, 49, 255])
        let ink = 0
        for (let y = 16; y < 64; y++) for (let x = 88; x < 128; x++)
          if (pixel(x, y).every(channel => channel > 215)) ink++
        expect(ink).toBeGreaterThan(0)
        return { width, height, pixels: Buffer.from(rgba) }
      }
      const stop = await launch(page, backend, binary, program)
      let saved: Awaited<ReturnType<typeof capture>>
      try {
        await expect(page.getByText('chapter-card-new', { exact: true })).toBeVisible()
        await waitForCard([22, 55, 82, 255])
        await clickCanvas(page, 136, 55, 'chapter-card-saved-0')
        await expect(page.locator('#save-status')).toContainText(`${binary ? 2 : 1} 个存档文件，已保存`)
        saved = await capture('saved-card')
      } finally { await stop() }
      const close = await launch(page, backend, binary, program)
      try {
        await expect(page.getByText('chapter-card-restored', { exact: true })).toBeVisible()
        const restored = await capture('restored-card')
        expect([restored.width, restored.height]).toEqual([saved.width, saved.height])
        expect(restored.pixels.equals(saved.pixels)).toBe(true)
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally { await close() }
    })

    test(`${mode}: a timed chapter fade crosses both endpoints and restores a clickable bookmark`, async ({ page }, info) => {
      const stop = await launch(page, backend, binary, String.raw`
var chapterSlot=System.dataPath+"chapter.ksd",steps=[],phase=0,savedChapter=[],clickOrder="";
var gameFiles=%[name:"chapters"],gameWords=%[name:"names"],oldArray=Array,oldDictionary=Dictionary;
global.Array=gameFiles;global.Dictionary=gameWords;
var card=new Layer(win,root);win.add(card);card.type=ltOpaque;card.holdAlpha=false;card.setPos(20,10,64,48);
card.setImageSize(83,53);card.setImagePos(-5,-3);
card.fillRect(0,0,83,53,0xffd97735);
card.face=dfProvince;card.fillRect(22,20,7,7,11);card.hitType=htProvince;card.visible=true;
function fadeState(){
 if(global.Array!==gameFiles || global.Dictionary!==gameWords || root.children[0]!==card)return "wrong-owner";
 return phase+"|"+card.opacity+"|"+card.mainImageBufferPitch+"|"+card.provinceImageBufferPitch+
  "|"+card.getProvincePixel(25,23)+"|"+steps.join(",");
}
function fadeTick(){
 if(phase!=1 && phase!=3)return;
 card.opacity+=(phase==1?-64:64);
 steps.add(card.opacity);
 if(phase==1 && card.opacity<0){
  fadeClock.enabled=false;card.visible=false;
  savedChapter.add(card.opacity);savedChapter.add(card.mainImageBufferPitch);
  savedChapter.add(card.provinceImageBufferPitch);savedChapter.add(card.getProvincePixel(25,23));
  savedChapter.saveStruct(chapterSlot,"b");
  card.hasImage=false;card.opacity=0;global.phase=2;Debug.message("chapter-bookmark");
 }else if(phase==3 && card.opacity>255){
  fadeClock.enabled=false;global.phase=4;Debug.message("chapter-restored");
 }else if(steps.count>=10){fadeClock.enabled=false;throw new Exception("Fade cannot reach the next chapter");}
}
var fadeClock=new Timer(global,"fadeTick");fadeClock.interval=40;fadeClock.capacity=1;fadeClock.enabled=false;
win.action=function(event){
 if(event.type!="onClick")return;
 if(!(event instanceof "Dictionary"))throw new global.Exception("No event dictionary");
 if(event.target===global.win){global.clickOrder+="W";return;}
 if(event.target===global.card){
  global.clickOrder+="C";
  if(global.phase==0){global.phase=1;global.fadeClock.enabled=true;global.Debug.message("chapter-leaving");}
  else if(global.phase==4)global.Debug.message("chapter-choice:"+global.card.getProvincePixel(event.x+5,event.y+3));
  return;
 }
 if(event.target!==global.root || global.phase!=2)return;
 global.clickOrder+="R";
 var data=global.Scripts.evalStorage(global.chapterSlot),l=global.card;
 l.hasImage=true;l.setImageSize(83,53);l.setImagePos(-5,-3);l.face=dfOpaque;
 l.fillRect(0,0,83,53,0xff3178ac);l.face=dfProvince;l.fillRect(22,20,7,7,data[3]);
 if(l.mainImageBufferPitch!=data[1] || l.provinceImageBufferPitch!=data[2])throw new global.Exception("Wrong chapter image");
 l.opacity=data[0];l.visible=true;global.phase=3;global.fadeClock.enabled=true;
 global.Debug.message("chapter-returning:"+data.join(","));
};
`)
      const canvas = page.locator('canvas')
      const read = async () => {
        const shot = readScreenshotPng(await canvas.screenshot())
        const at = 4 * (Math.floor(shot.height * 30 / 80) * shot.width + Math.floor(shot.width * 40 / 160))
        return [...shot.rgba.subarray(at, at + 4)]
      }
      try {
        await expect.poll(read).toEqual([217, 119, 53, 255])
        await evaluate(page, 'fadeState()', '0|255|-336|-96|11|')
        await clickCanvas(page, 40, 30, 'chapter-leaving')
        await expect(page.getByText('chapter-bookmark', { exact: true })).toBeVisible()
        await evaluate(page, 'fadeState()', '2|0|0|0|0|191,127,63,-1')
        await expect.poll(read).toEqual([23, 32, 42, 255])
        await clickCanvas(page, 110, 55, 'chapter-returning:-1,-336,-96,11')
        await expect(page.getByText('chapter-restored', { exact: true })).toBeVisible()
        await evaluate(page, 'fadeState()', '4|319|-336|-96|11|191,127,63,-1,63,127,191,255,319')
        await expect.poll(read).toEqual([49, 120, 172, 255])
        await clickCanvas(page, 40, 30, 'chapter-choice:11')
        await evaluate(page, 'clickOrder+"|"+int(Array===gameFiles && Dictionary===gameWords)', 'WCWRWC|1')
        await evaluate(page, '(global.Array=oldArray,global.Dictionary=oldDictionary,0)', '0')
        await info.attach('restored-chapter', { body: await canvas.screenshot(), contentType: 'image/png' })
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally { await stop() }
    })

    test(`${mode}: a province-only Layer receives real pointer hits and keeps its plane dimensions across Layer resize`, async ({
      page,
    }) => {
      const stop = await launch(
        page,
        backend,
        binary,
        String.raw`
var pointerCount=0;
function recordPointer(target){pointerCount++;Debug.message("province-pointer-"+pointerCount+":"+target);}
root.onClick=function(x,y){recordPointer("root");};
var provinceLayer=new Layer(win,root);
provinceLayer.setImageSize(80,40);provinceLayer.setSize(40,20);provinceLayer.setPos(20,10);
provinceLayer.setImagePos(-4,-2);provinceLayer.hasImage=false;
// A script field must not redirect the hotspot writes to the background.
var provinceOwner=provinceLayer.__id;
provinceLayer.__id=root.__id;
provinceLayer.setProvincePixel(24,12,5);provinceLayer.setProvincePixel(36,16,7);
var ownerPitch=[provinceLayer.mainImageBufferPitch,provinceLayer.provinceImageBufferPitch].join(",");
provinceLayer.__id=provinceOwner;
provinceLayer.visible=true;provinceLayer.focusable=false;provinceLayer.hitType=htProvince;provinceLayer.hitThreshold=0;
provinceLayer.onClick=function(x,y){recordPointer("province");};
function shrinkProvinceLayer(){
  provinceLayer.setSize(24,12);
  return [int(provinceLayer.hasImage),provinceLayer.getProvincePixel(36,16),provinceLayer.width,provinceLayer.height].join(",");
}
function growProvinceLayer(){
  provinceLayer.setSize(60,30);
  var outsideRejected=false;
  try{provinceLayer.setProvincePixel(44,10,9);}catch(error){outsideRejected=true;}
  return [int(provinceLayer.hasImage),provinceLayer.getProvincePixel(36,16),provinceLayer.getProvincePixel(44,10),int(outsideRejected),provinceLayer.width,provinceLayer.height].join(",");
}
`,
      )
      try {
        await evaluate(
          page,
          '[int(provinceLayer.hasImage),provinceLayer.getProvincePixel(24,12),provinceLayer.getProvincePixel(34,12),provinceLayer.clipWidth,provinceLayer.clipHeight].join(",")',
          '0,5,0,80,40',
        )
        await evaluate(page, '[root.getProvincePixel(24,12),root.getProvincePixel(36,16)].join(",")', '0,0')
        await evaluate(page, 'ownerPitch', '0,-48')
        // Negative image offsets map the Province point (24, 12) to local
        // (20, 10), hence Window point (40, 20).
        await clickCanvas(page, 40, 20, 'province-pointer-1:province')
        await clickCanvas(page, 50, 20, 'province-pointer-2:root')
        await evaluate(page, 'shrinkProvinceLayer()', '0,7,24,12')
        await clickCanvas(page, 52, 24, 'province-pointer-3:root')
        // (44, 10) remains inside the saved drawing clip but outside the
        // original 40 x 20 Province. Growing the Layer must not grow it.
        await evaluate(page, 'growProvinceLayer()', '0,7,0,1,60,30')
        await evaluate(page, 'provinceLayer.provinceImageBufferPitch', '-48')
        await clickCanvas(page, 52, 24, 'province-pointer-4:province')
        await clickCanvas(page, 65, 20, 'province-pointer-5:root')
      } finally {
        await stop()
      }
    })

    test(`${mode}: image independence preserves exclusive pixels and validates live receivers without creating MainImage`, async ({
      page,
    }) => {
      const stop = await launch(
        page,
        backend,
        binary,
        String.raw`
var paint=new Layer(win,root);paint.setImageSize(6,5);paint.setSize(4,3);
paint.fillRect(0,0,6,5,0x7f112233);paint.setProvincePixel(2,1,77);paint.setClip(1,0,2,3);paint.setImagePos(-1,-2);paint.imageModified=false;
var bare=new Layer(win,root);bare.setImageSize(6,4);bare.setSize(4,3);bare.setClip(1,0,3,3);
bare.hasImage=false;bare.setProvincePixel(2,1,91);bare.imageModified=false;
var empty=new Layer(win,root);empty.setSize(4,3);empty.hasImage=false;empty.imageModified=false;
function independentCalls(layer){
  return [int(layer.independMainImage()===void),int(layer.independMainImage(void)===void),int(layer.independMainImage(false)===void),
    int(layer.independMainImage(0.5)===void),int(layer.independMainImage(-0.5)===void),
    int(layer.independProvinceImage()===void),int(layer.independProvinceImage(void)===void),int(layer.independProvinceImage(false)===void),
    int(layer.independProvinceImage(0.5)===void),int(layer.independProvinceImage(-0.5)===void)].join(",");
}
function paintState(){
  return [int(paint.hasImage),int(paint.imageModified),paint.getMainPixel(2,1),paint.getMaskPixel(2,1),paint.getProvincePixel(2,1),
    paint.clipLeft,paint.clipTop,paint.clipWidth,paint.clipHeight,paint.imageLeft,paint.imageTop,paint.width,paint.height].join(",");
}
function bareState(){
  bare.getMainPixel(2,1);
  var mainRejected=false;try{var sample=bare.getMainPixel(2,1);}catch(error){mainRejected=true;}
  return [int(bare.hasImage),int(bare.imageModified),bare.getProvincePixel(2,1),bare.clipLeft,bare.clipTop,bare.clipWidth,bare.clipHeight,
    bare.width,bare.height,int(mainRejected),int(empty.hasImage),int(empty.imageModified),empty.getProvincePixel(2,1)].join(",");
}
var savedMain=paint.independMainImage incontextof paint,savedProvince=paint.independProvinceImage incontextof paint;
function invalidatePaint(){
  invalidate paint;var rejected=0;
  try{paint.independMainImage();}catch(error){rejected++;}
  try{paint.independProvinceImage(false);}catch(error){rejected++;}
  try{savedMain();}catch(error){rejected++;}
  try{savedProvince(void);}catch(error){rejected++;}
  return [int(isvalid paint),rejected].join(",");
}
`,
      )
      try {
        for (const layer of ['paint', 'bare', 'empty']) {
          await evaluate(page, `independentCalls(${layer})`, '1,1,1,1,1,1,1,1,1,1')
        }
        await evaluate(page, 'paintState()', '1,0,1122867,127,77,1,0,2,3,-1,-2,4,3')
        await evaluate(page, 'bareState()', '0,0,91,1,0,3,3,4,3,1,0,0,0')
        await evaluate(page, 'invalidatePaint()', '0,4')
        await evaluate(page, 'bareState()', '0,0,91,1,0,3,3,4,3,1,0,0,0')
      } finally {
        await stop()
      }
    })
  }
}
