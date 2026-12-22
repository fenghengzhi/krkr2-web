import { test, expect, type Locator, type Page } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { menuReceiverCases, menuReceiverSource } from '../helpers/menu-receivers.ts'

const source = String.raw`
System.exitOnWindowClose=false;
var flow="select", firstFlags=0, trace=[], result=-1, secondResult=-1, selectedCount=0, timerCount=0;
function mark(value){trace.add(value);Debug.message("popup-proof:"+value);}
class PopupParent extends Window {
  function PopupParent(){super.Window();caption="Popup parent";setInnerSize(180,100);setPos(0,0);visible=true;}
  function onMouseDown(){
    global.mark("before");global.clock.enabled=true;
    global.result=global.tools.popup(global.firstFlags,20,20);
    global.mark("return:"+global.result);
    if(global.flow=="hidden"){
      global.secondResult=global.parent.menu.popup(tpmReturnCmd,35,25);
      global.mark("bar-command:"+int(global.secondResult>0 && global.secondResult<=65535));
    }
    if(global.flow=="select" || global.flow=="drag"){
      global.secondResult=global.more.popup(tpmReturnCmd|tpmRightButton,20,20);
      global.mark("second-return:"+int(global.secondResult>0)+":"+int(global.secondResult!=global.other.__menuId));
    }
  }
}
class PopupChild extends Window {
  function PopupChild(){super.Window();caption="Popup child";setInnerSize(140,90);setPos(230,0);visible=false;}
  function onKeyDown(key,shift){if(key==65)global.mark("child-key:"+global.result);}
  function onCloseQuery(){global.mark("child-close");super.onCloseQuery(true);}
}
var parent=new PopupParent(),root=new Layer(parent,null);
root.type=ltOpaque;root.setSize(180,100);root.fillRect(0,0,180,100,0xff204060);
var child=new PopupChild(),childLayer=new Layer(child,null);
childLayer.type=ltOpaque;childLayer.setSize(140,90);childLayer.fillRect(0,0,140,90,0xff805020);
var tools=new MenuItem(parent,"First popup"),item=new MenuItem(parent,"Select first");
parent.menu.add(tools);tools.add(item);
item.onClick=function(){global.selectedCount++;global.mark("click:"+global.result+":"+global.secondResult);};
var more=new MenuItem(parent,"Second popup"),other=new MenuItem(parent,"Select second");
parent.menu.add(more);more.add(other);
other.onClick=function(){global.mark("unexpected-second-click");};
// Menu chrome consumes the outer window's client height. Establish the intended
// drawable area after both menus exist, before exercising the real pointer.
parent.setInnerSize(180,100);
function tick(){
  clock.enabled=false;timerCount++;mark("timer:"+result);
  if(flow=="select"){
    tools.index=0x20000000000001;
    Debug.message("popup-order:"+[tools.index,more.index,int(parent.menu.children[0]===tools)].join("|"));
  }
  if(flow=="window"){
    mark("child-before");child.showModal();mark("child-return:"+result);
  }
}
var clock=new Timer(global,"tick");clock.interval=100;
mark("ready");
`

const hiddenMenu = String.raw`
var temporary=new MenuItem();temporary.caption="Extra bookmark";
temporary.onClick=function(){global.mark("unexpected-ownerless-click");};
parent.menu.add(temporary);
parent.menu.caption="Bookmark bar";parent.menu.visible=false;
tools.visible=false;item.shortcut="Shift+F7";
other.visible=false;more.visible=false;
parent.setInnerSize(180,100);
`

const chapterDrag = String.raw`
var contacts=[],gameClicks=0;
parent.onTouchDown=function(x,y,cx,cy,id){global.contacts.add("down:"+id);};
parent.onTouchUp=function(x,y,cx,cy,id){global.contacts.add("up:"+id);};
parent.onMouseUp=function(){
 global.contacts.add("release");
 Debug.message("popup-contact:"+global.contacts.join("|"));
};
parent.onClick=function(){global.gameClicks++;};
var chapterList=new MenuItem(parent,"Chapter list"),routes=new MenuItem(parent,"Routes"),
 harbor=new MenuItem(parent,"East harbor"),locked=new MenuItem(parent,"Locked route");
tools.add(chapterList);chapterList.add(routes);routes.add(locked);routes.add(harbor);
locked.enabled=false;
locked.onClick=function(){throw new Exception("locked route selected");};
harbor.onClick=function(){
 global.selectedCount++;
 ["harbor"].save("savedata/itinerary.txt","utf-8");
 global.mark("harbor:"+global.result+":"+global.secondResult);
};
`

