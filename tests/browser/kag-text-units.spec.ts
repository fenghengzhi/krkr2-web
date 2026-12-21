import { test, expect, type Locator } from '@playwright/test'
import { observeCells } from '../helpers/dialogue-counters.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { readGameConsole } from '../helpers/kag-game-controls.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const pages = [
  ['Train 12 arrives soon.', '風は東へ向かう。', 'Click to continue'],
  ['Train 12 has arrived.', '東口で会いましょう。', 'End of the line'],
]
const story = pages.map(rows => rows.join('\n') + '[turn]\n').join('')
const game = (outline: boolean, pending = false) => String.raw`
var trainWindow=new Window();trainWindow.caption="Platform";trainWindow.setInnerSize(396,108);
var platform=new Layer(trainWindow,null);trainWindow.add(platform);platform.setSize(396,108);
platform.type=ltOpaque;platform.holdAlpha=false;platform.visible=true;
var trainReader=new KAGParser(),pageIndex=0,trainStatus="";
var trainTimer=new Timer(null);trainTimer.interval=0;trainTimer.enabled=true;
trainReader.debugLevel=tkdlNone;trainReader.ignoreCR=true;trainReader.loadScenario("platform.ks");
function trainPage(){
 var p=global.trainReader,b=global.platform,face=b.font,base=global.pageIndex*3,ox=8,text="",last=-1;
 b.fillRect(0,0,396,108,0xff102138);
 ${outline ? 'b.setClip(12,9,362,83);' : ''}
 face.face=${pending ? 'base?"Pending Body,Pending Ruby,sans-serif":"sans-serif"' : '"sans-serif"'};face.height=18;
 ${pending ? 'if(base)Debug.message("next-platform-wait");' : ''}
 for(var i=0;i<128;i++){
  var item=p.getNextTag();
  if(item===void)throw new Exception("Missing page turn");
  var line=p.curLine-base;
  if(item.tagname=="turn"){
   global.trainStatus=[text,p.curLine,p.curPos,b.width].join("|");
   ${outline ? 'b.setClip();' : ''}b.fillRect(0,100,396,8,base?0xff994928:0xff246252);
   global.trainWindow.update();global.pageIndex++;
   Debug.message("platform-ready-"+global.pageIndex);
   return;
  }
  if(item.tagname!="ch" || line<0 || line>2)throw new Exception("Wrong platform row");
  if(line!=last){ox=8;last=line;face.bold=line==1;face.italic=line==2;}
  var width=b.font.getTextWidth(item.text);
  if(ox+width>b.width)throw new Exception("Text overflow");
  ${outline
    ? 'b.drawText(ox,6+line*31,item.text,i%2?0xffdca8:0xb3e9fc,i%3?255:197,true,512,i%2?0x401630:0x102445,2,i%2?-1:1,1);'
    : 'b.drawText(ox,6+line*31,item.text,0xfff7c0,255,true);'}
  b.visible=true;
  ox+=width;text+=item.text;global.trainTimer.interval=0;
 }
 throw new Exception("Excess platform text");
}
platform.onClick=function(x,y){if(global.pageIndex==1){System.doCompact(${outline ? 'clMinimize' : 'clIdle'});global.trainPage();}};
trainWindow.visible=true;trainPage();
`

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
    let outside = 0
    const rgba = new Uint32Array(pixels.buffer, pixels.byteOffset, width * height)
    for (let y = 0; y < 100; y++) for (let x = 0; x < width; x++) {
      const index = y * width + x
      if (y >= 4 && y < 97 && pixels[index * 4]! > 100) ink[Math.floor((y - 4) / 31)]!++
      if ((x < 12 || x >= 374 || y < 9 || y >= 92) && rgba[index] !== rgba[0]) outside++
    }
    const digest = async (bytes: Uint8ClampedArray) =>
      [...new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes)))].map(n => n.toString(16).padStart(2, '0')).join('')
    return { ink, outside, sha256: await digest(pixels), textSha256: await digest(pixels.subarray(0, 100 * width * 4)) }
  })
}

