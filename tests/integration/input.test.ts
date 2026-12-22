import test from 'node:test'
import assert from 'node:assert/strict'
import { headless } from '../helpers/headless.ts'
import type { InputPacket } from '../../src/engine/ports/input.ts'
const scene = String.raw`
var window=new Window();window.setInnerSize(200,100);window.visible=true;
var root=new Layer(window,null);root.setSize(200,100);root.fillRect(0,0,200,100,0xff000000);
var events=[];
class Control extends Layer {
  function Control(parent,name,x){super.Layer(global.window,parent);this.name=name;left=x;visible=true;focusable=true;fillRect(0,0,32,32,0xffffffff);}
  function onBeforeFocus(layer,previous,direction){events.add("before:"+name);super.onBeforeFocus(layer,previous,direction);}
  function onFocus(previous,direction){events.add("focus:"+name+":"+(previous===null?"-":previous.name));}
  function onBlur(next){events.add("blur:"+name+":"+(next===null?"-":next.name));}
  function onMouseDown(x,y,button,shift){events.add("down:"+name+":"+x+","+y);}
  function onMouseUp(x,y,button,shift){events.add("up:"+name+":"+x+","+y);}
  function onClick(x,y){events.add("click:"+name);}
  function onMouseEnter(){events.add("enter:"+name);}
  function onMouseLeave(){events.add("leave:"+name);}
}
var a=new Control(root,"a",0),b=new Control(root,"b",50);
var modal=new Layer(window,root);modal.setSize(40,40);modal.left=120;var c=new Control(modal,"c",0);
`
test('focus callbacks, modal enabled state and Tab navigation preserve TJS object identity', async () => {
  const { session } = await headless({ 'startup.tjs': scene })
  try {
    await session.start()
    await session.evaluate('a.focus()')
    assert.equal(await session.evaluate('events.join("|")'), 'before:a|focus:a:-')
    await session.input({ type: 'keyDown', key: 9, shift: 0 })
    assert.equal(await session.evaluate('window.focusedLayer===b'), '1')
    await session.evaluate('modal.setMode()')
    assert.equal(
      await session.evaluate(
        '[a.nodeEnabled,b.nodeEnabled,c.nodeEnabled,window.currentModalLayer===modal,window.focusedLayer===c].join(",")',
      ),
      '0,0,1,1,1',
    )
    await session.click(5, 5)
    assert.equal(await session.evaluate('events.find("click:a")<0'), '1')
    await session.click(125, 5)
    assert.equal(await session.evaluate('events.find("click:c")>=0'), '1')
    await session.evaluate('modal.removeMode()')
    assert.equal(
      await session.evaluate('window.currentModalLayer===null&&a.nodeEnabled&&b.nodeEnabled'),
      '1',
    )
    await session.evaluate('c.visible=false')
    assert.equal(await session.evaluate('window.focusedLayer===a'), '1')
  } finally {
    await session.stop()
  }
})
test('before-focus redirects, nested focus errors unlock, and detached focus recovers', async () => {
  const { session } = await headless({
    'startup.tjs':
      scene +
      String.raw`
a.onBeforeFocus=function(layer,previous,direction){(global.Layer.onBeforeFocus incontextof this)(b,previous,direction);};
`,
  })
  try {
    await session.start()
    await session.evaluate('a.focus()')
    assert.equal(await session.evaluate('window.focusedLayer===b'), '1')
    await session.evaluate(
      '(function(){a.onBeforeFocus=function(layer,previous,direction){(global.Layer.onBeforeFocus incontextof this)(layer,previous,direction);};b.onBlur=function(next){try{b.focus();}catch(error){events.add("locked");}};return 0;})()',
    )
    await session.evaluate('a.focus()')
    assert.equal(await session.evaluate('events.find("locked")>=0&&window.focusedLayer===a'), '1')
    await session.evaluate('b.focus()')
    assert.equal(await session.evaluate('window.focusedLayer===b'), '1')
    await session.evaluate('b.parent=null')
    assert.equal(await session.evaluate('window.focusedLayer===a && b.parent===null'), '1')
  } finally {
    await session.stop()
  }
})
test('mouse capture holds a drag target; disabled opaque layers block input underneath', async () => {
  const { session } = await headless({ 'startup.tjs': scene })
  try {
    await session.start()
    await session.input({ type: 'down', x: 5, y: 5, button: 0, shift: 8, clicks: 0 })
    await session.input({ type: 'move', x: 55, y: 5, button: 0, shift: 8, clicks: 0 })
    await session.input({ type: 'up', x: 55, y: 5, button: 0, shift: 0, clicks: 1 })
    assert.equal(
      await session.evaluate('events.find("up:a:55,5")>=0 && events.find("click:b")<0'),
      '1',
    )
    await session.evaluate('(function(){b.left=0;b.enabled=false;events.clear();return 0;})()')
    await session.click(5, 5)
    assert.equal(await session.evaluate('events.find("click:a")<0'), '1')
    await session.evaluate('(function(){b.visible=false;a.opacity=0;return 0;})()')
    await session.click(5, 5)
    assert.equal(await session.evaluate('events.find("click:a")>=0'), '1')
  } finally {
    await session.stop()
  }
})
test('script hit tests veto masks, honor province pixels and expose disabled hits explicitly', async () => {
  const { session } = await headless({
    'startup.tjs':
      scene +
      String.raw`
b.left=0;b.onHitTest=function(x,y,hit){(global.Layer.onHitTest incontextof this)(x,y,x>=16);};
`,
  })
  try {
    await session.start()
    assert.equal(
      await session.evaluate('root.getLayerAt(5,5)===a && root.getLayerAt(20,5)===b'),
      '1',
    )
    await session.click(5, 5)
    await session.click(20, 5)
    assert.equal(
      await session.evaluate('events.find("click:a")>=0&&events.find("click:b")>=0'),
      '1',
    )
    await session.evaluate('b.enabled=false')
    assert.equal(
      await session.evaluate(
        'root.getLayerAt(20,5)===null && root.getLayerAt(20,5,false,true)===b',
      ),
      '1',
    )
    await session.evaluate(
      '(function(){b.enabled=true;b.hitType=htProvince;b.hitThreshold=0;b.setProvincePixel(20,5,1);return 0;})()',
    )
    assert.equal(
      await session.evaluate('root.getLayerAt(20,5)===b && root.getLayerAt(21,5)===a'),
      '1',
    )
    await session.evaluate(
      '(function(){b.hasImage=false;b.onHitTest=function(x,y,hit){};return 0;})()',
    )
    assert.equal(await session.evaluate('root.getLayerAt(20,5)===a'), '1')
    await session.evaluate('b.hitType=htMask')
    assert.equal(
      await session.evaluate('root.getLayerAt(20,5)===b && b.getLayerAt(20,5,true)===a'),
      '1',
    )
  } finally {
    await session.stop()
  }
})
test('posted key events are asynchronous, reach Window and Layer, and do not alter physical keys', async () => {
  const { session } = await headless({
    'startup.tjs':
      scene +
      String.raw`
a.focus();events.clear();
window.onKeyDown=function(key,shift){events.add("window:"+key+":"+shift);};
a.onKeyDown=function(key,shift,process){events.add("layer:"+key+":"+System.getKeyState(key));};
a.onKeyPress=function(key,process){events.add("text:"+key);};
window.postInputEvent("onKeyDown",%[key:VK_A]);
window.postInputEvent("onKeyPress",%[key:0x92]);window.postInputEvent("onKeyPress",%[key:0x86]);
events.add("returned");
`,
  })
  try {
    await session.start()
    await session.idle()
    assert.equal(
      await session.evaluate('events.join("|")'),
      'returned|window:65:0|layer:65:0|text:中',
    )
    assert.equal(
      await session.evaluate(
        '(function(){try{window.postInputEvent("onClick",%[]);}catch(error){return true;}return false;})()',
      ),
      '1',
    )
  } finally {
    await session.stop()
  }
})
test('touch capture tracks each contact independently and releaseTouchCapture changes its target', async () => {
  const { session } = await headless({
    'startup.tjs':
      scene +
      String.raw`
function touch(x,y,cx,cy,id){events.add(name+":"+id+":"+x);}
a.onTouchDown=touch incontextof a;b.onTouchDown=touch incontextof b;
a.onTouchMove=touch incontextof a;b.onTouchMove=touch incontextof b;
`,
  })
  try {
    await session.start()
    await session.input({ type: 'touchDown', x: 5, y: 5, width: 2, height: 2, id: 11 })
    await session.input({ type: 'touchDown', x: 55, y: 5, width: 2, height: 2, id: 22 })
    await session.input({ type: 'touchMove', x: 65, y: 5, width: 2, height: 2, id: 11 })
    await session.input({ type: 'touchMove', x: 10, y: 5, width: 2, height: 2, id: 22 })
    await session.evaluate('a.releaseTouchCapture(11)')
    await session.input({ type: 'touchMove', x: 65, y: 5, width: 2, height: 2, id: 11 })
    assert.equal(
      await session.evaluate('events.join("|")'),
      'a:11:5|b:22:5|a:11:65|b:22:-40|b:11:15',
    )
  } finally {
    await session.stop()
  }
})

