import assert from 'node:assert/strict'
import test from 'node:test'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import type { NativeModule } from '../../src/backends/script/tjs-wasm/module.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { windowBookmark } from '../helpers/window-bookmark.ts'
import { windowRegistrationCases, windowRegistrationSource } from '../helpers/window-lifetime-script.ts'
import { fullscreenJournal, windowOptionCases, windowOptionSource } from '../helpers/window-option-booleans.ts'
import { ticketFiles, ticketOffice } from '../helpers/window-ticket.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown Window runtime')
const create = await loadHeadlessRuntime(variant)
const legacyMethods = await loadHeadlessRuntime(variant, module => {
  assert(Reflect.deleteProperty(module, '_krkr_window_methods_version'))
})

for (const binary of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}: a chapter handoff saves the released context and loads it in a fresh VM`, { timeout: 60000 }, async () => {
    const saveStore = new MemorySaveStore(), slot = 'savedata/window-bookmark.txt'
    const files = {
      'startup.tjs': binary
        ? 'Scripts.compileStorage("chapter.tjs","savedata/chapter.cjs",false,true,false);Scripts.execStorage("savedata/chapter.cjs");'
        : 'Scripts.execStorage("chapter.tjs");',
      'chapter.tjs': 'System.exitOnWindowClose=false;System.exitOnNoWindowStartup=false;\n' +
        windowRegistrationSource + windowBookmark,
    }
    let original: Uint8Array | undefined
    for (const reopen of [false, true]) {
      const { session } = await headless(files, { createRuntime: create, saveStore })
      try {
        await session.start()
        assert.equal(await session.evaluate('opened'), reopen ? '7|seal,ticket,save' : 'new')
        assert.equal(await session.evaluate('writes'), '0')
        if (!reopen) {
          await session.evaluate('chapter.close()')
          await session.idle()
          assert.equal(await session.evaluate('readBookmark()'), '1|0|0|1|1|1|7|seal,ticket,save')
          assert.equal(session.inspectOwnership().windowSources, 1)
          await session.evaluate('notebook.close()')
          for (const { id, expression, expected } of windowRegistrationCases)
            assert.equal(await session.evaluate(expression), expected, id)
          await session.idle()
          assert.equal(session.inspectOwnership().windowSources, 0)
        }
        const saved = (await saveStore.load()).find(file => file.path === slot)
        assert(saved)
        if (reopen) assert.deepEqual(saved.bytes, original)
        else original = saved.bytes.slice()
      } finally {
        await session.stop()
        assert(Object.values(session.inspectOwnership()).every(count => count === 0))
      }
    }
  })

const registrationScript = String.raw`
System.exitOnWindowClose=false;
var shelf=new Window(),otherShelf=new Window(),intercepts=0,used=0;
var token=%[chapter:7],removed=%[chapter:99];
function bindShelves(native){
 var keep=global.__host,bound=shelf.add incontextof otherShelf;
 if(native)global.__host=function(){global.intercepts++;throw "intercepted registration";};
 try {
   shelf.add(removed);shelf.add(token,++used);shelf.add(token);
   bound(removed);shelf.remove(removed);shelf.remove(removed);
   shelf.add(null);shelf.add(null);shelf.remove(null);
 }catch(e){global.__host=keep;throw e;}
 global.__host=keep;
 var copy=shelf.__windowObjects;
 copy.clear();copy.add(removed);
 return [intercepts,used,shelf.__windowObjects.count,shelf.__windowObjects[0].chapter,
   otherShelf.__windowObjects.count,otherShelf.__windowObjects[0].chapter].join("|");
}
function testRegistrationErrors(){
 System.assignMessage("TJSNativeClassCrash","receiver");
 System.assignMessage("TJSBadParamCount","count");
 System.assignMessage("TJSVariantConvertErrorToObject","closure");
 var rows=[],fake=%[__windowId:shelf.__windowId];
 try{(shelf.add incontextof fake)();}catch(e){rows.add(e.message);}
 try{(shelf.remove incontextof fake)(void);}catch(e){rows.add(e.message);}
 try{shelf.add();}catch(e){rows.add(e.message);}
 try{shelf.remove();}catch(e){rows.add(e.message);}
 try{shelf.add(void);}catch(e){rows.add(e.message);}
 try{shelf.remove(7);}catch(e){rows.add(e.message);}
 return rows.join("|");
}
function closeShelves(){
 invalidate shelf;
 var first=[int(isvalid token),int(isvalid removed)].join("|");
 invalidate otherShelf;
 return first+"|"+int(isvalid removed);
}
`

for (const binary of [false, true]) for (const native of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}/${native ? 'native' : 'legacy'}: registration uses the real receiver and keeps independent ownership`, { timeout: 60000 }, async () => {
    let module!: NativeModule, identityCalls = 0
    const factory = await loadHeadlessRuntime(variant, loaded => {
      module = loaded
      if (!native) Reflect.deleteProperty(loaded, '_krkr_window_registration_version')
    })
    const { session } = await headless({
      'registrations.tjs': registrationScript,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("registrations.tjs","savedata/registrations.cjs",false,true,false);Scripts.execStorage("savedata/registrations.cjs");'
        : 'Scripts.execStorage("registrations.tjs");',
    }, {
      createRuntime: async (handler, control, options) => {
        const vm = await factory((operation, args, context) => {
          if (operation === 'Window.identity') identityCalls++
          return handler(operation, args, context)
        }, control, options)
        assert.equal(vm.nativeWindowRegistration, native)
        return vm
      },
    })
    try {
      await session.start()
      assert.equal(await session.evaluate(`bindShelves(${Number(native)})`), '0|1|1|7|1|99')
      assert.equal(identityCalls, native ? 0 : 9)
      assert.equal(await session.evaluate('testRegistrationErrors()'), 'receiver|receiver|count|count|closure|closure')
      assert.equal(await session.evaluate('closeShelves()'), '0|1|0')
      await session.idle()
      assert.equal(session.inspectOwnership().windowSources, 0)
      // Only a private registration and the reverse edge remain at shutdown.
      await session.evaluate('Scripts.exec("var cycle=new Window();cycle.add(%[owner:cycle]);delete global.cycle;")')
      assert.equal(session.inspectOwnership().windowSources, 1)
    } finally {
      await session.stop()
      assert.equal(Number(module._krkr_native_hook_count!()), 0)
      assert.equal(Number(module._krkr_native_lifetime_stat!(4)), 0)
    }
  })

