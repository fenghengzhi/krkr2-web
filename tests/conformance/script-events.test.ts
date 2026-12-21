import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ScriptEvents,
  type EventClock,
  type ScriptEventPost,
} from '../../src/engine/scheduler/events.ts'
import type {
  HostContext,
  HostObjectLifetime,
  ScriptObject,
  ScriptWeakObject,
} from '../../src/engine/script/runtime.ts'

// Model independent external references, weak observations and event leases.
// A native lifecycle notification can happen as soon as the last lease goes.
class Lifetime implements HostContext, HostObjectLifetime {
  readonly external = new Set<number>()
  readonly alive = new Set<number>()
  readonly leases = new Map<number, number>()
  readonly observers = new Map<number, { owner: number; invalidated(): void }>()
  onObserve?: (owner: ScriptObject) => void
  private nextOwner = 1
  private nextLease = 1000
  private nextObserver = 1

  owner(): ScriptObject {
    const id = this.nextOwner++
    this.external.add(id)
    this.alive.add(id)
    return { type: 'object', id, runtime: 1 }
  }
  drop(owner: ScriptObject): void {
    this.external.delete(owner.id)
    this.collect(owner.id)
  }
  private collect(owner: number): void {
    if (this.external.has(owner) || [...this.leases.values()].includes(owner)) return
    this.alive.delete(owner)
    for (const [id, entry] of [...this.observers]) {
      if (entry.owner !== owner) continue
      this.observers.delete(id)
      entry.invalidated()
    }
  }
  observe(owner: ScriptObject, invalidated: () => void): ScriptWeakObject {
    const id = this.nextObserver++
    this.observers.set(id, { owner: owner.id, invalidated })
    this.onObserve?.(owner)
    return { type: 'weak-object', id, runtime: 1 }
  }
  upgrade(weak: ScriptWeakObject): ScriptObject | undefined {
    const entry = this.observers.get(weak.id)
    if (!entry || !this.alive.has(entry.owner)) return
    const id = this.nextLease++
    this.leases.set(id, entry.owner)
    return { type: 'object', id, runtime: 1 }
  }
  unobserve(weak: ScriptWeakObject): void {
    this.observers.delete(weak.id)
  }
  retain(): ScriptObject {
    throw new Error('Event registration must not retain its owner')
  }
  release(object: ScriptObject): void {
    const owner = this.leases.get(object.id)
    assert.notEqual(owner, undefined, 'Lease released twice or foreign handle released')
    this.leases.delete(object.id)
    this.collect(owner!)
  }
  snapshot(): ReturnType<HostContext['snapshot']> {
    throw new Error('Scheduler must not snapshot script objects')
  }
}

class Clock implements EventClock {
  time = 0
  readonly tasks = new Set<{ at: number; run(): void }>()
  now = () => this.time
  schedule = (run: () => void, delay: number) => {
    const task = { at: this.time + delay, run }
    this.tasks.add(task)
    return () => {
      this.tasks.delete(task)
    }
  }
  advance(ms: number): void {
    this.time += ms
    for (const task of [...this.tasks])
      if (task.at <= this.time && this.tasks.delete(task)) task.run()
  }
}

interface Job {
  event: ScriptEventPost
  resolve(): void
  reject(error: unknown): void
}
class Queue {
  jobs: Job[] = []
  disabled = false
  failure?: 'throw' | 'reject'
  dispatch = (event: ScriptEventPost): Promise<void> => {
    if (this.failure === 'throw') throw new Error('dispatch failed synchronously')
    if (this.failure === 'reject') return Promise.reject(new Error('dispatch failed'))
    if (this.disabled && event.discardable) {
      event.onTaken()
      return Promise.resolve()
    }
    if (event.replace) this.cancel(event.source)
    return new Promise<void>((resolve, reject) => {
      this.jobs.push({ event, resolve, reject })
    })
  }
  cancel = (source: object): void => {
    const removed = this.jobs.filter((job) => job.event.source === source)
    this.jobs = this.jobs.filter((job) => job.event.source !== source)
    for (const job of removed) {
      job.event.onTaken()
      job.resolve()
    }
  }
  take(): Job {
    const job = this.jobs.shift()!
    assert.ok(job)
    job.event.onTaken()
    return job
  }
}

function setup(laxTimers = false) {
  const objects = new Lifetime(),
    clock = new Clock(),
    queue = new Queue(),
    errors: unknown[] = []
  const events = new ScriptEvents(
    clock,
    objects,
    queue.dispatch,
    (error) => errors.push(error),
    queue.cancel,
    laxTimers,
  )
  return { events, objects, clock, queue, errors }
}
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

