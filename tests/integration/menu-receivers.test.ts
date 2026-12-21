import assert from 'node:assert/strict'
import test from 'node:test'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { AudioClock } from '../helpers/audio.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { returnFiles, returnSource, tripResult } from '../helpers/kag-return-frames.ts'
import { menuReceiverCases, menuReceiverSource } from '../helpers/menu-receivers.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected menu VM')
const createRuntime = await loadHeadlessRuntime(variant)
const boot = (binary: boolean) => binary
  ? 'Scripts.compileStorage("menu.tjs","savedata/menu.cjs",false,true,false);Scripts.execStorage("savedata/menu.cjs");'
  : 'Scripts.execStorage("menu.tjs");'

const story = menuReceiverSource + returnSource + String.raw`
System.exitOnWindowClose=false;
var actions=[],chosen="",popupAnswer=-1;
class TicketCommand {
 var loading,slot;
 function TicketCommand(reopen){loading=reopen;slot=global.System.dataPath+"route.kdt";}
 function action(event){
  global.actions.add(event.type+"/"+event.target.caption+"/"+global.popupAnswer);
  global.routes.remove(event.target);
  invalidate event.target;
  // The action has no other owner. Keep its receiver through script I/O,
  // after the selected menu item has been removed from the live Window.
  global.Scripts.execStorage("chapter.tjs");
  var reader=new global.TripReader();
  global.chosen=loading?global.tripLoad(reader,slot):global.tripSave(reader,slot,true);
  invalidate reader;
  global.actions.add(int(isvalid event.target)+"/"+global.routes.children.count);
 }
}
var win=new Window();win.caption="Journey";win.visible=true;
var routes=new RouteMenu(null,"Chapters"),notes=new RouteMenu(null,"Notes");
var choice=new RouteMenu(new TicketCommand(global.reopen),global.reopen?"Resume":"Save");
notes.add(choice);
var oldOrder=notes.children;
routes.add(choice incontextof notes);
var order=routes.children;
win.menu.add(routes);win.menu.add(notes);
var reorder=new Timer(function(){
 global.reorder.enabled=false;
 global.routes.index=0x20000000000001;
 global.Debug.message("ordered:"+[global.routes.index,global.notes.index,int(global.win.menu.children[0]===global.routes)].join("|"));
},"");reorder.interval=10;
function pickRoute(){
 reorder.enabled=true;
 global.popupAnswer=(notes.popup incontextof routes)(0x100000000,0x10000000a,-4294967316);
 actions.add("returned");
 return popupAnswer;
}
function closeJourney(){invalidate reorder;invalidate win;}
`

