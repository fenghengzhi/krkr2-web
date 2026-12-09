import assert from 'node:assert/strict'
import test from 'node:test'
import { headless } from '../helpers/headless.ts'
import { layerAlphaRows, layerAlphaSource, additiveFrameMismatch } from '../helpers/layer-alpha-rows.ts'
import { selectSoftwareFrame } from '../helpers/software-frame.ts'
import type { Pixels } from '../../src/engine/ports/graphics.ts'

for (const binary of [false, true]) {
  test(`${binary ? 'bytecode' : 'source'}: captured layers and direct rectangle blits retain stock alpha-row colors and masks`, async () => {
    const observed: { frame?: Pixels } = {}
    const { session } = await headless({
      'alpha.tjs': layerAlphaSource,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("alpha.tjs","savedata/alpha.cjs",false,true,false);Scripts.execStorage("savedata/alpha.cjs");'
        : 'Scripts.execStorage("alpha.tjs");',
    }, { renderer: { present(layers, width, height) {
      if (width === 320 && height === 112 && layers.length === 1) {
        const pixels = layers[0]!.pixels; observed.frame = { ...pixels, data: pixels.data.slice() }
      }
    }, dispose() {} } })
    try {
      await session.start()
      for (const { id, expected } of layerAlphaRows)
        assert.equal(await session.evaluate(`layerAlphaRun("${id}")`), expected, id)
      await session.evaluate('layerAdditiveMenu()')
      await selectSoftwareFrame(session, 'addGameWindow')
      const windowId = Number(await session.evaluate('addGameWindow.__windowId'))
      for (let phase = 0; phase < 4; phase++) {
        if (phase) {
          await session.input({ type: 'down', windowId, x: 160, y: 96, button: 0, shift: 8, clicks: 0 })
          await session.input({ type: 'up', windowId, x: 160, y: 96, button: 0, shift: 0, clicks: 1 })
        }
        await session.idle()
        assert.equal(await session.evaluate('addGamePhase'), String(phase))
        assert(observed.frame)
        assert.equal(additiveFrameMismatch(observed.frame.data, observed.frame.width, observed.frame.height, phase), null)
      }
      await session.evaluate('invalidate addGameWindow')
      await session.evaluate('layerAlphaClose()')
    } finally { await session.stop() }
  })
}