test('a detached Timer keeps settings but cannot fire until its native constructor supplies an owner', async () => {
  const { events, objects, clock, queue } = setup()
  const dormant = objects.owner(), live = objects.owner()
  const first = events.create('timer', dormant, false), second = events.create('timer', live)
  events.set(first, 'interval', 8)
  events.set(first, 'enabled', 1)
  assert.equal(clock.tasks.size, 0)
  events.set(second, 'interval', 48)
  events.set(second, 'enabled', 1)
  clock.advance(48)
  assert.equal(queue.jobs.length, 1)
  const tick = queue.take()
  assert.equal(tick.event.source, events.get(second))
  tick.resolve()
  events.attach(first)
  clock.advance(7)
  events.attach(first)
  assert.equal(queue.jobs.length, 0)
  clock.advance(1)
  const next = queue.take()
  assert.equal(next.event.source, events.get(first))
  next.resolve()
  await settle()
  objects.drop(dormant)
  objects.drop(live)
  assert.equal(clock.tasks.size, 0)
  assert.equal(events.count, 0)
  assert.equal(objects.leases.size, 0)
})

test('a long route timer spans bounded sleeps, pauses and a nearer chapter timer without firing early', async () => {
  const { events, objects, clock, queue } = setup()
  const far = events.create('timer', objects.owner()), near = events.create('timer', objects.owner())
  const interval = 2 ** 32 + 25.5
  events.set(far, 'interval', interval)
  events.set(far, 'enabled', 1)
  assert.equal(events.get(far).interval, interval)
  assert.equal([...clock.tasks][0]!.at, 32768)
  clock.advance(32768)
  assert.equal(queue.jobs.length, 0)
  assert.equal([...clock.tasks][0]!.at, 65536)
  events.set(near, 'interval', 20)
  events.set(near, 'enabled', 1)
  clock.advance(20)
  const first = queue.take()
  assert.equal(first.event.source, events.get(near))
  first.resolve()
  events.set(near, 'enabled', 0)
  events.pause()
  clock.advance(500)
  events.resume()
  clock.advance(interval - 32768 - 20 - .5)
  assert.equal(queue.jobs.length, 0)
  clock.advance(.5)
  const second = queue.take()
  assert.equal(second.event.source, events.get(far))
  second.resolve()
  events.dispose()
  await settle()
  assert.equal(objects.leases.size, 0)
  assert.equal(clock.tasks.size, 0)
})

test('weak timer registration allows implicit destruction and rejects a late cancelled wake', () => {
  const { events, objects, clock, queue } = setup(),
    owner = objects.owner()
  const id = events.create('timer', owner)
  events.set(id, 'interval', 10)
  events.set(id, 'enabled', 1)
  const stale = [...clock.tasks][0]!
  assert.equal(objects.leases.size, 0)
  assert.equal(events.count, 1)
  objects.drop(owner)
  assert.equal(events.count, 0)
  assert.equal(objects.observers.size, 0)
  assert.equal(clock.tasks.size, 0)
  clock.time = 100
  stale.run()
  assert.equal(queue.jobs.length, 0)
  assert.equal(clock.tasks.size, 0)
  assert.throws(() => events.get(id), /invalidated/)
})

test('a trigger lease outlives its external owner through both queuing and suspended delivery', async () => {
  const { events, objects, queue } = setup(),
    owner = objects.owner()
  const id = events.create('trigger', owner)
  events.trigger(id)
  objects.drop(owner)
  assert.equal(objects.alive.size, 1)
  assert.equal(events.get(id).pending, 1)
  const job = queue.take()
  assert.equal(job.event.member, 'onFire')
  assert.equal(events.get(id).pending, 0)
  assert.equal(objects.leases.size, 1)
  assert.equal(job.event.valid(), true)
  await settle()
  assert.equal(objects.alive.size, 1)
  job.resolve()
  await settle()
  assert.equal(objects.leases.size, 0)
  assert.equal(objects.alive.size, 0)
  assert.equal(events.count, 0)
})

test('timer capacity excludes a running callback while pause discards only queued leases', async () => {
  const { events, objects, clock, queue } = setup(),
    owner = objects.owner()
  const id = events.create('timer', owner)
  events.set(id, 'interval', 10)
  events.set(id, 'capacity', 1)
  events.set(id, 'enabled', 1)
  clock.advance(20)
  assert.equal(queue.jobs.length, 1)
  const active = queue.take()
  assert.equal(active.event.member, 'onTimer')
  clock.advance(20)
  assert.equal(queue.jobs.length, 1)
  assert.equal(objects.leases.size, 2)
  events.pause(true)
  await settle()
  assert.equal(queue.jobs.length, 0)
  assert.equal(objects.leases.size, 1)
  active.resolve()
  await settle()
  assert.equal(objects.leases.size, 0)
  events.resume()
  assert.equal(clock.tasks.size, 1)
  objects.drop(owner)
  assert.equal(clock.tasks.size, 0)
})

