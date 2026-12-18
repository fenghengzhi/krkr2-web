import assert from 'node:assert/strict'
import test from 'node:test'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import type { EngineSession } from '../../src/engine/session.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { kagNoticeExpected, kagNoticeFiles, kagNoticeSource } from '../helpers/kag-notifications.ts'
import { lanternFiles, lanternStates, lanternTicket } from '../helpers/kag-lantern.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected VM')
const createRuntime = await loadHeadlessRuntime(variant)

async function finish(session: EngineSession) {
  await session.stop()
  assert.equal(session.snapshot().handles, 0)
  assert(Object.values(session.inspectOwnership()).every(value => value === 0))
}

const failures = String.raw`
var traceActive,traceVisits=0,traceFailure="";
function stopTrace(line){
 var p=global.traceActive,msg=line.substr(9);
 if(msg=="trace-start.ks : jumped to : *sub"){
  global.traceVisits++;
  if(global.traceFailure=="invalidate")invalidate p;
  throw new Exception("signal lost");
 }
 if(msg=="trace-start.ks : returned to : (start) line offset 0"){
  p.clearCallStack();p.callLabel("*sub");
 }
}
function failedTrace(action){
 var p=new KAGParser(),why="no failure";
 global.traceActive=p;global.traceFailure=action;global.traceVisits=0;
 p.loadScenario("trace-start.ks");
 Debug.addLoggingHandler(stopTrace);
 try{p.goToLabel("*sub");}catch(e){why=e.message;}
 if(!(isvalid p))return why+"|closed|"+traceVisits;
 var label=p.curLabel,line=p.curLine;
 p.goToLabel("*sub");invalidate p;return [why,label,line,traceVisits].join("|");
}
function replacedTrace(){
 System.assignMessage("TVPKAGReturnLostSync","changed caller");
 var p=new KAGParser(),why="no failure";global.traceActive=p;
 p.loadScenario("trace-start.ks");p.callLabel("*sub");
 Debug.addLoggingHandler(stopTrace);
 try{p.getNextTag();}catch(e){why=e.message;}
 Debug.removeLoggingHandler(stopTrace);
 var answer=[why,p.callStackDepth,p.curLabel].join("|");invalidate p;return answer;
}
`

for (const binary of [false, true]) {
  const mode = variant + '/' + (binary ? 'bytecode' : 'source')
  test(mode + ': KAG observers run between original control operations and unwind failed or replaced readers',
    { timeout: 60000 }, async () => {
      const { session } = await headless({ ...kagNoticeFiles, 'observe.tjs': kagNoticeSource + failures,
        'startup.tjs': binary
          ? 'Scripts.compileStorage("observe.tjs","savedata/observe.cjs",false,true,false);Scripts.execStorage("savedata/observe.cjs");'
          : 'Scripts.execStorage("observe.tjs");',
      }, { createRuntime })
      try {
        await session.start()
        for (const [id, expected] of Object.entries(kagNoticeExpected)) {
          assert.equal(await session.evaluate(`kagNoticeObserve("${id}")`), expected, id)
          assert.equal(session.inspectOwnership().kagOperations, 0)
        }
        for (const [expression, expected] of [
          ['failedTrace("jump")', 'signal lost|*sub|1|1'],
          ['failedTrace("invalidate")', 'signal lost|closed|1'],
          ['replacedTrace()', 'changed caller|1|*sub'],
        ] as const) {
          assert.equal(await session.evaluate(expression), expected)
          assert.equal(session.inspectOwnership().kagOperations, 0)
          assert.equal(session.inspectOwnership().kagParsers, 0)
        }
      } finally { await finish(session) }
    })

  test(mode + ': a signal handler reads a script, saves the active caller and restores it in another session',
    { timeout: 60000 }, async () => {
      const saveStore = new MemorySaveStore()
      let ticket: Uint8Array | undefined
      for (const reopen of [false, true]) {
        const { session, logs } = await headless(lanternFiles(binary), { createRuntime, saveStore })
        try {
          await session.start()
          if (!reopen) assert.equal(await session.evaluate('lanternStep()'), lanternStates[0])
          assert.equal(await session.evaluate(`lanternStep(${reopen})`), lanternStates[1])
          assert.equal(await session.evaluate('lanternSaved()'), lanternTicket)
          const jump = 'light.ks : jumped to : *signal'
          const history = (await session.evaluate('Debug.getLastLog()')).split('\r\n').map(line => line.slice(9))
          assert.equal(history[history.indexOf(jump) + 1], 'lamp:1')
          assert.equal(logs[logs.indexOf('lamp:1') + 1], jump)
          assert.equal(await session.evaluate('lanternStep()'), lanternStates[2])
          assert.equal(session.inspectOwnership().kagOperations, 0)
          const data = session.exportSaves().find(file => file.path === 'savedata/lantern.kdt')?.bytes
          assert(data?.length)
          if (reopen) assert.deepEqual(data, ticket)
          else ticket = data.slice()
        } finally { await finish(session) }
      }
    })
}

test(variant + ': verbose logging bounds a long diagnostic while leaving the whole scenario available', async () => {
  const line = 'A'.repeat(256 * 1024 + 53)
  const { session, logs } = await headless({
    'long.ks': line,
    'startup.tjs': 'var p=new KAGParser();p.debugLevel=tkdlVerbose;p.loadScenario("long.ks");',
  }, { createRuntime })
  try {
    await session.start()
    assert.equal(await session.evaluate('p.getNextTag().text+"|"+p.curLineStr.length'), 'A|' + line.length)
    const trace = logs.filter(msg => msg.startsWith('long.ks : '))
    assert.equal(trace.length, 1)
    assert(trace[0]!.length <= 256 * 1024 && trace[0]!.endsWith('…[日志截断]'))
  } finally { await finish(session) }
})

test(variant + ': stopping inside a suspended logging handler cancels the parser and pending delivery',
  { timeout: 30000 }, async () => {
    let reached!: () => void, unblock!: () => void
    const arrival = new Promise<void>(resolve => { reached = resolve })
    const barrier = new Promise<void>(resolve => { unblock = resolve })
    const { session, logs } = await headless(lanternFiles(false), {
      createRuntime(handler, control, options) {
        return createRuntime(async (operation, args, context) => {
          if (operation === 'Scripts.execStorage' && args[0] === 'lamp.tjs') {
            reached()
            await barrier
          }
          return handler(operation, args, context)
        }, control, options)
      },
    })
    try {
      await session.start()
      assert.equal(await session.evaluate('lanternStep()'), lanternStates[0])
      const pending = session.evaluate('lanternStep()').then(value => value, (error: unknown) => error)
      await Promise.race([arrival, pending.then(value => { throw new Error('Missed lamp read: ' + String(value)) })])
      assert.equal(session.inspectOwnership().kagOperations, 1)
      const stopping = session.stop()
      unblock()
      await stopping
      const error = await pending
      assert(error instanceof Error && error.name === 'AbortError')
      assert(!logs.includes('lamp:1') && !logs.includes('light.ks : jumped to : *signal'))
    } finally { unblock(); await finish(session) }
  })
