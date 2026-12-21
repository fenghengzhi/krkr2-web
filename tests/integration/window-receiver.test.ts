import assert from 'node:assert/strict'
import test from 'node:test'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { windowOptionCases, windowOptionSource } from '../helpers/window-option-booleans.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown Window runtime')
const create = await loadHeadlessRuntime(variant)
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
function closeBook(){
 book.close();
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
      assert.equal(await session.evaluate('closeBook()'), '0|0|0|0|1|1|1|1|1|Map|1|Chapter:321:181')
      assert(ordinary >= 3, 'Finalizer property reads must use the closing Window on the ordinary path')
      await session.evaluate('mapWindow.close()')
      assert.equal(await session.evaluate('cleaned.join("|")'), 'Chapter:321:181|Map:240:120')
      await session.idle()
      assert.equal(session.inspectOwnership().windowSources, 0)
    } finally {
      await session.stop()
      assert.equal(session.snapshot().handles, 0)
      assert(Object.values(session.inspectOwnership()).every(count => count === 0))
    }
  })
