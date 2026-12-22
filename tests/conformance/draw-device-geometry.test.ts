import nodeTest from 'node:test'
import assert from 'node:assert/strict'
import { headless } from '../helpers/headless.ts'
import type { FrameLayer, FrameProjection } from '../../src/engine/ports/graphics.ts'
import type { InputView } from '../../src/engine/ports/input.ts'

const test = (name: string, run: () => Promise<void>) => nodeTest(name, { timeout: 60000 }, run)
const source = String.raw`
System.exitOnWindowClose=false;
var win=new Window();win.setInnerSize(160,120);win.setLayerPos(3,-3);win.setZoom(1,2);win.visible=true;
var root=new Layer(win,null);root.setSize(101,103);root.fillRect(0,0,101,103,0xff203040);
var child=new Layer(win,root);child.setPos(10,6);child.setSize(40,40);child.visible=true;
child.fillRect(0,0,40,40,0xff90a0b0);
function project(){
  root.setCursorPos(45,50);root.focusable=true;root.focus();
  root.setAttentionPos(45,50);root.useAttention=true;
  return [root.cursorX,root.cursorY].join(",");
}
function addSecondary(){
  System.setArgument("-webmultiroot","yes");
  var second=new Layer(win,null);second.setSize(70,80);second.fillRect(0,0,70,80,0xffff0000);
  global.hitTrace=[];
  second.onClick=function(x,y){global.hitTrace.add("secondary");};
  child.onClick=function(x,y){global.hitTrace.add("displayed");};
  global.savedSecondary=second;
  return second.__id;
}
function tiny(){child.parent=null;root.setSize(1,1);win.setLayerPos(0,0);win.setZoom(1,65536);root.setCursorPos(1,1);return [root.cursorX,root.cursorY].join(",");}
function swapPrimary(){
  global.replacement=new Layer(win,root);replacement.setSize(75,77);replacement.fillRect(0,0,75,77,0xff406080);
  // Exchange is a native internal operation, exposed through transition
  // completion. Keep matching image sizes while testing different Layer sizes.
  replacement.setImageSize(101,103);
  root.beginTransition("crossfade",false,replacement,%[time:1000,selfupdate:true]);
  root.stopTransition();
  return win.primaryLayer===replacement;
}
function moveReplacement(){replacement.setCursorPos(20,20);return [replacement.cursorX,replacement.cursorY].join(",");}
`

async function fixture(binary: boolean) {
  const frames: { layers: Pick<FrameLayer, 'id' | 'x' | 'y' | 'width' | 'height' | 'clip'>[]
    width: number; height: number; projection?: FrameProjection }[] = []
  const f = await headless({ 'startup.tjs': '', 'device-geometry.tjs': source }, {
    renderer: {
      present(layers, width, height, _window, projection) {
        frames.push({ width, height, projection: projection && { ...projection },
          layers: layers.map(({ id, x, y, width, height, clip }) => ({ id, x, y, width, height, clip: { ...clip } })) })
      },
      dispose() {},
    },
  })
  try {
    await f.session.start()
    if (binary) {
      await f.session.evaluate('Scripts.compileStorage("device-geometry.tjs","savedata/device-geometry.cjs",false,true,false)')
      await f.session.evaluate('Scripts.execStorage("savedata/device-geometry.cjs")')
    } else await f.session.evaluate('Scripts.execStorage("device-geometry.tjs")')
    await f.session.idle()
    const windowId = Number(await f.session.evaluate('win.__windowId'))
    return {
      ...f, frames,
      async run(name: string) {
        const result = await f.session.evaluate(`${name}()`)
        await f.session.idle()
        return result
      },
      view(): InputView {
        for (let i = f.events.length - 1; i >= 0; i--) {
          const event = f.events[i]!
          if (event.type === 'window-input' && event.windowId === windowId) return event.input
        }
        throw new Error('Missing projected Window input view')
      },
      async stop() {
        await f.session.stop()
        assert.equal(f.session.snapshot().handles, 0)
        assert.equal(f.session.snapshot().bitmapBytes, 0)
        assert(Object.values(f.session.inspectOwnership()).every((value) => value === 0))
      },
    }
  } catch (error) {
    try { await f.session.stop() }
    catch (cleanup) { throw new AggregateError([error, cleanup], 'Drawing fixture startup and cleanup failed') }
    throw error
  }
}

