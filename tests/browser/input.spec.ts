import { test, expect } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { kagGameControls, kagGameLinkPoint } from '../helpers/kag-game-controls.ts'
import { originalIntroduction } from '../helpers/kag-intro-package.ts'
import { kagIntroStateExpression } from '../helpers/kag-intro-observation.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { geometryPixel } from '../helpers/window-geometry-browser.ts'
const source = String.raw`
var window=new Window();window.setInnerSize(160,80);window.visible=true;
var root=new Layer(window,null);root.setSize(160,80);root.fillRect(0,0,160,80,0xff101010);
var text="",tabs="",clicked="",keys="",touches=0,position="",hovered="",downTargets="",windowBoundary="",windowEnters=0,windowLeaves=0;
var touchUps=0,mouseUps=0;
window.onMouseEnter=function(){
  windowBoundary+="E"+(++windowEnters);root.fillRect(0,60,160,20,0xff207040);
  Debug.message("window-boundary:"+windowBoundary);
};
window.onMouseLeave=function(){
  windowBoundary+="L"+(++windowLeaves);root.fillRect(0,60,160,20,0xff703020);
  Debug.message("window-boundary:"+windowBoundary);
};
class Control extends Layer {
  function Control(name,x){super.Layer(global.window,root);this.name=name;left=x;visible=true;focusable=true;imeMode=imOpen;fillRect(0,0,32,32,0xffffffff);cursor=crHandPoint;hint="button "+name;}
  function onMouseMove(x,y,shift){if(!(shift & ssLeft))hovered=name;}
  function onMouseDown(x,y,button,shift){downTargets+=hovered+"/"+name+",";focus();}
  function onMouseUp(x,y,button,shift){mouseUps++;position=name+":"+x+","+y;Debug.message("input-up:"+position);}
  function onClick(x,y){clicked+=name;Debug.message("clicked="+clicked);}
  function onKeyDown(key,shift,process){keys+=key+":"+System.getKeyState(key)+",";if(key==88)Debug.message("key-state="+key+":"+System.getKeyState(key));super.onKeyDown(...);}
  function onKeyPress(key,process){
    if(key=="\t"){tabs+=name;Debug.message("input-tab:"+tabs);}
    else {text+=key;Debug.message("input-text:"+text+":layer="+name);}
  }
  function onKeyUp(key,shift,process){if(key==VK_TAB)Debug.message("tab-released:"+name+":"+tabs);super.onKeyUp(...);}
  function onFocus(){Debug.message("input-focus:"+name);}
  function onTouchDown(x,y,cx,cy,id){touches++;}
  function onTouchUp(x,y,cx,cy,id){Debug.message("touch-up:"+(++touchUps)+":"+name+":"+int(x)+","+int(y));}
}
var a=new Control("a",0),b=new Control("b",60);
Debug.message("input-ready");
`
for (const backend of ['asyncify', 'jspi'])
  test(`${backend}: browser pointer capture, focus, keys and committed text reach TJS`, async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(
      backend === 'jspi' && !(await page.evaluate(() => 'Suspending' in WebAssembly)),
      'JSPI unavailable',
    )
    await page.mouse.move(0, 0)
    await page
      .locator('#files')
      .setInputFiles({ name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(source) })
    await expect(page.locator('#logs')).toContainText('input-ready')
    await expect(page.locator('#evaluate')).toBeEnabled()
    const canvas = page.locator('canvas'), a = await pointerPixel(canvas, 10, 10), b = await pointerPixel(canvas, 70, 10)
    await page.mouse.move(a.x, a.y)
    await expect(page.getByText('window-boundary:E1', { exact: true })).toBeVisible()
    await expect(canvas).toHaveCSS('cursor', 'pointer')
    await expect(canvas).toHaveAttribute('title', 'button a')
    // Crossing real Layer controls is internal to one Window. A subsequent
    // actual client departure and return must pair its Window callbacks.
    await page.mouse.move(b.x, b.y)
    await expect(canvas).toHaveAttribute('title', 'button b')
    await page.mouse.move(a.x, a.y)
    await expect(canvas).toHaveAttribute('title', 'button a')
    expect(await page.locator('#logs p span').filter({ hasText: /^window-boundary:/ }).allTextContents())
      .toEqual(['window-boundary:E1'])
    await page.mouse.move(0, 0)
    await expect(page.getByText('window-boundary:E1L1', { exact: true })).toBeVisible()
    await page.mouse.move(a.x, a.y)
    await expect(page.getByText('window-boundary:E1L1E2', { exact: true })).toBeVisible()
    await expect.poll(() => canvas.evaluate(node => {
      const source = node as HTMLCanvasElement, copy = new OffscreenCanvas(source.width, source.height),
        context = copy.getContext('2d')!
      context.drawImage(source, 0, 0)
      return [...context.getImageData(80, 70, 1, 1).data]
    })).toEqual([32, 112, 64, 255])
    await page.mouse.down()
    await page.mouse.move(b.x, b.y)
    await page.mouse.up()
    await evaluate(page, 'position+"|"+clicked', 'a:70,10|a')
    const again = await pointerPixel(canvas, 10, 10)
    await page.mouse.click(again.x, again.y)
    await expect(page.getByText('clicked=aa', { exact: true })).toBeVisible()
    await page.keyboard.press('Tab')
    await page.keyboard.type('Hi')
    // Keep Tab and typing adjacent. Only after all real key events have been
    // generated do we await their TJS receipt, before moving to the console.
    // Separate focus/text logs retain component evidence if delivery fails.
    await expect(page.getByText('input-text:Hi:layer=b', { exact: true })).toBeVisible()
    await expect(page.getByText('input-tab:b', { exact: true })).toBeVisible()
    await evaluate(page, 'window.focusedLayer===b && text=="Hi" && tabs=="b"', '1')
    await canvas.focus()
    await page.keyboard.press('Shift+Tab')
    await expect(page.getByText('tab-released:a:b', { exact: true })).toBeVisible()
    await evaluate(page, 'window.focusedLayer===a && tabs=="b"', '1')
    await canvas.focus()
    await page.keyboard.down('Control')
    await page.keyboard.down('x')
    await expect(page.locator('#logs')).toContainText('key-state=88:1')
    await page.keyboard.up('x')
    await page.keyboard.up('Control')
    await evaluate(page, 'keys.indexOf("88:1")>=0 && !System.getKeyState(VK_CONTROL)', '1')
    await canvas.focus()
    await page.locator('.game-text-input').evaluate((element) => {
      const input = element as HTMLTextAreaElement
      input.dispatchEvent(new CompositionEvent('compositionstart', { data: '', bubbles: true }))
      input.value = '中文'
      input.dispatchEvent(
        new InputEvent('input', {
          data: '中文',
          inputType: 'insertCompositionText',
          isComposing: true,
          bubbles: true,
        }),
      )
      input.dispatchEvent(new CompositionEvent('compositionend', { data: '中文', bubbles: true }))
      input.value = '中文'
      input.dispatchEvent(
        new InputEvent('input', {
          data: '中文',
          inputType: 'insertFromComposition',
          bubbles: true,
        }),
      )
    })
    await evaluate(page, 'text', 'Hi中文')
    await page.locator('#stop').click()
    await expect(page.locator('.game-text-input')).toHaveCount(0)
    expect(errors).toEqual([])
  })
