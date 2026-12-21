import nodeTest from 'node:test'
import assert from 'node:assert/strict'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { WatchClock } from '../helpers/watch-clock.ts'
import { stationaryEvents, stationarySource } from '../helpers/stationary-pointer.ts'
import type { InputView } from '../../src/engine/ports/input.ts'

const test = (name: string, run: () => Promise<void>) => nodeTest(name, { timeout: 60000 }, run)
const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown mouse runtime')
const createRuntime = await loadHeadlessRuntime(variant)
const scene = String.raw`
System.exitOnWindowClose=false;
var trace=[],caught=[];
System.exceptionHandler=function(error){caught.add(error.message);return true;};
var win=new Window();win.setInnerSize(200,100);win.visible=true;
var root=new Layer(win,null);root.setSize(200,100);root.fillRect(0,0,200,100,0xff101010);
root.cursor=crArrow;root.hint="root";
class Control extends Layer {
  function Control(name,x){super.Layer(global.win,global.root);this.name=name;setPos(x,0);setSize(40,40);fillRect(0,0,40,40,0xffffffff);visible=true;}
  function onHitTest(x,y,hit){trace.add(name+":hit:"+x+","+y);}
  function onMouseEnter(){trace.add(name+":enter");}
  function onMouseLeave(){trace.add(name+":leave");}
  function onMouseMove(x,y,shift){trace.add(name+":move:"+x+","+y+":"+shift);}
  function onMouseDown(x,y,button,shift){trace.add(name+":down:"+x+","+y+":"+shift);}
  function onMouseUp(x,y,button,shift){trace.add(name+":up:"+x+","+y+":"+shift);}
}
var a=new Control("a",0),b=new Control("b",100);
a.cursor=crCross;a.hint="A";b.cursor=crIBeam;b.hint="B";
win.onMouseMove=function(x,y,shift){trace.add("window:move:"+x+","+y+":"+shift);};
win.onMouseDown=function(x,y,button,shift){trace.add("window:down:"+x+","+y+":"+shift);};
win.onMouseUp=function(x,y,button,shift){trace.add("window:up:"+x+","+y+":"+shift);};
win.onMouseEnter=function(){trace.add("window:enter");};
win.onMouseLeave=function(){trace.add("window:leave");};
function reset(){trace.clear();}
function events(){return trace.join("|");}
function errors(){return caught.join("|");}
`

async function fixture(binary: boolean, body = '') {
  const clock = new WatchClock()
  const f = await headless({ 'startup.tjs': '', 'mouse-order.tjs': scene + body },
    { now: clock.now, schedule: clock.schedule, createRuntime })
  try {
    await f.session.start()
    if (binary) {
      await f.session.evaluate('Scripts.compileStorage("mouse-order.tjs","savedata/mouse-order.cjs",false,true,false)')
      await f.session.evaluate('Scripts.execStorage("savedata/mouse-order.cjs")')
    } else await f.session.evaluate('Scripts.execStorage("mouse-order.tjs")')
    const windowId = Number(await f.session.evaluate('win.__windowId'))
    await f.session.idle()
    await f.session.evaluate('reset()')
    return {
      ...f, windowId, clock,
      async beat(time: number) {
        clock.at(time)
        await f.session.idle()
      },
      run: (name: string) => f.session.evaluate(`${name}()`),
      async mouse(type: 'move' | 'down' | 'up', x: number, y: number, shift = type === 'down' ? 8 : 0) {
        await f.session.input({ type, x, y, shift, windowId, button: 0, clicks: 0 })
        await f.session.idle()
      },
      async trace(includeHits = false) {
        const result = (await f.session.evaluate('events()')).split('|').filter(Boolean)
        return includeHits ? result : result.filter((value) => !value.includes(':hit:'))
      },
      view(): Pick<InputView, 'cursor' | 'hint'> {
        for (let i = f.events.length - 1; i >= 0; i--) {
          const event = f.events[i]!
          if (event.type === 'window-input' && event.windowId === windowId)
            return { cursor: event.input.cursor, hint: event.input.hint }
        }
        throw new Error('Missing mouse Window input view')
      },
      async stop() {
        await f.session.stop()
        assert.equal(clock.tasks.size, 0)
        assert.equal(f.session.snapshot().handles, 0)
        assert.equal(f.session.snapshot().bitmapBytes, 0)
        assert(Object.values(f.session.inspectOwnership()).every((value) => value === 0))
      },
    }
  } catch (error) {
    try { await f.session.stop() }
    catch (cleanup) { throw new AggregateError([error, cleanup], 'Mouse fixture startup and cleanup failed') }
    throw error
  }
}

