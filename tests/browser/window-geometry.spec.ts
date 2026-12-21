import { test, expect } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { windowOptionSource } from '../helpers/window-option-booleans.ts'
import { observeWindowGeometry, readWindowGeometry, expectWindowedGeometry,
  expectGeometryRect, geometryPixel, clickViewport, finishGeometry, stopGeometryPage } from '../helpers/window-geometry-browser.ts'

const source = windowOptionSource + String.raw`
System.exitOnWindowClose=false;
class GeometryWindow extends Window {
  function GeometryWindow(){super.Window();caption="Five rectangles";setSize(640,340);visible=true;}
  function onMouseDown(x,y,button,shift){Debug.message("geometry-window="+x+","+y);}
}
class GeometryLayer extends Layer {
  function GeometryLayer(window){super.Layer(window,null);type=ltOpaque;focusable=true;setSize(640,480);}
  function onMouseDown(x,y,button,shift){focus();Debug.message("geometry-layer="+x+","+y);}
}
var geoWin=new GeometryWindow(),geoRoot=new GeometryLayer(geoWin);
function paintGeometry(w,h){
  geoRoot.setSize(w,h);geoRoot.fillRect(0,0,w,h,0xffc02030);
  geoRoot.fillRect(int(w/2),0,int(w/2),int(h/2),0xff20b050);
  geoRoot.fillRect(0,int(h/2),int(w/2),int(h/2),0xff3050d0);
  geoRoot.fillRect(int(w/2),int(h/2),int(w/2),int(h/2),0xffe0c030);
}
paintGeometry(640,480);
var geometryCaptions=["Geometry Alpha","Geometry Bravo","Geometry Charlie","Geometry Delta"];
for(var i=0;i<geometryCaptions.count;i++)geoWin.menu.add(new MenuItem(geoWin,geometryCaptions[i]));
var geometryEnter=new MenuItem(geoWin,"Enter geometry fullscreen");geoWin.menu.add(geometryEnter);
geometryEnter.onClick=function(){
  geoWin.fullScreen=true;
  Debug.message("geometry-fullscreen="+[geoWin.width,geoWin.height,geoWin.innerWidth,geoWin.innerHeight,
    geoWin.zoomNumer,geoWin.zoomDenom,int(geoWin.fullScreen)].join(","));
};
var geometryOptions,geometryOptionRoot,geometryOptionHits=0;
function geometryOptionChanged(name){Debug.message("geometry-options:"+name+":"+windowOptionState(global.geoWin));}
function geometryOptionSetup(alias=false){
 paintGeometry(640,480);geoWin.setInnerSize(260,160);
 global.geometryOptions=new Window();geometryOptions.caption="Window options";geometryOptions.setPos(420,0);
 if(alias){
  geoWin.__windowId=geometryOptions.__windowId;
  geoWin.__host=function(){throw new global.Exception("Window member intercepted a built-in operation");};
 }
 global.geometryOptionRoot=new Layer(geometryOptions,null);geometryOptions.add(geometryOptionRoot);
 geometryOptionRoot.type=ltOpaque;geometryOptionRoot.setSize(240,80);geometryOptionRoot.fillRect(0,0,240,80,0x204060);
 geometryOptionRoot.onMouseDown=function(x,y,button,shift){
  global.geometryOptionHits++;
  global.Debug.message("geometry-options-hit:"+global.geometryOptionHits+":"+x+","+y);
 };
 var enable=new MenuItem(geometryOptions,"Enable options"),hide=new MenuItem(geometryOptions,"Hide options"),
  show=new MenuItem(geometryOptions,"Show regular"),object=new MenuItem(geometryOptions,"Object options");
 geometryOptions.menu.add(enable);geometryOptions.menu.add(hide);geometryOptions.menu.add(show);geometryOptions.menu.add(object);
 // Menu wrapping consumes client space when the outer box is fixed.
 geometryOptions.setInnerSize(240,80);
 enable.onClick=function(){global.windowOptionAssign(global.geoWin,0.5);global.geometryOptionChanged("enable");};
 hide.onClick=function(){global.windowOptionAssign(global.geoWin,"0.5");global.geometryOptionChanged("hide");};
 show.onClick=function(){global.geoWin.visible=1;global.geometryOptionChanged("show");};
 object.onClick=function(){global.windowOptionAssign(global.geoWin,%[]);global.geometryOptionChanged("object");};
 geometryOptions.visible=true;
}
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  const mode = `${backend}/${binary ? 'bytecode' : 'source'}`
  test(`${mode}: real chrome, wrapping menus and scrollbars separate all five Window rectangles`, async ({ page }, info) => {
    test.setTimeout(120000)
    await page.setViewportSize({ width: 1280, height: 900 })
    await observeWindowGeometry(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !(await page.evaluate(() => 'Suspending' in WebAssembly)), 'JSPI unavailable')
    const surface = page.locator('.game-window[data-window-id][aria-label="Five rectangles"]'),
      failures: unknown[] = [], records: unknown[] = []
    let stop = () => stopGeometryPage(page)
    try {
      const game = await launchWindowAttention(page, backend, binary, source, [], true)
      stop = game.stop
      const wide = await readWindowGeometry(surface)
      records.push({ phase: 'wide-menu', ...wide })
      expectWindowedGeometry(wide, false)
      expect(wide.outer.width).toBe(640)
      expect(wide.outer.height).toBe(340)
      await evaluate(page, '[geoWin.width,geoWin.height,geoWin.innerWidth,geoWin.innerHeight].join(",")',
        [640, 340, wide.body.width, wide.body.height].join(','))
      // Page fitting scales the complete outer box; it is not a script resize
      // and must not independently shrink the header, menu or render viewport.
      await page.setViewportSize({ width: 600, height: 900 })
      await expect.poll(async () => (await readWindowGeometry(surface)).scaleX).toBeLessThan(1)
      const fitted = await readWindowGeometry(surface)
      records.push({ phase: 'responsive-whole-outer', ...fitted })
      expectWindowedGeometry(fitted, false)
      expectGeometryRect(fitted.outer, wide.outer)
      expectGeometryRect(fitted.canvas, wide.canvas)
      await evaluate(page, 'geoWin.width+","+geoWin.height', '640,340')
      await page.setViewportSize({ width: 1280, height: 900 })
      await evaluate(page, '(geoWin.setSize(240,340),geoWin.innerSunken=true,geoWin.width+","+geoWin.height)', '240,340')
      const narrow = await readWindowGeometry(surface)
      records.push({ phase: 'wrapped-sunken-menu', ...narrow })
      expectWindowedGeometry(narrow, true)
      expect(narrow.menuRows).toBeGreaterThan(wide.menuRows)
      expect(narrow.menuHeight).toBeGreaterThan(wide.menuHeight)
      await evaluate(page, 'geoWin.innerWidth+","+geoWin.innerHeight',
        [narrow.body.width - 4, narrow.body.height - 4].join(','))
      expectGeometryRect(narrow.geometry.paintBox,
        { x: narrow.canvas.x, y: narrow.canvas.y, width: 640, height: 480 })
      await expect.poll(() => geometryPixel(page, surface, 24, 24)).toEqual([192, 32, 48, 255])
      await surface.locator('.game-window-scrollbox').evaluate((node) => node.scrollTo(336, 256))
      await expect.poll(() => surface.locator('.game-window-scrollbox').evaluate((node) => [node.scrollLeft, node.scrollTop])).toEqual([336, 256])
      await expect.poll(() => geometryPixel(page, surface, 24, 24)).toEqual([224, 192, 48, 255])
      await clickViewport(page, surface, 24, 24)
      await expect(page.locator('#logs')).toContainText('geometry-window=360,280')
      await expect(page.locator('#logs')).toContainText('geometry-layer=360,280')
      // A new real measurement captures the committed scroll offset. LayerPos
      // is a PaintBox displacement, not an outer/client/viewport displacement.
      await evaluate(page, '(geoWin.setLayerPos(8,12),0)', '0')
      const scrolled = await readWindowGeometry(surface)
      records.push({ phase: 'scroll-and-layer-origin', ...scrolled })
      expectWindowedGeometry(scrolled, true)
      expect(scrolled.scroll.x).toBe(336); expect(scrolled.scroll.y).toBe(256)
      expect(scrolled.scrollEvents.some((event) => event.x === 336 && event.y === 256)).toBe(true)
      expectGeometryRect(scrolled.geometry.paintBox,
        { x: scrolled.canvas.x + 8 - 336, y: scrolled.canvas.y + 12 - 256, width: 640, height: 480 })
      await clickViewport(page, surface, 24, 24)
      await expect(page.locator('#logs')).toContainText('geometry-window=352,268')
      await expect(page.locator('#logs')).toContainText('geometry-layer=352,268')
      // Explicit inner setters use the pre-scrollbar inner area, including a
      // fresh menu wrap measurement; primary resizing resets real scroll.
      await evaluate(page, '(geoWin.setInnerSize(280,180),geoWin.innerWidth+","+geoWin.innerHeight)', '280,180')
      const inner = await readWindowGeometry(surface)
      records.push({ phase: 'inner-setter', ...inner })
      expectWindowedGeometry(inner, true)
      expect(inner.scrollbox.width).toBe(280); expect(inner.scrollbox.height).toBe(180)
      await evaluate(page, '(paintGeometry(160,120),geoWin.setLayerPos(0,0),0)', '0')
      await expect.poll(() => surface.locator('.game-window-scrollbox').evaluate((node) => [node.scrollLeft, node.scrollTop])).toEqual([0, 0])
      await expect.poll(() => geometryPixel(page, surface, 24, 24)).toEqual([192, 32, 48, 255])
      await info.attach('window-geometry-scrolled-surface', { body: await surface.screenshot(), contentType: 'image/png' })
      await evaluate(page, `(geometryOptionSetup(${binary}),int(geoWin.__windowId==geometryOptions.__windowId))`, binary ? '1' : '0')
      const options = game.surface('Window options'), scrollbox = surface.locator('.game-window-scrollbox')
      const controls = await readWindowGeometry(options)
      records.push({ phase: 'option-controls', ...controls })
      expect(controls.backing).toEqual({ width: 240, height: 80 })
      let hits = 0
      for (const [caption, phase, expected, shown, decorated] of [
        ['Enable options', 'enable', '1,1,1,1', true, true],
        ['Hide options', 'hide', '0,0,0,0', false, false],
        ['Show regular', 'show', '1,0,0,0', true, false],
        ['Object options', 'object', '1,1,1,1', true, true],
      ] as const) {
        await options.getByRole('button', { name: caption, exact: true }).click()
        await expect(page.getByText(`geometry-options:${phase}:${expected}`, { exact: true })).toBeVisible()
        if (!shown) { await expect(surface).toBeHidden(); records.push({ phase, expected, hidden: true }); continue }
        await expect(surface).toBeVisible()
        const optionGeometry = await readWindowGeometry(surface)
        expectWindowedGeometry(optionGeometry, decorated, decorated)
        await expect(scrollbox).toHaveCSS('overflow', decorated ? 'auto' : 'hidden')
        if (decorated) {
          expect(optionGeometry.geometry.scroll.maxX).toBeGreaterThanOrEqual(72)
          expect(optionGeometry.geometry.scroll.maxY).toBeGreaterThan(0)
          if (phase === 'object') expect([optionGeometry.scroll.x, optionGeometry.scroll.y]).toEqual([0, 0])
          // Use the same real scrollbox path as the geometry controls above;
          // a canvas wheel is a game event, not a native scrollbar command.
          await scrollbox.evaluate((element) => element.scrollTo(72, 80))
          await expect.poll(() => scrollbox.evaluate((element) => [element.scrollLeft, element.scrollTop])).toEqual([72, 80])
        } else {
          expect(optionGeometry.geometry.scrollbars).toEqual({ horizontal: 0, vertical: 0 })
          expect(optionGeometry.geometry.scroll).toEqual({ x: 0, y: 0, maxX: 0, maxY: 0 })
          expect(optionGeometry.scroll.x).toBe(0); expect(optionGeometry.scroll.y).toBe(0)
          await clickViewport(page, surface, 24, 24)
          await expect(page.getByText('geometry-window=24,24', { exact: true })).toBeVisible()
          await expect(page.getByText('geometry-layer=24,24', { exact: true })).toBeVisible()
        }
        // A real click activates the other game window. The chosen option
        // alone decides whether the first window still stacks above it.
        await clickViewport(page, options, 8, 8)
        await expect(page.getByText(`geometry-options-hit:${++hits}:8,8`, { exact: true })).toBeVisible()
        await expect(options).toHaveAttribute('data-active', 'true')
        await expect.poll(async () => Number(await surface.evaluate((element) => (element as HTMLElement).style.zIndex)) >
          Number(await options.evaluate((element) => (element as HTMLElement).style.zIndex))).toBe(decorated)
        records.push({ phase, expected, ...optionGeometry })
      }
      await info.attach('window-options-restored', { body: await page.screenshot(), contentType: 'image/png' })
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    await finishGeometry(page, info, stop, records, failures)
  })

  test(`${mode}: actual fullscreen zoom fits the real viewport while public zoom and windowed geometry restore`, async ({ page }, info) => {
    test.setTimeout(120000)
    await page.setViewportSize({ width: 1280, height: 900 })
    await observeWindowGeometry(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !(await page.evaluate(() => 'Suspending' in WebAssembly)), 'JSPI unavailable')
    const surface = page.locator('.game-window[data-window-id][aria-label="Five rectangles"]'),
      failures: unknown[] = [], records: unknown[] = []
    let stop = () => stopGeometryPage(page)
    try {
      const game = await launchWindowAttention(page, backend, binary, source, [], true)
      stop = game.stop
      await evaluate(page, '(paintGeometry(160,120),geoWin.innerSunken=true,geoWin.setInnerSize(160,120),geoWin.setZoom(3,2),geoWin.zoomNumer+","+geoWin.zoomDenom)', '3,2')
      const before = await readWindowGeometry(surface)
      records.push({ phase: 'before-fullscreen', ...before })
      expectWindowedGeometry(before, true)
      await surface.getByRole('button', { name: 'Enter geometry fullscreen', exact: true }).click()
      await expect(surface).toHaveClass(/game-window-fullscreen/)
      // Window-view and rendered-frame messages travel independently. Keep
      // the exact backing contract, but wait for its actual frame delivery.
      await expect(surface.locator('canvas[data-window-id]')).toHaveJSProperty('width', 1200)
      await expect(surface.locator('canvas[data-window-id]')).toHaveJSProperty('height', 900)
      const full = await readWindowGeometry(surface)
      records.push({ phase: 'fullscreen', ...full })
      expectGeometryRect(full.geometry.outer, { x: 0, y: 0, width: 1280, height: 900 })
      expectGeometryRect(full.geometry.client, full.geometry.outer)
      expectGeometryRect(full.geometry.inner, full.geometry.outer)
      expectGeometryRect(full.body, full.geometry.outer)
      expectGeometryRect(full.canvas, { x: 40, y: 0, width: 1200, height: 900 })
      expectGeometryRect(full.geometry.viewport, full.canvas)
      expectGeometryRect(full.geometry.paintBox, { x: 40, y: 0, width: 1200, height: 900 })
      expect(full.geometry.actualZoom.numer / full.geometry.actualZoom.denom).toBe(7.5)
      expect(full.backing).toEqual({ width: 1200, height: 900 })
      await expect(page.locator('#logs')).toContainText('geometry-fullscreen=1280,900,1280,900,3,2,1')
      await expect.poll(() => geometryPixel(page, surface, 300, 600)).toEqual([48, 80, 208, 255])
      await clickViewport(page, surface, 300, 600)
      await expect(page.locator('#logs')).toContainText('geometry-window=300,600')
      await expect(page.locator('#logs')).toContainText('geometry-layer=40,80')
      await info.attach('window-geometry-fullscreen', { body: await page.screenshot(), contentType: 'image/png' })
      await surface.getByRole('button', { name: '退出全屏', exact: true }).click()
      await expect(surface).not.toHaveClass(/game-window-fullscreen/)
      const restored = await readWindowGeometry(surface)
      records.push({ phase: 'restored', ...restored })
      expectWindowedGeometry(restored, true)
      expectGeometryRect(restored.outer, before.outer)
      expectGeometryRect(restored.scrollbox, before.scrollbox)
      expect(restored.geometry.actualZoom.numer / restored.geometry.actualZoom.denom).toBe(1.5)
      await evaluate(page, 'geoWin.innerWidth+","+geoWin.innerHeight+","+geoWin.zoomNumer+","+geoWin.zoomDenom+","+int(geoWin.innerSunken)+","+int(geoWin.fullScreen)', '160,120,3,2,1,0')
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    await finishGeometry(page, info, stop, records, failures)
  })
}
