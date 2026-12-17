import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { FontKernel } from '../../src/backends/text/freetype/face.ts'
import type { FontFactory, FontManifest } from '../../src/backends/text/freetype/module.ts'
import type { FrameLayer } from '../../src/engine/ports/graphics.ts'
import { headless } from '../helpers/headless.ts'
import { selectSoftwareFrame } from '../helpers/software-frame.ts'
import { layerColorOpacityCases, layerColorOpacityFrame, layerColorOpacitySource, layerColorOpacityStates } from '../helpers/layer-color-opacity.ts'

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: a shadowed label remains clickable between padded system and file fallback glyphs`, async () => {
    // Both host formats have a 3x3 ring inside an 11x9 raster. At the
    // button's origin (8,8) the first ring starts at (7,23). Each space
    // advances six pixels and contributes no ink, mask or shadow.
    const box = { width: 11, height: 9, left: -3, top: 12, padded: true },
      ink = new Uint8Array(99)
    for (let y = 3; y <= 5; y++) for (let x = 2; x <= 4; x++)
      if (y !== 4 || x !== 3) ink[y * box.width + x] = 255
    const { session } = await headless({
      'startup.tjs': binary
        ? 'Scripts.compileStorage("label.tjs","savedata/label.cjs",false,true,false);Scripts.execStorage("savedata/label.cjs");'
        : 'Scripts.execStorage("label.tjs");',
      'label.tjs': layerColorOpacitySource + String.raw`
colorOpacityMenu();
colorOpacityButton.imageModified=false;
colorOpacityButton.drawText(8,8," ",0xffffff,128,true,512,0,2,0,0);
var blankModified=int(colorOpacityButton.imageModified),spaceState=colorOpacitySpaceButton();
var labelMasks=[];
for(var x=0;x<44;x++)labelMasks.add(colorOpacityButton.getMaskPixel(x,24));
`,
    }, { graphics: {
      decode: async () => { throw new Error('Unexpected image decode') },
      measure: (text, font) => ({ width: text === ' ' ? 6 : text.length * 5, height: font.height }),
      glyph: (ch) => ch === 'V' ? { ...box, coverage: ink, advance: 5 } : undefined,
      text: (ch) => {
        const data = new Uint8Array(ink.length * 4)
        if (ch !== ' ') ink.forEach((value, i) => { data[i * 4 + 3] = value })
        return { ...box, data }
      },
    } })
    try {
      await session.start()
      assert.equal(await session.evaluate('blankModified'), '0')
      assert.equal(await session.evaluate('spaceState'), '0|255|1|255|0|1')
      // Each 3x3 box plus the (1,1) radius-one shadow covers five columns.
      assert.equal(await session.evaluate('labelMasks.join(",")'), Array.from({ length: 44 },
        (_, x) => (x >= 7 && x <= 11) || (x >= 36 && x <= 40) ? 0 : 255).join(','))
      const windowId = Number(await session.evaluate('colorOpacityWindow.__windowId'))
      await session.input({ type: 'down', windowId, x: 25, y: 124, button: 0, shift: 8, clicks: 0 })
      await session.input({ type: 'up', windowId, x: 25, y: 124, button: 0, shift: 0, clicks: 1 })
      await session.idle()
      assert.equal(await session.evaluate('colorOpacityStory'), 'SPACED LABEL SELECTED')
    } finally {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every((value) => value === 0))
    }
  })

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: an opaque chapter fade can cross zero and continue through the actual Layer button`, { timeout: 60000 }, async () => {
    const directory = new URL('../../.generated/fonts/', import.meta.url),
      manifest = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8')) as FontManifest,
      factory = (await import(new URL(manifest.assets.mjs.file, directory).href)).default as FontFactory,
      kernel = new FontKernel(await factory({ wasmBinary: new Uint8Array(await readFile(new URL(manifest.assets.wasm.file, directory))) })),
      failures: unknown[] = []
    let frame: FrameLayer[] = [], stop = async () => {}
    try {
      const face = kernel.open(new Uint8Array(await readFile(new URL('../fixtures/font/narrow.ttf', import.meta.url)))),
        { session } = await headless({
          'opacity.tjs': layerColorOpacitySource,
          'startup.tjs': 'System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;' + (binary
            ? 'Scripts.compileStorage("opacity.tjs","savedata/opacity.cjs",false,true,false);Scripts.execStorage("savedata/opacity.cjs");'
            : 'Scripts.execStorage("opacity.tjs");'),
        }, { graphics: {
          // The button still draws real glyphs. Headless has no system font
          // service, so supply the existing authored face through FreeType.
          decode: async () => { throw new Error('Unexpected image decode') },
          text: () => { throw new Error('The authored font must supply glyphs') },
          measure: (text, font) => {
            let width = 0; for (const ch of text) width += face.advance(ch, font)
            return { width, height: font.height, ascent: face.ascent(font.height) }
          },
          glyph: (ch, font, aa) => face.glyph(ch, font, aa),
        }, renderer: { present(layers, width, height) {
          if (width === 320 && height === 160) frame = layers.map((layer) => ({ ...layer,
            pixels: { ...layer.pixels, data: layer.pixels.data.slice() } }))
        }, dispose() {} } })
      stop = async () => { await session.stop(); assert(Object.values(session.inspectOwnership()).every((value) => value === 0)) }
      await session.start()
      for (const { id, expected } of layerColorOpacityCases)
        assert.equal(await session.evaluate(`layerColorOpacityObserve(${JSON.stringify(id)})`), expected, id)
      assert.equal(await session.evaluate('colorOpacityMenu()'), layerColorOpacityStates[0])
      assert.equal(await session.evaluate('[colorOpacityButton.getMaskPixel(40,30),colorOpacityVeil.getMaskPixel(40,30),' +
        'int(colorOpacityRoot.getLayerAt(40,130)===colorOpacityButton)].join("|")'), '255|1|1')
      await selectSoftwareFrame(session, 'colorOpacityWindow')
      const windowId = Number(await session.evaluate('colorOpacityWindow.__windowId'))
      for (let phase = 0; phase < 3; phase++) {
        if (phase) {
          assert.equal(await session.evaluate('[colorOpacityButton.getMaskPixel(40,30),colorOpacityVeil.getMaskPixel(40,30),' +
            'int(colorOpacityRoot.getLayerAt(40,130)===colorOpacityButton)].join("|")'), '255|1|1')
          await session.input({ type: 'down', x: 40, y: 130, button: 0, shift: 8, clicks: 0, windowId })
          await session.input({ type: 'up', x: 40, y: 130, button: 0, shift: 0, clicks: 1, windowId })
        }
        await session.idle()
        assert.equal(await session.evaluate('colorOpacityState()'), layerColorOpacityStates[phase])
        assert.equal(frame.length, 1)
        assert.equal(frame[0]!.pixels.width, 320); assert.equal(frame[0]!.pixels.height, 160)
        assert.deepEqual(frame[0]!.pixels.data.slice(0, 320 * 100 * 4), layerColorOpacityFrame(phase))
      }
      if (binary) assert.equal(Buffer.from(session.exportSaves()
        .find((entry) => entry.path === 'savedata/opacity.cjs')!.bytes).toString('ascii', 0, 4), 'TJS2')
    } catch (error) { failures.push(error) }
    try { await stop() }
    catch (error) { failures.push(error) }
    try { kernel.dispose() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Layer opacity or cleanup failed', { cause: failures[0] })
  })
