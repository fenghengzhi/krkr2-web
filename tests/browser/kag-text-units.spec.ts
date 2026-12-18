import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect, type Page, type Locator } from '@playwright/test'
import type { WasmManifest, WasmVariant } from '../../src/backends/script/tjs-wasm/module.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const pages = [
  ['Train 12 arrives soon.', '風は東へ向かう。', 'Click to continue'],
  ['Train 12 has arrived.', '東口で会いましょう。', 'End of the line'],
]
const story = pages.map(rows => rows.join('\n') + '[turn]\n').join('')
const game = String.raw`
var trainWindow=new Window();trainWindow.caption="Platform";trainWindow.setInnerSize(396,108);
var platform=new Layer(trainWindow,null);trainWindow.add(platform);platform.setSize(396,108);
platform.type=ltOpaque;platform.holdAlpha=false;platform.visible=true;
var trainReader=new KAGParser(),pageIndex=0,trainStatus="";
trainReader.debugLevel=tkdlNone;trainReader.ignoreCR=true;trainReader.loadScenario("platform.ks");
function trainPage(){
 var p=global.trainReader,b=global.platform,face=b.font,base=global.pageIndex*3,ox=8,text="",last=-1;
 b.fillRect(0,0,396,108,0xff102138);
 face.face="sans-serif";face.height=18;
 for(var i=0;i<128;i++){
  var item=p.getNextTag();
  if(item===void)throw new Exception("Missing page turn");
  var line=p.curLine-base;
  if(item.tagname=="turn"){
   global.trainStatus=[text,p.curLine,p.curPos,b.width].join("|");
   b.fillRect(0,100,396,8,base?0xff994928:0xff246252);
   global.trainWindow.update();global.pageIndex++;
   Debug.message("platform-ready-"+global.pageIndex);
   return;
  }
  if(item.tagname!="ch" || line<0 || line>2)throw new Exception("Wrong platform row");
  if(line!=last){ox=8;last=line;face.bold=line==1;face.italic=line==2;}
  var width=face.getTextWidth(item.text);
  if(ox+width>b.width)throw new Exception("Text overflow");
  b.drawText(ox,6+line*31,item.text,0xfff7c0,255,true);
  ox+=width;text+=item.text;
 }
 throw new Exception("Excess platform text");
}
platform.onClick=function(x,y){if(global.pageIndex==1){System.doCompact(clIdle);global.trainPage();}};
trainWindow.visible=true;trainPage();
`

// Interpose only at the module factory. Both passes run the same built WASM,
// player and XP3. The first pass omits the optional import. The second counts
// committed code units without reading the VM or making any further host call.
async function observeCells(page: Page, backend: WasmVariant, enabled: () => boolean) {
  const metadata = JSON.parse(await readFile('.generated/wasm/manifest.json', 'utf8')) as WasmManifest
  const pin = metadata.variants[backend]!.mjs
  let original: Buffer | undefined
  await page.context().route(url => url.pathname === '/wasm/' + pin.file, async route => {
    const url = new URL(route.request().url())
    if (url.searchParams.has('cells-original')) {
      if (!original) throw new Error('Missing game module')
      return route.fulfill({ body: original, contentType: 'text/javascript' })
    }
    const response = await route.fetch(), body = await response.body()
    if (!response.ok() || body.length !== pin.bytes || createHash('sha256').update(body).digest('hex') !== pin.sha256)
      throw new Error('Game kernel differs from the build manifest')
    original = body
    url.searchParams.set('cells-original', '1')
    await route.fulfill({ contentType: 'text/javascript', body: `
import factory from ${JSON.stringify(url.href)};
export default function(options){
 const read=options.immediateInteger, proof=self.__dialogue={enabled:${enabled()},units:0};
 return factory({...options,immediateInteger:proof.enabled?(...args)=>{
   const value=read(...args);
   if(!args[4] && args[5]>0 && Number.isSafeInteger(value))proof.units++;
   return value;
 }:undefined});
}` })
  })
}

