import assert from 'node:assert/strict'
import test from 'node:test'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { kagLiveFiles, kagLiveExpected, kagLiveSource } from '../helpers/kag-live-tags.ts'
import { scanExpressRoute, scanRoute } from '../helpers/kag-line-callbacks.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected KAG runtime')
const createRuntime = await loadHeadlessRuntime(variant)

for (const binary of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}: KAG expressions and line callbacks edit the live choice dictionary through a fresh-VM chapter bookmark`, { timeout: 60000 }, async () => {
    const files = { ...kagLiveFiles, 'live.tjs': kagLiveSource, 'startup.tjs': binary
      ? 'Scripts.compileStorage("live.tjs","savedata/live.cjs",false,true,false);Scripts.execStorage("savedata/live.cjs");'
      : 'Scripts.execStorage("live.tjs");' }, failures: unknown[] = []
    const first = await headless(files, { createRuntime })
    let saved: Uint8Array | undefined, ticket: Uint8Array | undefined, express: Uint8Array | undefined
    try {
      await first.session.start()
      for (const [id, expected] of Object.entries(kagLiveExpected))
        assert.equal(await first.session.evaluate(`kagLiveObserve(${JSON.stringify(id)})`), expected, id)
      saved = first.session.exportSaves().find((entry) => entry.path === 'live-bookmark.tjs')?.bytes
      assert(saved?.length, 'The real Dictionary.saveStruct must write the chapter bookmark')
      ticket = first.session.exportSaves().find(entry => entry.path === 'live-scan-save.tjs')?.bytes
      assert(ticket?.length, 'Missing bookmark with the callback-selected caller')
      express = first.session.exportSaves().find(entry => entry.path === 'live-scan-express.tjs')?.bytes
      assert(express?.length, 'Missing bookmark inside the selected elsif branch')
      if (binary) assert.equal(new TextDecoder().decode(first.session.exportSaves()
        .find((entry) => entry.path === 'savedata/live.cjs')!.bytes.subarray(0, 4)), 'TJS2')
    } catch (error) { failures.push(error) }
    try {
      await first.session.stop()
      assert.equal(first.session.snapshot().handles, 0)
      assert(Object.values(first.session.inspectOwnership()).every(count => count === 0))
    } catch (error) { failures.push(error) }
    if (!failures.length) {
      const second = await headless({ ...files, 'live-bookmark.tjs': saved!, 'live-scan-save.tjs': ticket!,
        'live-scan-express.tjs': express! }, { createRuntime })
      try {
        await second.session.start()
        assert.equal(await second.session.evaluate('kagLiveResumeFile("live-bookmark.tjs")'), 'RESUME 7|1|AFTER|0')
        for (let i = 0; i < 2; i++) {
          assert.equal(await second.session.evaluate('scanImport("live-scan-save.tjs")'), scanRoute)
          assert.equal(await second.session.evaluate('scanImport("live-scan-express.tjs")'), scanExpressRoute)
        }
      } catch (error) { failures.push(error) }
      try {
        await second.session.stop()
        assert.equal(second.session.snapshot().handles, 0)
        assert(Object.values(second.session.inspectOwnership()).every(count => count === 0))
      } catch (error) { failures.push(error) }
    }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'KAG live choice dictionaries or cleanup failed', { cause: failures[0] })
  })

const observedSource = String.raw`
var observedTag,observedReads=0,observedLogs=0;
property observedCount {getter(){global.observedReads++;throw new Exception("Read count property");}}
class ObservedLine extends KAGParser {
 var mode;
 function ObservedLine(flag){super.KAGParser();mode=flag;debugLevel=tkdlNone;ignoreCR=true;}
 function onLabel(name,page){
  if(mode)global.observedTag.place=page;
 }
 function onScript(script,file,line){
  if(mode==2)delete global.observedTag.place;
 }
}
function observedHandler(line){
 if(line.indexOf("observed.ks : @ticket")<0 && line.indexOf("observed.ks : @end")<0)return;
 global.observedLogs++;
 global.Scripts.execStorage("stamp.tjs");
}
function observeLine(mode){
 var p=new ObservedLine(mode),row,result,failed=false,problem;
 global.observedLogs=global.observedReads=0;
 try{
  p.loadScenario("observed.ks");global.observedTag=p.getNextTag();
  p.debugLevel=tkdlVerbose;
  if(mode==3)Debug.addLoggingHandler(observedHandler);
  row=p.getNextTag();
  result=row.tagname+"|"+(row.place===void?"-":row.place);
  if(mode==3)result+="|"+[row.stamp,int(row.link===row),typeof row.rate,int(1/row.rate<0),
    int((&row.count)===(&global.observedCount)),row.taglist.join(",")].join("|");
  row=p.getNextTag();result+="|"+row.tagname+"|"+int(row.place===void);
  if(mode==3)result+="|"+row.stamp+"|"+int(row.link===void)+"|"+global.observedReads+"|"+global.observedLogs;
 }catch(e){failed=true;problem=e;}
 if(mode==3)Debug.removeLoggingHandler(observedHandler);
 global.observedTag=void;invalidate p;
 if(failed)throw problem;
 return result;
}
`

for (const binary of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}: collect only surviving line fields after handlers, including a suspended log observer`, { timeout: 60000 }, async () => {
    let resumes = 0
    const { session } = await headless({
      'observed.ks': '@seed\n*route|Port\n[iscript]\nremark\n[endscript]\n@ticket fare=7\n@end\n',
      'stamp.tjs': 'global.observedTag.stamp=global.observedLogs;if(global.observedLogs==1){' +
        'global.observedTag.link=global.observedTag;global.observedTag.rate=-0.0;&global.observedTag.count=&global.observedCount;}',
      'observe.tjs': observedSource,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("observe.tjs","savedata/observe.cjs",false,true,false);Scripts.execStorage("savedata/observe.cjs");'
        : 'Scripts.execStorage("observe.tjs");',
    }, {
      createRuntime(handler, control, options) {
        const observe: HostHandler = (operation, args, context) => {
          if (operation === 'KAG.resume') resumes++
          return handler(operation, args, context)
        }
        return createRuntime(observe, control, options)
      },
    })
    try {
      await session.start()
      const counts: number[] = []
      for (const [index, answer] of [
        'ticket|-|end|1',
        'ticket|Port|end|1',
        'ticket|-|end|1',
        'ticket|Port|1|1|Real|1|1|tagname,fare|end|1|2|1|0|2',
      ].entries()) {
        resumes = 0
        assert.equal(await session.evaluate(`observeLine(${index})`), answer)
        assert.equal(session.inspectOwnership().kagOperations, 0)
        assert.equal(session.inspectOwnership().kagParsers, 0)
        counts.push(resumes)
      }
      assert(counts[0]! > 0)
      assert.equal(counts[1], counts[0]! + 1, 'one read after both callbacks')
      assert.equal(counts[2], counts[0], 'the second callback removed the last field')
    } finally {
      await session.stop()
      assert.equal(session.snapshot().handles, 0)
      assert(Object.values(session.inspectOwnership()).every(count => count === 0))
    }
  })