test('a late wake keeps 40 periods but collapses 41, then restarts at a full interval', async () => {
  const { events, objects, clock, queue } = setup(), owner = objects.owner()
  const id = events.create('timer', owner)
  events.set(id, 'capacity', 0)
  events.set(id, 'interval', 10)
  events.set(id, 'enabled', 1)
  clock.advance(407)
  assert.equal(queue.jobs.length, 40)
  while (queue.jobs.length) queue.take().resolve()
  clock.advance(3)
  assert.equal(queue.jobs.length, 1, 'ordinary catch-up preserves the original phase')
  queue.take().resolve()
  clock.advance(417)
  assert.equal(queue.jobs.length, 1)
  clock.advance(3)
  assert.equal(queue.jobs.length, 1, 'the abandoned phase cannot fire again')
  clock.advance(7)
  assert.equal(queue.jobs.length, 2)
  events.dispose()
  await settle()
  assert.equal(objects.leases.size, 0)
  assert.equal(clock.tasks.size, 0)
})

test('changing timer priority or restarting preserves queued jobs, rewriting the same interval cancels them', async () => {
  const { events, objects, clock, queue } = setup(), id = events.create('timer', objects.owner())
  events.set(id, 'interval', 10)
  events.set(id, 'enabled', 1)
  clock.advance(16)
  events.set(id, 'mode', 1)
  clock.advance(4)
  assert.deepEqual(queue.jobs.map(job => job.event.priority), [1, 0])
  clock.advance(6)
  events.set(id, 'enabled', 1)
  events.set(id, 'mode', 17)
  clock.advance(4)
  assert.deepEqual(queue.jobs.map(job => job.event.priority), [1, 0])
  clock.advance(6)
  assert.deepEqual(queue.jobs.map(job => job.event.priority), [1, 0, 1])
  assert(queue.jobs.every(job => job.event.valid()))
  events.set(id, 'interval', 10)
  await settle()
  assert.equal(queue.jobs.length, 0)
  assert.equal(objects.leases.size, 0)
  clock.advance(10)
  assert.equal(queue.jobs.length, 1)
  events.dispose()
  await settle()
  assert.equal(objects.leases.size, 0)
})

test('lax timers have one pending lease per owner, independent of signed capacity and active callbacks', async () => {
  const { events, objects, clock, queue } = setup(true)
  for (const capacity of [-1, 0, 65536]) {
    const id = events.create('timer', objects.owner())
    events.set(id, 'interval', 10)
    events.set(id, 'capacity', capacity)
    events.set(id, 'enabled', 1)
    assert.equal(events.get(id).capacity, capacity)
  }
  clock.advance(50)
  assert.equal(queue.jobs.length, 3)
  const running = queue.take()
  clock.advance(50)
  clock.advance(50)
  assert.equal(queue.jobs.length, 3)
  assert.equal(objects.leases.size, 4)
  events.pause(true)
  await settle()
  assert.equal(objects.leases.size, 1)
  running.resolve()
  events.resume()
  clock.advance(10)
  assert.equal(queue.jobs.length, 3)
  events.dispose()
  await settle()
  assert.equal(objects.leases.size, 0)
})

test('cached replacement and cancellation release every queued trigger lease', async () => {
  const { events, objects, queue } = setup(),
    owner = objects.owner()
  const id = events.create('trigger', owner)
  events.trigger(id)
  const previous = queue.jobs[0]!.event
  events.trigger(id)
  await settle()
  assert.equal(previous.valid(), false)
  assert.equal(queue.jobs.length, 1)
  assert.equal(objects.leases.size, 1)
  events.set(id, 'cached', 0)
  await settle()
  events.trigger(id)
  events.trigger(id)
  assert.equal(queue.jobs.length, 2)
  events.cancel(id)
  await settle()
  assert.equal(events.get(id).pending, 0)
  assert.equal(objects.leases.size, 0)
  objects.drop(owner)
  assert.equal(events.count, 0)
})

for (const failure of ['throw', 'reject'] as const)
  test(`dispatch ${failure} releases the event lease and restores pending capacity`, async () => {
    const { events, objects, queue, errors } = setup(),
      owner = objects.owner()
    const id = events.create('trigger', owner)
    queue.failure = failure
    events.trigger(id)
    await settle()
    assert.equal(errors.length, 1)
    assert.equal(objects.leases.size, 0)
    assert.equal(events.get(id).pending, 0)
    objects.drop(owner)
    assert.equal(events.count, 0)
  })

