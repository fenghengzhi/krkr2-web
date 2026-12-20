import assert from 'node:assert/strict'
import test from 'node:test'
import type { FrameLayer } from '../../src/engine/ports/graphics.ts'
import { headless } from '../helpers/headless.ts'
import { selectSoftwareFrame } from '../helpers/software-frame.ts'
import { titleCases, titleFont, titleFrame, titleMenu } from '../helpers/title-shadow.ts'
import { mappedTextCases, mappedTextExpected, mappedTextFiles, mappedTextSource, mappedTextFrameMismatch } from '../helpers/mapped-text.ts'

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: the mapped return sign keeps its shadow across clicks and compaction`,
    { timeout: 60000 }, async t => {
      let last: Uint8Array | undefined
      const { session } = await headless({
        'title.tft': titleFont(), 'title.tjs': titleMenu,
        'startup.tjs': binary
          ? 'Scripts.compileStorage("title.tjs","savedata/title.cjs",false,true,false);Scripts.execStorage("savedata/title.cjs");'
          : 'Scripts.execStorage("title.tjs");',
      }, {
        graphics: {
          decode: async () => { throw new Error('Unexpected image decode') },
          text: () => { throw new Error('Unexpected title fallback') },
          measure: (_text, font) => ({ width: 0, height: font.height, ascent: 13 }),
        },
        renderer: { present(layers, width, height) {
          if (width === 192 && height === 160 && layers.length === 1) last = layers[0]!.pixels.data.slice()
        }, dispose() {} },
      })
      t.after(async () => {
        await session.stop()
        assert(Object.values(session.inspectOwnership()).every(count => count === 0))
      })
      await session.start()
      await selectSoftwareFrame(session, 'titleWin')
      const windowId = Number(await session.evaluate('titleWin.__windowId'))
      for (const { phase } of titleCases) {
        if (phase) {
          await session.input({ type: 'down', windowId, x: 96, y: 80, button: 0, shift: 8, clicks: 0 })
          await session.input({ type: 'up', windowId, x: 96, y: 80, button: 0, shift: 0, clicks: 1 })
        }
        await session.idle()
        assert.equal(await session.evaluate('titlePhase'), String(phase))
        const expected = titleFrame(phase)
        assert.equal(last?.length, expected.length)
        assert.equal(expected.findIndex((v, i) => v !== last![i]), -1, `title phase ${phase} RGBA`)
      }
      // The same probes run in the original Windows SDK. Keep both the
      // per-channel frame comparison above and the script-facing reads.
      for (const { id, phase, expected } of titleCases)
        assert.equal(await session.evaluate(`titleObserve(${phase})`), expected, id)
      if (binary) assert.equal(Buffer.from(session.exportSaves().find(save => save.path === 'savedata/title.cjs')!.bytes)
        .toString('ascii', 0, 4), 'TJS2')
    })

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: mapped subtitles use stock 65-level colors, alpha and shadow before actual player fade clicks`, { timeout: 60000 }, async () => {
    let frame: FrameLayer[] = []
    const { session } = await headless({ ...mappedTextFiles(), 'mapped-text.tjs': mappedTextSource,
      'startup.tjs': 'System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;' + (binary
        ? 'Scripts.compileStorage("mapped-text.tjs","savedata/mapped-text.cjs",false,true,false);Scripts.execStorage("savedata/mapped-text.cjs");'
        : 'Scripts.execStorage("mapped-text.tjs");') }, {
      graphics: {
        decode: async () => { throw new Error('Unexpected image decode') },
        text: () => { throw new Error('The authored mapped glyph must not use a raster fallback') },
        measure: (_text, font) => ({ width: 0, height: font.height, ascent: 0 }),
      },
      renderer: { present(layers, width, height) {
        if (width === 320 && height === 112) frame = layers.map((layer) => ({ ...layer, pixels: { ...layer.pixels, data: layer.pixels.data.slice() } }))
      }, dispose() {} },
    }), failures: unknown[] = []
    try {
      await session.start()
      for (const row of mappedTextCases) {
        const shadow = 'shadow' in row ? row.shadow : 'void', level = 'level' in row ? row.level : 'void'
        assert.equal(await session.evaluate(`mappedTextObserve(${JSON.stringify(row.id)},${row.face},${row.opacity},${row.hold},${shadow},${level})`), mappedTextExpected(row), row.id)
      }
      await session.evaluate('mappedTextMenu()')
      await selectSoftwareFrame(session, 'mappedWindow')
      const id = Number(await session.evaluate('mappedWindow.__windowId'))
      for (let phase = 0; phase < 4; phase++) {
        if (phase) {
          await session.input({ type: 'down', windowId: id, x: 160, y: 96, button: 0, shift: 8, clicks: 0 })
          await session.input({ type: 'up', windowId: id, x: 160, y: 96, button: 0, shift: 0, clicks: 1 })
        }
        await session.idle()
        assert.equal(await session.evaluate('mappedPhase'), String(phase))
        assert.equal(frame.length, 1)
        const pixels = frame[0]!.pixels
        assert.equal(mappedTextFrameMismatch(pixels.data, pixels.width, pixels.height, phase), null)
      }
      if (binary) assert.equal(Buffer.from(session.exportSaves().find((save) => save.path === 'savedata/mapped-text.cjs')!.bytes).toString('ascii', 0, 4), 'TJS2')
    } catch (error) { failures.push(error) }
    try { await session.stop(); assert(Object.values(session.inspectOwnership()).every((count) => count === 0)) }
    catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Mapped subtitle or cleanup failed', { cause: failures[0] })
  })
