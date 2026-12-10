import assert from 'node:assert/strict'
import test from 'node:test'
import { headless } from '../helpers/headless.ts'
import { eventActionExpected, eventActionSource } from '../helpers/event-actions.ts'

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
var chosen=0,zeroArgs=0,route=new EventRouteAction(function(){global.chosen=7;});route.start();
var noargs=new Timer(function(){global.zeroArgs++;global.noargs.enabled=false;},"");noargs.interval=400;noargs.enabled=true;
`,
  }, { now: clock.now, schedule: clock.schedule })
  try {
    await session.start()
    for (const [id, expected] of Object.entries(eventActionExpected))
      assert.equal(await session.evaluate(`eventActionObserve(${JSON.stringify(id)})`), expected)
    assert.equal(await session.evaluate('chosen'), '0')
    clock.advance(399); await session.idle()
    assert.equal(await session.evaluate('route.ticks'), '0')
    clock.advance(1); await session.idle()
    assert.equal(await session.evaluate('route.state()'), '1|1|onTimer,onFire|1,1|1|1')
    assert.equal(await session.evaluate('chosen+"|"+zeroArgs'), '7|1')
    clock.advance(1200); await session.idle()
    assert.equal(await session.evaluate('route.state()'), '1|1|onTimer,onFire|1,1|1|1')
    assert.equal(await session.evaluate('zeroArgs'), '1')
    if (binary) assert.equal(Buffer.from(session.exportSaves().find(file => file.path === 'savedata/event-actions.cjs')!.bytes).toString('ascii', 0, 4), 'TJS2')
    assert.deepEqual(logs, [])
  } finally { await session.stop() }
})
