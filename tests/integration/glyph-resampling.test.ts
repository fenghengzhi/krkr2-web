import assert from 'node:assert/strict'
import test from 'node:test'
import type { GraphicsDecoder } from '../../src/engine/ports/graphics.ts'
import { headless } from '../helpers/headless.ts'

for (const scale of [4, 8]) for (const compiled of [false, true])
  test(`${compiled ? 'bytecode' : 'source'}: res${scale} keeps nominal text sizes, mask levels, shadows and monochrome overrides`,
    { timeout: 60000 }, async () => {
      const calls: unknown[] = [], graphics: GraphicsDecoder = {
        glyphCacheRevision: 1,
        async decode() { throw new Error('Unexpected image') },
        measure(text, font) { return { width: text.length * 13, drawAdvance: text.length * 9, height: font.height, ascent: 18 } },
        text(character, size, _color, spec, options) {
          calls.push([character, size, spec!.height, spec!.rasterScale, options!.antialiased, options!.shadowLevel])
          // An artificial monochrome box with surrounding Canvas padding
          // and one column extending into the final partial sample.
          const side = size / 23, width = 2 * side + 2, height = side + 2, data = new Uint8Array(width * height * 4)
          for (let y = 1; y <= side; y++) for (let x = 1; x <= side + 1; x++) data[(y * width + x) * 4 + 3] = 255
          return { data, width, height, padded: true, left: -1, top: side - 1 }
        },
      }, scene = String.raw`
var win=new Window(),pageRoot=new Layer(win,null),dialogue=new Layer(win,pageRoot);
win.visible=true;pageRoot.setSize(48,32);dialogue.setSize(48,32);
dialogue.type=ltAlpha;dialogue.holdAlpha=false;dialogue.fillRect(0,0,48,32,0);
dialogue.font.height=23;
var measured=dialogue.font.getTextWidth("XX");
dialogue.drawText(0,0,"",0xffffff);
dialogue.drawText(0,0,"Z",0xffffff,0,true);
System.setArgument("-aamethod","res${scale}");
dialogue.drawText(3,2,"XX",0xffffff,255,true,128,0x102030,0,0,3);
System.setArgument("-aamethod","api");
System.doCompact(clMinimize);
dialogue.drawText(3,10,"B",0xffffff,255,true);
dialogue.drawText(3,20,"B",0xffffff,255,false);
function maskAt(x,y){return dialogue.getMaskPixel(x,y);}
`, { session } = await headless({ 'dialogue.tjs': scene, 'startup.tjs': compiled
        ? 'Scripts.compileStorage("dialogue.tjs","savedata/dialogue.cjs",false,true,false);Scripts.execStorage("savedata/dialogue.cjs");'
        : 'Scripts.execStorage("dialogue.tjs");' }, { graphics })
      try {
        await session.start()
        assert.equal(await session.evaluate('[measured,dialogue.font.getTextWidth("XX"),dialogue.font.height,System.getArgument("-aamethod")].join("|")'),
          '26|26|23|api')
        const edge = 256 / scale
        assert.equal(await session.evaluate('[maskAt(3,3),maskAt(4,3),maskAt(5,3),maskAt(12,3),maskAt(13,3),maskAt(16,3)].join("|")'),
          `255|${edge}|0|255|${edge}|0`)
        assert.equal(await session.evaluate('[maskAt(3,6),maskAt(4,6),maskAt(3,11),maskAt(4,11),maskAt(3,21),maskAt(4,21)].join("|")'),
          `128|${edge / 2}|255|${edge}|255|255`)
        assert.deepEqual(calls, [['X', 23 * scale, 23 * scale, scale, false, 0],
          ['B', 23 * scale, 23 * scale, scale, false, 0], ['B', 23, 23, undefined, false, 0]])
      } finally {
        await session.stop()
        assert(Object.values(session.inspectOwnership()).every(value => value === 0))
      }
    })