for (const binary of [false, true]) {
  const mode = variant + (binary ? '/bytecode' : '/source')
  test(mode + ' MenuItem constructor, receiver, child conversion and registered order agree with the original controls', { timeout: 60000 }, async () => {
    const { session } = await headless({ 'menu.tjs': 'System.exitOnNoWindowStartup=false;\n' + menuReceiverSource,
      'startup.tjs': boot(binary) }, { createRuntime })
    try {
      await session.start()
      const baseline = session.inspectOwnership()
      for (const { id, expression, expected } of menuReceiverCases) {
        assert.equal(await session.evaluate(expression), expected, id)
        await session.idle()
        const after = session.inspectOwnership()
        for (const key of ['menuSources', 'weakOwners', 'modalScopes', 'modalWaits'] as const)
          assert.equal(after[key], baseline[key], id + ' ' + key)
      }
    } finally {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every(n => n === 0))
    }
  })

  test(mode + ' an ownerless menu command can outlive a group or expire before it without holding the script', { timeout: 60000 }, async () => {
    const { session } = await headless({
      'startup.tjs': boot(binary),
      'menu.tjs': String.raw`
System.exitOnNoWindowStartup=false;
var group=new MenuItem(null,"Routes"),registered=new MenuItem(null,"Registered"),cache=group.children;
group.add(registered);
function temporaryChoice(){
 var temporary=new MenuItem();
 temporary.caption="Temporary";group.add(temporary);
 return int(group.children===cache && cache.count==2 && cache[0]===registered && cache[1]===null);
}
function afterChoice(){
 return int(group.children===cache && cache.count==1 && cache[0]===registered);
}
function retainedChoice(){
 var kept=new MenuItem();
 kept.caption="Destination";group.add(kept);
 var result=[int(group.children[1]===null),int(kept.parent===group)];
 invalidate group;
 result.add(int(!(isvalid registered)));result.add(int(isvalid kept));
 result.add(int(kept.parent===null && kept.root===null));result.add(kept.caption);
 invalidate kept;
 return result.join(",");
}
`,
    }, { createRuntime })
    try {
      await session.start()
      const baseline = session.inspectOwnership()
      for (let i = 0; i < 8; i++) {
        assert.equal(await session.evaluate('temporaryChoice()'), '1')
        assert.equal(await session.evaluate('afterChoice()'), '1')
        await session.idle()
        const after = session.inspectOwnership()
        assert.equal(after.menuSources, baseline.menuSources)
        assert.equal(after.weakOwners, baseline.weakOwners)
      }
      assert.equal(await session.evaluate('retainedChoice()'), '1,1,1,1,1,Destination')
      await session.idle()
      assert.equal(session.inspectOwnership().menuSources, 0)
    } finally {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every(n => n === 0))
    }
  })

  for (const hidden of [false, true]) test(mode + (hidden ? '/hidden' : '') +
    ' a reordered popup saves the chosen KAG branch once, then restores it through two returns after reopening', { timeout: 60000 }, async () => {
    const saveStore = new MemorySaveStore()
    let original: Uint8Array | undefined
    for (const reopen of [false, true]) {
      const clock = new AudioClock()
      const { session, events, logs } = await headless({ ...returnFiles,
        'startup.tjs': `var reopen=${reopen};` + boot(binary),
        'menu.tjs': story + (hidden ? 'win.menu.visible=false;routes.visible=false;' : ''),
        'chapter.tjs': 'global.actions.add("chapter");',
      }, { createRuntime, saveStore, now: () => clock.now, schedule: clock.schedule })
      let opened: Promise<string> | undefined
      try {
        await session.start()
        const file = (suffix: string) => session.exportSaves().find(row => row.path === 'savedata/' + suffix)?.bytes
        if (binary) assert.equal(Buffer.from(file('menu.cjs')!).toString('ascii', 0, 4), 'TJS2')
        if (reopen) assert.deepEqual(file('route.kdt'), original)
        assert.equal(await session.evaluate('[int(notes.children===oldOrder),oldOrder.count,int(order[0]===choice),int(choice.root===win.menu)].join("|")'), '1|0|1|1')
        const view = Number(await session.evaluate('choice.__menuId')), parent = Number(await session.evaluate('routes.__menuId'))
        const popup = () => {
          const state = [...events].reverse().find(event => event.type === 'window-menus')
          return state?.type === 'window-menus' ? state.windows[0]?.menus.popup : undefined
        }
        let ended = false
        opened = session.evaluate('pickRoute()')
        void opened.then(() => { ended = true }, () => { ended = true })
        const wait = async (ready: () => boolean) => {
          const deadline = Date.now() + 10000
          while (!ready()) {
            if (ended) assert.fail('Early popup return ' + await opened)
            assert(Date.now() < deadline, JSON.stringify({ logs, ownership: session.inspectOwnership() }))
            await new Promise<void>(resolve => setTimeout(resolve, 1))
          }
        }
        await wait(() => !!popup() && session.inspectOwnership().modalWaits === 1)
        const request = popup()!
        assert.deepEqual([request.id, request.x, request.y, request.flags], [parent, 10, -20, 0])
        if (hidden) {
          const snapshot = [...events].reverse().find(event => event.type === 'window-menus')
          const bar = snapshot?.type === 'window-menus' && snapshot.windows[0]?.menus.root
          assert(bar && !bar.visible && bar.children.find(row => row.id === parent)?.visible === false)
        }
        clock.advance(10)
        await wait(() => logs.includes('ordered:1|0|1') && session.inspectOwnership().modalWaits === 1)
        assert.deepEqual(popup(), request)
        await session.menuClick(view, request)
        assert.equal(await opened, '1')
        await session.idle()
        assert.equal(session.acceptMenuClick(view, request).status, 'ignored')
        assert.equal(await session.evaluate('actions.join("|")'),
          `returned|onClick/${reopen ? 'Resume' : 'Save'}/1|chapter|0/0`)
        assert.equal(await session.evaluate('chosen'), reopen ? tripResult : 's0,p0,s1,p1')
        const saved = file('route.kdt')
        assert(saved)
        assert.equal(Buffer.from(saved).toString('ascii', 0, 8), 'KBAD100\0')
        if (!reopen) original = saved.slice()
        else assert.deepEqual(saved, original)
        await session.evaluate('closeJourney()')
        await session.idle()
        const state = session.inspectOwnership()
        for (const key of ['menuSources', 'eventSources', 'kagParsers', 'modalScopes', 'modalWaits'] as const)
          assert.equal(state[key], 0, key)
      } finally {
        await session.stop()
        await opened?.catch(() => {})
        assert.equal(clock.tasks.size, 0)
        assert(Object.values(session.inspectOwnership()).every(n => n === 0))
      }
    }
  })
}
