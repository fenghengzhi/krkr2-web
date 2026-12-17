import assert from 'node:assert/strict'
import test from 'node:test'
import { headless } from '../helpers/headless.ts'
import { mouseClickOriginExpected, mouseDoubleOriginExpected, mouseNativeDoubleOriginExpected,
  mouseAdjacentDoubleOriginExpected, mouseClickOriginSource } from '../helpers/mouse-click-origin.ts'
import type { InputPacket } from '../../src/engine/ports/input.ts'
import { captureChoices, captureChoiceEvents, captureChoiceGame } from '../helpers/mouse-choice-capture.ts'

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: closing a story panel during Click preserves its button's matching MouseUp until explicit release`, async () => {
    const { session } = await headless({ 'choice.tjs': captureChoiceGame, 'startup.tjs': binary
      ? 'Scripts.compileStorage("choice.tjs","savedata/choice.cjs",false,true,false);Scripts.execStorage("savedata/choice.cjs");'
      : 'Scripts.execStorage("choice.tjs");' })
    try {
      await session.start()
      const windowId = Number(await session.evaluate('choiceWindow.__windowId'))
      for (const [index, choice] of captureChoices.entries()) {
        const point = { x: choice.x, y: 136 }
        await session.input({ type: 'move', windowId, ...point, button: 0, clicks: 0, shift: 0 })
        await session.input({ type: 'down', windowId, ...point, button: 0, clicks: 0, shift: 8 })
        await session.input({ type: 'up', windowId, ...point, button: 0, clicks: 1, shift: 0, clickPaintBoxPoint: point })
        assert.equal(await session.evaluate('choiceLog.join(",")'), captureChoiceEvents(choice).join(','))
        assert.equal(await session.evaluate('choiceReceipts'), String(index + 1))
        assert.equal(await session.evaluate(`choiceRoot.getLayerAt(${point.x},136)===null`),
          choice.choice === 'disable' ? '1' : '0')
      }
      assert.equal(await session.evaluate('choiceRoot.getLayerAt(160,136,false,true).name'), 'disable')
      assert.equal(await session.evaluate('choiceRoot.getLayerAt(56,136).name'), 'story')
    } finally {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    }
  })

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: a native Click retains down coordinates while release and physical cursor keep their current point`, async () => {
    const f = await headless({ 'choice.tjs': mouseClickOriginSource,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("choice.tjs","savedata/choice.cjs",false,true,false);Scripts.execStorage("savedata/choice.cjs");'
        : 'Scripts.execStorage("choice.tjs");' }), failures: unknown[] = []
    try {
      await f.session.start()
      const windowId = Number(await f.session.evaluate('clickWindow.__windowId'))
      for (const [index, downX, upX, selected] of [[0, 40, 240, 'left'], [1, 240, 40, 'right']] as const) {
        await f.session.input({ type: 'down', windowId, x: downX, y: 30, button: 0, clicks: 0, shift: 8 })
        await f.session.input({ type: 'move', windowId, x: upX, y: 90, button: 0, clicks: 0, shift: 8 })
        await f.session.input({ type: 'up', windowId, x: upX, y: 90, button: 0, clicks: 1, shift: 0,
          clickPaintBoxPoint: { x: downX, y: 30 } })
        assert.equal(await f.session.evaluate('clickTrace.join("|")'), mouseClickOriginExpected[index])
        assert.equal(await f.session.evaluate('clickChoice'), selected)
        assert.equal(await f.session.evaluate('clickRoot.cursorX+","+clickRoot.cursorY'), `${upX},90`)
        await f.session.input({ type: 'down', windowId, x: downX, y: 30, button: 0, clicks: 0, shift: 8 })
        await f.session.input({ type: 'move', windowId, x: upX, y: 90, button: 0, clicks: 0, shift: 8 })
        await f.session.input({ type: 'up', windowId, x: upX, y: 90, button: 0, clicks: 2, shift: 0,
          clickPaintBoxPoint: { x: downX, y: 30 } })
        assert.equal(await f.session.evaluate('clickTrace.join("|")'), mouseDoubleOriginExpected[index])
        assert.equal(await f.session.evaluate('clickChoice'), selected)
        assert.equal(await f.session.evaluate('clickRoot.cursorX+","+clickRoot.cursorY'), `${upX},90`)
      }
      // The browser's second admitted press delivers the stock DoubleClick
      // before MouseDown, at the first point. It is already observable while
      // held; the ordinary release cannot trigger it a second time.
      for (const delta of [0, 1]) for (const [index, downX, upX, selected] of
        [[0, 40, 240, 'left'], [1, 240, 40, 'right']] as const) {
        await f.session.input({ type: 'down', windowId, x: downX, y: 30, button: 0, clicks: 0, shift: 8 })
        await f.session.input({ type: 'up', windowId, x: downX, y: 30, button: 0, clicks: 1, shift: 0,
          clickPaintBoxPoint: { x: downX, y: 30 } })
        await f.session.input({ type: 'down', windowId, x: downX + delta, y: 30 + delta,
          button: 0, clicks: 2, shift: 72, clickPaintBoxPoint: { x: downX, y: 30 } })
        const expected = (delta ? mouseAdjacentDoubleOriginExpected : mouseNativeDoubleOriginExpected)[index]
        assert.equal(await f.session.evaluate('clickTrace.join("|")'), expected.split('|').slice(0, 4).join('|'))
        assert.equal(await f.session.evaluate('clickChoice'), selected)
        assert.equal(await f.session.evaluate('clickDownShift+","+clickLayerDownShift'), '72,72')
        await f.session.input({ type: 'move', windowId, x: upX, y: 90, button: 0, clicks: 0, shift: 8 })
        await f.session.input({ type: 'up', windowId, x: upX, y: 90, button: 0, clicks: 0, shift: 0 })
        assert.equal(await f.session.evaluate('clickTrace.join("|")'), expected)
        assert.equal(await f.session.evaluate('clickRoot.cursorX+","+clickRoot.cursorY'), `${upX},90`)
      }
      // A non-focusable topmost tool Window is still visible for DoubleClick,
      // then receives the independent PopupHide before the second MouseDown.
      await f.session.evaluate('(function(){global.clickPopup=new Window();global.clickPopup.focusable=false;' +
        'global.clickPopup.stayOnTop=true;global.clickPopup.visible=true;' +
        'global.clickPopup.onPopupHide=function(){global.clickRecord("popup-hide",0,0);global.clickPopup.visible=false;};return 0;})()')
      await f.session.input({ type: 'down', windowId, x: 41, y: 31, button: 0, clicks: 2, shift: 72,
        clickPaintBoxPoint: { x: 40, y: 30 } })
      assert.equal(await f.session.evaluate('clickTrace.join("|")'),
        'window-double:40,30|left-double:40,30|popup-hide:0,0|window-down:41,31|left-down:41,31')
      assert.equal(await f.session.evaluate('int(clickPopup.visible)'), '0')
      await f.session.input({ type: 'up', windowId, x: 240, y: 90, button: 0, clicks: 0, shift: 0 })
      assert.equal(await f.session.evaluate('clickTrace.join("|")'),
        'window-double:40,30|left-double:40,30|popup-hide:0,0|window-down:41,31|left-down:41,31|window-up:240,90|left-up:240,90')
      // Admission owns the nested coordinates, even while disabled delivery
      // leaves the external caller free to reuse its packet object.
      await f.session.evaluate('System.eventDisabled=true')
      const down = f.session.acceptInput({ type: 'down', windowId, x: 40, y: 30, button: 0, clicks: 0, shift: 8 }),
        point = { x: 40, y: 30 }, up = f.session.acceptInput({ type: 'up', windowId, x: 240, y: 90,
          button: 0, clicks: 1, shift: 0, clickPaintBoxPoint: point }),
        deliveries = Promise.all([down.completion, up.completion])
      void deliveries.catch(() => {})
      point.x = 240; point.y = 90
      await f.session.evaluate('System.eventDisabled=false')
      await deliveries
      assert.equal(await f.session.evaluate('clickTrace.join("|")'), mouseClickOriginExpected[0])
      await f.session.evaluate('System.eventDisabled=true')
      const doublePoint = { x: 40, y: 30 }, secondDown = f.session.acceptInput({ type: 'down', windowId,
        x: 41, y: 31, button: 0, clicks: 2, shift: 72, clickPaintBoxPoint: doublePoint }),
        release = f.session.acceptInput({ type: 'up', windowId, x: 240, y: 90, button: 0, clicks: 0, shift: 0 }),
        doubleDeliveries = Promise.all([secondDown.completion, release.completion])
      void doubleDeliveries.catch(() => {})
      doublePoint.x = 240; doublePoint.y = 90
      await f.session.evaluate('System.eventDisabled=false')
      await doubleDeliveries
      assert.equal(await f.session.evaluate('clickTrace.join("|")'), mouseAdjacentDoubleOriginExpected[0])
      const before = await f.session.evaluate('clickTrace.join("|")')
      for (const invalid of [NaN, Infinity, .5, -2147483649, 2147483648])
        assert.throws(() => f.session.acceptInput({ type: 'up', windowId, x: 0, y: 0, button: 0,
          shift: 0, clicks: 1, clickPaintBoxPoint: { x: invalid, y: 0 } }), /Invalid PaintBox click coordinates/)
      for (const packet of [
        { type: 'down', clicks: 1 }, { type: 'up', clicks: 3 }, { type: 'down', clicks: 2, button: 1 },
      ]) assert.throws(() => f.session.acceptInput({ windowId, x: 0, y: 0, button: 0, ...packet,
        shift: 0, clickPaintBoxPoint: { x: 0, y: 0 } } as InputPacket), /Invalid PaintBox click coordinates/)
      assert.equal(await f.session.evaluate('clickTrace.join("|")'), before)
      // Existing embedders without the optional Form snapshot keep their
      // already-normalized Click coordinates and existing packet shape.
      await f.session.input({ type: 'down', windowId, x: 40, y: 30, button: 0, clicks: 0, shift: 8 })
      await f.session.input({ type: 'up', windowId, x: 80, y: 90, button: 0, clicks: 1, shift: 0 })
      assert.equal(await f.session.evaluate('clickTrace.join("|")'),
        'window-down:40,30|left-down:40,30|window-click:80,90|left-click:80,90|window-up:80,90|left-up:80,90')
      await f.session.input({ type: 'down', windowId, x: 240, y: 30, button: 0, clicks: 0, shift: 8 })
      await f.session.input({ type: 'up', windowId, x: 40, y: 90, button: 0, clicks: 2, shift: 0 })
      assert.equal(await f.session.evaluate('clickTrace.join("|")'),
        'window-down:240,30|right-down:80,30|window-double:40,90|left-double:40,90|window-up:40,90|right-up:-120,90')
      await f.session.input({ type: 'click', windowId, x: 40, y: 30, button: 0, clicks: 2, shift: 0 })
      assert.equal(await f.session.evaluate('clickTrace.join("|")'), 'window-double:40,30|left-double:40,30')
    } catch (error) { failures.push(error) }
    try {
      await f.session.stop()
      assert(Object.values(f.session.inspectOwnership()).every((value) => value === 0))
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Click origin or cleanup failed', { cause: failures[0] })
  })
