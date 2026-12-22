import assert from 'node:assert/strict'
import test from 'node:test'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { layerOrderCases, layerOrderSource } from '../helpers/layer-order.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown layer runtime')
const createRuntime = await loadHeadlessRuntime(variant)

for (const binary of [false, true]) {
  test(`${variant}/${binary ? 'bytecode' : 'source'}: layer depth and callback order across reparenting, paint and input`, async t => {
    const { session } = await headless({
      'order.tjs': layerOrderSource,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("order.tjs","savedata/order.cjs",false,true,false);Scripts.execStorage("savedata/order.cjs");'
        : 'Scripts.execStorage("order.tjs");',
    }, { createRuntime })
    try {
      await session.start()
      for (const { id, expected } of layerOrderCases)
        await t.test(id, async () => {
          assert.equal(await session.evaluate(`layerOrderRun("${id}")`), expected)
        })
      await session.evaluate('layerOrderClose()')
    } finally { await session.stop() }
  })
}
