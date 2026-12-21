import assert from 'node:assert/strict'
import test from 'node:test'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { chapterWindows, layerControlCases, layerControlSource } from '../helpers/layer-controls.ts'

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