const chapter = windowOptionSource + String.raw`
System.exitOnWindowClose=false;System.exitOnNoWindowStartup=false;
var inputRows=[],cleaned=[];
class ChapterObject {
 var owner;
 function ChapterObject(w){owner=w;}
 function finalize(){
  global.cleaned.add(owner.caption+":"+owner.innerWidth+":"+owner.innerHeight);
  owner.remove(this);owner.add(global.extra);
 }
}
class ChapterWindow extends Window {
 function ChapterWindow(title){
  super.Window();caption=title;setInnerSize(240,120);
 }
 function onKeyDown(key,shift){global.inputRows.add(caption+":"+key+":"+shift);}
 function onMouseDown(x,y,button,shift){global.inputRows.add(caption+":"+x+","+y);}
}
var book=new ChapterWindow("Book"),mapWindow=new ChapterWindow("Map");
var firstId=book.__windowId,otherId=mapWindow.__windowId;
var cover=new Layer(book,null),mapRoot=new Layer(mapWindow,null);
var firstDevice=book.drawDevice,otherDevice=mapWindow.drawDevice;
var extra=%[],item=new ChapterObject(book),otherItem=new ChapterObject(mapWindow);
function openBook(){
 book.__windowId=mapWindow.__windowId;
 book.__host=function(){throw new global.Exception("game field replaced built-in operation");};
 book.__windowClosing=true;book.__windowUserClosing=true;
 book.__windowDrawDevice=otherDevice;book.__windowKeys=[];
 book.caption="Chapter";book.setInnerSize(0x20000000000141,0x200000000000b5);
 book.setPos(0x20000000000015,0x20000000000027);
 mapWindow.left=0x20000000000031;mapWindow.top=0x2000000000000b;
 cover.setSize(321,181);cover.focusable=true;mapRoot.setSize(240,120);mapRoot.focusable=true;
 book.add(item);book.add(item);book.add(cover);
 (book.add incontextof mapWindow)(otherItem);mapWindow.add(mapRoot);
 var snapshot=book.__windowObjects;snapshot.clear();snapshot.add(extra);
 book.visible=true;mapWindow.visible=true;
 book.focusedLayer=cover;mapWindow.focusedLayer=mapRoot;
 book.update();mapWindow.update();
 return [int(firstId!=otherId),int(book.__windowId==otherId),
  book.caption,book.left,book.top,book.innerWidth,book.innerHeight,
  mapWindow.caption,mapWindow.left,mapWindow.top,mapWindow.innerWidth,mapWindow.innerHeight,
  int(book.primaryLayer===cover),int(mapWindow.primaryLayer===mapRoot),
  int(book.focusedLayer===cover),int(mapWindow.focusedLayer===mapRoot),
  book.__windowObjects.count,mapWindow.__windowObjects.count,
  int(book.drawDevice===firstDevice),int(mapWindow.drawDevice===otherDevice),
  int(book.menu!==mapWindow.menu),int(book.mainWindow===book)].join("|");
}
function sendKeys(){
 book.postInputEvent("onKeyDown",%[key:65,shift:0]);
 (book.postInputEvent incontextof mapWindow)("onKeyDown",%[key:66,shift:0]);
}
function closeBook(byClose){
 if(byClose)book.close();else invalidate book;
 return [int(isvalid book),int(isvalid item),int(isvalid cover),int(isvalid firstDevice),
  int(isvalid mapWindow),int(isvalid otherItem),int(isvalid mapRoot),int(isvalid otherDevice),
  int(isvalid extra),mapWindow.caption,int(mapWindow.focusedLayer===mapRoot),global.cleaned.join(",")].join("|");
}
`

