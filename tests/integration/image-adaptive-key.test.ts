import assert from 'node:assert/strict'
import test from 'node:test'
import { headless } from '../helpers/headless.ts'
import { selectSoftwareFrame } from '../helpers/software-frame.ts'
import { decodeBmp } from '../../src/formats/image/bmp.ts'
import type { Pixels } from '../../src/engine/ports/graphics.ts'
import { imageAdaptiveCases, imageAdaptiveExpected, imageAdaptiveFrame, imageAdaptiveSource } from '../helpers/image-adaptive-key.ts'

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: adaptive portraits keep stock transparency through cached loading, a companion mask and saved-image reopening`, async () => {
    const failures: unknown[] = [], observed: { frame?: Pixels } = {}, { session } = await headless({
      'adaptive.tjs': imageAdaptiveSource,
      'startup.tjs': 'System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;' + (binary
        ? 'Scripts.compileStorage("adaptive.tjs","savedata/adaptive.cjs",false,true,false);Scripts.execStorage("savedata/adaptive.cjs");'
        : 'Scripts.execStorage("adaptive.tjs");'),
    }, { renderer: { present(layers, width, height) {
      if (width === 220 && height === 100 && layers.length === 1) {
        const pixels = layers[0]!.pixels; observed.frame = { ...pixels, data: pixels.data.slice() }
      }
    }, dispose() {} } })
    try {
      await session.start()
      for (const row of imageAdaptiveCases)
        assert.equal(await session.evaluate(`imageAdaptiveObserve(${JSON.stringify(row.id)})`), imageAdaptiveExpected(row), row.id)
      await session.evaluate('adaptiveGameOpen()')
      await selectSoftwareFrame(session, 'adaptiveWindow')
      const windowId = Number(await session.evaluate('adaptiveWindow.__windowId'))
      for (let phase = 0; phase < 3; phase++) {
        if (phase) {
          await session.input({ type: 'down', windowId, x: 110, y: 85, button: 0, shift: 8, clicks: 0 })
          await session.input({ type: 'up', windowId, x: 110, y: 85, button: 0, shift: 0, clicks: 1 })
        }
        await session.idle()
        assert.equal(await session.evaluate('adaptivePhase'), String(phase))
        assert(observed.frame)
        assert.deepEqual([observed.frame.width, observed.frame.height], [220, 100])
        assert.deepEqual(observed.frame.data, imageAdaptiveFrame(phase))
      }
      const saved = session.exportSaves().find((entry) => entry.path === 'savedata/adaptive-reloaded.bmp')
      assert(saved)
      const bitmap = decodeBmp(saved.bytes)
      assert(bitmap); assert.deepEqual([bitmap.width, bitmap.height], [100, 60])
      for (let y = 0; y < 60; y++) for (let x = 0; x < 100; x++)
        assert.equal(bitmap.data[(y * 100 + x) * 4 + 3], x < 50 ? 255 : 0)
    } catch (error) { failures.push(error) }
    try {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every((value) => value === 0))
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Adaptive image game or cleanup failed', { cause: failures[0] })
  })
