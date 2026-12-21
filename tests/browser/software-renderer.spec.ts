import { test, expect, type Page, type Worker } from '@playwright/test'
import { createHash } from 'node:crypto'
import { combinedLauncherDistribution, combinedLauncherPaths } from '../helpers/combined-launcher.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { zoomScene } from '../helpers/draw-options.ts'
import { projected, readPixels, width, height } from '../helpers/draw-projection.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { originalIntroduction } from '../helpers/kag-intro-package.ts'
import { kagIntroSource, kagIntroStateExpression } from '../helpers/kag-intro-observation.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const notice = 'WebGL2 输出不可用，使用 Canvas 2D 软件绘制。'
type State = { attempts: number; commits: number; outputs: OffscreenCanvas[] }
type Observed = typeof globalThis & { __software: State }

// Restrict only the session Worker's GPU capabilities. Use the real transferred
// canvases, Canvas 2D methods, geometry, input and game scripts.
async function unavailable(page: Page, missing: 'null' | 'exception' | 'bitmap') {
  await page.addInitScript(() => {
    const Native = window.Worker
    window.Worker = class extends Native {
      constructor(input: string | URL, options?: WorkerOptions) {
        const url = new URL(input, location.href)
        if (url.pathname.includes('/assets/session.worker-')) url.searchParams.set('software-test', crypto.randomUUID())
        super(url, options)
      }
    }
  })
  await page.route('**/assets/session.worker-*.js*', async route => {
    const response = await route.fetch()
    const prelude = `(() => {
      const stats=self.__software={attempts:0,commits:0,outputs:[]};
      if(${missing === 'bitmap'}) Object.defineProperty(OffscreenCanvas.prototype, 'transferToImageBitmap', {value:undefined});
      const get=OffscreenCanvas.prototype.getContext;
      OffscreenCanvas.prototype.getContext=function(...args){
        if(args[0]==='webgl2'){
          stats.attempts++;
          if(${missing === 'exception'})throw new DOMException('WebGL disabled','NotSupportedError');
          return null;
        }
        const result=get.apply(this,args);
        if(result && args[0]==='2d' && args[1]?.alpha===false && !stats.outputs.includes(this)){
          stats.outputs.push(this);
          const draw=result.putImageData.bind(result);
          result.putImageData=(...values)=>{draw(...values);stats.commits++;};
        }
        return result;
      };
    })();`
    await route.fulfill({ response, headers: { ...response.headers(), 'cache-control': 'no-store' },
      body: prelude + '\n' + (await response.text()) })
  })
}

function stats(worker: Worker) {
  return worker.evaluate(() => {
    const state = (globalThis as Observed).__software
    return { attempts: state.attempts, commits: state.commits, outputs: state.outputs.map(c => [c.width, c.height]),
      transfer: typeof OffscreenCanvas.prototype.transferToImageBitmap === 'function' }
  })
}

async function close(page: Page) {
  if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
  await expect(page.locator('#status')).toHaveText('待机')
  await expect(page.locator('#stage canvas[data-window-id]')).toHaveCount(0)
  await expect.poll(() => page.workers().some(w => w.url().includes('session.worker'))).toBe(false)
}