test('disabled timer delivery drops its lease without leaking pending capacity', async () => {
  const { events, objects, clock, queue, errors } = setup(),
    owner = objects.owner()
  const id = events.create('timer', owner)
  events.set(id, 'interval', 10)
  events.set(id, 'enabled', 1)
  queue.disabled = true
  clock.advance(10)
  await settle()
  assert.equal(queue.jobs.length, 0)
  assert.equal(objects.leases.size, 0)
  assert.equal(events.get(id).pending, 0)
  assert.deepEqual(errors, [])
  objects.drop(owner)
})

test('a failed weak upgrade removes the stale source and cancels its prior jobs', async () => {
  const { events, objects, queue } = setup(),
    owner = objects.owner()
  const id = events.create('trigger', owner)
  events.set(id, 'cached', 0)
  events.trigger(id)
  // Simulate an already revoked token before its host invalidation is processed.
  objects.observers.clear()
  events.trigger(id)
  await settle()
  assert.equal(events.count, 0)
  assert.equal(queue.jobs.length, 0)
  assert.equal(objects.leases.size, 0)
  objects.drop(owner)
})

test('creation rolls back its observation if invalidation occurs before source registration', () => {
  const { events, objects } = setup(),
    owner = objects.owner()
  objects.onObserve = (object) => objects.drop(object)
  assert.throws(() => events.create('trigger', owner), /invalidated/)
  assert.equal(events.count, 0)
  assert.equal(objects.observers.size, 0)
  assert.equal(objects.leases.size, 0)
})

test('service disposal cancels queued jobs but preserves a running lease until rejection', async () => {
  const { events, objects, queue, errors } = setup(),
    owner = objects.owner()
  const id = events.create('trigger', owner)
  events.set(id, 'cached', 0)
  events.trigger(id)
  const active = queue.take()
  events.trigger(id)
  objects.drop(owner)
  events.dispose()
  events.dispose()
  await settle()
  assert.equal(events.count, 0)
  assert.equal(objects.observers.size, 0)
  assert.equal(queue.jobs.length, 0)
  assert.equal(objects.leases.size, 1)
  assert.equal(active.event.valid(), false)
  active.reject(new Error('cancelled'))
  await settle()
  assert.equal(objects.leases.size, 0)
  assert.equal(objects.alive.size, 0)
  assert.equal(errors.length, 1)
})

test('repeated zero intervals leave unrelated clocks armed and preserve cancellation and restart', async () => {
  const { events, objects, clock, queue, errors } = setup()
  const story = events.create('timer', objects.owner()), music = events.create('timer', objects.owner())
  const trigger = events.create('trigger', objects.owner())
  assert.equal(events.repeatZeroInterval(trigger), undefined)
  for (const [id, delay] of [[story, 5], [music, 20]] as const) {
    events.set(id, 'interval', delay)
    events.set(id, 'enabled', 1)
  }
  clock.advance(10)
  const current = queue.take()
  assert.equal(events.get(story).pending, 1)
  assert.equal(events.repeatZeroInterval(story), undefined)
  assert(current.event.valid())
  events.set(story, 'interval', 0)
  assert(!current.event.valid())
  assert.equal(queue.jobs.length, 0)
  current.resolve()
  const wake = [...clock.tasks][0]!, version = events.get(story).version
  for (let i = 0; i < 256; i++) assert.equal(events.repeatZeroInterval(story), 1)
  assert.equal(events.get(story).version, version + 256)
  assert.equal(clock.tasks.size, 1)
  assert(clock.tasks.has(wake))
  clock.advance(10)
  assert.equal(queue.jobs.length, 1)
  const note = queue.take()
  assert.equal(note.event.source, events.get(music))
  note.resolve()
  events.set(story, 'interval', 7)
  clock.advance(6)
  assert.equal(queue.jobs.length, 0)
  clock.advance(1)
  const resumed = queue.take()
  assert.equal(resumed.event.source, events.get(story))
  resumed.resolve()
  events.set(story, 'enabled', 0)
  events.set(story, 'interval', 0)
  const disabled = events.get(story).version
  assert.equal(events.repeatZeroInterval(story), 1)
  assert.equal(events.get(story).version, disabled)
  events.destroy(story)
  assert.equal(events.repeatZeroInterval(story), undefined)
  events.dispose()
  await settle()
  assert.equal(objects.leases.size, 0)
  assert.equal(clock.tasks.size, 0)
  assert.deepEqual(errors, [])
})
