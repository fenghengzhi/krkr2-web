import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { FontKernel } from '../../src/backends/text/freetype/face.ts'
import type { FontFactory, FontManifest } from '../../src/backends/text/freetype/module.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import type { EngineSession } from '../../src/engine/session.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { imageRecoveryCases, imageRecoverySource, recoveryGame, recoveryImages } from '../helpers/image-recovery.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected VM')
const createRuntime = await loadHeadlessRuntime(variant)
const legacyRuntime = await loadHeadlessRuntime(variant, module => {
  assert(Reflect.deleteProperty(module, '_krkr_layer_drawing_version'))
})

async function finish(session: EngineSession) {
  await session.stop()
  assert.equal(session.snapshot().bitmapBytes, 0)
  assert.equal(session.snapshot().imageCacheResidentBytes, 0)
  assert.equal(session.snapshot().handles, 0)
  assert(Object.values(session.inspectOwnership()).every(value => value === 0))
}

for (const binary of [false, true]) {
  const mode = variant + '/' + (binary ? 'bytecode' : 'source')
  for (const [binding, runtime] of [['native', createRuntime], ['script', legacyRuntime]] as const) {
    test(mode + '/' + binding + ': mask failures retain the old Layer clip and province while bitmap work uses actual dimensions',
      { timeout: 60000 }, async t => {
        const { session } = await headless({
          ...recoveryImages(), 'recover.tjs': imageRecoverySource,
          'startup.tjs': 'System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;' + (binary
            ? 'Scripts.compileStorage("recover.tjs","savedata/recover.cjs",false,true,false);Scripts.execStorage("savedata/recover.cjs");'
            : 'Scripts.execStorage("recover.tjs");'),
        }, { createRuntime: runtime })
        try {
          await session.start()
          const seen: Record<string, string> = {}
          for (const { id } of imageRecoveryCases) {
            seen[id] = await session.evaluate(`(function(){try{return imageRecoveryObserve("${id}");}catch(e){return "error:"+e.message;}})()`)
            t.diagnostic(id + ' ' + seen[id])
          }
          assert.deepEqual(seen, Object.fromEntries(imageRecoveryCases.map(row => [row.id, row.expected])))
        } finally { await finish(session) }
      })
  }

  test(mode + ': the mirrored island marker opens the correct KAG chapter and survives a fresh session',
    { timeout: 60000 }, async t => {
      const saveStore = new MemorySaveStore()
      // The menu draws a caption on every branch. Supply the same authored
      // FreeType face on each visit, including the fresh VM after a reload.
      const directory = new URL('../../.generated/fonts/', import.meta.url)
      const manifest = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8')) as FontManifest
      const factory = (await import(new URL(manifest.assets.mjs.file, directory).href)).default as FontFactory
      const kernel = new FontKernel(await factory({ wasmBinary: new Uint8Array(await readFile(new URL(manifest.assets.wasm.file, directory))) }))
      t.after(() => kernel.dispose())
      const bytes = new Uint8Array(await readFile(new URL('../fixtures/font/narrow.ttf', import.meta.url)))
      let saved: Uint8Array | undefined, preview: Uint8Array | undefined
      for (const reopen of [false, true]) {
        const face = kernel.open(bytes)
        let rendered = 0
        const { session } = await headless(recoveryGame(binary), { createRuntime, saveStore, graphics: {
          decode: async () => { throw new Error('Island BMP files must use the engine decoder') },
          text: () => { throw new Error('Island caption must use the supplied face') },
          hasFont: name => name === 'sans-serif',
          measure: (text, spec) => ({ width: [...text].reduce((sum, ch) => sum + face.advance(ch, spec), 0),
            height: spec.height, ascent: face.ascent(spec.height) }),
          glyph: (ch, spec, aa) => { rendered++; return face.glyph(ch, spec, aa) },
        } })
        try {
          await session.start()
          assert(rendered > 0, 'The initial caption must be rasterized')
          if (!reopen) {
            assert.equal(await session.evaluate('mapState'), 'mask|96|128|7')
            assert.equal(await session.evaluate('arrow.getMainPixel(8,1)==0x315472 && arrow.getMainPixel(82,1)==0xefb448'), '1')
            const windowId = Number(await session.evaluate('recoveryWindow.__windowId'))
            for (const x of [68, 142]) {
              await session.input({ type: 'move', x, y: 60, button: 0, shift: 0, clicks: 0, windowId })
              await session.input({ type: 'down', x, y: 60, button: 0, shift: 8, clicks: 0, windowId })
              await session.input({ type: 'up', x, y: 60, button: 0, shift: 0, clicks: 1, windowId })
              if (x === 68) {
                assert.equal(await session.evaluate('mapState'), 'miss')
                assert(!session.exportSaves().some(file => file.path.startsWith('savedata/island')))
              }
            }
          }
          assert.equal(await session.evaluate('mapClicks.join(",")'), reopen ? '' : 'water,7')
          assert.equal(await session.evaluate('mapState'), (reopen ? 'loaded' : 'saved') + '|EAST|96|0')
          assert.equal(await session.evaluate('mapSaveFault'), reopen ? '' : 'preview-bad-mode')
          assert.equal(await session.evaluate('mapResizeState'), reopen ? '' : '112/40/120/32')
          assert.equal(await session.evaluate('mapPreviewState'), '96/32/1/1/1')
          const bmp = session.exportSaves().find(file => file.path === 'savedata/island-preview.bmp')?.bytes
          assert(bmp)
          assert.equal(bmp.length, 54 + 96 * 32 * 4)
          if (reopen) assert.deepEqual(bmp, preview)
          else preview = bmp.slice()
          const ticket = session.exportSaves().find(file => file.path === 'savedata/island.kdt')?.bytes
          assert(ticket?.length)
          if (reopen) assert.deepEqual(ticket, saved)
          else saved = ticket.slice()
          assert.equal(session.inspectOwnership().kagOperations, 0)
          assert.equal(session.inspectOwnership().kagParsers, 0)
        } finally {
          try { await finish(session) } finally { face.dispose() }
        }
      }
    })
}
