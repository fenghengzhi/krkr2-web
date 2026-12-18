import test from 'node:test'
import assert from 'node:assert/strict'
import { headless } from '../helpers/headless.ts'
import type { SessionDependencies } from '../../src/engine/session.ts'
import { menuLifetimeScript } from '../helpers/menu-lifetime-script.ts'
import { rebuiltMenuCases, rebuiltMenuSource, returnedCases, returnedObjectSource } from '../helpers/returned-objects.ts'
import { readScript } from '../../src/backends/files/text-codecs.ts'

async function fixture(binary: boolean, extra = '', overrides: Partial<SessionDependencies> = {}) {
  const harness = await headless(
    {
      'startup.tjs': '',
      'menu-lifetime.tjs': menuLifetimeScript + '\n' + extra,
      'gate.tjs': 'menu-lifetime-gate',
    },
    overrides,
  )
  const { session } = harness
  const execute = (source: string) => session.evaluate(`Scripts.exec(${JSON.stringify(source)})`)
  try {
    await session.start()
    if (binary) {
      await session.evaluate(
        'Scripts.compileStorage("menu-lifetime.tjs","savedata/menu-lifetime.cjs",false,true,false)',
      )
      await session.evaluate('Scripts.execStorage("savedata/menu-lifetime.cjs")')
    } else await session.evaluate('Scripts.execStorage("menu-lifetime.tjs")')
    // Native input argument lists use TJSCreateArrayObject's static Array class,
    // separately from global.Array used by the script children literal. The
    // Debug varargs call initializes that class before taking the exact baseline.
    await execute(
      'Debug.getLastLog();var warm=new OwnedMenu();warm.children;invalidate warm;delete global.warm;menuItemDeaths=0;try{throw new Exception("warm");}catch(e){}',
    )
    const baseline = session.inspectOwnership(),
      handles = session.snapshot().handles
    return {
      ...harness,
      execute,
      baseline,
      async restored() {
        await session.idle()
        assert.deepEqual(session.inspectOwnership(), baseline)
        assert.equal(session.snapshot().handles, handles)
      },
    }
  } catch (error) {
    await session.stop()
    throw error
  }
}