const touchOwnership = scene + String.raw`
var contacts=[],faults=[];
System.exceptionHandler=function(error){global.faults.add(error.message);return true;};
window.setLayerPos(16,8);
window.onTouchDown=function(x,y,cx,cy,id){
 if(id==11){
  global.contacts.add("W:"+int(x*4)+","+int(y*4));
  global.window.setLayerPos(-34,8);
 }
 if(id==33)global.b.releaseTouchCapture(id);
};
window.onTouchUp=function(x,y,cx,cy,id){
 if(id==22)throw new global.Exception("window-release");
};
function fingerDown(x,y,cx,cy,id){
 global.contacts.add(name+"+"+id+":"+int(x*4)+","+int(y*4)+","+int(cx*4)+","+int(cy*4));
}
function fingerMove(x,y,cx,cy,id){global.contacts.add(name+"M"+id+":"+int(x*4));}
function fingerUp(x,y,cx,cy,id){
 global.contacts.add(name+"-"+id+":"+int(x*4));
 if(id==11)throw new global.Exception("layer-release");
}
a.onTouchDown=fingerDown incontextof a;b.onTouchDown=fingerDown incontextof b;
a.onTouchMove=fingerMove incontextof a;b.onTouchMove=fingerMove incontextof b;
a.onTouchUp=fingerUp incontextof a;b.onTouchUp=fingerUp incontextof b;
`

