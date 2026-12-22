import assert from 'node:assert/strict'
import test from 'node:test'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { chapterWindows, layerControlCases, layerControlSource } from '../helpers/layer-controls.ts'
import { inputRoute, inputScenarios, rejoiningInputRoute, stagedInputRoute } from '../helpers/layer-input-route.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown layer runtime')
const create = await loadHeadlessRuntime(variant)

for (const binary of [false, true]) for (const direct of [false, true])
  test(`${variant}/${binary ? 'compiled' : 'source'}/${direct ? 'direct' : 'ordinary'}: menu operations stay with their actual Layer and Window`, { timeout: 60000 }, async () => {
    const chapter = layerControlSource + chapterWindows
    let identities = 0, ordinary = 0
    const { session } = await headless({
      'controls.tjs': chapter,
      'startup.tjs': 'System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;' + (binary
        ? 'Scripts.compileStorage("controls.tjs","savedata/controls.cjs",false,true,false);Scripts.execStorage("savedata/controls.cjs");'
        : 'Scripts.execStorage("controls.tjs");'),
    }, {
      async createRuntime(handler, control, options) {
        const observe: HostHandler = (operation, args, context) => {
          if (operation === 'Layer.identity') ordinary++
          return handler(operation, args, context)
        }
        if (direct) {
          observe.immediateInteger = handler.immediateInteger
          observe.immediateLayerSet = handler.immediateLayerSet
          observe.immediatePixel = handler.immediatePixel
          observe.immediateState = (operation, id) => {
            if (operation === 'Layer.state') identities++
            return handler.immediateState!(operation, id)
          }
        }
        const runtime = await create(observe, control, options)
        assert.equal(runtime.nativeLayerDrawing, true)
        assert.equal(runtime.nativeLayerInput, true)
        return runtime
      },
    })
    try {
      await session.start()
      for (const row of layerControlCases)
        assert.equal(await session.evaluate(`chapterControlObserve("${row.id}")`), row.expected, row.id)
      identities = ordinary = 0
      await session.evaluate('setupChapters()')
      await session.idle()
      const click = async (owner: string) => {
        const windowId = Number(await session.evaluate(owner + '.__windowId'))
        await session.input({ type: 'move', x: 12, y: 8, button: 0, shift: 0, clicks: 0, windowId })
        await session.input({ type: 'down', x: 12, y: 8, button: 0, shift: 8, clicks: 0, windowId })
        await session.input({ type: 'up', x: 12, y: 8, button: 0, shift: 0, clicks: 1, windowId })
      }
      await click('storyWindow')
      await click('notesWindow')
      assert.equal(await session.evaluate('actions.join(",")'), 'story:story,notes:notes')
      assert.equal(await session.evaluate('int(storyCard.__id==notesCard.__id)'), '1')
      // Do not issue this one-argument call on Windows: the original
      // checks for one argument but unconditionally reads a second.
      assert.equal(await session.evaluate('int(storyCard.onFocus(storyRoot).direction===void)'), '1')
      assert.equal(await session.evaluate('chapterKeys()'), 'down:13:0,return,up:13:0')
      const changes = (await session.evaluate('chapterChanges()')).split(',').map(Number)
      assert.deepEqual(changes.slice(0, 8), [64, 32, -3, -2, 13, 16, 70, 36])
      assert.deepEqual(changes.slice(8, 16), Array(8).fill(1), 'flip, relations, children and per-window focus')
      assert.deepEqual(changes.slice(16, 25), Array(9).fill(1), 'disabling, hiding and modal focus')
      assert.deepEqual(changes.slice(25, 29), [1, 0, 1, 0], 'paint flags and callbacks')
      assert.deepEqual(changes.slice(29), [1, 0, 1, 1], 'reparenting invalidates only its own children cache')
      if (direct) assert(identities > 0)
      else assert(ordinary > 0)
      await session.evaluate('Scripts.exec("invalidate storyCard;invalidate storyBadge;invalidate storyRoot;invalidate storyWindow;")')
      assert.equal(await session.evaluate('[int(isvalid notesCard),notesCard.width,int(notesCard.parent===notesRoot)].join(",")'), '1,70,1')
    } finally {
      await session.stop()
      assert.equal(session.snapshot().handles, 0)
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    }
  })

