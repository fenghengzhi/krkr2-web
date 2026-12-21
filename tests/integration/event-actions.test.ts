import assert from 'node:assert/strict'
import test from 'node:test'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { assertCaughtNativeCalls } from '../helpers/caught-native-calls.ts'
import { eventReleaseNext, eventReleaseSource, eventReleaseOrder } from '../helpers/event-release.ts'
import { eventActionExpected, eventActionSource, timedEventExpected, timedEventSource } from '../helpers/event-actions.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected event VM')
const createRuntime = await loadHeadlessRuntime(variant)

class Clock {
  time = 0
  tasks = new Set<{ at: number; run(): void }>()
  now = () => this.time
  schedule = (run: () => void, delay: number) => {
    const task = { at: this.time + delay, run }; this.tasks.add(task)
    return () => { this.tasks.delete(task) }
  }
  advance(ms: number) {
    this.time += ms
    for (const task of [...this.tasks]) if (task.at <= this.time && this.tasks.delete(task)) task.run()
  }
}
for (const binary of [false, true]) test(`${binary ? 'bytecode' : 'source'}: Timer and AsyncTrigger action events choose a route through their real source objects`, async () => {
  const clock = new Clock(), { session, logs } = await headless({
    'event-actions.tjs': eventActionSource,
    'startup.tjs': (binary
      ? 'Scripts.compileStorage("event-actions.tjs","savedata/event-actions.cjs",false,true,false);Scripts.execStorage("savedata/event-actions.cjs");'
      : 'Scripts.execStorage("event-actions.tjs");') + String.raw`
var chosen=0,zeroArgs=0,route=new EventRouteAction(function(){global.chosen=7;},"400","0.5","1");route.start();
var noargs=new Timer(function(){global.zeroArgs++;global.noargs.enabled=false;},"");noargs.interval=400;noargs.enabled=true;
`,
  }, { createRuntime, now: clock.now, schedule: clock.schedule })
  try {
    await session.start()
    for (const [id, expected] of Object.entries(eventActionExpected))
      assert.equal(await session.evaluate(`${id.startsWith('event-property-') ? 'eventPropertyObserve' : 'eventActionObserve'}(${JSON.stringify(id)})`), expected)
    assert.equal(await session.evaluate('[int(route.timer.interval),route.trigger.cached,route.trigger.mode].join("|")'), '400|0|1')
    assert.equal(await session.evaluate('chosen'), '0')
    clock.advance(399); await session.idle()
    assert.equal(await session.evaluate('route.ticks'), '0')
    clock.advance(1); await session.idle()
    assert.equal(await session.evaluate('route.state()'), '1|1|onTimer,onFire|1,1|1|1')
    assert.equal(await session.evaluate('chosen+"|"+zeroArgs'), '7|1')
    clock.advance(1200); await session.idle()
    assert.equal(await session.evaluate('route.state()'), '1|1|onTimer,onFire|1,1|1|1')
    assert.equal(await session.evaluate('zeroArgs'), '1')
    // String "0.5" follows TJS integer conversion for bool (false), whereas
    // the Real 0.5 is true. Verify the actual queued trigger coalescing too.
    await session.evaluate('Scripts.exec(' + JSON.stringify(String.raw`
var repeated=0,repeatedTrigger=new AsyncTrigger(function(){global.repeated++;},"");
repeatedTrigger.cached="0.5";repeatedTrigger.mode="1";
System.eventDisabled=true;repeatedTrigger.trigger();repeatedTrigger.trigger();System.eventDisabled=false;
`) + ')')
    await session.idle(); assert.equal(await session.evaluate('repeated'), '2')
    await session.evaluate('Scripts.exec("repeatedTrigger.cached=0.5;System.eventDisabled=true;repeatedTrigger.trigger();repeatedTrigger.trigger();System.eventDisabled=false;")')
    await session.idle(); assert.equal(await session.evaluate('repeated'), '3')
    if (binary) assert.equal(Buffer.from(session.exportSaves().find(file => file.path === 'savedata/event-actions.cjs')!.bytes).toString('ascii', 0, 4), 'TJS2')
    assertCaughtNativeCalls(logs, 'event-actions', binary, 'eventActionBindings', eventActionSource, [
      ['sources.add(new AsyncTrigger())', 'new'], ['sources.add(new Timer(void))', 'new'],
      ['sources.add(new AsyncTrigger(42))', 'new'], ['sources.add(new Timer("owner"))', 'new'],
      ['sources.add(new AsyncTrigger(void))', 'new'], ['(t.onTimer incontextof fake)', 'call'],
      ['(a.onFire incontextof fake)', 'call'], ['(t.onTimer incontextof a)', 'call'],
      ['(a.onFire incontextof t)', 'call'], ['(a.trigger incontextof t)', 'call'],
      ['(a.cancel incontextof t)', 'call'],
    ])
  } finally { await session.stop() }
})

for (const binary of [false, true]) test(`${variant}/${binary ? 'bytecode' : 'source'}: the SDK timed route delivers the confirmed choice exactly once`,
  { timeout: 60000 }, async () => {
    const clock = new Clock(), { session, logs } = await headless({
      'events.tjs': timedEventSource,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("events.tjs","savedata/events.cjs",false,true,false);Scripts.execStorage("savedata/events.cjs");timedEventStart();'
        : 'Scripts.execStorage("events.tjs");timedEventStart();',
    }, { createRuntime, now: clock.now, schedule: clock.schedule })
    try {
      await session.start(); await session.idle()
      assert.equal(await session.evaluate('cancelCount+"|"+confirmed'), '0|1')
      for (let i = 0; i < 10; i++) {
        clock.advance(40); await session.idle()
        assert.equal(await session.evaluate('quietCount+"|"+activeCount+"|"+routeCount'), '0|1|' + Number(i >= 1))
      }
      assert.equal(await session.evaluate('timedEventResult()'), timedEventExpected)
      await session.evaluate('timedEventClose()')
      assert.equal(session.inspectOwnership().eventSources, 0)
      assert.deepEqual(logs, [])
    } finally {
      await session.stop()
      assert.equal(clock.tasks.size, 0)
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    }
  })