for (const binary of [false, true]) for (const direct of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}/${direct ? 'direct' : 'ordinary'}: a chapter Window keeps input, device and cleanup with its actual receiver`, { timeout: 60000 }, async () => {
    let fast = 0, ordinary = 0
    const { session } = await headless({
      'chapter.tjs': chapter,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("chapter.tjs","savedata/chapter.cjs",false,true,false);Scripts.execStorage("savedata/chapter.cjs");'
        : 'Scripts.execStorage("chapter.tjs");',
    }, {
      createRuntime(handler, control, options) {
        const observed: HostHandler = (operation, args, context) => {
          if (operation === 'Window.state') ordinary++
          return handler(operation, args, context)
        }
        if (direct) observed.immediateState = (operation, id) => {
          const value = handler.immediateState!(operation, id)
          if (value && operation === 'Window.state') fast++
          return value
        }
        return create(observed, control, options)
      },
    })
    try {
      await session.start()
      for (const row of windowOptionCases.filter(row => row.id.startsWith('window-options-')))
        assert.equal(await session.evaluate(`windowOptionObserve("${row.id}")`), row.expected, row.id)
      fast = ordinary = 0
      assert.equal(await session.evaluate('openBook()'),
        '1|1|Chapter|21|39|321|181|Map|49|11|240|120|1|1|1|1|2|2|1|1|1|1')
      if (direct) assert(fast > 0)
      else assert(ordinary > 0)
      await session.evaluate('sendKeys()')
      await session.idle()
      assert.equal(await session.evaluate('inputRows.join("|")'), 'Chapter:65:0|Map:66:0')
      const windowId = Number(await session.evaluate('firstId'))
      await session.input({ type: 'down', windowId, x: 17, y: 19, shift: 8, button: 0, clicks: 0 })
      await session.input({ type: 'up', windowId, x: 17, y: 19, shift: 0, button: 0, clicks: 0 })
      assert.equal(await session.evaluate('inputRows[2]'), 'Chapter:17,19')
      ordinary = 0
      // Programmatic close detaches the form before managed cleanup.
      // Explicit invalidation still allows finalizers to read its bounds.
      const byClose = binary === direct, chapterAtRelease = byClose ? ':0:0' : 'Chapter:321:181'
      assert.equal(await session.evaluate('closeBook(' + Number(byClose) + ')'),
        '0|0|0|0|1|1|1|1|1|Map|1|' + chapterAtRelease)
      assert(ordinary >= 3, 'Finalizer property reads must use the closing Window on the ordinary path')
      await session.evaluate(byClose ? 'Scripts.exec("invalidate mapWindow;")' : 'mapWindow.close()')
      assert.equal(await session.evaluate('cleaned.join("|")'), chapterAtRelease + '|' + (byClose ? 'Map:240:120' : ':0:0'))
      await session.idle()
      assert.equal(session.inspectOwnership().windowSources, 0)
    } finally {
      await session.stop()
      assert.equal(session.snapshot().handles, 0)
      assert(Object.values(session.inspectOwnership()).every(count => count === 0))
    }
  })

const windowActions = String.raw`
System.exitOnWindowClose=false;System.exitOnNoWindowStartup=false;
var received=[],left=new Window(),right=new Window(),closing;
left.action=right.action=function(e){
 if(e.type=="onKeyDown")global.received.add(e.key);
 if(e.type=="onTouchDown" || e.type=="onTouchUp")return e;
};
left.visible=right.visible=true;
function windowTouchCheck(){
 global.windowOptionReads=0;
 var a=(left.onTouchDown incontextof right)(&global.windowOptionToken,14);
 var b=right.onTouchUp(1,2,3,4,&global.windowOptionToken);
 return [int(a.target===right),int((&a.x)===(&global.windowOptionToken)),a.y,
  int(a.cx===void),int(a.cy===void),int(a.id===void),b.cx,b.cy,
  int((&b.id)===(&global.windowOptionToken)),global.windowOptionReads].join(",");
}
class RetireOnRead {
 property key {getter(){
  invalidate global.closing;
  global.received.add("closed");
  return 70;
 }}
 property shift {getter(){global.received.add("shift");return 0;}}
}
function postAfterClose(){
 global.received.clear();global.closing=new Window();
 global.closing.action=global.left.action;
 (left.postInputEvent incontextof global.closing)("onKeyDown",new RetireOnRead());
 global.received.add("returned");
 global.right.postInputEvent("onKeyDown",%[key:71,shift:0]);
}
`

for (const binary of [false, true]) for (const native of [true, false]) {
  const mode = `${variant}/${binary ? 'bytecode' : 'source'}/${native ? 'native' : 'legacy'}`
  const factory = native ? create : legacyMethods
  test(mode + ': screen queries log ranked candidates without switching and preserve synchronous script observers',
    { timeout: 60000 }, async t => {
      const systemDisplay = { screenWidth: 480, screenHeight: 320, desktopLeft: 0, desktopTop: 0,
        desktopWidth: 480, desktopHeight: 320, fullscreenWidth: 960, fullscreenHeight: 540 }
      const { session } = await headless({
        'startup.tjs': binary
          ? 'Scripts.compileStorage("fit.tjs","savedata/fit.cjs",false,true,false);Scripts.execStorage("savedata/fit.cjs");'
          : 'Scripts.execStorage("fit.tjs");',
        'fit.tjs': windowOptionSource + String.raw`
