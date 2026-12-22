import assert from 'node:assert/strict'
import test from 'node:test'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { kagRewindExpected, kagRewindFiles, kagRewindSource } from '../helpers/kag-rewind.ts'
import { kagRoutingExpected, kagRoutingFiles, kagRoutingSource } from '../helpers/kag-routing.ts'
import { kagMacroSlotExpected, kagMacroSlotFiles, kagMacroSlotSource } from '../helpers/kag-macro-slots.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected VM')
const createRuntime = await loadHeadlessRuntime(variant)

for (const binary of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}: chapter callbacks select dialogue and restore the caller's bookmark across scenario changes`, { timeout: 60000 }, async t => {
    const { session } = await headless({ ...kagRewindFiles, ...kagRoutingFiles, ...kagMacroSlotFiles,
      'rewind.tjs': kagRewindSource + kagRoutingSource + kagMacroSlotSource,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("rewind.tjs","savedata/rewind.cjs",false,true,false);Scripts.execStorage("savedata/rewind.cjs");'
        : 'Scripts.execStorage("rewind.tjs");' }, { createRuntime }), failures: unknown[] = []
    try {
      await session.start()
      for (const [name, expected] of Object.entries(kagMacroSlotExpected))
        await t.test(name, async () => {
          assert.equal(await session.evaluate(`kagMacroSlotObserve("${name}")`), expected)
        })
      for (const [name, expected] of Object.entries(kagRewindExpected))
        assert.equal(await session.evaluate(`kagRewindObserve(${JSON.stringify(name)})`), expected, name)
      for (const [name, expected] of Object.entries(kagRoutingExpected))
        assert.equal(await session.evaluate(`kagRoutingObserve(${JSON.stringify(name)})`), expected, name)
      if (binary) assert.equal(new TextDecoder().decode(session.exportSaves()
        .find((entry) => entry.path === 'savedata/rewind.cjs')!.bytes.subarray(0, 4)), 'TJS2')
    } catch (error) { failures.push(error) }
    try {
      await session.stop()
      assert.equal(session.snapshot().handles, 0)
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    }
    catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'KAG scenario rewind or cleanup failed', { cause: failures[0] })
  })
