import nodeTest from 'node:test'
import assert from 'node:assert/strict'
import { windowFixture, videoGate } from '../helpers/window-lifetime.ts'
import { HeadlessWindowGeometry } from '../../src/engine/scene/window-geometry.ts'
import type { WindowGeometryRequest } from '../../src/engine/ports/window-geometry.ts'
const test = (name: string, run: () => Promise<void>) => nodeTest(name, { timeout: 60000 }, run)

for (const binary of [false, true]) {
  const mode = binary ? 'bytecode' : 'source'
  test(`${mode}: an unreferenced Window retires without a host callback root`, async () => {
    const f = await windowFixture(binary)
    try {
      await f.execute('makeWindow();')
      assert.equal(f.session.inspectOwnership().windowSources, 1)
      // The Window, its private Dictionary and the independently invalidatable
      // default draw device each have a weak observation.
      assert.equal(f.session.inspectOwnership().weakOwners, f.baseline.weakOwners + 3)
      assert.equal(await f.session.evaluate('win.__windowMenu===null'), '1')
      await f.execute('delete global.win;')
      await f.restored()
      assert.equal(await f.session.evaluate('finalized'), '1')
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: displaying a temporary Window releases its native state`, async () => {
    const f = await windowFixture(binary)
    try {
      assert.equal(await f.session.evaluate('new LifetimeWindow()'), '[TJS object]')
      await f.restored()
      assert.equal(await f.session.evaluate('finalized'), '1')
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: direct Window finalize does not replace native invalidation`, async () => {
    const f = await windowFixture(binary)
    try {
      await f.execute('makeWindow();win.finalize();')
      assert.equal(
        await f.session.evaluate('(isvalid win)+","+win.caption+","+finalized'),
        '1,original,1',
      )
      assert.equal(f.session.inspectOwnership().windowSources, 1)
      await f.execute('invalidate win;invalidate win;delete global.win;')
      await f.restored()
      assert.equal(await f.session.evaluate('finalized'), '2')
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: Window native cleanup reads members after an overridden script finalizer`, async () => {
    const f = await windowFixture(
      binary,
      'class ReadWindow {var owner;function ReadWindow(w){owner=w;}function finalize(){trace=owner.caption+":"+owner.marker+":"+(isvalid owner);managedFinalized++;}}',
    )
    try {
      await f.execute(
        'makeWindow();var item=new ReadWindow(win);win.add(item);win.add(item);invalidate win;',
      )
      assert.equal(
        await f.session.evaluate('trace+","+finalized+","+managedFinalized+","+(isvalid item)'),
        'original:42:1,1,1,0',
      )
      assert.equal(f.session.inspectOwnership().windowSources, 0)
      await f.execute('delete global.item;delete global.win;')
      await f.restored()
    } finally {
      await f.session.stop()
    }
  })
  for (const program of [false, true]) test(`${mode}: managed cleanup reads ${program ? 'detached form defaults during close' : 'committed geometry during invalidation'} without reopening the host`, async () => {
    const geometry = new class extends HeadlessWindowGeometry {
      requests = 0
      retiredIds = new Set<number>()
      override async measure(request: WindowGeometryRequest) {
        assert.equal(this.retiredIds.has(request.windowId), false, 'Retired Window was measured again')
        this.requests++
        return super.measure(request)
      }
      override retire(id: number) { this.retiredIds.add(id); super.retire(id) }
    }()
    const f = await windowFixture(binary, `
var cleanupQueries=0;
class ReadClosingGeometry {
  var owner;
  function ReadClosingGeometry(window){owner=window;}
  function finalize(){
    ${program ? 'owner.close();owner.visible=true;owner.setInnerSize(111,90);owner.setZoom(5,3);owner.setMaskRegion(128);owner.update();' : ''}
    trace=owner.caption+":"+owner.width+","+owner.height+","+owner.innerWidth+","+owner.innerHeight+
      ":"+owner.zoomNumer+"/"+owner.zoomDenom+":"+owner.visible+":"+int(isvalid owner);
    managedFinalized++;
  }
}
`, { windowGeometry: geometry })
    try {
      await f.execute('makeWindow();win.setSize(321,245);win.innerSunken=true;win.setZoom(3,2);win.visible=true;var item=new ReadClosingGeometry(win);win.add(item);')
      await f.execute('win.onCloseQuery=function(){global.cleanupQueries++;};')
      const requests = geometry.requests
      assert(requests > 0, 'Live Window must use the measurement backend')
      await f.execute(program ? 'win.close();' : 'invalidate win;')
      assert.equal(await f.session.evaluate('cleanupQueries'), program ? '1' : '0')
      assert.equal(await f.session.evaluate('trace'), program ? ':0,0,0,0:1/1:0:1' : 'original:321,245,317,241:3/2:1:1')
      assert.equal(await f.session.evaluate('managedFinalized+","+int(isvalid item)+","+int(isvalid win)'), '1,0,0')
      assert.equal(geometry.requests, requests, 'Cleanup must not measure the retired form')
      assert.deepEqual(f.logs, [], 'Cleanup must not swallow a geometry error')
      await f.execute('delete global.item;delete global.win;')
      await f.restored()
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: a failed Window finalizer preserves native state and registered objects for retry`, async () => {
    const f = await windowFixture(binary)
    try {
      await f.execute(
        'makeWindow();var item=new ManagedWindowObject();win.add(item);failWindow=true;try{invalidate win;}catch(e){caught=e.message;}',
      )
      assert.match(await f.session.evaluate('caught'), /window-finalizer/)
      assert.equal(
        await f.session.evaluate(
          '(isvalid win)+","+(isvalid item)+","+win.caption+","+managedFinalized',
        ),
        '1,1,original,0',
      )
      assert.equal(f.session.inspectOwnership().windowSources, 1)
      assert.equal(f.session.inspectOwnership().closingWindows, 0)
      await f.execute('failWindow=false;invalidate win;delete global.win;delete global.item;')
      await f.restored()
      assert.equal(await f.session.evaluate('finalized+","+managedFinalized'), '2,1')
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: Window records a managed finalizer error and continues invalidating registrations`, async () => {
    const f = await windowFixture(
      binary,
      'var failManaged=true;class ThrowingManaged {function finalize(){managedFinalized++;if(failManaged)throw new Exception("managed-finalizer");}}',
    )
    try {
      await f.execute(
        'makeWindow();var first=new ThrowingManaged(),second=new ManagedWindowObject();win.add(first);win.add(second);invalidate win;',
      )
      assert.equal(
        await f.session.evaluate('(isvalid first)+","+(isvalid second)+","+managedFinalized'),
        '1,0,2',
      )
      assert.equal(f.logs.length, 1)
      assert.match(f.logs[0]!, /managed-finalizer/)
      assert.equal(f.session.inspectOwnership().windowSources, 0)
      await f.execute(
        'failManaged=false;invalidate first;delete global.first;delete global.second;delete global.win;',
      )
      await f.restored()
      assert.equal(await f.session.evaluate('managedFinalized'), '3')
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: Window locks add and remove during managed invalidation`, async () => {
    const f = await windowFixture(
      binary,
      'class MutatingManaged {var owner,second,third;function MutatingManaged(w,s,t){owner=w;second=s;third=t;}function finalize(){owner.remove(second);owner.add(third);managedFinalized++;}}',
    )
    try {
      await f.execute(
        'makeWindow();var second=new ManagedWindowObject(),third=new ManagedWindowObject(),first=new MutatingManaged(win,second,third);win.add(first);win.add(second);invalidate win;',
      )
      assert.equal(
        await f.session.evaluate('(isvalid second)+","+(isvalid third)+","+managedFinalized'),
        '0,1,2',
      )
      await f.execute(
        'invalidate third;delete global.first;delete global.second;delete global.third;delete global.win;',
      )
      await f.restored()
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: Window.remove releases the registered object's final ownership`, async () => {
    const f = await windowFixture(binary)
    try {
      await f.execute(
        'makeWindow();var item=new ManagedWindowObject();win.add(item);delete global.item;',
      )
      assert.equal(await f.session.evaluate('managedFinalized'), '0')
      await f.execute('win.remove(win.__windowObjects[0]);')
      assert.equal(
        await f.session.evaluate('managedFinalized+","+win.__windowObjects.count'),
        '1,0',
      )
      await f.execute('delete global.win;')
      await f.restored()
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: a removed external object remains valid when its Window closes`, async () => {
    const f = await windowFixture(binary)
    try {
      await f.execute(
        'makeWindow();var item=new ManagedWindowObject();win.add(item);win.remove(item);win.remove(item);invalidate win;',
      )
      assert.equal(await f.session.evaluate('(isvalid item)+","+managedFinalized'), '1,0')
      await f.execute('delete global.item;delete global.win;')
      await f.restored()
      assert.equal(await f.session.evaluate('managedFinalized'), '1')
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: Window registration distinguishes closures bound to different receivers`, async () => {
    const f = await windowFixture(binary, 'function bound(){return this.marker;}')
    try {
      await f.execute(
        'makeWindow();var a=%[marker:1],b=%[marker:2],first=bound incontextof a,second=bound incontextof b;win.add(first);win.add(second);win.add(first);',
      )
      assert.equal(await f.session.evaluate('win.__windowObjects.count'), '2')
      await f.execute('win.remove(first);')
      assert.equal(
        await f.session.evaluate('win.__windowObjects.count+","+win.__windowObjects[0]()'),
        '1,2',
      )
      await f.execute(
        'win.remove(second);delete global.first;delete global.second;delete global.a;delete global.b;delete global.win;',
      )
      await f.restored()
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: a bound registration releases its context before the next chapter finalizes`, async () => {
    const f = await windowFixture(binary)
    try {
      for (let i = 0; i < 8; i++) {
        await f.execute('makeWindow();registerChapter(win);System.doCompact(clIdle);')
        assert.equal(await f.session.evaluate('windowReleaseOrder+":"+win.__windowObjects.count'), ':2')
        await f.execute('System.doCompact(clIdle);' + (i % 2 ? 'invalidate win;delete global.win;' : 'delete global.win;'))
        assert.equal(await f.session.evaluate('windowReleaseOrder'), 'item,context,next')
        await f.restored()
      }
    } finally { await f.session.stop() }
  })
  test(`${mode}: an error releasing the bound context is logged before the next registration`, async () => {
    const f = await windowFixture(binary, String.raw`
class FailingContext {
  function finalize(){global.windowReleaseOrder+="failure,";throw new Exception("chapter-release-error");}
}
function hookChapter(w){
  var item=new RegisteredItem(),ctx=new FailingContext();
  w.add(item incontextof ctx);
  w.add(new NextChapter());
}
`)
    try {
      await f.execute('makeWindow();hookChapter(win);System.doCompact(clIdle);')
      assert.equal(await f.session.evaluate('windowReleaseOrder'), '')
      await f.execute('invalidate win;delete global.win;')
      assert.equal(await f.session.evaluate('windowReleaseOrder'), 'item,failure,next')
      assert.equal(f.logs.filter(line => line.includes('chapter-release-error')).length, 1)
      await f.restored()
    } finally { await f.session.stop() }
  })
  test(`${mode}: lazy Window menu preserves identity and releases its host callback root`, async () => {
    const f = await windowFixture(binary)
    try {
      await f.execute('makeWindow();var menu=win.menu;')
      assert.equal(await f.session.evaluate('win.menu===menu'), '1')
      await f.execute('invalidate menu;delete global.menu;delete global.win;')
      await f.restored()
      assert.equal(await f.session.evaluate('finalized'), '1')
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: a live Menu action owner deliberately keeps its Window alive`, async () => {
    const f = await windowFixture(binary)
    try {
      await f.execute('makeWindow();var menu=win.menu;delete global.win;')
      assert.equal(await f.session.evaluate('finalized'), '0')
      assert.equal(f.session.inspectOwnership().windowSources, 1)
      await f.execute('invalidate menu;delete global.menu;')
      await f.restored()
      assert.equal(await f.session.evaluate('finalized'), '1')
    } finally {
      await f.session.stop()
    }
  })
  for (const pending of ['resize', 'input'])
    test(`${mode}: pending native ${pending} does not keep a Window alive`, async () => {
      const f = await windowFixture(binary)
      try {
        await f.execute(
          'System.eventDisabled=true;makeWindow();' +
            (pending === 'resize'
              ? 'win.setInnerSize(100,80);'
              : 'win.postInputEvent("onKeyDown",%[key:65]);') +
            'delete global.win;',
        )
        await f.restored()
        assert.equal(await f.session.evaluate('finalized+","+calls'), '1,0')
        await f.execute('System.eventDisabled=false;')
        await f.restored()
        assert.equal(await f.session.evaluate('calls'), '0')
      } finally {
        await f.session.stop()
      }
    })
  test(`${mode}: a resize callback can release the last Window reference`, async () => {
    const f = await windowFixture(binary)
    try {
      await f.execute(
        'makeWindow();win.onResize=dropWindow incontextof win;win.setInnerSize(100,80);',
      )
      await f.restored()
      assert.equal(await f.session.evaluate('finalized+","+calls'), '1,1')
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: an input callback owns its receiver only for delivery`, async () => {
    const f = await windowFixture(binary)
    try {
      await f.execute('makeWindow();win.visible=true;win.onKeyDown=dropWindow incontextof win;')
      await f.session.input({ type: 'keyDown', key: 65, shift: 0 })
      await f.restored()
      assert.equal(await f.session.evaluate('finalized+","+calls'), '1,1')
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: retiring Window cleanup cannot close a replacement created by a managed finalizer`, async () => {
    const f = await windowFixture(
      binary,
      'class Replacer {function finalize(){global.replacement=new LifetimeWindow();replacement.caption="replacement";replacement.visible=true;trace=win.caption;}}',
    )
    try {
      await f.execute('makeWindow();win.add(new Replacer());invalidate win;delete global.win;')
      assert.equal(
        await f.session.evaluate('trace+","+replacement.caption+","+replacement.visible'),
        'original,replacement,1',
      )
      assert.equal(f.session.snapshot().title, 'replacement')
      assert.equal(f.session.inspectOwnership().windowSources, 1)
      await f.execute('invalidate replacement;delete global.replacement;')
      await f.restored()
      assert.equal(await f.session.evaluate('finalized'), '2')
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: Window primaryLayer is read-only and external Layer lifetime is independent`, async () => {
    const f = await windowFixture(binary)
    try {
      await f.execute('makeWindow();var layer=new Layer(win,null);')
      assert.equal(await f.session.evaluate('win.primaryLayer===layer'), '1')
      await f.execute('try{win.primaryLayer=null;}catch(e){caught=e.message;}')
      assert.notEqual(await f.session.evaluate('caught'), '')
      await f.execute('invalidate win;delete global.win;')
      assert.equal(await f.session.evaluate('isvalid layer'), '1')
      assert.equal(f.session.snapshot().layers, 1)
      await f.execute('invalidate layer;delete global.layer;')
      await f.restored()
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: old Window layers are excluded from the replacement's drawing and input`, async () => {
    const f = await windowFixture(
      binary,
      'function oldPointer(){trace="old";}function newPointer(){trace="new";}',
    )
    try {
      await f.execute(
        'makeWindow();win.visible=true;var oldLayer=new Layer(win,null);oldLayer.fillRect(0,0,32,32,0xffff0000);invalidate win;delete global.win;makeWindow();win.visible=true;var newLayer=new Layer(win,null);newLayer.fillRect(0,0,32,32,0xff0000ff);',
      )
      const id = Number(await f.session.evaluate('newLayer.__id'))
      assert.deepEqual(
        f.frames().map((layer) => layer.id),
        [id],
      )
      assert.equal(await f.session.evaluate('win.primaryLayer===newLayer'), '1')
      await f.execute('oldLayer.onMouseDown=oldPointer;newLayer.onMouseDown=newPointer;')
      await f.session.input({ type: 'down', x: 1, y: 1, button: 0, shift: 0, clicks: 1 })
      assert.equal(await f.session.evaluate('trace'), 'new')
      await f.execute(
        'oldLayer.onHitTest=function(){throw new Exception("Retired Window received hit test");};newLayer.releaseCapture();newLayer.hitType=htProvince;trace="";',
      )
      await f.session.input({ type: 'down', x: 1, y: 1, button: 0, shift: 0, clicks: 1 })
      assert.equal(await f.session.evaluate('trace'), '')
      await f.execute(
        'invalidate oldLayer;delete global.oldLayer;invalidate newLayer;delete global.newLayer;delete global.win;',
      )
      await f.restored()
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: failed construction preserves the primary error and unregisters native Window state`, async () => {
    const f = await windowFixture(binary)
    try {
      await f.execute(
        'failConstruct=true;failWindow=true;try{makeWindow();}catch(e){caught=e.message;}',
      )
      assert.match(await f.session.evaluate('caught'), /window-constructor/)
      assert.doesNotMatch(await f.session.evaluate('caught'), /window-finalizer/)
      await f.restored()
      await f.execute('failConstruct=false;failWindow=false;makeWindow();delete global.win;')
      await f.restored()
    } finally {
      await f.session.stop()
    }
  })
  test(`${mode}: Window invalidation waits for video closure before managed finalizers`, async () => {
    const f = await windowFixture(
      binary,
      'class MediaCheck {function finalize(){trace=movie.__videoStatus+":"+win.caption+":"+(isvalid win);Debug.message("managed-after-video");}}',
    )
    const gate = videoGate()
    let ending: Promise<string> | undefined,
      settled = false
    try {
      await f.execute(
        'makeWindow();var movie=new VideoOverlay(win);movie.open("movie.mp4");movie.play();win.add(new MediaCheck());',
      )
      f.video.nextClose = gate
      ending = f.execute('invalidate win;').then((result) => {
        settled = true
        return result
      })
      await Promise.race([
        gate.entered,
        ending.then(() => {
          throw new Error('Video close did not wait')
        }),
      ])
      assert.equal(settled, false)
      assert.equal(f.session.inspectOwnership().closingWindows, 1)
      assert.equal(f.logs.includes('managed-after-video'), false)
      gate.release()
      await ending
      assert.equal(await f.session.evaluate('trace'), 'unload:original:1')
      assert.equal(f.video.movies.size, 0)
      await f.execute('delete global.movie;delete global.win;')
      await f.restored()
    } finally {
      gate.release()
      await ending
      await f.session.stop()
    }
  })
  test(`${mode}: stopping live Windows disposes host state once`, async () => {
    const f = await windowFixture(binary)
    await f.execute('makeWindow();var menu=win.menu;var layer=new Layer(win,null);')
    await f.session.stop()
    f.stopped()
    await f.session.stop()
    f.stopped()
  })
}
