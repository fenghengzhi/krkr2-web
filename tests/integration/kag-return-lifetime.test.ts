import assert from 'node:assert/strict'
import test from 'node:test'
import { readText } from '../../src/backends/files/text-codecs.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import type { EngineSession } from '../../src/engine/session.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { integerStartup } from '../helpers/integer-saves.ts'
import { returnExpected, returnFiles, returnSource, tripResult } from '../helpers/kag-return-frames.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected VM')
const createRuntime = await loadHeadlessRuntime(variant)

const controls = returnSource + String.raw`
var tripHeld=[],tripRoot,tripRetry,tripAttempts=0;
function tripCycle(){
 for(var i=0;i<320;i++){
  var p=new TripReader();tripHeld.add(p);
  invalidate p;
  if(isvalid p)throw new Exception("reader still valid");
 }
 return tripHeld.count+"|"+tripClosed;
}
function tripFill(){
 for(var i=0;i<256;i++)tripHeld.add(new TripReader());
 try{new KAGParser();}catch(e){return e.message;}
 return "missing parser limit";
}
function tripReplace(){
 var p=tripHeld[320];invalidate p;
 p=new TripReader();tripHeld.add(p);
 p.loadScenario("trip-station.ks");return tripTag(p).place;
}
function tripRelease(){
 for(var i=0;i<tripHeld.count;i++){
  var p=tripHeld[i];if(isvalid p)invalidate p;
 }
 tripHeld.clear();return tripClosed;
}
class RetryReader extends KAGParser {
 function RetryReader(){super.KAGParser();debugLevel=tkdlNone;ignoreCR=true;}
 function finalize(){
  super.finalize();
  if(++global.tripAttempts==1)throw new Exception("reader veto");
 }
}
function tryClosing(){
 var p=new RetryReader();global.tripRetry=p;
 p.loadScenario("trip-station.ks");
 try{invalidate p;}catch(e){return e.message+"|"+int(isvalid p)+"|"+tripTag(p).place;}
 return "unexpected close";
}
function retryClosing(){
 var p=tripRetry;invalidate p;
 return tripAttempts+"|"+int(isvalid p);
}
class RetiredReader extends TripReader {
 function RetiredReader(){super.TripReader();}
 function onScenarioLoad(name){
  var failure=new Exception("left chapter");
  invalidate this;throw failure;
 }
}
function tripRetire(){
 var p=new RetiredReader();
 try{p.loadScenario("trip-pier.ks");}catch(e){return e.message+"|"+int(isvalid p);}
 return "unexpected load";
}
class ResumeAction extends TripReader {
 function ResumeAction(path){super.TripReader();restore(Scripts.evalStorage(path));}
 function action(event){return tripRead(this);}
}
function installResume(path){
 var p=new ResumeAction(path);
 global.tripRoot=new MenuItem(null,"Journey");
 tripRoot.add(new MenuItem(p,"Resume"));
 return tripRoot.children.count;
}
function tripLimit(field){
 var p=new TripReader(),d=p.store(),message="accepted";
 d[field]=%[count:4294967296+4097];
 try{p.restore(d);}catch(e){message=e.message;}
 invalidate p;return message;
}
class TripAlias {
 property number {getter(){throw new Exception("Read script identifier");}}
}
class TripUninitialized extends KAGParser {
 function TripUninitialized(p){__kagId=p.__kagId;}
}
function tripCopyOwners(){
 System.assignMessage("TVPKAGSpecifyKAGParser","bad source");
 System.assignMessage("TJSNativeClassCrash","bad target");
 var p=new TripReader(),copy=new TripReader(),other=new TripReader(),alias=new TripAlias();
 var invalid=new TripUninitialized(other),errors=[];
 p.restore(tripStart(p));other.loadScenario("trip-pier.ks");
 try{copy.assign(invalid);}catch(e){errors.add(e.message);}
 try{invalid.assign(p);}catch(e){errors.add(e.message);}
 try{copy.assign(%[] incontextof p);}catch(e){errors.add(e.message);}
 var a=p.__kagId,b=copy.__kagId;
 &p.__kagId=&alias.number;copy.__kagId=other.__kagId;
 copy.assign(p incontextof other);
 &p.__kagId=a;copy.__kagId=b;
 invalidate p;
 try{copy.assign(p);}catch(e){errors.add(e.message);}
 var answer=errors.join(",")+"|"+tripTag(other).place+"|"+tripRead(copy);
 invalidate copy;invalidate other;invalidate invalid;return answer;
}
class TripShadow extends TripReader {
 var __kagTag=%[tagname:"game"],__kagTagList=["game"],__kagParamDepth=11;
 var __kagParams=[],__kagParamNames=[],__kagMacros=%[privateName:"game"];
 var Dictionary=%[],Scripts=%[];
 function TripShadow(){super.TripReader();}
 function __host(){throw new Exception("shadowed host");}
 function __kagRun(){throw new Exception("shadowed tag reader");}
 function __kagAcceptTag(){throw new Exception("shadowed tag dictionary");}
 function __kagClearParams(){throw new Exception("shadowed parameter slots");}
}
function tripShadowRead(){
 var p=new TripShadow(),copy=new TripShadow(),preview=new TripReader(),alias=new TripAlias();
 var realDictionary=global.Dictionary,realArray=global.Array,result,failed=false,problem;
 // Game literals deliberately resolve the current global constructors.
 // Prepare the author's values before replacing both names. All parser
 // allocations, including load, store, restore and assign, happen afterwards.
 var args=[%[destination:"WEST",ticket:int("9007199254741029")]],shared=%[shared:true],rows=[];
 var gameDictionary=%[role:"dictionary"],gameArray=%[role:"array"];
 try{
  preview.loadScenario("trip-pier.ks");preview.macros.place="pier";preview.interrupt();
  &p.__kagId=&alias.number;copy.__kagId=preview.__kagId;
  global.Dictionary=gameDictionary;global.Array=gameArray;
  var book=tripStart(p,args);
  p.restore(book);
  p.macros.place="west";p.macroParams.value=shared;
  var held=p.macroParams;
  (preview.assign incontextof copy)(p incontextof preview);
  copy.macroParams.destination="EAST";copy.macros.place="east";
  rows.add(int(copy.macroParams!==held));rows.add(int(copy.macroParams.value===held.value));
  rows.add(p.macros.place);rows.add(copy.macros.place);rows.add(preview.macros.place);
  rows.add(p.__kagTag.tagname);rows.add(p.__kagParamDepth);rows.add(p.__kagMacros.privateName);
  rows.add(copy.store().macroArgs[0].destination);result=rows.join(",");
  result+="|"+tripRead(copy);
  copy.clear();invalidate copy;
  result+="|"+tripRead(p);
  result+="|"+preview.getNextTag().tagname;result+="|"+tripTag(preview).place;
  if(global.Dictionary!==gameDictionary || global.Array!==gameArray)throw new Exception("Lost game constructors");
 }catch(e){failed=true;problem=e;}
 global.Dictionary=realDictionary;global.Array=realArray;
 if(isvalid copy)invalidate copy;
 invalidate p;invalidate preview;
 if(failed)throw problem;
 return result;
}
class TripInterruptedCount {
 property count {getter(){throw new Exception("count interrupted");}}
}
function tripBadList(field,kind){
 var p=new TripReader(),d=tripStart(p),original=d[field],rows,message="accepted";
 System.assignMessage("TJSVariantConvertErrorToObject","row %1");
 if(kind=="count")rows=new TripInterruptedCount();
 else if(kind=="first"){rows=new TripUncounted();rows.count="2";}
 else if(kind=="dictionary"){rows=%[count:2];rows[0]=original[0];}
 else if(kind=="array")rows=[original[0],void];
 else{rows=new TripRows([],"rows",original[0]);rows[1]=void;}
 d[field]=rows;
 if(field=="macroArgs")d.macroArgStackDepth=2;
 try{p.restore(d);}catch(e){message=e.message;}
 message+="|"+p.callStackDepth;
 d[field]=original;d.macroArgStackDepth=1;p.restore(d);
 var answer=message+"|"+tripRead(p);
 invalidate p;return answer;
}
function writeTrip(path,binary){
 var p=new TripReader(),sequence=tripSave(p,path,binary);
 invalidate p;return sequence;
}
`

