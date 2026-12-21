import assert from 'node:assert/strict'
import test from 'node:test'
import { AudioClock } from '../helpers/audio.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected transition VM')
const createRuntime = await loadHeadlessRuntime(variant)

const source = String.raw`
System.exitOnNoWindowStartup=false;
function clockScene(){
 var w=new Window();w.setInnerSize(2,1);
 var root=new Layer(w,null),f=new Layer(w,root),b=new Layer(w,root),shot=new Layer(w,root);
 w.add(shot);w.add(b);w.add(f);w.add(root);
 root.setSize(2,1);root.type=ltOpaque;
 f.setSize(2,1);f.type=ltOpaque;f.visible=true;
 b.setSize(2,1);b.type=ltOpaque;b.visible=false;
 shot.setSize(2,1);shot.type=ltOpaque;shot.visible=false;
 w.visible=true;
 return %[w:w,root:root,f:f,b:b,shot:shot];
}
var firstClock=clockScene(),secondClock=clockScene(),automaticReads=0,manualReads=0,finishes=0;
function autoState(){return [global.automaticReads,global.finishes,int(global.firstClock.f.visible)].join("|");}
function autoStart(){
 var c=global.firstClock;
 c.f.visible=false;
 c.f.onTransitionCompleted=function(dest,src){
  if(dest!==global.firstClock.f || src!==global.firstClock.b)throw new Exception("clock owners");
  global.finishes++;
 };
 c.f.beginTransition("crossfade",false,c.b,%[time:100,callback:function(){
  global.automaticReads++;
  global.firstClock.f.visible=global.automaticReads==1;
  return 50;
 }]);
}
function autoCopy(){
 var c=global.firstClock;
 c.w.update();c.shot.piledCopy(0,0,c.root,0,0,2,1);
 return autoState();
}
function manualStart(){
 var c=global.secondClock;
 c.f.beginTransition("crossfade",false,c.b,%[time:100,selfupdate:true,callback:function(){
  global.manualReads++;return 10;
 }]);
 c.w.update();
}
function manualRetry(){
 var c=global.secondClock,caught="";
 c.f.onTransitionCompleted=function(dest,src){global.finishes++;};
 c.f.beginTransition("crossfade",false,c.b,%[time:100,selfupdate:true,callback:function(){
  global.manualReads++;
  if(global.manualReads==1)throw new global.Exception("tick interrupted");
  return 100;
 }]);
 try{c.shot.piledCopy(0,0,c.root,0,0,2,1);}catch(e){caught=e.message;}
 c.shot.piledCopy(0,0,c.root,0,0,2,1);
 c.w.update();
 return [caught,global.manualReads,global.finishes,int(c.b.visible)].join("|");
}
function replaceClock(){
 var c=global.firstClock;
 c.f.onTransitionCompleted=function(dest,src){global.finishes++;};
 c.f.beginTransition("crossfade",false,c.b,%[time:100,callback:function(){
  global.automaticReads++;
  var scene=global.firstClock;
  scene.f.stopTransition();
  scene.f.visible=true;scene.b.visible=false;
  scene.f.beginTransition("crossfade",false,scene.b,%[time:100,callback:function(){
   global.automaticReads++;return 100;
  }]);
  return 100;
 }]);
}
`

async function fixture(binary: boolean, exercise: (read: (expression: string) => Promise<string>,
  advance: (ms: number) => Promise<void>, pauseFor: (ms: number) => void) => Promise<void>) {
  const clock = new AudioClock(), failures: unknown[] = []
  const { session, events } = await headless({
    'clock.tjs': source,
    'startup.tjs': binary
      ? 'Scripts.compileStorage("clock.tjs","savedata/clock.cjs",false,true,false);Scripts.execStorage("savedata/clock.cjs");'
      : 'Scripts.execStorage("clock.tjs");',
  }, { createRuntime, now: () => clock.now, schedule: clock.schedule })
  const advance = async (ms: number) => {
    clock.advance(ms)
    await session.idle()
    // Let the consumed frame settle its promise and arm the next wake.
    await new Promise(resolve => setTimeout(resolve, 0))
    await session.idle()
  }
  try {
    await session.start()
    await exercise(expression => session.evaluate(expression), advance, ms => {
      session.pause()
      clock.advance(ms)
      session.resume()
    })
    assert.deepEqual(events.filter(event => event.type === 'log' && event.level === 'error'), [])
  } catch (error) { failures.push(error) }
  try {
    await session.stop()
    assert.equal(clock.tasks.size, 0)
    assert.equal(session.snapshot().handles, 0)
    assert.equal(session.snapshot().bitmapBytes, 0)
    assert(Object.values(session.inspectOwnership()).every(count => count === 0))
  } catch (error) { failures.push(error) }
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, 'Transition clock or cleanup failed', { cause: failures[0] })
}

for (const binary of [false, true]) {
  const mode = binary ? 'bytecode' : 'source'
  test(`${mode}: automatic clocks run before visibility checks, only on a scheduled wake of their window`, { timeout: 60000 }, async () => {
    await fixture(binary, async (read, advance, pauseFor) => {
      await read('autoStart()')
      assert.equal(await read('autoCopy()'), '0|0|0')
      await advance(8)
      // A newly registered manual transition must leave the 16ms deadline intact.
      await read('manualStart()')
      const manual = await read('manualReads')
      assert.ok(Number(manual) > 0)
      await advance(8)
      assert.equal(await read('autoState()'), '1|0|1')
      assert.equal(await read('autoCopy()'), '1|0|1')
      assert.equal(await read('manualReads'), manual)
      pauseFor(500)
      await advance(15)
      assert.equal(await read('autoCopy()'), '1|0|1')
      // The second clock hides the layer while returning only half its duration.
      await advance(1)
      assert.equal(await read('autoState()'), '2|1|0')
      await advance(100)
      assert.equal(await read('autoState()'), '2|1|0')
    })
  })
  test(`${mode}: an interrupted manual clock can retry in the next complete snapshot`, { timeout: 60000 }, async () => {
    await fixture(binary, async read => {
      assert.equal(await read('manualRetry()'), 'tick interrupted|2|1|1')
    })
  })
  test(`${mode}: an old callback cannot deliver its terminal tick to a replacement on the same layer`, { timeout: 60000 }, async () => {
    await fixture(binary, async (read, advance) => {
      await read('replaceClock()')
      await advance(16)
      assert.equal(await read('autoCopy()'), '1|1|1')
      await advance(16)
      assert.equal(await read('autoState()'), '2|2|0')
    })
  })
}