const animatedChapters = String.raw`
var chapters=new MenuItem(parent,"Choose chapter"),pier=new MenuItem(parent,"East pier");
clock.enabled=false;
parent.menu.add(chapters);tools.add(pier);tools.visible=false;more.visible=false;
chapters.onClick=function(){
 global.result=global.tools.popup(tpmHorNegAnimation|tpmVerPosAnimation,20,20);
 global.mark("route-return:"+global.result);
 global.secondResult=global.more.popup(tpmReturnCmd|tpmNoAnimation|tpmHorPosAnimation,30,30);
 global.mark("command:"+int(global.secondResult>0));
};
pier.onClick=function(){
 global.selectedCount++;
 ["pier"].save("savedata/route.txt","utf-8");
 global.mark("pier:"+global.result+":"+global.secondResult);
};
`

async function launch(page: Page, backend: string, binary: boolean, flow = 'select', flags = 0) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`/?backend=${backend}`)
  test.skip(
    backend === 'jspi' && !(await page.evaluate(() => 'Suspending' in WebAssembly)),
    'JSPI unavailable',
  )
  await page.locator('#files').setInputFiles([
    {
      name: 'startup.tjs',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        binary
          ? 'Scripts.compileStorage("popup-proof.tjs","savedata/popup-proof.cjs",false,true,false);Scripts.execStorage("savedata/popup-proof.cjs");'
          : 'Scripts.execStorage("popup-proof.tjs");',
      ),
    },
    {
      name: 'popup-proof.tjs',
      mimeType: 'text/plain',
      buffer: Buffer.from(source + `\nflow="${flow}";firstFlags=${flags};` +
        (flow === 'hidden' ? menuReceiverSource + hiddenMenu : flow === 'drag' ? chapterDrag :
          flow === 'motion' ? animatedChapters : '')),
    },
  ])
  try {
    await expect(page.getByText('popup-proof:ready', { exact: true })).toBeVisible()
    await expect(page.locator('#evaluate')).toBeEnabled()
  } catch (error) {
    // Startup can fail before a popup exists. Keep the first worker error
    // separate from any subsequent teardown messages in the trace.
    try {
      const state = await page.evaluate(() => ({
        status: document.querySelector('#status')?.textContent,
        runtime: document.querySelector('#runtime-info')?.textContent,
        log: document.querySelector('#logs')?.textContent?.slice(-16384),
      }))
      await test.info().attach('popup-startup', { contentType: 'application/json',
        body: JSON.stringify({ backend, binary, flow, flags, errors, ...state }) })
    } catch { /* A closed page must not mask the launch failure. */ }
    throw error
  }
  const parent = page.locator('.game-window[aria-label="Popup parent"]'),
    child = page.locator('.game-window[aria-label="Popup child"]'),
    popup = page.locator('.game-menu-popup')
  await expect(parent).toBeVisible()
  await expect(child).toBeHidden()
  return {
    parent,
    child,
    popup,
    async open() {
      await expect(parent.locator('canvas[data-window-id]')).toHaveJSProperty('width', 180)
      await expect(parent.locator('canvas[data-window-id]')).toHaveJSProperty('height', 100)
      await parent.locator('canvas[data-window-id]').click({ position: { x: 90, y: 50 } })
      await expect(page.getByText('popup-proof:before', { exact: true })).toBeVisible()
      await expect(page.getByText('popup-proof:timer:-1', { exact: true })).toBeVisible()
    },
    async stop() {
      // The app's stop command must also work while the game owns a popup.
      await page.locator('#stop').dispatchEvent('click')
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(page.locator('.game-window[data-window-id]')).toHaveCount(0)
      await expect(page.locator('.game-menu-overlay')).toHaveCount(0)
      await expect(page.locator('.game-text-input')).toHaveCount(0)
      await expect(page.locator('#logs')).not.toContainText('Worker did not stop in time')
      await expect(page.locator('#logs')).not.toContainText('RPC client has been disposed')
      expect(errors).toEqual([])
    },
  }
}

