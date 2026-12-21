import assert from 'node:assert/strict'
import test from 'node:test'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { integerStartup } from '../helpers/integer-saves.ts'
import { kagDispatchExpected, kagDispatchFiles, kagDispatchSource } from '../helpers/kag-dispatch.ts'
import { quoteFiles, quoteSteps } from '../helpers/kag-quote.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected VM')
const createRuntime = await loadHeadlessRuntime(variant)

const consoleSource = String.raw`
var dispatchHeaders=0,dispatchMessages=0,dispatchCaught=0,dispatchReader;
function dispatchLog(line){
 if(line.indexOf("==== An exception occured at ")>=0)global.dispatchHeaders++;
 if(line.substr(9)=="quote checked")global.dispatchMessages++;
}
function dispatchInvalid(){
 try{global.dispatchReader.callLabel();}catch(e){global.dispatchCaught++;}
}
function dispatchPrice(fail){
 dispatchInvalid();Debug.message("quote checked");
 if(fail)throw new Exception("no fare");
 return 19;
}
function dispatchDiagnostics(){
 var p=new KAGParser(),result,why="no error";
 global.dispatchReader=p;p.debugLevel=tkdlNone;
 Debug.startLogToFile(true);Debug.addLoggingHandler(dispatchLog);
 try{
  p.loadScenario("diagnostics.ks");
  var price=p.getNextTag().value,inside=global.dispatchHeaders;
  dispatchInvalid();
  var restored=global.dispatchHeaders-inside;
  try{p.getNextTag();}catch(e){why=e.message;}
  var after=global.dispatchHeaders;
  dispatchInvalid();
  result=[price,inside,restored,why,global.dispatchHeaders-after,dispatchCaught,dispatchMessages].join("|");
 }catch(e){Debug.removeLoggingHandler(dispatchLog);invalidate p;global.dispatchReader=void;throw e;}
 Debug.removeLoggingHandler(dispatchLog);invalidate p;global.dispatchReader=void;return result;
}
`

for (const binary of [false, true]) {
  const mode = variant + '/' + (binary ? 'bytecode' : 'source')
  test(mode + ': optional KAG events and anonymous expression scope follow script dispatch',
    { timeout: 60000 }, async () => {
      const { session } = await headless({
        ...kagDispatchFiles, 'startup.tjs': integerStartup(binary),
        'route.tjs': kagDispatchSource + consoleSource,
        'diagnostics.ks': '@offer value=&"dispatchPrice(false)"\n@offer value=&"dispatchPrice(true)"\n',
      }, { createRuntime })
      try {
        await session.start()
        for (const [id, expected] of Object.entries(kagDispatchExpected)) {
          assert.equal(await session.evaluate(`kagDispatchObserve("${id}")`), expected, id)
          assert.equal(session.inspectOwnership().kagOperations, 0, id)
          assert.equal(session.inspectOwnership().kagParsers, 0, id)
        }
        assert.equal(await session.evaluate('dispatchDiagnostics()'), '19|0|1|no fare|1|4|2')
        assert.equal(session.inspectOwnership().kagOperations, 0)
        assert.equal(session.inspectOwnership().kagParsers, 0)
        assert.equal(await session.evaluate('Scripts.eval("6*7")'), '42')
      } finally {
        await session.stop()
        assert.equal(session.snapshot().handles, 0)
        assert(Object.values(session.inspectOwnership()).every(value => value === 0))
      }
    })

  test(mode + ': an active KAG expression survives nested storage reads and cache turnover during a saved trip',
    { timeout: 60000 }, async () => {
      const { session } = await headless(quoteFiles(binary), { createRuntime })
      try {
        await session.start()
        let ticket: Uint8Array | undefined
        for (const expected of quoteSteps) {
          assert.equal(await session.evaluate('quoteStep()'), expected)
          assert.equal(session.inspectOwnership().kagOperations, 0)
          assert.equal(session.inspectOwnership().kagParsers, 0)
          const bytes = session.exportSaves().find(file => file.path === 'savedata/fare.kdt')?.bytes
          assert(bytes?.length)
          if (ticket) assert.deepEqual(bytes, ticket)
          else ticket = bytes.slice()
          assert.equal(await session.evaluate(
            '(function(){var s=Scripts.evalStorage(quoteSlot);return [s.storageName,s.curLabel,s.callStack.count,s.callStack[0].storage].join("|");})()',
          ), 'counter.ks|*price|1|terminal.ks')
        }
      } finally {
        await session.stop()
        assert.equal(session.snapshot().handles, 0)
        assert(Object.values(session.inspectOwnership()).every(value => value === 0))
      }
    })
}
