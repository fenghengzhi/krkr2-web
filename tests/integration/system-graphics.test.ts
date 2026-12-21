import test from 'node:test'
import assert from 'node:assert/strict'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { importResources } from '../../src/backends/files/import-resources.ts'
import { departureArchive, departureScript } from '../helpers/preloaded-chapter.ts'
import { colorStrip, type DrawingWorkers } from '../../src/engine/graphics/drawing-threads.ts'
import { decodeBmp } from '../../src/formats/image/bmp.ts'
import { graphicsJournal, graphicsObservation, routeBitmap, routePanelFiles, routePanelSource, routePixels,
  systemGraphicsCases, systemGraphicsSource } from '../helpers/system-graphics.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected System graphics runtime')
const createRuntime = await loadHeadlessRuntime(variant)
for (const binary of [false, true]) {
  const mode = variant + '/' + (binary ? 'bytecode' : 'source')
  const startup = binary
    ? 'Scripts.compileStorage("route.tjs","savedata/route.cjs",false,true,false);Scripts.execStorage("savedata/route.cjs");'
    : 'Scripts.execStorage("route.tjs");'
  test(mode + ' indexed preloading preserves VM lookup order, void termination and callback exceptions', async t => {
    const { session } = await headless({
      'startup.tjs': 'System.exitOnNoWindowStartup=false;Debug.startLogToFile(true);' + startup,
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
      'route-later.bmp': routeBitmap(2, 1),
    }, { createRuntime })
    try {
      await session.start()
      for (const { id, expected } of systemGraphicsCases) {
        const status = await session.evaluate(graphicsObservation(id))
        if (!id.startsWith('system-touch-')) {
          assert.equal(status, expected, id)
          continue
        }
        const log = session.exportSaves().find(item => item.path === 'savedata/krkr.console.log')
        assert(log)
        const evidence = graphicsJournal(log.bytes, id, status)
        t.diagnostic(JSON.stringify({ id, ...evidence }))
        assert.equal(evidence.observed, expected, id)
        assert.equal(graphicsJournal(Buffer.concat([log.bytes, log.bytes]), id, status).observed, undefined)
        assert.equal(graphicsJournal(new Uint8Array(), id, status).observed, undefined)
        if (!expected.endsWith('|quiet')) {
          const live = await session.evaluate('Debug.getLastLog(2)')
          assert(live.includes('(info) Touching ' + expected.split('|').at(-1) + ' (elapsed '), live)
        }
      }
      const before = session.snapshot()
      assert.equal(await session.evaluate('checkPreloadBounds()'),
        '1|Image preload list exceeds 4096 entries|null|string|-2')
      const after = session.snapshot()
      assert.equal(after.imageCacheHits + after.imageCacheMisses,
        before.imageCacheHits + before.imageCacheMisses + 1)
    } finally { await session.stop() }
    assert.equal(session.snapshot().handles, 0)
  })

  test(mode + ' an Array getter schedules another XP3 chapter before the completion handler, selection and reload', async () => {
    const saveStore = new MemorySaveStore(), blob = new Blob([Uint8Array.from(departureArchive()).buffer])
    let original: Uint8Array | undefined
    for (const reopen of [false, true]) {
      const { session, logs } = await headless({ 'startup.tjs': startup, 'route.tjs': departureScript },
        { createRuntime, saveStore })
      try {
        session.mount(await importResources([{ path: 'departures.xp3', blob }], async () => session.control.check(),
          undefined, { lazyArchives: true }))
        await session.start()
        assert.equal(await session.evaluate('trainEvents.join(",")'), reopen ? 'reopened' : 'next,display,ready')
        if (!reopen) {
          const initial = session.snapshot()
          assert.equal(initial.imageCacheMisses, 2)
          assert.equal(initial.imageCacheHits, 2)
          assert.equal(initial.imageCacheEntries, 2)
          assert.equal(initial.imageCacheBytes, 192 * 96 * 4 * 2)
          assert.equal(await session.evaluate('board.getMainPixel(0,0)'), String(0x102040))
          await session.click(80, 40); await session.idle()
          assert.equal(await session.evaluate('trainEvents.join(",")'), 'next,display,ready,saved')
          assert(logs.includes('night-train-saved'))
          assert.equal(session.snapshot().imageCacheHits, 4)
          assert.equal(session.snapshot().imageCacheMisses, 2)
        }
        assert.equal(await session.evaluate('board.getMainPixel(0,0)'), String(0x1020c0))
        const ticket = session.exportSaves().find(row => row.path === 'savedata/train.kdt')
        assert(ticket)
        assert.equal(Buffer.from(ticket.bytes).toString('ascii', 0, 8), 'KBAD100\0')
        if (reopen) assert.deepEqual(ticket.bytes, original)
        else original = Uint8Array.from(ticket.bytes)
      } finally {
        await session.stop()
        assert(Object.values(session.inspectOwnership()).every(n => n === 0))
      }
    }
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

  for (const stop of [false, true]) test(mode + ' a final preload read fails during pause then ' + (stop ? 'stops' : 'resumes'),
    { timeout: 30000 }, async () => {
      let enter!: () => void, release!: () => void
      const entered = new Promise<void>(resolve => { enter = resolve })
      const gate = new Promise<void>(resolve => { release = resolve })
      const { session, logs } = await headless({
        'startup.tjs': 'System.exitOnNoWindowStartup=false;' + startup,
        'route.tjs': String.raw`
System.graphicCacheLimit=1048576;
var resultOrder=[];
function failedPicture(line){
 if(line.indexOf("(info) Touching unavailable.bmp(error!:")<0)return;
 global.Debug.removeLoggingHandler(global.failedPicture);
 global.resultOrder.add("failed");
}
function requestPicture(){
 global.Debug.addLoggingHandler(global.failedPicture);
 global.System.touchImages(["unavailable.bmp"]);
 global.resultOrder.add("returned");
 return global.resultOrder.join(",");
}
`,
      }, { createRuntime })
      session.mount([{ name: 'unavailable.bmp', size: 128, archiveAliases: false, async read() {
        enter(); await gate; throw new Error('out of media')
      } }])
      try {
        await session.start()
        const pending = session.evaluate('requestPicture()')
        await Promise.race([entered, pending.then(() => assert.fail('Finished before opening the image'))])
        session.pause()
        release()
        await new Promise<void>(resolve => setImmediate(resolve))
        const reports = () => logs.filter(line => line.startsWith('(info) Touching unavailable.bmp'))
        assert.deepEqual(reports(), [])
        if (stop) {
          const cancelled = assert.rejects(pending, /cancel|stopped|disposed/i)
          await session.stop()
          await cancelled
          assert.deepEqual(reports(), [])
        } else {
          session.resume()
          assert.equal(await pending, 'failed,returned')
          assert.equal(reports().length, 1)
          assert.equal(session.snapshot().imageCacheEntries, 0)
        }
      } finally {
        release()
        await session.stop()
        assert(Object.values(session.inspectOwnership()).every(n => n === 0))
      }
    })
}