for (const binary of [false, true]) for (const move of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}: restore the ${move ? 'keyboard' : 'pointed'} KAG route after a nested Layer action`,
    { timeout: 60000 }, async () => {
      const files = { ...inputScenarios, 'crossroads.tjs': inputRoute, 'startup.tjs': binary
        ? 'Scripts.compileStorage("crossroads.tjs","savedata/crossroads.cjs",false,true,false);Scripts.execStorage("savedata/crossroads.cjs");'
        : 'Scripts.execStorage("crossroads.tjs");' }
      const saveStore = new MemorySaveStore()
      for (const restore of [false, true]) {
        const { session, logs } = await headless(files, { saveStore, createRuntime: create })
        try {
          await session.start()
          if (restore) {
            assert.deepEqual(logs.filter(line => line.startsWith('route-')),
              ['route-loaded:TICKET:1', 'route-returned:' + (move ? 'GROVE' : 'PORT') + ':0'])
            assert.equal(await session.evaluate('stampReads'), '0')
            continue
          }
          const windowId = Number(await session.evaluate('routeWin.__windowId'))
          const key = async (key: number) => {
            await session.input({ type: 'keyDown', key, shift: 0, windowId })
            await session.input({ type: 'keyUp', key, shift: 0, windowId })
            await session.idle()
          }
          await session.input({ type: 'down', x: 36, y: 38, button: 0, shift: 8, clicks: 0, windowId })
          await session.input({ type: 'up', x: 36, y: 38, button: 0, shift: 0, clicks: 1, windowId })
          await session.idle()
          assert(logs.includes('route-marked:harbor:M'), logs.join('|'))
          assert.equal(await session.evaluate('routeWin.focusedLayer.name'), 'harbor')
          if (move) await key(39)
          assert.equal(await session.evaluate('routeWin.focusedLayer.name'), move ? 'forest' : 'harbor')
          await key(13)
          assert(logs.includes('route-saved:MKR:0'), logs.join('|'))
          assert.equal(await session.evaluate('routeReturn'), '1')
          assert(session.exportSaves().some(file => file.path === 'savedata/path.ksd' && file.bytes.length > 0))
        } finally {
          await session.stop()
          assert.equal(session.snapshot().handles, 0)
          assert(Object.values(session.inspectOwnership()).every(value => value === 0))
        }
      }
    })

for (const menu of [stagedInputRoute, rejoiningInputRoute])
for (const binary of [false, true]) for (const move of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}: retain a ${menu === stagedInputRoute ? 'staged' : 'rejoined'} modal menu through the cover click and restore ${move ? 'harbor' : 'forest'}`,
    { timeout: 60000 }, async () => {
      const files = { ...inputScenarios, 'menu.tjs': menu, 'startup.tjs': binary
        ? 'Scripts.compileStorage("menu.tjs","savedata/menu.cjs",false,true,false);Scripts.execStorage("savedata/menu.cjs");'
        : 'Scripts.execStorage("menu.tjs");' }
      const saveStore = new MemorySaveStore()
      for (const restore of [false, true]) {
        const { session, logs } = await headless(files, { saveStore, createRuntime: create })
        const trace = () => logs.filter(line => line.startsWith('stage-'))
        try {
          await session.start()
          if (restore) {
            assert.deepEqual(trace(), [`stage-returned:${move ? 'PORT' : 'GROVE'}:0`])
            assert.equal(await session.evaluate('stageSaves'), '0')
            continue
          }
          assert.deepEqual(trace(), ['stage-cover'])
          const windowId = Number(await session.evaluate('stageWin.__windowId'))
          await session.input({ type: 'down', x: 36, y: 38, button: 0, shift: 8, clicks: 0, windowId })
          await session.input({ type: 'up', x: 36, y: 38, button: 0, shift: 0, clicks: 1, windowId })
          await session.idle()
          const shown = ['stage-cover']
          if (menu === rejoiningInputRoute) {
            shown.push('stage-waiting:forest')
            assert.deepEqual(trace(), shown)
            assert.equal(await session.evaluate('stagePanel.parent===null && eastChoice.focused'), '1')
            await session.input({ type: 'keyDown', key: 13, shift: 0, windowId })
            await session.input({ type: 'keyUp', key: 13, shift: 0, windowId })
            await session.idle()
            assert.equal(await session.evaluate('[stageVisits,stageLeaves,stageSaves,int(stagePanel.parent===cover)].join("|")'), '1|0|0|1')
          }
          shown.push('stage-page:forest')
          assert.deepEqual(trace(), shown)
          for (const key of move ? [37, 13] : [13]) {
            await session.input({ type: 'keyDown', key, shift: 0, windowId })
            await session.input({ type: 'keyUp', key, shift: 0, windowId })
            await session.idle()
          }
          assert.deepEqual(trace(), [...shown, 'stage-saved:' + (move ? 'harbor' : 'forest')])
          assert.equal(await session.evaluate('stageSaves'), '1')
          assert(session.exportSaves().some(file => file.path === 'savedata/chapter.ksd' && file.bytes.length > 0))
        } finally {
          await session.stop()
          assert.equal(session.snapshot().handles, 0)
          assert(Object.values(session.inspectOwnership()).every(value => value === 0))
        }
      }
    })