for (const binary of [false, true]) {
  const mode = binary ? 'bytecode' : 'source'

  test(`${mode}: rendered geometry, script cursor and attention share the native rounded destination`, async () => {
    const f = await fixture(binary)
    try {
      const { layers, projection, width, height } = f.frames.at(-1)!
      assert.deepEqual([width, height], [160, 120])
      // The renderer composites the primary at its original size first.
      assert.deepEqual(layers.map(layer => [layer.x, layer.y, layer.width, layer.height]),
        [[0, 0, 101, 103], [10, 6, 40, 40]])
      assert.deepEqual(layers[0]!.clip, { x: 0, y: 0, width: 101, height: 103 })
      assert.deepEqual(layers[1]!.clip, { x: 10, y: 6, width: 40, height: 40 })
      // Win32 MulDiv(101,1,2)=51, MulDiv(103,1,2)=52 and origin=(2,-2).
      assert(projection)
      assert.deepEqual(projection, { x: 2, y: -2, width: 51, height: 52, sourceWidth: 101, sourceHeight: 103, smooth: true })
      const { x, y, width: w, height: h, sourceWidth, sourceHeight } = projection, child = layers[1]!
      assert.deepEqual([Math.max(0, x), Math.max(0, y), Math.min(width, x + w), Math.min(height, y + h)], [2, 0, 53, 50])
      assert.equal(x + child.x * w / sourceWidth, 2 + 510 / 101)
      assert.equal(y + child.y * h / sourceHeight, -2 + 312 / 103)
      assert.equal(child.width * w / sourceWidth, 2040 / 101)
      assert.equal(child.height * h / sourceHeight, 2080 / 103)
      // Forward integer projection loses subpixel position: (45,50)->(22,25)
      // in PaintBox pixels. Reverse projection returns primary (43,49).
      assert.equal(await f.run('project'), '43,49')
      const view = f.view()
      assert(view.virtualCursor)
      assert(view.attention)
      assert.deepEqual([view.virtualCursor.x, view.virtualCursor.y], [24, 23])
      assert.deepEqual([view.attention.x, view.attention.y], [24, 23])
    } finally { await f.stop() }
  })

  test(`${mode}: physical clicks and rendered frames use the displayed manager while explicit queries address their owner`, async () => {
    const f = await fixture(binary)
    try {
      const before = structuredClone(f.frames.at(-1))
      await f.run('addSecondary')
      assert.equal(await f.session.evaluate('savedSecondary.width'), '70')
      assert.deepEqual(f.frames.at(-1), before)
      assert.equal(await f.session.evaluate('int(savedSecondary.getLayerAt(40,32)===savedSecondary)+","+int(root.getLayerAt(40,32)===child)'), '1,1')
      await f.session.click(22, 14)
      assert.equal(await f.session.evaluate('hitTrace.join(",")'), 'displayed')
      assert.equal(await f.run('project'), '43,49')
      assert.deepEqual([f.view().virtualCursor!.x, f.view().virtualCursor!.y], [24, 23])
    } finally { await f.stop() }
  })

  test(`${mode}: a destination rounded to zero has no drawable area and integer cursor projection remains defined`, async () => {
    const f = await fixture(binary)
    try {
      assert.equal(await f.run('tiny'), '0,0')
      assert.deepEqual(f.frames.at(-1)?.layers, [])
      assert.equal(f.frames.at(-1)?.projection, undefined)
      assert.deepEqual([f.view().virtualCursor!.x, f.view().virtualCursor!.y], [0, 0])
    } finally { await f.stop() }
  })

  test(`${mode}: exchanging a primary Layer preserves its manager's display priority over an older secondary Layer`, async () => {
    const f = await fixture(binary)
    try {
      await f.run('addSecondary')
      assert.equal(await f.run('swapPrimary'), '1')
      assert.equal(await f.session.evaluate('savedSecondary.__id<replacement.__id'), '1')
      const id = Number(await f.session.evaluate('replacement.__id')),
        frame = f.frames.at(-1)!
      assert.equal(frame.layers[0]!.id, id)
      const layer = frame.layers[0]!
      assert.deepEqual([layer.x, layer.y, layer.width, layer.height], [0, 0, 75, 77])
      assert.deepEqual(frame.projection, { x: 2, y: -2, width: 38, height: 39, sourceWidth: 75, sourceHeight: 77, smooth: true })
      assert.equal(await f.run('moveReplacement'), '19,19')
      assert.deepEqual([f.view().virtualCursor!.x, f.view().virtualCursor!.y], [12, 8])
    } finally { await f.stop() }
  })
}
