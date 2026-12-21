import test from 'node:test'
import assert from 'node:assert/strict'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { colorStrip, type DrawingWorkers } from '../../src/engine/graphics/drawing-threads.ts'
import { decodeBmp } from '../../src/formats/image/bmp.ts'
import { routeBitmap, routePanelFiles, routePanelSource, routePixels,
  systemGraphicsCases, systemGraphicsSource } from '../helpers/system-graphics.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected System graphics runtime')
const createRuntime = await loadHeadlessRuntime(variant)
for (const binary of [false, true]) {
  const mode = variant + '/' + (binary ? 'bytecode' : 'source')
  const startup = binary
    ? 'Scripts.compileStorage("route.tjs","savedata/route.cjs",false,true,false);Scripts.execStorage("savedata/route.cjs");'
    : 'Scripts.execStorage("route.tjs");'
  test(mode + ' indexed preloading preserves VM lookup order, void termination and callback exceptions', async () => {
    const { session } = await headless({
      'startup.tjs': 'System.exitOnNoWindowStartup=false;' + startup,
      'route.tjs': systemGraphicsSource + String.raw`
function checkPreloadBounds(){
 var list=%[count:5001,"0"=>"route-panel.bmp","1"=>void],values=[];
 System.graphicCacheLimit=128;
 values.add(int(System.touchImages(list)===void));
 var unbounded=%[missing:function(setting,name,result){*result="route-panel.bmp";return true;}];
 Scripts.setCallMissing(unbounded);
 try{System.touchImages(unbounded);values.add("miss");}catch(e){values.add(e.message);}
 try{System.touchImages(null);values.add("miss");}catch(e){values.add("null");}
 try{System.touchImages("bad");values.add("miss");}catch(e){values.add("string");}
 System.drawThreadNum=-2;values.add(System.drawThreadNum);System.drawThreadNum=1;
 return values.join("|");
}
`,
      'route-panel.bmp': routeBitmap(1, 1),
    }, { createRuntime })
    try {
      await session.start()
      for (const { id, expected } of systemGraphicsCases)
        assert.equal(await session.evaluate(`systemGraphicsObserve("${id}")`), expected, id)
      const before = session.snapshot()
      assert.equal(await session.evaluate('checkPreloadBounds()'),
        '1|Image preload list exceeds 4096 entries|null|string|-2')
      const after = session.snapshot()
      assert.equal(after.imageCacheHits + after.imageCacheMisses,
        before.imageCacheHits + before.imageCacheMisses + 1)
    } finally { await session.stop() }
    assert.equal(session.snapshot().handles, 0)
  })

  test(mode + ' a preload callback opens a route picture which saves and reopens after a parallel colorRect', async () => {
    const saveStore = new MemorySaveStore()
    for (const reopen of [false, true]) {
      const work: number[][] = []
      let releases = 0
      const drawingWorkers: DrawingWorkers = {
        processorNum: 5, release() { releases++ },
        async color(slot, request) {
          work.push([slot, request.data.length, request.face, request.opacity])
          return colorStrip(request)
        },
      }
      const { session } = await headless({
        ...routePanelFiles(), 'startup.tjs': startup, 'route.tjs': routePanelSource,
      }, { saveStore, createRuntime, drawingWorkers })
      try {
        await session.start()
        assert.equal(await session.evaluate('System.processorNum+","+System.drawThreadNum'), '5,1')
        assert.equal(await session.evaluate('routeTrace.join(",")'), reopen ? 'restored' : '0,1,ready,loaded,returned')
        if (!reopen) {
          assert.equal(session.snapshot().imageCacheMisses, 1)
          assert.equal(session.snapshot().imageCacheHits, 1)
          await session.click(116, 65); await session.idle()
          assert.equal(await session.evaluate('routeTrace.join(",")'), '0,1,ready,loaded,returned,saved')
          assert.deepEqual(work, [[0, 231 * 38 * 4, 0, 128], [1, 231 * 38 * 4, 0, 128]])
        } else assert.deepEqual(work, [])
        const ticket = session.exportSaves().find(item => item.path === 'savedata/ticket.bmp')
        assert.ok(ticket)
        const shaded = routePixels(true), initial = routePixels(false)
        assert.deepEqual(Buffer.from(decodeBmp(ticket.bytes)!.data), shaded)
        for (const y of [0, 7, 44, 45, 82, 83, 121, 122, 127]) {
          const expected = (image: Buffer) => image.readUIntBE((256 * y + 11) * 4, 3)
          assert.equal(await session.evaluate(`routeCard.getMainPixel(11,${y})+","+routeBase.getMainPixel(11,${y})`),
            [expected(shaded), expected(initial)].join(','))
        }
        releases = 0
      } finally { await session.stop() }
      assert.equal(releases, 1)
      assert.ok(Object.values(session.inspectOwnership()).every(count => count === 0))
    }
  })
}