test.describe('touch chapter menus', () => {
  test.use({ hasTouch: true })
  for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
    test(`${backend}/${binary ? 'bytecode' : 'source'}: select a nested chapter by touch and save one route`, async ({
      page, browserName,
    }, info) => {
      test.setTimeout(60000)
      const game = await launch(page, backend, binary, 'drag')
      const canvas = game.parent.locator('canvas[data-window-id]')
      // Chromium can hold the trusted contact through onMouseDown. On
      // other engines use separate native taps to exercise the same route.
      const driver = browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined
      let held = false
      const select = async (row: Locator) => {
        await expect(row).toBeVisible()
        if (!driver) { await row.tap(); return }
        const box = (await row.boundingBox())!
        await driver.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [
          { x: box.x + box.width / 2, y: box.y + box.height / 2 },
        ] })
        await expect(row).toHaveAttribute('data-drag-target', '')
      }
      try {
        await expect(canvas).toHaveJSProperty('width', 180)
        await canvas.scrollIntoViewIfNeeded()
        const box = (await canvas.boundingBox())!, start = { x: box.x + box.width / 8, y: box.y + box.height * .8 }
        if (driver) {
          await driver.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
          held = true
        } else await page.touchscreen.tap(start.x, start.y)
        await expect(game.popup).toHaveAttribute('aria-label', 'First popup')
        await expect(page.getByText('popup-proof:timer:-1', { exact: true })).toBeVisible()
        await expect(game.popup.locator('[data-drag-target]')).toHaveCount(0)
        for (const title of ['Chapter list', 'Routes'])
          await select(game.popup.locator('summary', { hasText: title }))
        await expect(game.popup.getByRole('button', { name: 'Locked route' })).toBeDisabled()
        await select(game.popup.getByRole('button', { name: 'East harbor' }))
        if (driver) {
          await expect(page.getByText(/^popup-proof:return:/)).toHaveCount(0)
          await driver.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
          held = false
        }
        await expect(game.popup).toHaveAttribute('aria-label', 'Second popup')
        await expect(page.getByText('popup-proof:harbor:1:-1', { exact: true })).toBeVisible()
        await game.popup.getByRole('button', { name: 'Select second' }).tap()
        await expect(game.popup).toHaveCount(0)
        await expect(page.getByText('popup-proof:second-return:1:1', { exact: true })).toBeVisible()
        await expect(page.getByText(/^popup-contact:down:(\d+)\|up:\1\|release$/)).toBeVisible()
        await evaluate(page, '[trace.join("|"),selectedCount,contacts.count,int(System.getKeyState(VK_LBUTTON)),[].load("savedata/itinerary.txt","utf-8")[0]].join(":")',
          'ready|before|timer:-1|return:1|harbor:1:-1|second-return:1:1:1:3:0:harbor')
        if (driver) await evaluate(page, 'gameClicks', '0')
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally {
        if (held) await driver!.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
        await driver?.detach()
        await info.attach('chapter-touch', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
        await game.stop()
      }
    })
})