const scene = zoomScene + String.raw`
skyWindow.setPos(12,12);
route.font.height=-10;route.holdAlpha=true;route.drawText(6,5,"East",0xffffff);skyWindow.update();
var ticketWindow=new Window();ticketWindow.caption="Ticket";ticketWindow.setPos(300,12);
ticketWindow.innerSunken=false;ticketWindow.showScrollBars=false;ticketWindow.setInnerSize(96,72);
var ticketLayer=new Layer(ticketWindow,null);ticketWindow.add(ticketLayer);
ticketLayer.setSize(96,72);ticketLayer.type=ltOpaque;ticketLayer.holdAlpha=false;
ticketLayer.fillRect(0,0,96,72,0xff327653);ticketLayer.visible=true;ticketWindow.visible=true;ticketWindow.update();
function retireTicket(){invalidate global.ticketWindow;return "closed";}
function rebuildSky(){global.skyWindow.drawDevice.recreate();global.skyWindow.update();return "rebuilt";}
Debug.message("station ready");
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: software Windows compose, scroll, recover and choose a route when WebGL2 ${binary ? 'throws' : 'is absent'}`,
    async ({ page }, info) => {
      test.setTimeout(90000)
      const observations: unknown[] = [], errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      await unavailable(page, binary ? 'exception' : 'null')
      await page.goto('/?backend=' + backend)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      const canvas = page.locator('.game-window[aria-label="Night train"] canvas[data-window-id]')
      const ticket = page.locator('.game-window[aria-label="Ticket"] canvas[data-window-id]')
      try {
        await page.locator('#files').setInputFiles({ name: 'station.xp3', mimeType: 'application/octet-stream',
          buffer: xp3Fixture({
            'startup.tjs': binary ?
              'Scripts.compileStorage("station.tjs","savedata/station.cjs",false,true,false);Scripts.execStorage("savedata/station.cjs");' :
              'Scripts.execStorage("station.tjs");',
            'station.tjs': scene,
          }, { compressed: true }).bytes })
        await expect(page.getByText('station ready', { exact: true })).toBeVisible({ timeout: 30000 })
        await expect(page.getByText(notice, { exact: true })).toHaveCount(1)
        await expect(page.locator('#stage')).toHaveAttribute('data-graphics', 'ready')
        await expect(canvas).toHaveJSProperty('width', width)
        await expect(canvas).toHaveJSProperty('height', height)
        await expect(ticket).toHaveJSProperty('width', 96)
        const worker = page.workers().find(w => w.url().includes('session.worker'))!
        const check = async (stage: string, expected: Buffer) => {
          const record = { stage, ...await stats(worker), difference: -1, expected: -1, actual: -1 }
          observations.push(record)
          await expect.poll(async () => {
            const got = await readPixels(canvas)
            const at = got.length === expected.length ? got.findIndex((value, i) => value !== expected[i]) : -2
            record.difference = at
            record.expected = at === -2 ? expected.length : expected[at] ?? -1
            record.actual = at === -2 ? got.length : got[at] ?? -1
            return at
          }, { message: stage }).toBe(-1)
        }
        const at = (x: number, y: number) => (x + width * y) * 4
        await expect.poll(async () => (await readPixels(canvas))[at(70,10)]).toBe(251)
        await expect.poll(async () => (await readPixels(ticket))[0]).toBe(50)
        const base = await readPixels(canvas), other = await readPixels(ticket)
        expect([...other.subarray(0,4)]).toEqual([50,118,83,255])
        expect([...base.subarray(at(27,35),at(28,35))]).toEqual([239,184,148,255])
        expect([...base.subarray(at(26,35),at(27,35))]).toEqual([219,128,99,255])
        await evaluate(page, '(System.setArgument("-smoothzoom","no"),zoomRoute(2,1,0,0))', '2/1')
        await check('point', projected(base, 2, 0, 0, false))
        await evaluate(page, '(System.setArgument("-smoothzoom","yes"),zoomRoute(3,2,-4,2))', '3/2')
        const crop = projected(base, 1.5, -6, 3, true)
        await check('clipped linear', crop)
        expect((await readPixels(ticket)).equals(other)).toBe(true)
        await info.attach('software-chapter', { body: await canvas.screenshot(), contentType: 'image/png' })
        const before = await stats(worker)
        expect(before.attempts).toBe(before.transfer ? 1 : 0)
        expect(before.outputs).toHaveLength(2)
        // Exercise the event protocol on a live canvas. No driver outage is induced.
        expect(await worker.evaluate(() => (globalThis as Observed).__software.outputs.find(c => c.width === 192)!
          .dispatchEvent(new Event('contextlost', { cancelable: true })))).toBe(true)
        await expect(page.locator('#status')).toHaveText('等待画面恢复')
        await worker.evaluate(() => (globalThis as Observed).__software.outputs.find(c => c.width === 192)!
          .dispatchEvent(new Event('contextrestored')))
        await expect(page.locator('#status')).toHaveText('运行中')
        await check('restored', crop)
        expect((await stats(worker)).commits).toBeGreaterThan(before.commits)
        await evaluate(page, 'retireTicket()', 'closed')
        await expect(ticket).toHaveCount(0)
        await evaluate(page, 'rebuildSky()', 'rebuilt')
        await check('recreated', crop)
        const point = await pointerPixel(canvas, 66, 63)
        await page.mouse.click(point.x, point.y)
        await expect(page.getByText('night-train:21,8', { exact: true })).toBeVisible()
        for (let y = 48; y < 54; y++) for (let x = 8; x < 14; x++) base.set([251,214,137,255], at(x,y))
        await check('clicked', projected(base, 1.5, -6, 3, true))
        await evaluate(page, 'zoomRoute(1,2,20,16)', '1/2')
        await check('reduced', projected(base, .5, 10, 8, true))
        await expect(page.getByText(notice, { exact: true })).toHaveCount(1)
        await expect(page.locator('#logs .error')).toHaveCount(0)
        expect(errors).toEqual([])
      } finally {
        await info.attach('software-windows', { body: JSON.stringify({ backend, binary, observations, errors }), contentType: 'application/json' })
        await info.attach('software-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
        await close(page)
      }
    })

