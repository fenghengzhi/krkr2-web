import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { TjsWasmRuntime } from '../../src/backends/script/tjs-wasm/runtime.ts'
import type { ModuleFactory, WasmManifest } from '../../src/backends/script/tjs-wasm/module.ts'
import { headless } from '../helpers/headless.ts'

const directory = resolve('.generated/wasm'),
  manifest = JSON.parse(readFileSync(resolve(directory, 'manifest.json'), 'utf8')) as WasmManifest,
  assets = manifest.variants.asyncify!,
  wasmBinary = new Uint8Array(readFileSync(resolve(directory, assets.wasm.file))),
  { default: factory } = await import(pathToFileURL(resolve(directory, assets.mjs.file)).href) as { default: ModuleFactory }

test('older kernels without either optional Font metric export retain the existing script wrapper and shut down normally', { timeout: 60000 }, async () => {
  assert.equal(manifest.capabilities?.nativeFontMetrics, 3)
  for (const omitted of ['_krkr_font_metrics_version', '_krkr_value_set_font_metric_method', 'v1', 'v2'] as const) {
    let calls = 0, bindings = 0
    const { session } = await headless({ 'startup.tjs': String.raw`
var w=new Window(),a=new Layer(w,null),font=a.font;font.height=24;
font.getTextWidth("A");var oldHeight=font.getTextHeight("");
var usedWidth=font.getTextWidth("A");
` }, {
      createRuntime: (handler, control, options) => TjsWasmRuntime.create(async (config) => {
        const module = await factory(config)
        if (omitted === 'v1' || omitted === 'v2')
          assert(Reflect.set(module, '_krkr_font_metrics_version', () => omitted === 'v1' ? 1 : 2))
        else assert(Reflect.deleteProperty(module, omitted))
        return module
      }, (operation, args, context) => {
        if (operation === 'Font.method') bindings++
        return handler(operation, args, context)
      }, { ...options, control, wasmBinary }),
      graphics: {
        decode: async () => { throw new Error('Unexpected image decode') },
        text: () => { throw new Error('Unexpected text draw') },
        hasFont: () => true,
        measure(text, font) { calls++; return { width: text.length * 7, height: font.height, ascent: 0 } },
      },
    })
    const failures: unknown[] = []
    try {
      await session.start()
      assert.equal(bindings, omitted === 'v2' ? 10 : omitted === 'v1' ? 6 : 0)
      assert.equal(await session.evaluate('(new Rect(1,2,8,9)).width'), '7', omitted)
      // V1 and V2 already skip unused measurements. The first empty
      // query then hits the native bitmap's initial zero-size text.
      const native = omitted === 'v1' || omitted === 'v2'
      assert.equal(await session.evaluate('oldHeight+"|"+usedWidth'), native ? '0|7' : '24|7', omitted)
      assert.equal(await session.evaluate('font.getTextHeight("")'), '24', omitted)
      assert(calls > 0, 'A used measurement must reach the backend')
    } catch (error) { failures.push(error) }
    try { await session.stop(); assert(Object.values(session.inspectOwnership()).every((count) => count === 0)) }
    catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Legacy Font capability or cleanup failed', { cause: failures[0] })
  }
})
