import test from 'node:test'
import assert from 'node:assert/strict'
import { headless } from '../helpers/headless.ts'
import { lowMemoryChoices, lowMemoryReport, lowMemorySource } from '../helpers/low-memory.ts'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const project = { executableDirectory: 'Disc/', directory: 'Disc/data/' }
const game = lowMemorySource + String.raw`
var win=new Window();win.setInnerSize(80,32);win.visible=true;
var panel=new Layer(win,null);panel.setSize(80,32);panel.holdAlpha=false;
var wordsLayer=new Layer(win,panel);wordsLayer.setSize(80,32);wordsLayer.visible=true;wordsLayer.holdAlpha=false;
panel.font.face="serif";panel.font.height=12;
wordsLayer.font.face="serif";wordsLayer.font.height=12;
function say(layer,text,color){layer.drawText(0,0,text,color,255,true);}
function warmCaption(){
 say(panel,"A",0x112233);say(wordsLayer,"A",0x445566);
 System.clearGraphicCache();System.doCompact(clDeactivate);say(panel,"A",0xaabbcc);
}
function moreCharacters(count){
 var glyphs="${Array.from({ length: 100 }, (_, i) => '\\x' + (0x4e00 + i).toString(16)).join('')}";
 for(var i=0;i<count;i++)say(wordsLayer,glyphs.charAt(i),0xabcdef);
}
function chapter(){return Scripts.evalStorage("story.xp3>page.tjs");}
`
for (const binary of [false, true]) for (const explicit of [false, true]) {
  test(`${binary ? 'bytecode' : 'source'} low-memory startup applies to dictionaries, XP3 and dialogue with ${explicit ? 'explicit' : 'automatic'} graphics ceiling`,
    { timeout: 60000 }, async t => {
      let rasterizations = 0, reduced = 0
      const active = createSessionArchiveReader(), files: Record<string, string | Uint8Array> = {
        'Disc/Novel.exe': Uint8Array.of(77,90),
        'Disc/Novel.cf': explicit ? 'memusage=normal\r\ngclim=1' : 'memusage=low',
        'Disc/data/startup.tjs': binary
          ? 'Scripts.compileStorage("text.tjs",System.dataPath+"text.cjs",false,true,false);Scripts.execStorage(System.dataPath+"text.cjs");'
          : 'Scripts.execStorage("text.tjs");',
        'Disc/data/text.tjs': game,
        'Disc/data/story.xp3': xp3Fixture({ 'page.tjs': '"second-page"' }, { compressed: true }).bytes,
      }
      if (explicit) files['Disc/savedata/Novel.cfu'] = 'memusage=low'
      t.after(() => active.dispose())
      const { session } = await headless(files, { project, now: () => 500,
        archives: { ...active, useLowMemory() { reduced++; active.useLowMemory() } },
        graphics: {
          glyphCacheRevision: 1,
          async decode() { throw new Error('unexpected image') }, text() { throw new Error('unexpected raster') },
          measure: text => ({ width: text.length * 8, height: 12, ascent: 9 }),
          glyph() {
            rasterizations++
            return { width: 1, height: 1, left: 0, top: 0, advance: 8, coverage: Uint8Array.of(255) }
          },
        },
      })
      t.after(() => session.stop())
      await session.start()
      assert.equal(reduced, 1)
      assert.equal(await session.evaluate('memoryReport()'), lowMemoryReport(explicit ? 1048576 : 0))
      assert.equal(await session.evaluate('memoryChoices()'), lowMemoryChoices)
      assert.equal(await session.evaluate('chapter()+","+chapter()'), 'second-page,second-page')
      await session.evaluate('warmCaption()')
      assert.equal(rasterizations, 1)
      await session.evaluate('moreCharacters(100)')
      assert.equal(rasterizations, 101)
      await session.evaluate('say(panel,"A",0xffffff)')
      assert.equal(rasterizations, 102, '100 new characters evict the original A')
      await session.evaluate('(System.doCompact(clMinimize),say(panel,"A",0xffffff))')
      assert.equal(rasterizations, 103)
      await session.stop()
      assert.equal(session.snapshot().handles, 0)
      assert(Object.values(session.inspectOwnership()).every(n => n === 0))
    })
}

test('only exact low at startup selects the small tier, and a host override wins over the game', async () => {
  for (const value of ['LOW', 'normal', 'low ', 'low\0ignored']) {
    const { session } = await headless({
      'Disc/Novel.exe': Uint8Array.of(77,90), 'Disc/Novel.cf': 'memusage=low\r\ngclim=auto',
      'Disc/data/startup.tjs': 'System.exitOnNoWindowStartup=false;System.setArgument("-memusage","low");System.graphicCacheLimit=gcsAuto;',
    }, { project, arguments: new Map([['-memusage', value]]) })
    try {
      await session.start()
      assert.equal(await session.evaluate('System.graphicCacheLimit'), value.startsWith('low\0') ? '0' : '67108864')
    } finally { await session.stop() }
  }
})