test('asyncify: unchanged KAG Introduction reaches the original menu and exits through its software Window', async ({ page }, info) => {
  test.setTimeout(120000)
  const observations: unknown[] = [], errors: string[] = [], failures: unknown[] = []
  const { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 })
  const canvas = page.locator('#stage canvas[data-window-id]')
  let exited = false
  page.on('pageerror', error => errors.push(error.message))
  await unavailable(page, 'bitmap')
  await page.goto('/?backend=asyncify')
  try {
    await page.locator('#files').setInputFiles({ name: 'kag3_intro.xp3',
      mimeType: 'application/octet-stream', buffer: await originalIntroduction() })
    await expect(page.locator('#evaluate')).toBeEnabled({ timeout: 45000 })
    const fullscreen = page.locator('.leave-fullscreen')
    if (await fullscreen.isVisible()) await fullscreen.click()
    await expect(canvas).toHaveCount(1)
    await expect(canvas).toHaveJSProperty('width', 640)
    await expect(canvas).toHaveJSProperty('height', 480)
    await expect.poll(async () => {
      const fields = (await read(kagIntroStateExpression)).split('|')
      return [fields[0], fields[6], fields[7], fields[10]]
    }, { timeout: 30000 }).toEqual(['*syokai_start', '0', '3', 's'])
    const output = await stats(page.workers().find(worker => worker.url().includes('session.worker'))!)
    observations.push({ output })
    expect(output.transfer).toBe(false)
    expect(output.attempts).toBe(0)
    expect(output.outputs).toContainEqual([640, 480])
    expect(output.commits).toBeGreaterThan(0)
    await info.attach('software-introduction-menu', { body: await canvas.screenshot(), contentType: 'image/png' })
    const frame = await readPixels(canvas), colors = new Set<number>()
    for (let i = 0; i < frame.length; i += 4) {
      if (frame[i + 3] !== 255) throw new Error('Unexpected transparency in the game Window')
      if (colors.size < 32) colors.add(frame.readUInt32LE(i))
    }
    expect(colors.size).toBeGreaterThan(10)
    expect(await read('kag.current.links[2].exp')).toContain('kag.shutdown()')
    await clickLink(2, '')
    await expect(page.locator('#status')).toHaveText('待机', { timeout: 15000 })
    await expect(canvas).toHaveCount(0)
    await expect.poll(() => page.workers().some(worker => worker.url().includes('session.worker'))).toBe(false)
    exited = true
    await expect(page.locator('#logs .error')).toHaveCount(0)
    expect(errors).toEqual([])
  } catch (error) { failures.push(error) }
  if (!exited) try { await close(page) } catch (error) { failures.push(error) }
  await info.attach('software-introduction', { body: JSON.stringify({ source: kagIntroSource, observations, errors, exited,
    failures: failures.map(String) }, null, 2), contentType: 'application/json' })
  await info.attach('software-introduction-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
  if (failures.length) throw new AggregateError(failures, 'Software Introduction or cleanup failed', { cause: failures[0] })
})