for (const backend of ['asyncify', 'jspi']) {
  for (const binary of [false, true]) {
    test(`${backend}/${binary ? 'bytecode' : 'source'}: choose a chapter by keyboard during popup animation and save before the next command`, async ({ page }, info) => {
      test.setTimeout(60000)
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      // Keep the actual Web Animation pending until real keyboard input.
      // A second animation on the no-animation popup would also be held.
      await page.addInitScript(() => {
        Element.prototype.animate = new Proxy(Element.prototype.animate, {
          apply(target, receiver: Element, args) {
            const effect = Reflect.apply(target, receiver, args) as Animation
            if (receiver.classList.contains('game-menu-popup')) {
              effect.pause()
              effect.currentTime = Number(effect.effect!.getTiming().duration) / 2
            }
            return effect
          },
        })
      })
      const game = await launch(page, backend, binary, 'motion')
      try {
        await game.parent.getByRole('button', { name: 'Choose chapter', exact: true }).click()
        await expect(game.popup).toHaveAttribute('aria-label', 'First popup')
        const animations = () => game.popup.evaluate(panel => panel.getAnimations().map(item => item.playState))
        await expect.poll(animations).toEqual(['paused'])
        await page.keyboard.press('ArrowDown')
        await expect(game.popup.getByRole('button', { name: 'East pier' })).toBeFocused()
        expect(await animations()).toEqual([])
        await page.keyboard.press('Enter')
        await expect(game.popup).toHaveAttribute('aria-label', 'Second popup')
        await expect(page.getByText('popup-proof:pier:1:-1', { exact: true })).toBeVisible()
        expect(await animations()).toEqual([])
        await game.popup.getByRole('button', { name: 'Select second' }).click()
        await expect(page.getByText('popup-proof:command:1', { exact: true })).toBeVisible()
        await evaluate(page, '[trace.join("|"),selectedCount,[].load("savedata/route.txt","utf-8")[0]].join(":")',
          'ready|route-return:1|pier:1:-1|command:1:1:pier')
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally {
        await info.attach('chapter-motion', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
        await game.stop()
      }
    })

    test(`${backend}/${binary ? 'bytecode' : 'source'}: hold the game button through two chapter menus, then save the chosen route once`, async ({ page }, info) => {
      test.setTimeout(60000)
      const game = await launch(page, backend, binary, 'drag')
      const canvas = game.parent.locator('canvas[data-window-id]')
      let held = false
      try {
        await canvas.scrollIntoViewIfNeeded()
        const box = await canvas.boundingBox()
        await page.mouse.move(box!.x + box!.width * 0.8, box!.y + box!.height * 0.8)
        await page.mouse.down(); held = true
        await expect(game.popup).toHaveAttribute('aria-label', 'First popup')
        await expect(page.getByText('popup-proof:timer:-1', { exact: true })).toBeVisible()
        for (const title of ['Chapter list', 'Routes']) {
          const heading = game.popup.locator('summary', { hasText: title })
          await expect(heading).toBeVisible()
          const bounds = await heading.boundingBox()
          await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2)
          await expect(heading).toHaveAttribute('data-drag-target', '')
        }
        await expect(game.popup.getByRole('button', { name: 'Locked route' })).toBeDisabled()
        const harbor = game.popup.getByRole('button', { name: 'East harbor' })
        await expect(harbor).toBeVisible()
        const bounds = await harbor.boundingBox()
        await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2)
        await expect(harbor).toHaveAttribute('data-drag-target', '')
        await expect(page.getByText(/^popup-proof:return:/)).toHaveCount(0)
        await page.mouse.up(); held = false
        await expect(game.popup).toHaveAttribute('aria-label', 'Second popup')
        await expect(page.getByText('popup-proof:harbor:1:-1', { exact: true })).toBeVisible()
        await game.popup.getByRole('button', { name: 'Select second' }).click()
        await expect(game.popup).toHaveCount(0)
        await expect(page.getByText('popup-proof:second-return:1:1', { exact: true })).toBeVisible()
        await evaluate(page, '[trace.join("|"),selectedCount,int(System.getKeyState(VK_LBUTTON)),[].load("savedata/itinerary.txt","utf-8")[0]].join(":")',
          'ready|before|timer:-1|return:1|harbor:1:-1|second-return:1:1:1:0:harbor')
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally {
        if (held) await page.mouse.up()
        await info.attach('chapter-drag', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
        await game.stop()
      }
    })

    test(`${backend}/${binary ? 'bytecode' : 'source'}: shortcuts and pointer commands work in explicit popups with a hidden menu bar`, async ({ page }) => {
      const game = await launch(page, backend, binary, 'hidden')
      try {
        await expect(page.locator('#game-menus')).toBeHidden()
        await game.open()
        await expect(game.popup).toHaveAttribute('aria-label', 'First popup')
        await expect(game.popup.getByRole('button', { name: /Select first/ })).toBeFocused()
        await page.keyboard.press('Shift+F7')
        await expect(game.popup).toHaveAttribute('aria-label', 'Bookmark bar')
        await expect(page.getByText('popup-proof:click:1:-1', { exact: true })).toBeVisible()
        await expect(game.popup.getByRole('button')).toHaveCount(1)
        await game.popup.getByRole('button', { name: 'Extra bookmark' }).click()
        await expect(page.getByText('popup-proof:bar-command:1', { exact: true })).toBeVisible()
        await expect(game.popup).toHaveCount(0)
        await expect(page.locator('#game-menus')).toBeHidden()
        await evaluate(page, 'trace.join("|")', 'ready|before|timer:-1|return:1|click:1:-1|bar-command:1')
        await evaluate(page, '[int(parent.menu.visible),int(tools.visible),selectedCount].join(",")', '0,0,1')
        for (const row of menuReceiverCases)
          if (['menu-window-classes', 'menu-shared-bar', 'menu-ownerless'].includes(row.id))
            await evaluate(page, row.expression, row.expected)
      } finally { await game.stop() }
    })

    test(`${backend}/${binary ? 'bytecode' : 'source'}: popup pumps Timer and dispatches its selection after return inside the next popup`, async ({
      page,
    }) => {
      const game = await launch(page, backend, binary)
      try {
        await game.open()
        await expect(page.getByText('popup-order:1|0|1', { exact: true })).toBeVisible()
        await expect(game.popup).toHaveAttribute('aria-label', 'First popup')
        await expect(page.getByText(/^popup-proof:return:/)).toHaveCount(0)
        const first = game.popup.getByRole('button', { name: 'Select first', exact: true })
        await first.click({ button: 'right' })
        await expect(game.popup).toHaveAttribute('aria-label', 'First popup')
        await first.click()
        await expect(page.getByText('popup-proof:return:1', { exact: true })).toBeVisible()
        await expect(game.popup).toHaveAttribute('aria-label', 'Second popup')
        // This is a callback in the busy VM; console evaluate would queue
        // behind the suspended original input and cannot prove this boundary.
        await expect(page.getByText('popup-proof:click:1:-1', { exact: true })).toBeVisible()
        await game.popup.getByRole('button', { name: 'Select second', exact: true }).click({ button: 'right' })
        await expect(game.popup).toHaveCount(0)
        await expect(page.getByText('popup-proof:second-return:1:1', { exact: true })).toBeVisible()
        await evaluate(
          page,
          'trace.join("|")+":"+selectedCount+":"+timerCount',
          'ready|before|timer:-1|return:1|click:1:-1|second-return:1:1:1:1',
        )
      } finally {
        await game.stop()
      }
    })

    test(`${backend}/${binary ? 'bytecode' : 'source'}: a Timer opens a Window above its popup without unwinding the child`, async ({
      page,
    }) => {
      const game = await launch(page, backend, binary, 'window')
      try {
        await game.open()
        await expect(game.child).toBeVisible()
        await expect(game.parent).toHaveAttribute('data-blocked', 'true')
        await expect(game.popup).toHaveCount(0)
        await expect(page.getByText(/^popup-proof:return:/)).toHaveCount(0)
        await game.child.locator('canvas[data-window-id]').focus()
        await page.keyboard.press('a')
        await expect(page.getByText('popup-proof:child-key:-1', { exact: true })).toBeVisible()
        await game.child.getByRole('button', { name: '关闭游戏窗口', exact: true }).click()
        await expect(game.child).toBeHidden()
        await expect(game.parent).toHaveAttribute('data-blocked', 'false')
        await expect(page.getByText('popup-proof:return:0', { exact: true })).toBeVisible()
        await evaluate(
          page,
          'trace.join("|")+":"+selectedCount',
          'ready|before|timer:-1|child-before|child-key:-1|child-close|child-return:-1|return:0:0',
        )
      } finally {
        await game.stop()
      }
    })
  }
  test(`${backend}: holding the game's right button can open a popup and choose on drag-release`, async ({ page }) => {
    const game = await launch(page, backend, false, 'select', 2), canvas = game.parent.locator('canvas[data-window-id]')
    let held = false
    try {
      await canvas.scrollIntoViewIfNeeded()
      const box = await canvas.boundingBox()
      await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
      await page.mouse.down({ button: 'right' }); held = true
      const row = game.popup.getByRole('button', { name: 'Select first', exact: true })
      await expect(row).toBeVisible()
      await expect(page.getByText('popup-proof:timer:-1', { exact: true })).toBeVisible()
      const item = await row.boundingBox()
      await page.mouse.move(item!.x + item!.width / 2, item!.y + item!.height / 2, { steps: 3 })
      await page.mouse.up({ button: 'right' }); held = false
      await expect(page.getByText('popup-proof:click:1:-1', { exact: true })).toHaveCount(1)
      await expect(game.popup).toHaveAttribute('aria-label', 'Second popup')
      await page.keyboard.press('Escape'); await expect(game.popup).toHaveCount(0)
      await evaluate(page, 'selectedCount+":"+int(System.getKeyState(VK_RBUTTON))', '1:0')
    } finally {
      if (held) await page.mouse.up({ button: 'right' })
      await game.stop()
    }
  })

  test(`${backend}: NoNotify keyboard selection follows the original post-return command notification`, async ({
    page,
  }) => {
    const game = await launch(page, backend, false, 'select', 0x80)
    try {
      await game.open()
      await expect(game.popup).toHaveAttribute('aria-label', 'First popup')
      const selected = game.popup.getByRole('button', { name: 'Select first', exact: true })
      await selected.focus()
      await expect(selected).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page.getByText('popup-proof:return:1', { exact: true })).toBeVisible()
      await expect(game.popup).toHaveAttribute('aria-label', 'Second popup')
      await expect(page.getByText('popup-proof:click:1:-1', { exact: true })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(game.popup).toHaveCount(0)
      await expect(page.getByText('popup-proof:second-return:0:1', { exact: true })).toBeVisible()
      await evaluate(
        page,
        'trace.join("|")+":"+selectedCount',
        'ready|before|timer:-1|return:1|click:1:-1|second-return:0:1:1',
      )
    } finally {
      await game.stop()
    }
  })

  test(`${backend}: Stop releases a popup entered by a suspended input callback`, async ({
    page,
  }) => {
    const game = await launch(page, backend, false)
    await game.open()
    await expect(game.popup).toHaveAttribute('aria-label', 'First popup')
    await expect(page.getByText(/^popup-proof:return:/)).toHaveCount(0)
    await game.stop()
  })
}