for (const binary of [false, true]) {
  const mode = binary ? 'bytecode' : 'source'
  test(`${mode}: menu and script objects survive function return until their slots are reclaimed`, async t => {
    const { session } = await headless({
      'startup.tjs': binary
        ? 'Scripts.compileStorage("objects.tjs","savedata/objects.cjs",false,true,false);Scripts.execStorage("savedata/objects.cjs");'
        : 'Scripts.execStorage("objects.tjs");',
      'objects.tjs': returnedObjectSource,
    })
    t.after(async () => {
      await session.stop()
      assert.equal(session.snapshot().handles, 0)
      assert(Object.values(session.inspectOwnership()).every(count => count === 0))
    })
    await session.start()
    // Materialize the VM's shared Array and exception classes before the
    // ownership snapshot, just as in the repeated-window controls below.
    await session.evaluate('Scripts.exec("Debug.getLastLog();var warm=new OwnedMenu();warm.children;invalidate warm;delete global.warm;menuItemDeaths=0;try{throw new Exception(1);}catch(e){}")')
    await session.idle()
    const baseline = session.inspectOwnership()
    for (const { id, expression, expected } of returnedCases) {
      const observed = await session.evaluate(expression)
      t.diagnostic(JSON.stringify({ mode, id, observed }))
      assert.equal(observed, expected, id)
      await session.idle()
      assert.deepEqual(session.inspectOwnership(), baseline, id)
    }
  })

  for (const { id, expression, expected } of rebuiltMenuCases) {
    test(`${mode}: menu registration and native properties / ${id}`, async t => {
      const f = await fixture(binary, rebuiltMenuSource)
      try {
        const observed = await f.session.evaluate(expression)
        t.diagnostic(JSON.stringify({ mode, id, observed }))
        assert.equal(observed, expected)
        await f.session.evaluate('System.doCompact(clIdle)')
        await f.restored()
      } finally { await f.session.stop() }
    })
  }

  test(`${mode}: menu retry keeps unvisited children after removal and slot reuse in a finalizer`, async () => {
    const f = await fixture(binary, String.raw`
class PruneRoute extends MenuItem {
 function PruneRoute(){super.MenuItem(null,"prune");}
 function finalize(){
  global.menuVisits+="P";
  global.routes.remove(global.later);
 }
}
`)
    try {
      await f.execute(`
var routes=new MenuItem(null),later=new OwnedMenu(null,"later"),prune=new PruneRoute(),bad=new FailingMenu();
routes.add(later);routes.add(prune);routes.add(bad);
routes.remove(later);routes.insert(later,0);
var registered=routes.children,order=registered[0].caption+"|"+registered[1].caption+"|"+registered[2].caption;
menuFail=true;var refused=false;
try{invalidate routes;}catch(e){refused=e.message.indexOf("menu-finalizer-retry")>=0;}
`)
      assert.equal(await f.session.evaluate(
        '[order,refused,menuVisits,int(isvalid routes),int(isvalid prune),int(isvalid bad),' +
        'int(isvalid later),int(later.parent===null),menuItemDeaths].join("|")'),
      'prune|failure|later|1|PF|1|0|1|1|1|0')
      await f.execute('menuFail=false;routes.add(later);')
      assert.equal(await f.session.evaluate(
        '[int(registered===routes.children),registered.count,registered[0].caption,registered[1].caption].join("|")'),
      '1|2|failure|later')
      await f.execute('invalidate routes;')
      assert.equal(await f.session.evaluate('[menuVisits,menuItemDeaths,int(isvalid later),int(isvalid bad)].join("|")'),
        'PFF|1|0|0')
      await f.execute('delete global.routes;delete global.later;delete global.prune;delete global.bad;' +
        'delete global.registered;System.doCompact(clIdle);')
      await f.restored()
    } finally { await f.session.stop() }
  })

  test(
    `${mode}: repeated visible Windows and their menus restore the exact native ownership baseline`,
    { timeout: 60000 },
    async () => {
      const f = await fixture(binary, 'var menuWindowActivations=0;')
      try {
        for (let cycle = 0; cycle < 3; cycle++) {
          await f.execute(
            'System.exitOnWindowClose=false;var win=new Window();' +
              'win.action=function(event){if(event.type=="onActivate")global.menuWindowActivations++;};' +
              'win.visible=true;win.menu.add(new OwnedMenu());',
          )
          // Let the real automatic onActivate input callback run, so this is
          // not merely a constructor/invalidation pair that cancels its event.
          await f.session.idle()
          assert.equal(await f.session.evaluate('menuWindowActivations'), String(cycle + 1))
          assert.equal(f.session.inspectOwnership().windowSources, 1)
          assert.equal(f.session.inspectOwnership().menuSources, 2)
          await f.execute('invalidate win;delete global.win;System.exitOnWindowClose=true;')
          assert.equal(await f.session.evaluate('menuItemDeaths'), String(cycle + 1))
          assert.equal(await f.session.evaluate('System.exitOnWindowClose'), '1')
          await f.restored()
        }
      } finally {
        await f.session.stop()
      }
    },
  )
  test(
    `${mode}: an unreferenced MenuItem releases native state and its action owner`,
    { timeout: 60000 },
    async () => {
      const f = await fixture(binary)
      try {
        await f.execute(
          'var owner=new MenuActionOwner(),item=new OwnedMenu(owner);delete global.owner;',
        )
        assert.equal(await f.session.evaluate('menuOwnerDeaths'), '0')
        assert.equal(f.session.inspectOwnership().menuSources, 1)
        await f.execute('delete global.item;')
        assert.equal(await f.session.evaluate('menuOwnerDeaths+","+menuItemDeaths'), '1,1')
        await f.restored()
      } finally {
        await f.session.stop()
      }
    },
  )
  test(
    `${mode}: Menu children retain items independently of the mutable cached Array`,
    { timeout: 60000 },
    async () => {
      const f = await fixture(binary)
      try {
        await f.execute(
          'var parent=new MenuItem(null);parent.add(new OwnedMenu());var cache=parent.children;cache.clear();',
        )
        assert.equal(await f.session.evaluate('menuItemDeaths+","+parent.children.count'), '0,0')
        await f.execute('delete global.parent;')
        assert.equal(await f.session.evaluate('menuItemDeaths+","+(isvalid cache)'), '1,1')
        await f.execute('delete global.cache;')
        await f.restored()
      } finally {
        await f.session.stop()
      }
    },
  )
  test(
    `${mode}: removing a later child during Menu invalidation removes its pending visit`,
    { timeout: 60000 },
    async () => {
      const f = await fixture(
        binary,
        `
class RemovingMenu extends MenuItem {
  function RemovingMenu(){super.MenuItem(null);}
  function finalize(){global.parent.remove(global.second);}
}
`,
      )
      try {
        await f.execute(
          'var parent=new MenuItem(null),first=new RemovingMenu(),second=new OwnedMenu();parent.add(first);parent.add(second);invalidate parent;',
        )
        assert.equal(
          await f.session.evaluate(
            '(isvalid first)+","+(isvalid second)+","+menuItemDeaths+","+(second.parent===null)',
          ),
          '0,1,0,1',
        )
        await f.execute('delete global.parent;delete global.first;delete global.second;')
        assert.equal(await f.session.evaluate('menuItemDeaths'), '1')
        await f.restored()
      } finally {
        await f.session.stop()
      }
    },
  )
  test(
    `${mode}: reparenting transfers Menu ownership and invalid cached children keep their identity`,
    { timeout: 60000 },
    async () => {
      const f = await fixture(binary)
      try {
        await f.execute(
          'var a=new MenuItem(null),b=new MenuItem(null),child=new OwnedMenu();a.add(child);b.add(child);invalidate a;var cache=b.children;invalidate cache;b.add(new OwnedMenu());',
        )
        assert.equal(
          await f.session.evaluate(
            '(child.parent===b)+","+(isvalid child)+","+(b.children===cache)+","+(isvalid b.children)',
          ),
          '1,1,1,0',
        )
        await f.execute(
          'invalidate b;delete global.a;delete global.b;delete global.child;delete global.cache;',
        )
        assert.equal(await f.session.evaluate('menuItemDeaths'), '2')
        await f.restored()
      } finally {
        await f.session.stop()
      }
    },
  )
  test(
    `${mode}: Menu input ignores a modified children cache and drops an invalidated queued target`,
    { timeout: 60000 },
    async () => {
      let entered!: () => void, finish!: (source: string) => void
      const ready = new Promise<void>((resolve) => {
          entered = resolve
        }),
        gate = new Promise<string>((resolve) => {
          finish = resolve
        })
      const f = await fixture(
        binary,
        'var clicks=0;class ClickMenu extends MenuItem {function ClickMenu(){super.MenuItem(null,"click");}function onClick(){clicks++;}}',
        {
          decodeScript(bytes, mode, encoding) {
            const source = new TextDecoder().decode(bytes)
            if (source === 'menu-lifetime-gate') {
              entered()
              return gate
            }
            return readScript(bytes, mode, encoding)
          },
        },
      )
      try {
        await f.execute(
          'var win=new Window();win.visible=true;var item=new ClickMenu();win.menu.add(item);win.menu.children.clear();',
        )
        const id = Number(await f.session.evaluate('item.__menuId'))
        await f.session.menuClick(id)
        assert.equal(await f.session.evaluate('clicks'), '1')
        const reading = f.session.evaluate('Scripts.execStorage("gate.tjs")')
        await ready
        const click = f.session.menuClick(id)
        finish('invalidate item;delete global.item;')
        await Promise.all([reading, click])
        assert.equal(await f.session.evaluate('clicks'), '1')
        await f.execute('System.exitOnWindowClose=false;invalidate win;delete global.win;')
        await f.restored()
      } finally {
        finish('0;')
        await f.session.stop()
      }
    },
  )
  test(
    `${mode}: an in-flight Menu callback owns its target through host suspension`,
    { timeout: 60000 },
    async () => {
      let entered!: () => void, finish!: (source: string) => void
      const ready = new Promise<void>((resolve) => {
          entered = resolve
        }),
        gate = new Promise<string>((resolve) => {
          finish = resolve
        })
      const f = await fixture(
        binary,
        `
var clicks=0;
class SuspendingMenu extends OwnedMenu {
  function SuspendingMenu(){super.OwnedMenu(null,"click");}
  function onClick(){win.menu.remove(this);delete global.item;Scripts.execStorage("gate.tjs");clicks++;}
}`,
        {
          decodeScript(bytes, mode, encoding) {
            const source = new TextDecoder().decode(bytes)
            if (source === 'menu-lifetime-gate') {
              entered()
              return gate
            }
            return readScript(bytes, mode, encoding)
          },
        },
      )
      try {
        await f.execute(
          'var win=new Window();win.visible=true;var item=new SuspendingMenu();win.menu.add(item);',
        )
        const id = Number(await f.session.evaluate('item.__menuId')),
          before = f.session.inspectOwnership().menuSources
        const click = f.session.menuClick(id)
        await ready
        assert.equal(f.session.inspectOwnership().menuSources, before)
        finish('0;')
        await click
        assert.equal(
          await f.session.evaluate('clicks+","+menuItemDeaths'),
          '1,1',
          f.logs.join('\n'),
        )
        assert.equal(f.session.inspectOwnership().menuSources, before - 1)
        await f.execute('System.exitOnWindowClose=false;invalidate win;delete global.win;')
        await f.restored()
      } finally {
        finish('0;')
        await f.session.stop()
      }
    },
  )
}