for (const backend of ['asyncify', 'jspi'] as const) for (const bytecode of [false, true])
for (const outline of [false, true])
  test(`${backend}/${bytecode ? 'bytecode' : 'source'}${outline ? ' with clipped outlines' : ''}: XP3 text and the clicked next page match the suspendable path`, async ({ page }, info) => {
    test.setTimeout(90000)
    const errors: string[] = [], runs: unknown[] = [], reference: string[] = [],
      file = { name: 'platform.xp3', mimeType: 'application/octet-stream', buffer: xp3Fixture({
        'startup.tjs': bytecode
          ? 'Scripts.compileStorage("train.tjs","savedata/train.cjs",false,true,false);Scripts.execStorage("savedata/train.cjs");'
          : 'Scripts.execStorage("train.tjs");',
        'train.tjs': game(outline), 'platform.ks': story,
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
        let count = 0, characters = 0, lastDraws = 0, lastRequests = 0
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
            characters += text.length
            expect(proof).toMatchObject({ enabled: direct, units: direct ? count : 0 })
            if (direct) expect(proof.readers).toBeGreaterThanOrEqual(count)
            else expect(proof.readers).toBe(0)
            if (direct) {
              expect(proof.layers).toBeGreaterThanOrEqual(characters * 2)
              expect(proof.fonts).toBeGreaterThanOrEqual(characters)
              // Both synchronous calls use packed snapshots inside WASM.
              expect(proof.snapshots + proof.widths + proof.draws).toBeGreaterThanOrEqual(characters * 2)
              expect(proof.widthRequests).toBeGreaterThanOrEqual(characters - 3)
              expect(proof.widths).toBeGreaterThan(0)
              expect(proof.drawRequests).toBeGreaterThanOrEqual(characters - 3)
              // The second page starts after compaction. Require both paths again.
              expect(proof.draws - lastDraws).toBeGreaterThan(0)
              expect(proof.draws - lastDraws).toBeLessThan(proof.drawRequests - lastRequests)
              lastDraws = proof.draws
              lastRequests = proof.drawRequests
              expect(proof.timerZeros).toBeGreaterThanOrEqual(characters - 3)
            } else expect(proof).toMatchObject({ layers: 0, fonts: 0, widthRequests: 0, widths: 0, drawRequests: 0,
              draws: 0, timerRequests: 0, timerZeros: 0, snapshots: 0 })
            expect(rendered.ink.every(n => n > 30)).toBe(true)
            if (outline) expect(rendered.outside).toBe(0)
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
      await info.attach('platform-pages', { body: JSON.stringify({ backend, bytecode, outline, errors, runs }, null, 2),
        contentType: 'application/json' })
    }
  })

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: low-memory page turn keeps real KAG text and console replies with a stalled local family`,
    async ({ page }, info) => {
      test.setTimeout(60000)
      const errors: string[] = [], observations: unknown[] = [], canvas = page.locator('#stage canvas[data-window-id]'),
        samePage = pages[0]!.join('\n') + '[turn]\n'
      page.on('pageerror', e => errors.push(e.message))
      await page.goto('/?backend=' + backend)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      await page.locator('#project-mode').selectOption('auto')
      try {
        await page.locator('#files').setInputFiles([
          { name: 'Platform.exe', mimeType: 'application/octet-stream', buffer: Buffer.from([77, 90]) },
          { name: 'Platform.cf', mimeType: 'text/plain', buffer: Buffer.from('memusage=low\r\ngclim=auto\r\n') },
          { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
            ? 'Scripts.compileStorage("train.tjs","savedata/train.cjs",false,true,false);Scripts.execStorage("savedata/train.cjs");'
            : 'Scripts.execStorage("train.tjs");') },
          { name: 'train.tjs', mimeType: 'text/plain', buffer: Buffer.from(game(true, true)) },
          { name: 'platform.ks', mimeType: 'text/plain', buffer: Buffer.from('\ufeff' + samePage.repeat(2), 'utf16le') },
        ])
        await expect(page.getByText('platform-ready-1', { exact: true })).toBeVisible({ timeout: 20000 })
        const first = await frame(canvas, 0), worker = page.workers().find(w => w.url().includes('session.worker'))!
        observations.push(first)
        expect(first.ink.every(n => n > 30)).toBe(true)
        await worker.evaluate(() => {
          const attempts: string[] = []
          Reflect.set(globalThis, '__fontRequests', attempts)
          const Original = globalThis.FontFace
          Object.defineProperty(globalThis, 'FontFace', { configurable: true, value: function (name: string, source: string) {
            if (name === 'krkr-system-presence' && source.includes('Pending')) {
              attempts.push(source)
              return { load: () => new Promise(() => {}) }
            }
            return new Original(name, source)
          } })
        })
        await canvas.click()
        await expect(page.getByText('next-platform-wait', { exact: true })).toBeVisible()
        const reply = await readGameConsole(page, 'pageIndex', 'turn-count:', 5000)
        observations.push(reply)
        expect(reply.value).toBe('2')
        await expect(page.getByText('platform-ready-2', { exact: true })).toBeVisible()
        const second = await frame(canvas, 1), requests = await worker.evaluate(() => Reflect.get(globalThis, '__fontRequests'))
        observations.push(second, requests)
        expect(requests).toEqual(['local("Pending Body")'])
        expect(second.textSha256).toBe(first.textSha256)
        expect(second.outside).toBe(0)
        await expect(page.getByText('系统字体查询超时，继续选择后备字体。', { exact: true })).toHaveCount(1)
        await expect(page.locator('#console-wait')).toBeHidden()
        await page.locator('#stop').press('Enter')
        await expect(page.locator('#status')).toHaveText('待机')
        await expect.poll(() => page.workers().some(w => w.url().includes('session.worker'))).toBe(false)
        expect(errors).toEqual([])
      } finally {
        await info.attach('pending-family-turn', { contentType: 'application/json', body: JSON.stringify({
          backend, binary, observations, errors, log: await page.locator('#logs').innerText(),
        }) })
      }
    })