for (const binary of [false, true]) {
  test(`${binary ? 'bytecode' : 'source'}: moving the scene and throwing from touch releases do not steal another contact`, async () => {
    const { session } = await headless({ 'contacts.tjs': touchOwnership, 'startup.tjs': binary
      ? 'Scripts.compileStorage("contacts.tjs","savedata/contacts.cjs",false,true,false);Scripts.execStorage("savedata/contacts.cjs");'
      : 'Scripts.execStorage("contacts.tjs");' })
    const sample = { x: 21.25, y: 14.75, width: 1.25, height: 2.5 }
    const send = async (type: 'touchDown' | 'touchMove' | 'touchUp', id: number, x = sample.x) => {
      await session.input({ ...sample, type, id, x })
      await session.idle()
    }
    const failures: unknown[] = []
    try {
      await session.start()
      await send('touchDown', 11)
      await send('touchDown', 22)
      await send('touchUp', 11)
      await send('touchMove', 11)
      await send('touchMove', 22, -28.75)
      await send('touchUp', 22, -28.75)
      await send('touchMove', 22, -28.75)
      assert.equal(await session.evaluate('faults.join("|")'), 'layer-release|window-release')
      assert.equal(await session.evaluate('contacts.join("|")'),
        'W:85,59|a+11:21,27,5,10|b+22:21,27,5,10|a-11:221|bM11:21|bM22:-179|aM22:21')

      // Release from the Window callback cancels implicit capture even
      // though the original press still reaches its Layer.
      await session.evaluate('contacts.clear()')
      await send('touchDown', 33)
      await send('touchUp', 33, -28.75)
      // The page may reuse a touch id even if the old up never arrived.
      await send('touchDown', 44)
      await send('touchDown', 44, -28.75)
      await send('touchUp', 44)
      assert.equal(await session.evaluate('contacts.join("|")'),
        'b+33:21,27,5,10|a-33:21|b+44:21,27,5,10|a+44:21,27,5,10|a-44:221')

      await session.evaluate('contacts.clear()')
      const origin = { x: 16, y: 8 }
      const admitted = session.acceptInput({ type: 'touchDown', ...sample, id: 55, touchOrigin: origin })
      origin.x = -34
      await admitted.completion
      await send('touchUp', 55)
      assert.equal(await session.evaluate('contacts.join("|")'), 'a+55:21,27,5,10|a-55:221')
      assert.throws(() => session.acceptInput({ type: 'touchDown', ...sample, id: 56,
        touchOrigin: { x: Infinity, y: 8 } }), /Invalid touch PaintBox origin/)
    } catch (error) { failures.push(error) }
    try {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Touch capture or cleanup failed', { cause: failures[0] })
  })
}

test('physical cursor observation bypasses disabled event delivery and uses current layer coordinates', async () => {
  const { session } = await headless({
    'startup.tjs': `
var w=new Window();w.visible=true;w.setZoom(2,1);w.setLayerPos(10,20);
var root=new Layer(w,null),child=new Layer(w,root);root.setSize(100,100);child.setPos(5,7);
var seen="";w.onMouseDown=function(){seen=child.cursorX+","+child.cursorY;};System.eventDisabled=true;
`,
  })
  try {
    await session.start()
    const pending = session.input({ type: 'down', x: 20, y: 40, button: 0, shift: 8, clicks: 1 })
    await session.pointerMove(50, 80)
    assert.equal(await session.evaluate('child.cursorX+","+child.cursorY'), '10,13')
    assert.equal(await session.evaluate('seen'), '')
    await session.evaluate('System.eventDisabled=false')
    await pending
    assert.equal(await session.evaluate('seen'), '10,13')
    session.setActivity({ sequence: 1, state: 'hidden', pauseWhenHidden: false })
    session.pointerState(100, 120)
    session.setActivity({ sequence: 2, state: 'visible', pauseWhenHidden: false })
    assert.equal(await session.evaluate('child.cursorX+","+child.cursorY'), '10,13')
  } finally {
    await session.stop()
  }
})

const touchScene = String.raw`
var win=new Window();win.setInnerSize(200,100);win.visible=true;
var root=new Layer(win,null);root.setSize(200,100);root.fillRect(0,0,200,100,0xff000000);
var trace=[],hovered="",clicked="",remap=false;
class TapControl extends Layer {
 function TapControl(name,x){super.Layer(global.win,global.root);this.name=name;setSize(32,32);left=x;visible=true;focusable=true;fillRect(0,0,32,32,0xffffffff);}
 function onTouchDown(x,y,cx,cy,id){trace.add("T"+name);}
 function onMouseMove(x,y,shift){trace.add("M"+name+":"+shift);if(!(shift&ssLeft))hovered=name;}
 function onMouseDown(x,y,button,shift){trace.add("D"+name+":"+hovered+":"+x+","+y+":"+shift);focus();}
 function onClick(x,y){trace.add("C"+name);clicked+=name;}
 function onMouseUp(x,y,button,shift){trace.add("U"+name);}
}
var a=new TapControl("a",0),b=new TapControl("b",50);
win.onTouchDown=function(x,y,cx,cy,id){trace.add("WT"+x);};
win.onMouseMove=function(x,y,shift){trace.add("WM"+x+":"+shift);if(remap){remap=false;win.setZoom(2,1);}};
win.onMouseDown=function(x,y,button,shift){trace.add("WD"+x+":"+shift);};
`
for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: touch hover belongs to its press when physical observations overtake queued game input`, async () => {
    const { session } = await headless({ 'touch.tjs': touchScene, 'startup.tjs': binary
      ? 'Scripts.compileStorage("touch.tjs","savedata/touch.cjs",false,true,false);Scripts.execStorage("savedata/touch.cjs");'
      : 'Scripts.execStorage("touch.tjs");' }), failures: unknown[] = []
    try {
      await session.start()
      const windowId = Number(await session.evaluate('win.__windowId')),
        execute = (source: string) => session.evaluate(`Scripts.exec(${JSON.stringify(source)})`),
        trace = () => session.evaluate('trace.join("|")')
      let sequence = 0, contactId = 0
      const mouse = (type: 'move' | 'down' | 'up', x: number, pointerSequence: number,
        touchPrimary = false): InputPacket => ({ type, windowId, x, y: 5, button: 0,
        shift: type === 'down' ? 8 : 0, clicks: type === 'up' ? 1 : 0, pointerSequence,
        ...(touchPrimary ? { touchPrimary: true as const } : {}) })
      const touch = (type: 'touchDown' | 'touchUp', x: number): InputPacket =>
        ({ type, windowId, x, y: 5, width: 2, height: 2, id: contactId })
      const tap = async (x: number, beforeDelivery?: () => Promise<unknown>) => {
        const oldMove = ++sequence, down = ++sequence, up = ++sequence
        contactId++
        // Model the real separate physical RPC overtaking serialized input:
        // even the release observation has arrived before the press callback.
        session.pointerState(x, 5, windowId, oldMove)
        session.pointerState(x, 5, windowId, down)
        session.pointerState(x, 5, windowId, up)
        await beforeDelivery?.()
        const before = await trace()
        await session.input(mouse('move', x, oldMove))
        assert.equal(await trace(), before, 'unrelated stale moves remain discarded')
        await session.input(touch('touchDown', x))
        await session.input(mouse('down', x, down, true))
        await session.input(touch('touchUp', x))
        await session.input(mouse('up', x, up))
      }
      await execute('trace.clear();')
      await tap(5); await tap(55)
      assert.equal(await trace(),
        'WT5|Ta|WM5:0|Ma:0|WD5:8|Da:a:5,5:8|Ca|Ua|' +
        'WT55|Tb|WM55:0|Mb:0|WD55:8|Db:b:5,5:8|Cb|Ub')
      assert.equal(await session.evaluate('clicked+"|"+(win.focusedLayer===b)'), 'ab|1')
      await execute('trace.clear();')
      await tap(55)
      assert.equal(await trace(), 'WT55|Tb|WD55:8|Db:b:5,5:8|Cb|Ub',
        'same-position contacts do not create another Window or Layer move')

      // A real mouse approach that already ran also needs no duplicate move.
      await session.input(mouse('move', 5, ++sequence))
      await execute('trace.clear();')
      await tap(5)
      assert.equal(await trace(), 'WT5|Ta|WD5:8|Da:a:5,5:8|Ca|Ua')
      // No additional field: the ordinary mouse's callback order is unchanged.
      await execute('trace.clear();')
      session.pointerState(55, 5, windowId, sequence + 2)
      await session.input(mouse('down', 55, ++sequence))
      assert.equal(await trace(), 'WD55:8|Db:a:5,5:8')
      await session.input(mouse('up', 55, ++sequence))
      assert.equal(await trace(), 'WD55:8|Db:a:5,5:8|Cb|Ub|Mb:0')
      await execute('trace.clear();')
      await tap(55)
      assert.equal(await trace(), 'WT55|Tb|WM55:0|WD55:8|Db:b:5,5:8|Cb|Ub',
        'the Layer-only release recheck does not replace a Window approach')

      // A script cursor written after the physical observations retains its
      // authority during those same samples' delayed touch callbacks.
      await tap(55, async () => {
        await execute('root.setCursorPos(150,70);')
        await session.idle()
        await execute('trace.clear();')
      })
      assert.equal(await trace(), 'WT55|Tb|WM55:0|Mb:0|WD55:8|Db:b:5,5:8|Cb|Ub')
      assert.equal(await session.evaluate('root.cursorX+","+root.cursorY'), '150,70')
      session.pointerState(65, 15, windowId, ++sequence)
      assert.equal(await session.evaluate('root.cursorX+","+root.cursorY'), '65,15',
        'a genuinely newer physical observation still takes over the script cursor')

      // Buttonless hover callback arguments must not overwrite the observed
      // press state subsequently used by a script cursor move.
      contactId++
      await session.input(touch('touchDown', 5))
      await session.input(mouse('down', 5, ++sequence, true))
      await execute('trace.clear();root.setCursorPos(20,10);')
      await session.idle()
      assert.equal(await trace(), 'WM20:8|Ma:8')
      await session.input(touch('touchUp', 5))
      await session.input(mouse('up', 5, ++sequence))

      // Sample Layer geometry after the Window's approach callback, retaining
      // the same captured PaintBox point for the following Window mouse-down.
      await execute('trace.clear();remap=true;')
      await tap(55)
      assert.equal(await trace(), 'WT55|Tb|WM55:0|Ma:0|WD55:8|Da:a:27,2:8|Ca|Ua')
      assert.equal(await session.evaluate('win.focusedLayer===a'), '1')
      await execute(String.raw`
trace.clear();
var empty=new Window();empty.setInnerSize(40,40);empty.visible=true;
empty.onMouseMove=function(x,y,shift){trace.add("empty:move:"+x+":"+shift);};
empty.onMouseDown=function(x,y,button,shift){trace.add("empty:down:"+x+":"+shift);};
`)
      const emptyId = Number(await session.evaluate('empty.__windowId'))
      session.pointerState(5, 5, emptyId, 2)
      await session.input({ type: 'down', windowId: emptyId, x: 5, y: 5, button: 0,
        shift: 8, clicks: 0, pointerSequence: 1, touchPrimary: true })
      assert.equal(await trace(), 'empty:move:5:0|empty:down:5:8',
        'the Window still receives its approach when it has no primary Layer')
      await session.input({ type: 'up', windowId: emptyId, x: 5, y: 5, button: 0,
        shift: 0, clicks: 0, pointerSequence: 2 })
    } catch (error) { failures.push(error) }
    try {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every((count) => count === 0))
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Touch ordering or cleanup failed', { cause: failures[0] })
  })