const countdownSource = eventActionSource + eventReleaseSource + String.raw`
var dormantTicks=0,nullTicks=0,selected=0,reserved=0,delayed,preview,dormant,empty,early;
var dispatchRows=[];
class ScheduledBeforeBase extends Timer {
 function ScheduledBeforeBase(){
  interval=50;capacity=1;enabled=true;super.Timer(null);
 }
 function onTimer(){enabled=false;global.dispatchRows.add("early");}
}
function setupEvents(){
 global.dormant=new Timer();global.empty=new Timer(null);
 dormant.onTimer=function(){global.dormantTicks++;};
 empty.onTimer=function(){global.nullTicks++;global.empty.enabled=false;};
 dormant.interval=25;empty.interval=25;dormant.enabled=true;empty.enabled=true;
 global.early=new ScheduledBeforeBase();
 global.delayed=new EventRouteAction(function(){global.selected++;},100,false,atmExclusive,true);
 global.preview=new EventRouteAction(function(){global.reserved++;},250,true,atmNormal,true);
 delayed.start();preview.start();
}
function eventSummary(){
 return [dormantTicks,nullTicks,selected,reserved,int(dormant.enabled),int(empty.enabled),
  int(early.interval),early.capacity,dispatchRows.join(","),delayed.timer.__eventId,
  preview.timer.__eventId,delayed.trigger.__actionName,preview.trigger.__actionName].join("|");
}
function postFromOtherSource(){
 System.eventDisabled=true;
 // Keep both uncached requests on the real destination. Cancellation
 // rebound to the preview must remove only its own pending callback.
 (preview.trigger.trigger incontextof delayed.trigger)();
 delayed.trigger.trigger();
 preview.trigger.trigger();
 (delayed.trigger.cancel incontextof preview.trigger)();
 System.eventDisabled=false;
}
function closeEvents(){
 invalidate delayed.timer;invalidate delayed.trigger;
 invalidate preview.timer;invalidate preview.trigger;
 invalidate early;invalidate empty;invalidate dormant;
 global.delayed=void;global.preview=void;
 global.early=void;global.empty=void;global.dormant=void;
}
`

for (const binary of [false, true]) test(`${variant}/${binary ? 'bytecode' : 'source'}: a second route cannot redirect the running countdown or cancel a different queued choice`,
  { timeout: 60000 }, async () => {
    const clock = new Clock()
    const { session, logs } = await headless({
      'countdown.tjs': countdownSource,
      'next-line.tjs': eventReleaseNext,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("countdown.tjs","savedata/countdown.cjs",false,true,false);Scripts.execStorage("savedata/countdown.cjs");'
        : 'Scripts.execStorage("countdown.tjs");',
    }, { createRuntime, now: clock.now, schedule: clock.schedule })
    try {
      await session.start()
      const baseline = session.inspectOwnership()
      await session.evaluate('setupEvents()')
      assert.equal(session.inspectOwnership().eventSources, baseline.eventSources + 7)
      assert.equal(session.inspectOwnership().weakOwners, baseline.weakOwners + 7)
      clock.advance(25); await session.idle()
      assert.equal(await session.evaluate('eventSummary()'), '0|1|0|0|1|0|50|1||313|313|game|game')
      clock.advance(74); await session.idle()
      assert.equal(await session.evaluate('eventSummary()'), '0|1|0|0|1|0|50|1|early|313|313|game|game')
      clock.advance(1); await session.idle()
      assert.equal(await session.evaluate('eventSummary()'), '0|1|1|0|1|0|50|1|early|313|313|game|game')
      assert.equal(await session.evaluate('delayed.state()'), '1|1|onTimer,onFire|1,1|1|1')
      await session.evaluate('postFromOtherSource()'); await session.idle()
      assert.equal(await session.evaluate('selected+"|"+reserved'), '3|0')
      clock.advance(150); await session.idle()
      assert.equal(await session.evaluate('eventSummary()'), '0|1|3|1|1|0|50|1|early|313|313|game|game')
      assert.equal(await session.evaluate('preview.state()'), '1|1|onTimer,onFire|1,1|1|1')
      await session.evaluate('closeEvents()')
      assert.equal(session.inspectOwnership().eventSources, baseline.eventSources)
      assert.equal(session.inspectOwnership().weakOwners, baseline.weakOwners)
      assert.equal(await session.evaluate('releaseInAction()'), '0')
      await session.idle()
      assert.equal(await session.evaluate('releaseRows.join(",")'), eventReleaseOrder)
      clock.advance(400); await session.idle()
      assert.equal(await session.evaluate('releaseRows.join(",")'), eventReleaseOrder)
      assert.equal(session.inspectOwnership().eventSources, baseline.eventSources)
      assert.equal(session.inspectOwnership().weakOwners, baseline.weakOwners)
      assert.deepEqual(logs, [])
    } finally {
      await session.stop()
      assert.equal(clock.tasks.size, 0)
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    }
  })