function resources(session: EngineSession) {
  const { kagParsers, kagOperations, weakOwners, menuSources } = session.inspectOwnership()
  return { kagParsers, kagOperations, weakOwners, menuSources }
}

async function finish(session: EngineSession) {
  await session.stop()
  assert.equal(session.snapshot().state, 'stopped')
  assert.equal(session.snapshot().handles, 0)
  assert(Object.values(session.inspectOwnership()).every(value => value === 0))
}

for (const bytecode of [false, true]) {
  const name = variant + '/' + (bytecode ? 'bytecode' : 'source')
  const files = { ...returnFiles, 'route.tjs': controls, 'startup.tjs': integerStartup(bytecode) }

  test(name + ': invalid readers release their slots even while held by the script', { timeout: 90000 }, async () => {
    const { session } = await headless(files, { createRuntime })
    try {
      await session.start()
      const baseline = resources(session)
      assert.equal(await session.evaluate('tripCycle()'), '320|320')
      assert.deepEqual(resources(session), baseline)
      assert.match(await session.evaluate('tripFill()'), /KAG parser instance budget exceeded/)
      // The parser and its native-owned dictionary state each have one
      // weak observer. Held, invalidated readers must release both.
      const full = { ...baseline, kagParsers: 256, weakOwners: baseline.weakOwners + 512 }
      assert.deepEqual(resources(session), full)
      assert.equal(await session.evaluate('tripReplace()'), 'PIER')
      assert.deepEqual(resources(session), full)
      assert.equal(await session.evaluate('tripRelease()'), '577')
      assert.deepEqual(resources(session), baseline)
    } finally { await finish(session) }
  })

  test(name + ': a vetoed reader still works, a retired callback keeps its original error', async () => {
    const { session } = await headless(files, { createRuntime })
    try {
      await session.start()
      const baseline = resources(session)
      assert.equal(await session.evaluate('tryClosing()'), 'reader veto|1|PIER')
      assert.deepEqual(resources(session), { ...baseline, kagParsers: 1, weakOwners: baseline.weakOwners + 2 })
      assert.equal(await session.evaluate('retryClosing()'), '2|0')
      assert.deepEqual(resources(session), baseline)
      assert.equal(await session.evaluate('tripRetire()'), 'left chapter|0')
      assert.equal(await session.evaluate('tripClosed'), '1')
      assert.deepEqual(resources(session), baseline)
    } finally { await finish(session) }
  })

  test(name + ': custom KAG callers are read in order and a partial restore can be retried', async t => {
    const { session } = await headless(files, { createRuntime })
    try {
      await session.start()
      const baseline = resources(session)
      for (const [id, expected] of Object.entries(returnExpected)) {
        const actual = await session.evaluate(`returnFrameObserve("${id}")`)
        t.diagnostic(JSON.stringify({ id, actual }))
        assert.equal(actual, expected, id)
        assert.deepEqual(resources(session), baseline, id)
      }
      assert.match(await session.evaluate('tripLimit("callStack")'), /Malformed KAG call stack/)
      assert.match(await session.evaluate('tripLimit("macroArgs")'), /Malformed KAG macro depth/)
      assert.deepEqual(resources(session), baseline)
    } finally { await finish(session) }
  })

  test(name + ': assign matches live parser instances through aliases and rejects stale or uninitialized readers', async () => {
    const { session } = await headless(files, { createRuntime })
    try {
      await session.start()
      const baseline = resources(session)
      assert.equal(await session.evaluate('tripCopyOwners()'),
        'bad source,bad target,bad source,bad source|PIER|' + tripResult)
      assert.deepEqual(resources(session), baseline)
    } finally { await finish(session) }
  })

  test(name + ': game-owned fields and an interrupted preview cannot redirect a live chapter or its saved callers', async () => {
    const { session } = await headless(files, { createRuntime })
    try {
      await session.start()
      const baseline = resources(session)
      assert.equal(await session.evaluate('tripShadowRead()'),
        '1,1,west,east,pier,game,11,game,EAST|' + tripResult.replace('WEST', 'EAST') + '|' + tripResult + '|interrupt|PIER')
      assert.deepEqual(resources(session), baseline)
    } finally { await finish(session) }
  })

  test(name + ': new KAG readers retain real containers when both global constructors have been replaced', async () => {
    const { session } = await headless(files, { createRuntime })
    try {
      await session.start()
      const baseline = resources(session)
      // Restore resumes from *dock, so the first letter is read again.
      assert.equal(await session.evaluate('tripNewReader(true)'), 'A|tagname,text|1|B|A|1|1|1|1')
      assert.deepEqual(resources(session), baseline)
    } finally { await finish(session) }
  })

  test(name + ': a missing first row keeps count, but an explicit void replaces the last row', async () => {
    const { session } = await headless(files, { createRuntime })
    try {
      await session.start()
      const baseline = resources(session)
      for (const field of ['callStack', 'macroArgs']) {
        for (const kind of ['count', 'first', 'dictionary', 'array', 'void']) {
          const error = kind === 'count' ? 'count interrupted' : kind === 'first' ? 'row (string)"2"' : 'row (void)'
          const depth = field === 'macroArgs' || kind === 'count' ? 2 : kind === 'first' ? 0 : 1
          const key = `tripBadList("${field}","${kind}")`
          assert.equal(await session.evaluate(key), `${error}|${depth}|${tripResult}`, key)
          assert.deepEqual(resources(session), baseline, key)
        }
      }
    } finally { await finish(session) }
  })

  test(name + ': menu actions own restored readers across two chapter returns, then release them', async () => {
    const saveStore = new MemorySaveStore(), slots = ['text', 'binary']
    const saved = new Map<string, Uint8Array>()
    for (const reopen of [false, true]) {
      const { session } = await headless(files, { createRuntime, saveStore })
      try {
        await session.start()
        const baseline = resources(session)
        for (const slot of slots) {
          const path = `System.dataPath+"${slot}.kdt"`
          if (!reopen) assert.equal(await session.evaluate(`writeTrip(${path},${slot === 'binary'})`), 's0,p0,s1,p1')
          const data = session.exportSaves().find(row => row.path === 'savedata/' + slot + '.kdt')?.bytes
          assert(data?.length, slot)
          if (slot === 'binary') assert.equal(Buffer.from(data).toString('ascii', 0, 8), 'KBAD100\0')
          else assert(new TextDecoder('utf-16le').decode(data).includes('9007199254741029'))
          if (reopen) assert.deepEqual(data, saved.get(slot))
          else saved.set(slot, data.slice())
          const closed = Number(await session.evaluate('tripClosed'))
          assert.equal(await session.evaluate(`installResume(${path})`), '1')
          await session.evaluate('System.doCompact(clIdle)')
          assert.equal(resources(session).kagParsers, 1)
          assert.equal(resources(session).menuSources, baseline.menuSources + 2)
          assert.equal(await session.evaluate('tripRoot.children[0].onClick()'), tripResult)
          await session.evaluate('invalidate tripRoot')
          await session.evaluate('System.doCompact(clIdle)')
          assert.equal(await session.evaluate('tripClosed'), String(closed + 1))
          assert.deepEqual(resources(session), baseline)
        }
      } finally { await finish(session) }
    }
  })
}