System.exitOnWindowClose=false;
var book=new Window(),observedModes=[],currentLine=0,stoppedAt="";
book.setInnerSize(320,240);book.setZoom(5,4);book.visible=true;
Debug.startLogToFile(true);
function inspectMode(line){
 if(line.indexOf("(info)")<0)return;
 if(!observedModes.count){
  currentLine=int(Debug.getLastLog(1).indexOf("Searching best fullscreen")>=0);
  Debug.message("nested-display-message");
 }
 observedModes.add(line.substr(9));
}
function rejectMode(line){
 if(line.indexOf("condition: mode:")>=0)throw new Exception("interrupted report");
}
function queryMode(){
 Debug.addLoggingHandler(inspectMode);
 book.findFullScreenCandidates(320,240,24,0,0);
 Debug.removeLoggingHandler(inspectMode);
 return [currentLine,observedModes.count,book.fullScreen,book.zoomNumer,book.zoomDenom].join(",");
}
function retryMode(){
 Debug.addLoggingHandler(rejectMode);
 try{Window.findFullScreenCandidates(320,240,0,3,0);}catch(e){stoppedAt=e.message;}
 var last=Debug.getLastLog(1);
 Window.findFullScreenCandidates(320,240,0,3,2);
 return stoppedAt+"|"+int(last.indexOf("condition: mode: fsrNoChange")>=0);
}
`,
      }, { systemDisplay, async createRuntime(...args) {
        const runtime = await factory(...args)
        assert.equal(runtime.nativeWindowCandidates, native)
        return runtime
      } })
      try {
        await session.start()
        await session.idle()
        const before = session.snapshot().windows![0]!.view
        const result = await session.evaluate('windowOptionObserve("window-options-screen-mode")')
        assert.equal(result, '1,1,1,0,0')
        const file = session.exportSaves().find(item => item.path === 'savedata/krkr.console.log')
        assert(file)
        const journal = fullscreenJournal(file.bytes, result)
        t.diagnostic(JSON.stringify(journal))
        assert.equal(journal.observed, result)
        assert.equal(fullscreenJournal(Buffer.concat([file.bytes, file.bytes]), result).observed, undefined)
        assert.equal(await session.evaluate('queryMode()'), '1,11,0,5,4')
        assert.equal(await session.evaluate('observedModes[10]'),
          '(info)  Width=960, Height=540, BitsPerPixel=32, ZoomNumer=9, ZoomDenom=4, RankZoomIn=0, RankBPP=8, RankZoomBeauty=2, RankSize=441600')
        assert.deepEqual(session.snapshot().windows![0]!.view.geometry, before.geometry)
        assert.equal(await session.evaluate('retryMode()'), 'interrupted report|1')
        assert.match(await session.evaluate('Debug.getLastLog(1)'), /ZoomNumer=3, ZoomDenom=1,/)
        assert.equal(await session.evaluate('System.screenWidth+","+System.screenHeight'), '480,320')
        // A no-change query must not replace the real automatic/inner fit.
        assert.equal(await session.evaluate('(book.fullScreen=true,book.width+","+book.height)'), '960,540')
        const full = session.snapshot().windows![0]!.view.geometry!
        assert.deepEqual(full.viewport, { x: 120, y: 0, width: 720, height: 540 })
        assert.match(await session.evaluate('Debug.getLastLog(2)'), /Trying screen mode: .*ZoomNumer=9, ZoomDenom=4,/)
        assert(session.setSystemDisplay({ revision: 2, metrics: { ...systemDisplay, fullscreenWidth: 800, fullscreenHeight: 600 } }))
        assert.equal(await session.evaluate('book.width+","+book.height'), '800,600')
        assert.equal(await session.evaluate('(book.fullScreen=false,book.zoomNumer+","+book.zoomDenom)'), '5,4')
      } finally { await session.stop() }
      assert.equal(session.snapshot().handles, 0)
    })

  test(mode + ': Window actions keep property arguments and reject input to a retired receiver', { timeout: 60000 }, async () => {
    const { session, events } = await headless({
      'methods.tjs': windowOptionSource + windowActions,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("methods.tjs","savedata/methods.cjs",false,true,false);Scripts.execStorage("savedata/methods.cjs");'
        : 'Scripts.execStorage("methods.tjs");',
    }, {
      async createRuntime(...args) {
        const runtime = await factory(...args)
        assert.equal(runtime.nativeWindowMethods, native)
        assert.equal(runtime.nativeWindowInput, true)
        return runtime
      },
    })
    try {
      await session.start()
      for (const { id, expected } of windowOptionCases.filter(({ id }) => /^window-options-(raw|action)-/.test(id)))
        assert.equal(await session.evaluate(`windowOptionObserve("${id}")`), expected, id)
      assert.equal(await session.evaluate('windowTouchCheck()'), '1,1,14,1,1,1,3,4,1,0')
      await session.evaluate('postAfterClose()')
      await session.idle()
      assert.equal(await session.evaluate('received.join(",")'), 'closed,shift,returned,71')
      assert.deepEqual(events.filter(e => e.type === 'log' && e.level === 'error'), [])
    } finally {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every(count => count === 0))
    }
  })
  test(mode + ': a ticket bought in one Window queues a route in another and restores the correct KAG caller',
    { timeout: 60000 }, async () => {
      const saveStore = new MemorySaveStore(), coast = binary === native
      const files = {
        ...ticketFiles, 'office.tjs': ticketOffice,
        'startup.tjs': binary
          ? 'Scripts.compileStorage("office.tjs","savedata/office.cjs",false,true,false);Scripts.execStorage("savedata/office.cjs");'
          : 'Scripts.execStorage("office.tjs");',
      }
      for (const restore of [false, true]) {
        const { session, events, logs } = await headless(files, { saveStore, createRuntime: factory })
        try {
          await session.start()
          const click = async (field: string, x: number) => {
            const windowId = Number(await session.evaluate(field)), y = 40
            await session.input({ type: 'move', windowId, x, y, button: 0, shift: 0, clicks: 0 })
            await session.input({ type: 'down', windowId, x, y, button: 0, shift: 8, clicks: 0 })
            await session.input({ type: 'up', windowId, x, y, button: 0, shift: 0, clicks: 1 })
            await session.idle()
          }
          if (restore) {
            assert(logs.includes('ticket-resume:1:PLATFORM'), logs.join('|'))
            assert.equal(await session.evaluate('ticketLog'), '')
          } else {
            assert.equal(await session.evaluate('officeId!=scheduleId && office.__windowId==scheduleId'), '1')
            await click('officeId', coast ? 40 : 120)
            assert(logs.includes(`ticket-saved:${coast ? 65 : 66}:PRSCK:0`), logs.join('|'))
            assert(session.exportSaves().some(file => file.path === 'savedata/rail.ksd' && file.bytes.length > 0))
          }
          assert.equal(await session.evaluate('panel.getMainPixel(24,16)'), String(0xd39230))
          await click('scheduleId', 64)
          assert(logs.includes(`ticket-return:${coast ? 'COAST' : 'HILL'}:0`), logs.join('|'))
          assert.equal(await session.evaluate('panel.getMainPixel(24,16)'), String(coast ? 0x266fa5 : 0x26764e))
          assert.equal(await session.evaluate('ticketReads'), '0')
          assert.deepEqual(events.filter(e => e.type === 'log' && e.level === 'error'), [])
        } finally {
          await session.stop()
          assert.equal(session.snapshot().handles, 0)
          assert(Object.values(session.inspectOwnership()).every(count => count === 0))
        }
      }
    })
}
