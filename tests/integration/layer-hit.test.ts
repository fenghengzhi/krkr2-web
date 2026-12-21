import assert from 'node:assert/strict'
import test from 'node:test'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { WatchClock } from '../helpers/watch-clock.ts'
import { choiceMenuSource, layerHitCases, layerHitSource } from '../helpers/layer-hit.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown layer runtime')
const create = await loadHeadlessRuntime(variant)

const menu = String.raw`
System.exitOnWindowClose=false;System.exitOnNoWindowStartup=false;
var win=new Window();win.setInnerSize(160,80);win.visible=true;
var root=new Layer(win,null);win.add(root);root.setSize(160,80);
` + layerHitSource + choiceMenuSource

for (const binary of [false, true]) for (const direct of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}/${direct ? 'direct' : 'ordinary'}: menu edits defer hover until the next pointer event or slow check`, { timeout: 60000 }, async t => {
    const clock = new WatchClock()
    let lookups = 0, slow = 0
    const stored = new Set<string>(), ordinary = new Set<string>()
    const { session } = await headless({
      'choice.tjs': menu,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("choice.tjs","savedata/choice.cjs",false,true,false);Scripts.execStorage("savedata/choice.cjs");'
        : 'Scripts.execStorage("choice.tjs");',
    }, {
      now: clock.now, schedule: clock.schedule,
      createRuntime(handler, control, options) {
        const observe: HostHandler = (operation, args, context) => {
          if (operation === 'Layer.identity') slow++
          if (operation === 'Layer.set') ordinary.add(String(args[1]))
          return handler(operation, args, context)
        }
        if (direct) {
          observe.immediateInteger = handler.immediateInteger
          observe.immediateLayerSet = (id, key, value) => {
            const committed = handler.immediateLayerSet!(id, key, value)
            if (committed) stored.add(key)
            return committed
          }
          observe.immediateState = (operation, id) => {
            if (operation === 'Layer.state') lookups++
            return handler.immediateState!(operation, id)
          }
        }
        return create(observe, control, options)
      },
    })
    try {
      await session.start()
      const read = (expression: string) => session.evaluate(expression)
      const windowId = Number(await read('win.__windowId'))
      const move = (x: number) => session.input({ type: 'move', x, y: 30, button: 0, shift: 0, clicks: 0, windowId })
      const click = async (x: number) => {
        await move(x)
        await session.input({ type: 'down', x, y: 30, button: 0, shift: 8, clicks: 0, windowId })
        await session.input({ type: 'up', x, y: 30, button: 0, shift: 0, clicks: 1, windowId })
      }
      await move(40)
      assert.equal(await read('menuMoves.join(",")'), '+card')
      assert.equal(await read('menuEdit()'), 'card|1|256|0|0|0|1|0|0|16|0|0|0')
      assert.equal(await read('root.getLayerAt(40,30).name'), 'base')
      assert.equal(await read('menuMoves.count'), '0')
      await move(41)
      assert.equal(await read('menuMoves.join(",")'), '-card,+base')
      assert.equal(await read('menuReveal()'), 'card|base')
      assert.equal(await read('menuMoves.count'), '0')
      clock.at(1050)
      await session.idle()
      // The last position was (41,30), one pixel beside the revealed
      // province point. A real move to (40,30) will enter the card below.
      assert.equal(await read('menuMoves.count'), '0')
      await click(40)
      await click(85)
      assert.equal(await read('menuClicks.join(",")'), 'card,base')
      assert.equal(await read('menuMoves.join(",")'), '-base,+card,-card,+base')
      const observed: Record<string, string> = {}
      for (const { id } of layerHitCases) observed[id] = await read(`choiceHitObserve("${id}")`)
      t.diagnostic(JSON.stringify({ observed, lookups, slow, stored: [...stored], ordinary: [...ordinary] }))
      assert.deepEqual(observed, Object.fromEntries(layerHitCases.map(({ id, expected }) => [id, expected])))
      const settings = ['face', 'hitThreshold', 'hitType', 'holdAlpha', 'imageModified', 'joinFocusChain', 'showParentHint']
      for (const key of ['order', 'absolute', 'absoluteOrderMode', 'name', 'visible']) assert(ordinary.has(key), key)
      if (direct) {
        assert(lookups > 0)
        assert.deepEqual([...stored].sort(), settings)
      } else {
        assert(slow > 0)
        for (const key of settings) assert(ordinary.has(key), key)
      }
    } finally {
      await session.stop()
      assert.equal(session.snapshot().handles, 0)
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    }
  })