test(variant + ': stopping during the second call drains the suspended parser without posting a scene',
  { timeout: 30000 }, async () => {
    let arrived!: () => void, resume!: () => void
    const reading = new Promise<void>(resolve => { arrived = resolve })
    const barrier = new Promise<void>(resolve => { resume = resolve })
    const { session, logs } = await headless({
      ...returnFiles, 'route.tjs': controls, 'startup.tjs': integerStartup(false),
    }, {
      createRuntime,
      async readText(...args) {
        const text = await readText(...args)
        if (text === returnFiles['trip-pier.ks']) { arrived(); await barrier }
        return text
      },
    })
    try {
      await session.start()
      const result = session.evaluate(String.raw`(function(){
        var p=new TripReader();p.loadScenario("trip-station.ks");
        Debug.message("scene published="+tripTag(p).place);
      })()`).then(value => value, (error: unknown) => error)
      await Promise.race([reading, result.then(value => { throw new Error('Missed chapter read: ' + String(value)) })])
      assert.equal(resources(session).kagParsers, 1)
      assert.equal(resources(session).kagOperations, 1)
      const stopping = session.stop()
      resume()
      await stopping
      const error = await result
      assert(error instanceof Error && error.name === 'AbortError')
      assert(!logs.some(line => line.includes('scene published=')))
    } finally {
      resume()
      await finish(session)
    }
  })