for (const binary of [false, true]) {
  const mode = binary ? 'bytecode' : 'source'

  test(`${mode}: the original two-choice project switches by layout and then by script while the pointer stays still`, async () => {
    const clock = new WatchClock()
    const { session } = await headless({
      'stationary.tjs': stationarySource,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("stationary.tjs","savedata/parked.cjs",false,true,false);Scripts.execStorage("savedata/parked.cjs");'
        : 'Scripts.execStorage("stationary.tjs");',
    }, { now: clock.now, schedule: clock.schedule, createRuntime })
    try {
      await session.start()
      const windowId = Number(await session.evaluate('parkedWindow.__windowId'))
      await session.input({ type: 'move', windowId, x: 40, y: 30, shift: 0, button: 0, clicks: 0 })
      assert.equal(await session.evaluate('parkedCurrent+"|"+int(parkedApproach)'), 'base|1')
      const check = async (count: number) => {
        assert.equal(await session.evaluate('parkedRows.join("|")'), stationaryEvents.slice(0, count).join('|'))
      }
      await session.evaluate('parkedCover()')
      await check(2)
      clock.at(1050)
      await session.idle()
      await check(4)
      assert.equal(await session.evaluate('parkedCurrent'), 'card')
      await session.evaluate('parkedUncover()')
      await check(6)
      clock.at(2100)
      await session.idle()
      await check(8)
      assert.equal(await session.evaluate('parkedCurrent'), 'base')
      assert.equal(await session.evaluate('parkedTicks.join(",")'), '0,0,1050,1050,1050,1050,2100,2100')
    } finally {
      await session.stop()
      assert.equal(clock.tasks.size, 0)
      assert.equal(session.snapshot().handles, 0)
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    }
  })

  test(`${mode}: a stationary mouse sees the completed menu on the next slow Window beat`, async () => {
    const f = await fixture(binary, String.raw`
function layout(){
 a.top=40;a.left=100;b.left=0;b.top=1;b.top=0;
 b.width=32;b.height=30;b.imageWidth=48;b.imageHeight=48;b.imageLeft=-1;b.imageTop=-2;
 b.opacity=200;b.cached=true;b.callOnPaint=false;b.focusable=true;
 win.setZoom(2,1);
 return events();
}
`)
    try {
      await f.mouse('move', 15, 5, 2)
      await f.run('reset')
      assert.equal(await f.run('layout'), '')
      // A physical observation is newer, but was never a delivered movement.
      f.session.pointerState(150, 60, f.windowId, 1)
      await f.beat(1000)
      assert.deepEqual(await f.trace(true), [])
      assert.deepEqual(f.view(), { cursor: -3, hint: 'A' })
      await f.beat(1050)
      assert.deepEqual(await f.trace(true), [
        'b:hit:15,5', 'a:leave', 'b:hit:15,5', 'b:enter', 'b:hit:15,5',
      ])
      assert.deepEqual(f.view(), { cursor: -4, hint: 'B' })
      await f.run('reset')
      await f.beat(2050)
      assert.deepEqual(await f.trace(true), [])
      // Multiple due beats cannot stack callbacks while the VM is busy.
      f.clock.at(2100)
      f.clock.at(3150)
      await f.session.idle()
      assert.deepEqual(await f.trace(true), ['b:hit:15,5'])
      await f.run('reset')
      await f.mouse('move', 15, 5)
      assert.deepEqual(await f.trace(), ['window:move:15,5:0', 'b:move:7,2:0'])
    } finally { await f.stop() }
  })

  test(`${mode}: hover follows a scripted hit decision without a new move or a geometry edit`, async () => {
    const f = await fixture(binary, String.raw`
b.left=0;
var pass=false;
b.onHitTest=function(x,y,hit){
 trace.add("b:test");(global.Layer.onHitTest incontextof this)(x,y,!global.pass);
};
function toggle(){pass=!pass;}
function hold(){System.eventDisabled=true;}
function resumeEvents(){System.eventDisabled=false;}
`)
    try {
      await f.mouse('move', 8, 5)
      await f.run('reset')
      await f.run('toggle')
      await f.run('hold')
      await f.beat(1050)
      await f.run('resumeEvents')
      assert.deepEqual(await f.trace(true), [])
      await f.beat(2100)
      assert.deepEqual(await f.trace(true), [
        'b:test', 'a:hit:8,5', 'b:leave', 'b:test', 'a:hit:8,5', 'a:enter', 'b:test', 'a:hit:8,5',
      ])
      await f.run('reset')
      await f.run('toggle')
      await f.beat(3150)
      assert.deepEqual(await f.trace(true), ['b:test', 'a:leave', 'b:test', 'b:enter', 'b:test'])
    } finally { await f.stop() }
  })

  test(`${mode}: a capture controls the slow check until release and the check never calls Window.onMouseMove`, async () => {
    const f = await fixture(binary, 'function release(){b.releaseCapture();}')
    try {
      await f.mouse('move', 6, 7)
      await f.mouse('down', 105, 5)
      await f.run('reset')
      await f.beat(1050)
      assert.deepEqual(await f.trace(true), ['a:leave', 'b:enter'])
      await f.run('release')
      await f.run('reset')
      await f.beat(2100)
      assert.deepEqual(await f.trace(true), [
        'a:hit:6,7', 'b:leave', 'a:hit:6,7', 'a:enter', 'a:hit:6,7',
      ])
    } finally { await f.stop() }
  })

  test(`${mode}: keyboard deactivation drops capture but keeps the last Layer position for a stationary menu`, async () => {
    const f = await fixture(binary, String.raw`
win.onDeactivate=function(){global.trace.add("inactive");};
function swap(){a.left=100;b.left=0;}
`)
    try {
      const windowId = f.windowId
      await f.session.input({ type: 'activate', windowId })
      await f.mouse('move', 6, 7)
      await f.mouse('down', 105, 5)
      await f.run('reset')
      await f.session.input({ type: 'deactivate', windowId })
      await f.beat(1050)
      // The down captured B without a new move. A is still under the
      // last delivered point and there was no synthetic leave or entry.
      assert.deepEqual(await f.trace(true), ['inactive', 'a:hit:6,7'])
      await f.run('reset')
      await f.run('swap')
      await f.beat(2100)
      assert.deepEqual(await f.trace(true), [
        'b:hit:6,7', 'a:leave', 'b:hit:6,7', 'b:enter', 'b:hit:6,7',
      ])
      assert.deepEqual(f.view(), { cursor: -4, hint: 'B' })
      await f.run('reset')
      await f.session.input({ type: 'leave', windowId })
      await f.session.input({ type: 'activate', windowId })
      await f.beat(3150)
      assert.deepEqual(await f.trace(true), ['window:leave', 'b:leave'])
      assert.deepEqual(f.view(), { cursor: 0, hint: '' })
    } finally { await f.stop() }
  })

  for (const reason of ['leave', 'cancel', 'pause'] as const)
    test(`${mode}: a retired mouse sample cannot re-enter the menu on a later watch beat after ${reason}`, async () => {
      const f = await fixture(binary)
      try {
        await f.mouse('move', 5, 5)
        if (reason === 'pause') {
          f.clock.at(1050)
          f.session.pause()
          f.session.resume()
        } else await f.session.input({ type: reason, windowId: f.windowId })
        await f.session.idle()
        await f.run('reset')
        await f.beat(2100)
        await f.beat(3150)
        assert.deepEqual(await f.trace(true), [])
        await f.mouse('move', 5, 5)
        assert.deepEqual(await f.trace(), ['window:move:5,5:0', 'a:enter', 'a:move:5,5:0'])
      } finally { await f.stop() }
    })

  test(`${mode}: entering the Window precedes its next move without inventing Layer hover`, async () => {
    const f = await fixture(binary)
    try {
      await f.session.input({ type: 'enter', windowId: f.windowId })
      await f.session.idle()
      assert.deepEqual(await f.trace(true), ['window:enter'])
      assert.equal(await f.session.evaluate('win.focusedLayer===null'), '1')
      await f.mouse('move', 5, 5)
      assert.deepEqual(await f.trace(), ['window:enter', 'window:move:5,5:0', 'a:enter', 'a:move:5,5:0'])
      await f.run('reset')
      await f.session.input({ type: 'leave', windowId: f.windowId })
      await f.session.idle()
      assert.deepEqual(await f.trace(), ['window:leave', 'a:leave'])
      await f.run('reset')
      await f.session.input({ type: 'enter', windowId: f.windowId })
      await f.session.idle()
      assert.deepEqual(await f.trace(true), ['window:enter'])
      await f.mouse('move', 105, 5)
      assert.deepEqual(await f.trace(), ['window:enter', 'window:move:105,5:0', 'b:enter', 'b:move:5,5:0'])
      assert.equal(await f.session.evaluate('win.focusedLayer===null'), '1')
    } finally { await f.stop() }
  })

  test(`${mode}: a direct down hits once and captures without inventing enter or move`, async () => {
    const f = await fixture(binary)
    try {
      await f.mouse('down', 105, 5)
      assert.deepEqual(await f.trace(true), ['window:down:105,5:8', 'b:hit:5,5', 'b:down:5,5:8'])
      assert.deepEqual(f.view(), { cursor: 0, hint: '' })
      await f.run('reset')
      await f.mouse('move', 5, 5, 8)
      assert.deepEqual(await f.trace(true), ['window:move:5,5:8', 'b:enter', 'b:move:-95,5:8'])
      assert.deepEqual(f.view(), { cursor: -4, hint: 'B' })
    } finally { await f.stop() }
  })

  test(`${mode}: direct down at B leaves the last move at A for callback notifications`, async () => {
    const f = await fixture(binary, String.raw`
b.onMouseDown=function(x,y,button,shift){trace.add("b:down");b.cursor=crNone;b.hint="new-B";};
function releaseAndNotify(){root.releaseCapture();a.cursor=crHandPoint;a.hint="notified-A";}
`)
    try {
      await f.mouse('move', 5, 5)
      await f.run('reset')
      await f.mouse('down', 105, 5)
      assert.deepEqual(await f.trace(), ['window:down:105,5:8', 'b:down'])
      assert.deepEqual(f.view(), { cursor: -3, hint: '' })
      await f.run('releaseAndNotify')
      assert.deepEqual(f.view(), { cursor: -21, hint: 'notified-A' })
    } finally { await f.stop() }
  })

  test(`${mode}: a no-target up preserves the old move sample and displayed hint`, async () => {
    const f = await fixture(binary, 'function notify(){a.cursor=crHandPoint;}')
    try {
      await f.mouse('move', 5, 5)
      await f.run('reset')
      await f.mouse('up', -20, -20)
      assert.deepEqual(await f.trace(true), ['window:up:-20,-20:0'])
      assert.deepEqual(f.view(), { cursor: -3, hint: 'A' })
      await f.run('notify')
      assert.deepEqual(f.view(), { cursor: -21, hint: 'A' })
    } finally { await f.stop() }
  })

  test(`${mode}: Window up changes the entering transform but Layer up cannot reproject its saved primary point`, async () => {
    const f = await fixture(binary, String.raw`
win.onMouseUp=function(x,y,button,shift){trace.add("window:up:"+x+","+y);win.setZoom(2,1);};
a.onMouseUp=function(x,y,button,shift){trace.add("a:up:"+x+","+y);win.setZoom(4,1);win.setLayerPos(-30,-20);};
`)
    try {
      await f.mouse('move', 5, 5)
      await f.mouse('down', 5, 5)
      await f.run('reset')
      await f.mouse('up', 220, 10)
      assert.deepEqual(await f.trace(), [
        'window:up:220,10', 'a:up:110,5', 'a:leave', 'b:enter', 'b:move:10,5:0',
      ])
      assert.deepEqual(f.view(), { cursor: -4, hint: 'B' })
    } finally { await f.stop() }
  })

  test(`${mode}: remaining mouse buttons keep capture and skip the up recheck`, async () => {
    const f = await fixture(binary)
    try {
      await f.mouse('move', 5, 5)
      await f.mouse('down', 5, 5)
      for (const shift of [8, 16, 32, 256, 512]) {
        await f.run('reset')
        await f.mouse('up', 105, 5, shift)
        assert.deepEqual(await f.trace(true), [`window:up:105,5:${shift}`, `a:up:105,5:${shift}`])
      }
      await f.run('reset')
      await f.mouse('up', 105, 5)
      assert.deepEqual(await f.trace(), [
        'window:up:105,5:0', 'a:up:105,5:0', 'a:leave', 'b:enter', 'b:move:5,5:0',
      ])
    } finally { await f.stop() }
  })

  for (const property of ['visible', 'enabled'] as const)
    test(`${mode}: setting ${property} false while dragging blurs the hover but keeps MouseMove and MouseUp on the button`, async () => {
      const f = await fixture(binary, `function closePanel(){a.${property}=false;b.opacity=200;}`)
      try {
        await f.mouse('move', 5, 5)
        await f.mouse('down', 5, 5)
        await f.run('reset')
        await f.run('closePanel')
        assert.deepEqual(await f.trace(true), ['a:leave'], 'No immediate re-entry during a property update')
        await f.mouse('move', 105, 5, 8)
        await f.mouse('up', 105, 5)
        assert.deepEqual(await f.trace(), [
          'a:leave', 'window:move:105,5:8', 'a:enter', 'a:move:105,5:8',
          'window:up:105,5:0', 'a:up:105,5:0', 'a:leave', 'b:enter',
        ])
        assert.deepEqual(f.view(), { cursor: -4, hint: 'B' })
        await f.run('reset')
        await f.mouse('move', 106, 6)
        assert.deepEqual(await f.trace(), ['window:move:106,6:0', 'b:move:6,6:0'])
      } finally { await f.stop() }
    })

  test(`${mode}: hiding the hovered choice leaves immediately and reveals the underlying choice at the next slow check`, async () => {
    const f = await fixture(binary, String.raw`
b.left=0;
function hideChoice(){b.visible=false;}
function showChoice(){b.visible=true;}
`)
    try {
      await f.mouse('move', 5, 5)
      await f.run('reset')
      await f.run('hideChoice')
      assert.deepEqual(await f.trace(true), ['b:leave'])
      await f.beat(1050)
      assert.deepEqual(await f.trace(), ['b:leave', 'a:enter'])
      await f.run('reset')
      await f.run('showChoice')
      assert.deepEqual(await f.trace(true), [])
      await f.beat(2100)
      assert.deepEqual(await f.trace(), ['a:leave', 'b:enter'])
    } finally { await f.stop() }
  })

  test(`${mode}: a departing choice can invalidate the incoming transition Layer without a stale completion`, async () => {
    const f = await fixture(binary, String.raw`
a.onMouseLeave=function(){global.trace.add("leave:"+this.left);invalidate global.b;};
a.onTransitionCompleted=function(dest,src){global.trace.add("stale completion");};
function swapChoices(){a.beginTransition("crossfade",true,b,%[selfupdate:true,time:1000]);a.stopTransition();}
`)
    try {
      await f.mouse('move', 5, 5)
      await f.run('reset')
      await f.run('swapChoices')
      assert.deepEqual(await f.trace(true), ['leave:0'])
      assert.equal(await f.session.evaluate('int(!isvalid b && a.left==0 && a.parent===root)'), '1')
      await f.beat(1050)
      assert.deepEqual(await f.trace(), ['leave:0', 'a:enter'])
      assert.equal(await f.run('errors'), '')
    } finally { await f.stop() }
  })

  test(`${mode}: exchanging two visible panels parts both trees and releases their old captured control`, async () => {
    const f = await fixture(binary, String.raw`
a.onMouseLeave=function(){trace.add("a:leave:"+this.left);};
function swapChoices(){a.beginTransition("crossfade",true,b,%[selfupdate:true,time:1000]);a.stopTransition();}
`)
    try {
      await f.mouse('move', 5, 5)
      await f.mouse('down', 5, 5)
      await f.run('reset')
      await f.run('swapChoices')
      assert.deepEqual(await f.trace(true), ['a:leave:0'])
      assert.equal(await f.session.evaluate('int(a.visible && b.visible && root.getLayerAt(5,5)===b)'), '1')
      await f.run('reset')
      await f.mouse('up', 5, 5)
      assert.deepEqual(await f.trace(), ['window:up:5,5:0', 'b:up:5,5:0', 'b:enter'])
      assert.equal(await f.run('errors'), '')
    } finally { await f.stop() }
  })

  test(`${mode}: throwing Layer up leaves capture and last move intact until a later successful up`, async () => {
    const f = await fixture(binary, String.raw`
var armed=true;
a.onMouseUp=function(x,y,button,shift){trace.add("a:up:"+x+","+y);if(armed){armed=false;throw new Exception("mouse-up-fault");}};
function notify(){a.cursor=crHandPoint;a.hint="still-captured";}
`)
    try {
      await f.mouse('move', 5, 5)
      await f.mouse('down', 5, 5)
      await f.run('reset')
      await f.mouse('up', 105, 5)
      assert.match(await f.run('errors'), /mouse-up-fault/)
      assert.deepEqual(await f.trace(), ['window:up:105,5:0', 'a:up:105,5'])
      await f.run('notify')
      assert.deepEqual(f.view(), { cursor: -21, hint: 'still-captured' })
      await f.run('reset')
      await f.mouse('up', 105, 5)
      assert.deepEqual(await f.trace(), [
        'window:up:105,5:0', 'a:up:105,5', 'a:leave', 'b:enter', 'b:move:5,5:0',
      ])
    } finally { await f.stop() }
  })

  test(`${mode}: releaseCapture inside down prevents reacquisition without synthesizing hover`, async () => {
    const f = await fixture(binary, String.raw`
b.onMouseDown=function(x,y,button,shift){trace.add("b:down");root.releaseCapture();};
`)
    try {
      await f.mouse('down', 105, 5)
      await f.run('reset')
      await f.mouse('move', 5, 5)
      assert.deepEqual(await f.trace(), ['window:move:5,5:0', 'a:enter', 'a:move:5,5:0'])
      assert.deepEqual(f.view(), { cursor: -3, hint: 'A' })
    } finally { await f.stop() }
  })

  test(`${mode}: manager position changes compare integer primary samples, including a changed transform`, async () => {
    const f = await fixture(binary, String.raw`
function zoomIn(){win.setZoom(2,1);}
function zoomOut(){win.setZoom(1,1);}
`)
    try {
      await f.run('zoomIn')
      await f.mouse('move', 10.2, 10.8)
      await f.run('reset')
      await f.mouse('move', 11.9, 11.2)
      assert.deepEqual(await f.trace(), ['window:move:11,11:0'], 'Same primary pixel emits no Layer move')
      await f.run('zoomOut')
      await f.run('reset')
      await f.mouse('move', 11.9, 11.2)
      assert.deepEqual(await f.trace(), ['window:move:11,11:0', 'a:move:11,11:0'])
    } finally { await f.stop() }
  })

  test(`${mode}: leaving uses primary minus one even when Window origin and zoom would project it inside`, async () => {
    const f = await fixture(binary, 'win.setZoom(2,1);win.setLayerPos(-20,-20);')
    try {
      await f.mouse('move', -30, -30)
      assert.deepEqual(f.view(), { cursor: -3, hint: 'A' })
      await f.run('reset')
      await f.session.input({ type: 'leave', windowId: f.windowId })
      assert.deepEqual(await f.trace(), ['window:leave', 'a:leave'])
      assert.deepEqual(f.view(), { cursor: 0, hint: '' })
      await f.mouse('move', -30, -30)
      await f.mouse('down', -30, -30)
      await f.run('reset')
      await f.session.input({ type: 'leave', windowId: f.windowId })
      assert.deepEqual(await f.trace(), ['window:leave'], 'Captured mouse-out does not enter the manager')
    } finally { await f.stop() }
  })

  test(`${mode}: admitted PaintBox coordinates survive caller mutation and origin changes before callbacks`, async () => {
    const f = await fixture(binary, String.raw`
win.setLayerPos(10,20);win.setZoom(2,1);
win.onMouseDown=function(x,y,button,shift){trace.add("window:down:"+x+","+y);win.setLayerPos(100,200);win.setZoom(1,1);};
`)
    try {
      // This sample was captured against the former PaintBox. Its raw Window
      // point remains available to physical cursor getters, independently.
      const point = { x: 5, y: 6 },
        admitted = f.session.acceptInput({
          type: 'down', windowId: f.windowId, x: 25, y: 46,
          paintBoxPoint: point, shift: 8, button: 0, clicks: 0,
        })
      point.x = point.y = 999
      await admitted.completion
      assert.deepEqual(await f.trace(), ['window:down:5,6', 'a:down:5,6:8'])
      assert.equal(await f.session.evaluate('[win.layerLeft,win.layerTop].join(",")'), '100,200')
      assert.throws(() => f.session.acceptInput({
        type: 'move', windowId: f.windowId, x: 0, y: 0,
        paintBoxPoint: { x: 1.5, y: 0 }, shift: 0, button: 0, clicks: 0,
      }), /Invalid PaintBox mouse coordinates/)
    } finally { await f.stop() }
  })

  test(`${mode}: Session admission snapshots a legacy mouse point before queued origin and zoom changes`, async () => {
    const f = await fixture(binary, String.raw`
function hold(){win.setLayerPos(10,20);win.setZoom(2,1);System.eventDisabled=true;}
function release(){win.setLayerPos(100,200);win.setZoom(1,1);System.eventDisabled=false;}
`)
    let pending: Promise<void> | undefined
    try {
      await f.run('hold')
      const admitted = f.session.acceptInput({
        type: 'down', windowId: f.windowId, x: 25, y: 46, shift: 8, button: 0, clicks: 0,
      })
      assert.equal(admitted.status, 'accepted')
      pending = admitted.completion
      await f.run('release')
      await pending
      assert.deepEqual(await f.trace(), ['window:down:5,6:8', 'a:down:5,6:8'])
    } finally {
      // Attach rejection observation before Stop can cancel a queued receipt.
      const settled = pending ? Promise.allSettled([pending]) : Promise.resolve([])
      await f.stop()
      await settled
    }
  })
}