async function frame(canvas: Locator, pageIndex: number) {
  await expect.poll(() => canvas.evaluate(node => {
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
    ctx.drawImage(node as HTMLCanvasElement, 4, 103, 1, 1, 0, 0, 1, 1)
    return [...ctx.getImageData(0, 0, 1, 1).data]
  })).toEqual(pageIndex ? [153, 73, 40, 255] : [36, 98, 82, 255])
  return canvas.evaluate(async node => {
    const { width, height } = node as HTMLCanvasElement
    if (width !== 396 || height !== 108) throw new Error('Unexpected dialogue dimensions')
    const ctx = new OffscreenCanvas(width, height).getContext('2d')!
    ctx.drawImage(node as HTMLCanvasElement, 0, 0)
    const pixels = ctx.getImageData(0, 0, width, height).data, ink = [0, 0, 0]
    for (let y = 4; y < 97; y++) for (let x = 0; x < width; x++)
      if (pixels[(y * width + x) * 4]! > 100) ink[Math.floor((y - 4) / 31)]!++
    const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(pixels))
    return { ink, sha256: [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('') }
  })
}

for (const backend of ['asyncify', 'jspi'] as const) for (const bytecode of [false, true])
  test(`${backend}/${bytecode ? 'bytecode' : 'source'}: XP3 text and the clicked next page match the suspendable path`, async ({ page }, info) => {
    test.setTimeout(90000)
    const errors: string[] = [], runs: unknown[] = [], reference: string[] = [],
      file = { name: 'platform.xp3', mimeType: 'application/octet-stream', buffer: xp3Fixture({
        'startup.tjs': bytecode
          ? 'Scripts.compileStorage("train.tjs","savedata/train.cjs",false,true,false);Scripts.execStorage("savedata/train.cjs");'
          : 'Scripts.execStorage("train.tjs");',
        'train.tjs': game, 'platform.ks': story,
      }, { compressed: true }).bytes },
      canvas = page.locator('#stage canvas[data-window-id]'),
      session = () => page.workers().find(worker => worker.url().includes('session.worker'))
    let enabled = false
    page.on('pageerror', e => errors.push(e.message))
    await observeCells(page, backend, () => enabled)
    try {
      for (const direct of [false, true]) {
        enabled = direct
        await page.goto('/?backend=' + backend)
        test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
        let count = 0
        try {
          for (const [index, rows] of pages.entries()) {
            const start = Date.now()
            if (!index) await page.locator('#files').setInputFiles(file)
            else await canvas.click()
            await expect(page.getByText('platform-ready-' + (index + 1), { exact: true })).toBeVisible({ timeout: 20000 })
            const elapsedMs = Date.now() - start, text = rows.join(''),
              status = [text, index * 3 + 2, rows[2]!.length + '[turn]'.length, 396].join('|')
            await evaluate(page, 'trainStatus', status)
            const worker = session()
            if (!worker) throw new Error('Page rendered without a session Worker')
            const proof = await worker.evaluate(() => Reflect.get(globalThis, '__dialogue')),
              rendered = await frame(canvas, index)
            runs.push({ direct, index, elapsedMs, status, proof, rendered })
            await info.attach((direct ? 'direct-' : 'ordinary-') + index,
              { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
            count += text.length - rows.length
            expect(proof).toEqual({ enabled: direct, units: direct ? count : 0 })
            expect(rendered.ink.every(n => n > 30)).toBe(true)
            if (direct) expect(rendered.sha256).toBe(reference[index])
            else reference.push(rendered.sha256)
          }
          await expect(page.locator('#logs .error')).toHaveCount(0)
          expect(errors).toEqual([])
        } finally {
          await info.attach(direct ? 'direct-log' : 'ordinary-log',
            { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
          if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
          await expect(page.locator('#status')).toHaveText('待机')
          await expect(canvas).toHaveCount(0)
          await expect.poll(() => !!session()).toBe(false)
        }
      }
    } finally {
      await info.attach('platform-pages', { body: JSON.stringify({ backend, bytecode, errors, runs }, null, 2),
        contentType: 'application/json' })
    }
  })