const legacyInput = await loadHeadlessRuntime(variant, module => {
  assert(Reflect.deleteProperty(module, '_krkr_layer_input_version'))
})
const retiringInput = String.raw`
System.exitOnWindowClose=false;System.exitOnNoWindowStartup=false;
var actionWin=new Window(),actionRoot=new Layer(actionWin,null),actionButton;
actionWin.add(actionRoot);
var keyOutcome=0,defaultKeys=0,nestedCalls=0,hitQueries=0;
actionRoot.onKeyDown=function(k,s,p){if(k==13 && !s && p)global.defaultKeys++;};
actionWin.action=function(e){
 if(e.target!==global.actionButton)return;
 if(e.type=="onMouseDown"){
  global.nestedCalls++;
  global.actionRoot.getLayerAt(4,4);
  return 80;
 }
 if(e.type=="onKeyDown"){
  var result=(global.actionRoot.onMouseDown incontextof e.target)(1,2,0,8);
  if(global.keyOutcome==1)throw new Exception("no selection");
  if(global.keyOutcome==2)invalidate global.actionButton;
  if(global.keyOutcome==3)invalidate global.actionWin;
  return result+2;
 }
 if(e.type=="onTouchDown")return [e.x,e.y,int(e.cx===void),int(e.cy===void),int(e.id===void)].join("/");
};
function inputAgain(mode){
 global.defaultKeys=global.nestedCalls=global.hitQueries=0;global.keyOutcome=mode;
 if(actionButton===void || !(isvalid actionButton)){
  global.actionButton=new Layer(actionWin,actionRoot);actionWin.add(actionButton);
  actionButton.hitThreshold=0;actionButton.visible=true;
  actionButton.__id=actionRoot.__id;
  actionButton.onHitTest=function(x,y,hit){
   global.hitQueries++;
   (global.Layer.onHitTest incontextof this)(x,y,true);
  };
 }
 var touch=actionButton.onTouchDown(4,5),answer;
 try{answer=actionButton.onKeyDown(13,0,true);}catch(e){answer=e.message;}
 return [answer,touch,defaultKeys,nestedCalls,hitQueries,int(isvalid actionButton),int(isvalid actionWin)].join("|");
}
`

for (const binary of [false, true]) for (const native of [true, false])
  test(`${variant}/${binary ? 'bytecode' : 'source'}/${native ? 'native' : 'legacy'}: nested input actions can reject a choice or retire the target before Return reaches its parent`,
    { timeout: 60000 }, async () => {
      const { session } = await headless({
        'actions.tjs': retiringInput,
        'startup.tjs': binary
          ? 'Scripts.compileStorage("actions.tjs","savedata/actions.cjs",false,true,false);Scripts.execStorage("savedata/actions.cjs");'
          : 'Scripts.execStorage("actions.tjs");',
      }, {
        async createRuntime(handler, control, options) {
          const runtime = await (native ? create : legacyInput)(handler, control, options)
          assert.equal(runtime.nativeLayerInput, native)
          return runtime
        },
      })
      try {
        await session.start()
        for (const [mode, expected] of [
          [0, '82|4/5/1/1/1|1|1|1|1|1'],
          [1, 'no selection|4/5/1/1/1|0|1|1|1|1'],
          [0, '82|4/5/1/1/1|1|1|1|1|1'],
          [2, '82|4/5/1/1/1|0|1|1|0|1'],
          [3, '82|4/5/1/1/1|0|1|1|0|0'],
        ] as const) assert.equal(await session.evaluate(`inputAgain(${mode})`), expected)
      } finally {
        await session.stop()
        assert.equal(session.snapshot().handles, 0)
        assert(Object.values(session.inspectOwnership()).every(value => value === 0))
      }
    })
