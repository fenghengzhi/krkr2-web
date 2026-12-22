import assert from 'node:assert/strict'
import test from 'node:test'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { sessionTransitionChecks, sessionTransitionFiles } from '../helpers/session-transition-options.ts'
import { postcardFiles, postcardSource } from '../helpers/transition-postcards.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected transition VM')
const create = await loadHeadlessRuntime(variant)
const legacy = await loadHeadlessRuntime(variant, module => {
  assert(Reflect.deleteProperty(module, '_krkr_layer_transitions_version'))
})

for (const binary of [false, true]) for (const path of ['direct', 'ordinary', 'legacy']) {
  test(`${variant}/${binary ? 'bytecode' : 'source'}/${path}: Layer transition options preserve getter order, native errors and the active owner`, { timeout: 60000 }, async () => {
    let sourceLookups = 0, directReads = 0
    const { session, events } = await headless(sessionTransitionFiles(binary), {
      async createRuntime(handler, control, options) {
        const observe: HostHandler = (name, args, context) => {
          if (name === 'Layer.transitionSource') sourceLookups++
          return handler(name, args, context)
        }
        if (path === 'direct') observe.immediateState = (name, id) => {
          if (name === 'Layer.state') directReads++
          return handler.immediateState!(name, id)
        }
        const runtime = await (path === 'legacy' ? legacy : create)(observe, control, options)
        assert.equal(runtime.nativeLayerTransitions, path !== 'legacy')
        return runtime
      },
    })
    const failures: unknown[] = []
    try {
      await session.start()
      for (const { call, expected } of sessionTransitionChecks)
        assert.equal(await session.evaluate(call), expected, call)
      if (path === 'direct') assert(directReads > 0)
      else assert(sourceLookups > 0)
      await session.evaluate('transitionOptionClose()')
      await session.idle()
      assert.deepEqual(events.filter((event) => event.type === 'log' && event.level === 'error'), [])
    } catch (error) { failures.push(error) }
    try {
      await session.stop()
      assert.equal(session.snapshot().handles, 0)
      assert(Object.values(session.inspectOwnership()).every(count => count === 0))
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Transition options and cleanup failed', { cause: failures[0] })
  })
}

for (const binary of [false, true]) for (const manual of [true, false]) {
  test(`${variant}/${binary ? 'bytecode' : 'source'}/${manual ? 'stop' : 'clock'}: finish the postcard and resume its KAG call`, { timeout: 60000 }, async () => {
    const saveStore = new MemorySaveStore()
    const files = { ...postcardFiles, 'album.tjs': postcardSource, 'startup.tjs': binary
      ? 'Scripts.compileStorage("album.tjs","savedata/album.cjs",false,true,false);Scripts.execStorage("savedata/album.cjs");'
      : 'Scripts.execStorage("album.tjs");' }
    for (const restore of [false, true]) {
      const { session, logs, events } = await headless(files, { saveStore, createRuntime: create })
      try {
        await session.start()
        const windowId = Number(await session.evaluate('albumWindow.__windowId'))
        const click = async (x: number, y: number) => {
          await session.input({ type: 'move', x, y, button: 0, shift: 0, clicks: 0, windowId })
          await session.input({ type: 'down', x, y, button: 0, shift: 8, clicks: 0, windowId })
          await session.input({ type: 'up', x, y, button: 0, shift: 0, clicks: 1, windowId })
          await session.idle()
        }
        if (!restore) {
          assert(logs.includes('postcard-open'))
          await click(32, 60)
          assert(logs.includes('postcard-middle:T:0'), logs.join('|'))
          assert.equal(await session.evaluate('afternoon.visible && !evening.visible'), '1')
          assert(!session.exportSaves().some(file => file.path === 'savedata/quay.ksd'))
          await click(manual ? 32 : 132, 60)
          assert(logs.includes('postcard-saved:QUAY:1'), logs.join('|'))
          assert(session.exportSaves().some(file => file.path === 'savedata/quay.ksd' && file.bytes.length))
          await session.evaluate('afternoon.stopTransition()')
        } else assert(logs.includes('postcard-loaded:1:QUAY'), logs.join('|'))
        assert.equal(await session.evaluate('postcardCompletions'), restore ? '0' : '1')
        assert.equal(await session.evaluate('!afternoon.visible && evening.visible'), '1')
        await click(130, 30)
        assert(logs.includes('postcard-return:LIGHTHOUSE:0'), logs.join('|'))
        assert.deepEqual(events.filter(e => e.type === 'log' && e.level === 'error'), [])
      } finally {
        await session.stop()
        assert.equal(session.snapshot().handles, 0)
        assert.equal(session.snapshot().bitmapBytes, 0)
        assert(Object.values(session.inspectOwnership()).every(value => value === 0))
      }
    }
  })
}