for (const backend of ['asyncify', 'jspi']) for (const drawer of ['auto', 'gdi'] as const)
  test(`${backend}/${drawer}: low-memory KAG on a software Window follows the selected route and restores its saved page`,
    async ({ page }, info) => {
      test.setTimeout(120000)
      const observations: unknown[] = [], errors: string[] = [], failures: unknown[] = []
      const { read, clickLink } = kagGameControls(page, observations)
      const canvas = page.locator('#stage canvas[data-window-id]')
      const game = await combinedLauncherDistribution(false, false, true, 'low', drawer)
      page.on('pageerror', error => errors.push(error.message))
      await unavailable(page, 'null')
      await page.goto('/?backend=' + backend)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      try {
        // The launcher and its XP3 live inside Release/, outside the flat
        // file collection. Exercise the same discovery as a library import.
        await page.locator('#project-mode').selectOption('auto')
        const started = performance.now()
        await page.locator('#files').setInputFiles({ name: 'combined-edition.zip', mimeType: 'application/zip', buffer: game.bytes })
        await expect(page.getByText('combined-launcher-ready', { exact: true })).toBeVisible({ timeout: 45000 })
        observations.push({ readyMs: performance.now() - started })
        const exit = page.locator('.leave-fullscreen')
        if (await exit.isVisible()) await exit.click()
        await expect(canvas).toHaveCount(1)
        await expect(canvas).toHaveJSProperty('width', 640)
        await expect(canvas).toHaveJSProperty('height', 480)
        expect(await read('combinedPaths()')).toBe(combinedLauncherPaths)
        expect(await read('System.getArgument("-memusage")+"|"+System.graphicCacheLimit')).toBe('low|0')
        const worker = page.workers().find(w => w.url().includes('session.worker'))!
        const displayed = async (stage: string, state: string, previous?: string) => {
          await expect.poll(() => read('combinedState()'), { timeout: 15000 }).toBe(state)
          await page.mouse.move(1, 1)
          let digest = ''
          await expect.poll(async () => {
            const pixels = await readPixels(canvas)
            if (pixels.length !== 640 * 480 * 4) return false
            const colors = new Set<number>()
            for (let i = 0; i < pixels.length; i += 4) {
              if (pixels[i + 3] !== 255) return false
              if (colors.size < 32) colors.add(pixels.readUInt32LE(i))
            }
            digest = createHash('sha256').update(pixels).digest('hex')
            return colors.size > 10 && digest !== previous
          }, { message: stage }).toBe(true)
          const output = await stats(worker)
          observations.push({ stage, digest, output })
          expect(output.attempts).toBe(output.transfer ? 1 : 0)
          expect(output.commits).toBeGreaterThan(0)
          expect(output.outputs).toContainEqual([640, 480])
          await info.attach('software-' + stage, { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
          return digest
        }
        const choice = await displayed('choice', '0|LAUNCHER READY|1|*choice|2|0')
        expect(await read('kag.drawDevice.preferredDrawer+","+kag.drawDevice.drawer')).toBe(drawer === 'gdi' ? '2,2' : '0,1')
        await clickLink(0, '*selected')
        const selected = await displayed('selected', '7|PATCH ROUTE 7|2|*checkpoint|3|0', choice)
        await clickLink(0, '*save')
        await expect.poll(() => read('combinedState()'), { timeout: 15000 }).toBe('7|PATCH ROUTE 7|3|*checkpoint|3|0')
        expect(await read('combinedStoredState()')).toBe('7|*checkpoint')
        await clickLink(1, '*change')
        const changed = await displayed('changed', '99|PATCH ROUTE 99|4|*checkpoint|3|0', selected)
        await clickLink(2, '*load')
        await displayed('loaded', '7|PATCH ROUTE 7|5|*checkpoint|3|0', changed)
        await expect(page.locator('#logs .error')).toHaveCount(0)
        expect(errors).toEqual([])
      } catch (error) { failures.push(error) }
      try { await close(page) } catch (error) { failures.push(error) }
      await info.attach('software-low-memory-route', { body: JSON.stringify({ backend, drawer, input: game.evidence, observations,
        errors, failures: failures.map(String) }, null, 2), contentType: 'application/json' })
      await info.attach('software-low-memory-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'Software KAG game or cleanup failed', { cause: failures[0] })
    })