const slidingChapters = String.raw`
System.exitOnWindowClose=false;
var touchWindow=new Window(),routeTrace="",presses=0;
touchWindow.caption="Touch chapters";
touchWindow.setInnerSize(240,112);
var board=new Layer(touchWindow,null);
board.type=ltOpaque;board.setSize(160,80);board.fillRect(0,0,160,80,0xff101010);
class Chapter extends Layer {
  function Chapter(label,x,color){
    super.Layer(global.touchWindow,global.board);
    name=label;left=x;type=ltOpaque;hitThreshold=0;setSize(32,32);fillRect(0,0,32,32,color);visible=true;
  }
  function onTouchDown(){global.routeTrace+="T"+name;}
  function onMouseDown(){global.routeTrace+="D"+name;}
  function onTouchUp(){global.routeTrace+="U"+name;}
  function onClick(){global.routeTrace+="C"+name;}
  function onMouseUp(){
    global.routeTrace+="M"+name;
    Debug.message("chapter-touch:"+global.routeTrace);
  }
}
var west=new Chapter("a",0,0xff20b050),east=new Chapter("b",60,0xffc02030);
touchWindow.onTouchDown=function(){
  global.presses++;
  global.touchWindow.setLayerPos(global.presses==1?60:0,0);
};
touchWindow.visible=true;
`
test.describe('touch input', () => {
  test.use({ hasTouch: true })
  for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
    test(`${backend} ${binary ? 'bytecode' : 'source'}: touch and click select the chapter visible before the board slides`, async ({ page }, info) => {
      const game = await launchWindowAttention(page, backend, binary, slidingChapters)
      const surface = game.surface('Touch chapters'), canvas = surface.locator('canvas[data-window-id]')
      const failures: unknown[] = [], observations: unknown[] = []
      const red = [192, 32, 48, 255], green = [32, 176, 80, 255]
      const pixel = () => geometryPixel(page, surface, 70, 10)
      try {
        // The Window moves the entire PaintBox inside its touch-down
        // callback, before the Layer hit test and compatibility mouse-down.
        for (const [color, trace] of [[red, 'TbDbUbCbMb'], [green, 'TbDbUbCbMbTaDaUaCaMa']] as const) {
          await expect.poll(pixel).toEqual(color)
          const point = await pointerPixel(canvas, 70, 10)
          observations.push({ color, point })
          await page.touchscreen.tap(point.x, point.y)
          await expect(page.getByText(`chapter-touch:${trace}`, { exact: true })).toBeVisible()
        }
        await expect.poll(pixel).toEqual(red)
        await expect(page.locator('#logs p span').filter({ hasText: /^chapter-touch:/ })).toHaveCount(2)
      } catch (error) { failures.push(error) }
      try {
        await info.attach('chapter-touch', { contentType: 'application/json', body: JSON.stringify({
          observations, logs: await page.locator('#logs').innerText(),
        }) })
      } catch (error) { failures.push(error) }
      try { await game.stop() } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'Chapter touch or cleanup failed', { cause: failures[0] })
    })
  for (const backend of ['asyncify', 'jspi'])
    test(`${backend}: tapping two controls updates hover before each press and clicks each once`, async ({
      page, browserName,
    }) => {
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.goto(`/?backend=${backend}`)
      test.skip(
        backend === 'jspi' && !(await page.evaluate(() => 'Suspending' in WebAssembly)),
        'JSPI unavailable',
      )
      await page
        .locator('#files')
        .setInputFiles({ name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(source) })
      await expect(page.locator('#logs')).toContainText('input-ready')
      const bounds = (await page.locator('canvas').boundingBox())!
      await page.touchscreen.tap(
        bounds.x + (bounds.width * 10) / 160,
        bounds.y + (bounds.height * 10) / 80,
      )
      await expect(page.locator('#logs')).toContainText('clicked=a')
      await page.touchscreen.tap(
        bounds.x + (bounds.width * 70) / 160,
        bounds.y + (bounds.height * 10) / 80,
      )
      await expect(page.locator('#logs')).toContainText('clicked=ab')
      await evaluate(page, '[touches,clicked,downTargets,int(window.focusedLayer===b)].join("|")', '2|ab|a/a,b/b,|1')
      // The portable Playwright touch API exposes taps. Chromium's touch
      // driver can also keep a real contact down across both controls.
      if (browserName === 'chromium') {
        const canvas = page.locator('canvas'), start = await pointerPixel(canvas, 10, 10),
          end = await pointerPixel(canvas, 70, 10), driver = await page.context().newCDPSession(page)
        try {
          await driver.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
          await driver.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] })
          await driver.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
          await expect(page.getByText('clicked=aba', { exact: true })).toBeVisible()
          await evaluate(page, '[touches,clicked,position,int(window.focusedLayer===a)].join("|")', '3|aba|a:70,10|1')
          // Leave a real margin around the root and drag into it. The
          // capture still receives the up at x=166, six pixels outside.
          await evaluate(page, '(window.setInnerSize(192,112),window.setLayerPos(16,16),0)', '0')
          await expect(canvas).toHaveJSProperty('width', 192)
          await expect(canvas).toHaveJSProperty('height', 112)
          const press = await pointerPixel(canvas, 26, 26), release = await pointerPixel(canvas, 182, 26)
          await driver.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [press] })
          await driver.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [release] })
          await driver.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
          await expect(page.getByText('input-up:a:166,10', { exact: true })).toBeVisible()
          await evaluate(page, '[touches,clicked,position].join("|")', '4|aba|a:166,10')
          const next = await pointerPixel(canvas, 86, 26)
          await page.touchscreen.tap(next.x, next.y)
          await expect(page.getByText('clicked=abab', { exact: true })).toBeVisible()
          await evaluate(page, '[touches,clicked,int(window.focusedLayer===b)].join("|")', '5|abab|1')

          // Transfer real capture to the host while dragging from A over B.
          // Its next move and eventual release never reach the canvas.
          // Reading the TJS console above can scroll the game out of the
          // viewport. Measure all three points again after returning to it.
          const downAt = await pointerPixel(canvas, 26, 26), dragTo = await pointerPixel(canvas, 86, 26),
            liftAt = await pointerPixel(canvas, 182, 26)
          const transfer = await canvas.evaluateHandle(element => {
            if (!(element instanceof HTMLCanvasElement)) throw new Error('Missing touch surface')
            const host = element.parentElement!, observed: string[] = []
            element.addEventListener('pointermove', event => {
              if (!event.isTrusted || event.pointerType !== 'touch' || !element.hasPointerCapture(event.pointerId)) return
              const id = event.pointerId
              observed.push('canvas-move')
              element.addEventListener('lostpointercapture', loss => {
                if (loss.isTrusted && loss.pointerId === id) observed.push('canvas-lost')
              }, { once: true })
              host.addEventListener('pointerup', up => {
                if (up.isTrusted && up.pointerId === id && up.target === host) observed.push('host-up')
              }, { once: true })
              host.setPointerCapture(id)
            }, { once: true })
            return observed
          })
          try {
            await driver.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [downAt] })
            await driver.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [dragTo] })
            await expect.poll(() => transfer.jsonValue()).toEqual(['canvas-move'])
            await driver.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [liftAt] })
            await expect.poll(() => transfer.jsonValue()).toEqual(['canvas-move', 'canvas-lost'])
            // Both events must reach the captured Layer before physical lift.
            await expect(page.getByText('touch-up:6:a:70,10', { exact: true })).toBeVisible()
            await expect(page.getByText('input-up:a:70,10', { exact: true })).toHaveCount(2)
            await driver.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
            await expect.poll(() => transfer.jsonValue()).toEqual(['canvas-move', 'canvas-lost', 'host-up'])
          } finally { await transfer.dispose() }
          await evaluate(page, '[touches,touchUps,mouseUps,clicked,position].join("|")', '6|6|6|abab|a:70,10')
          const tapAt = await pointerPixel(canvas, 86, 26)
          await page.touchscreen.tap(tapAt.x, tapAt.y)
          await expect(page.getByText('clicked=ababb', { exact: true })).toBeVisible()
          await evaluate(page, '[touches,touchUps,mouseUps,clicked,int(window.focusedLayer===b)].join("|")', '7|7|7|ababb|1')
        } finally { await driver.detach() }
      }
      await page.locator('#stop').click()
      await expect(page.locator('.game-text-input')).toHaveCount(0)
      expect(errors).toEqual([])
    })
  for (const backend of ['asyncify', 'jspi'])
    test(`${backend}: a single touch on the original Introduction menu opens the selected chapter`, async ({ page }, info) => {
      test.setTimeout(90000)
      const observations: unknown[] = [], { read } = kagGameControls(page, observations, { firstReadTimeout: 30000 }),
        canvas = page.locator('#stage canvas[data-window-id]'), failures: unknown[] = []
      await page.goto(`/?backend=${backend}`)
      test.skip(backend === 'jspi' && !(await page.evaluate(() => 'Suspending' in WebAssembly)), 'JSPI unavailable')
      try {
        await page.locator('#files').setInputFiles({
          name: 'kag3_intro.xp3', mimeType: 'application/octet-stream', buffer: await originalIntroduction(),
        })
        await expect(page.locator('#evaluate')).toBeEnabled({ timeout: 30000 })
        const fullscreen = page.locator('.leave-fullscreen')
        if (await fullscreen.isVisible()) await fullscreen.press('Enter')
        await expect(page.locator('#stage')).not.toHaveClass(/window-fullscreen/)
        await expect.poll(async () => {
          const state = (await read(kagIntroStateExpression)).split('|')
          return [state[0], state[6], state[7]]
        }, { timeout: 30000 }).toEqual(['*syokai_start', '0', '3'])
        const point = await kagGameLinkPoint(read, 0, '*about_kirikiri')
        await canvas.scrollIntoViewIfNeeded()
        const box = await canvas.boundingBox()
        if (!box) throw new Error('Introduction menu is outside the page')
        observations.push({ tap: point, box })
        await page.touchscreen.tap(box.x + point.x * box.width / point.primaryWidth,
          box.y + point.y * box.height / point.primaryHeight)
        await expect.poll(async () => {
          const state = (await read(kagIntroStateExpression)).split('|')
          return [state[0], state[1], state[2], state[8], state[10]]
        }, { timeout: 15000 }).toEqual(['*about_kirikiri', '1', '1', '_24_4', 'l'])
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } catch (error) { failures.push(error) }
      try {
        await info.attach('original-touch-selection', {
          body: JSON.stringify({ observations, logs: await page.locator('#logs').innerText() }), contentType: 'application/json',
        })
      } catch (error) { failures.push(error) }
      try {
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
        await expect(canvas).toHaveCount(0)
      } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'Introduction touch selection or cleanup failed', { cause: failures[0] })
    })
})
