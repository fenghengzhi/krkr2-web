import type {
  HostContext,
  HostObjectLifetime,
  ScriptObject,
  ScriptWeakObject,
} from '../script/runtime.ts'

export interface EventClock {
  now(): number
  schedule(callback: () => void, delay: number): () => void
}
// TimerIntf converts milliseconds to signed 64-bit fixed point before
// handing the nonnegative interval to TimerImpl. Only the individual
// thread sleep is limited to 0x7fffffff sub-millisecond units.
const ticksPerMillisecond = 65536
const longestTimerWait = Math.ceil(0x7fffffff / ticksPerMillisecond)
interface EventSource {
  id: number
  type: 'timer' | 'trigger'
  owner: ScriptWeakObject
  attached: boolean
  version: number
  pending: number
  enabled: boolean
  interval: number
  capacity: number
  mode: number
  cached: boolean
  next: number
}
export interface ScriptEventPost {
  callback: ScriptObject
  member: string
  priority: 0 | 1 | 2
  valid(): boolean
  discardable: boolean
  source: object
  replace: boolean
  onTaken(): void
}
export class ScriptEvents {
  private sources = new Map<number, EventSource>()
  private nextId = 1
  private cancelWake?: () => void
  private wakeVersion = 0
  private pausedAt?: number
  private disposed = false
  constructor(
    private readonly clock: EventClock,
    private readonly objects: HostContext & HostObjectLifetime,
    private readonly dispatch: (event: ScriptEventPost) => Promise<void>,
    private readonly onError: (error: unknown) => void,
    private readonly cancelQueued: (source: object) => void = () => {},
    private readonly laxTimers = false,
  ) {}

  get count(): number {
    return this.sources.size
  }

  create(type: 'timer' | 'trigger', object: ScriptObject, attached = true): number {
    if (this.disposed) throw new Error('Event scheduler is disposed')
    const id = this.nextId++
    let invalidated = false
    const owner = this.objects.observe(object, () => {
      invalidated = true
      this.destroy(id)
    })
    try {
      if (this.disposed || invalidated) throw new Error('Event owner has been invalidated')
      this.sources.set(id, {
        id,
        type,
        owner,
        attached,
        version: 0,
        pending: 0,
        enabled: false,
        interval: 1000 / ticksPerMillisecond,
        capacity: 6,
        mode: 0,
        cached: true,
        next: 0,
      })
      return id
    } catch (error) {
      this.objects.unobserve(owner)
      throw error
    }
  }
  get(id: number): EventSource {
    const source = this.sources.get(id)
    if (!source) throw new Error('Event source has been invalidated')
    return source
  }
  /** Native class fields can be configured before the base constructor
   * supplies its Owner. Preserve them but never fire a detached timer. */
  attach(id: number): void {
    const source = this.get(id)
    if (source.attached) return
    source.attached = true
    if (source.enabled) {
      source.next = (this.pausedAt ?? this.clock.now()) + source.interval
      this.arm()
    }
  }
  /** KAG assigns zero after every tag while skipping. At interval zero the
   * timer has no armed wake, and changing back to a positive interval always
   * computes a new deadline. Keep invalidating any already-taken delivery. */
  repeatZeroInterval(id: number): number | undefined {
    const source = this.sources.get(id)
    if (this.disposed || source?.type !== 'timer' || !Object.is(source.interval, 0) || source.pending) return
    if (source.enabled) source.version++
    return 1
  }
  set(id: number, property: string, value: number): void {
    const source = this.get(id)
    if (!Number.isFinite(value)) throw new Error(`Invalid event ${property}`)
    switch (property) {
      case 'interval':
        if (value < 0 || value >= 2 ** 47)
          throw new Error('Timer interval is outside the supported range')
        value = Math.round(value * ticksPerMillisecond) / ticksPerMillisecond
        source.interval = value
        // SetInterval restarts even an unchanged running interval and
        // cancels its pending notifications. A stopped timer only stores it.
        if (!source.enabled) return
        break
      case 'enabled':
        source.enabled = !!value
        if (source.enabled) {
          // SetEnabled(true) restarts the clock without cancelling events.
          source.next = (this.pausedAt ?? this.clock.now()) + source.interval
          this.arm()
          return
        }
        break
      case 'capacity':
        if (!Number.isInteger(value)) throw new Error('Invalid timer capacity')
        source.capacity = value
        return
      case 'mode':
        if (!Number.isInteger(value)) throw new Error('Invalid event mode')
        if (source.mode === value) return
        source.mode = value
        // BaseTimer changes future priority only. AsyncTrigger::SetMode
        // explicitly cancels any undelivered events on a change.
        if (source.type === 'timer') return
        break
      case 'cached':
        if (source.cached === !!value) return
        source.cached = !!value
        break
      default:
        throw new Error(`Unknown event property: ${property}`)
    }
    source.version++
    source.pending = 0
    this.cancelQueued(source)
    source.next = (this.pausedAt ?? this.clock.now()) + source.interval
    this.arm()
  }
  trigger(id: number): void {
    const source = this.get(id)
    if (source.type !== 'trigger') throw new Error('Only AsyncTrigger can be triggered directly')
    if (source.cached) {
      source.version++
      source.pending = 0
      this.cancelQueued(source)
    }
    this.post(source)
  }
  cancel(id: number): void {
    const source = this.get(id)
    source.version++
    source.pending = 0
    this.cancelQueued(source)
  }
  destroy(id: number): void {
    const source = this.sources.get(id)
    if (!source) return
    source.version++
    this.sources.delete(id)
    try {
      this.cancelQueued(source)
    } finally {
      this.objects.unobserve(source.owner)
      this.arm()
    }
  }
  // BaseTimer::Fire limits the queue for each owner. Scripts still see
  // their original capacity, including the zero (unlimited) sentinel.
  private queueLimit(source: EventSource): number {
    if (source.type === 'trigger') return 65535
    return this.laxTimers ? 1 : Math.min(source.capacity || 65535, 65535)
  }
  private post(source: EventSource): void {
    if (this.disposed || !source.attached || this.sources.get(source.id) !== source) return
    if (source.pending >= this.queueLimit(source)) return
    let callback: ScriptObject | undefined
    try {
      callback = this.objects.upgrade(source.owner)
    } catch (error) {
      this.onError(error)
      return
    }
    if (!callback) {
      this.destroy(source.id)
      return
    }
    if (this.disposed || this.sources.get(source.id) !== source) {
      this.objects.release(callback)
      return
    }
    const version = source.version,
      lease = callback
    source.pending++
    const valid = () =>
      !this.disposed && this.sources.get(source.id) === source && source.version === version
    let queued = true
    const onTaken = () => {
      if (!queued) return
      queued = false
      if (valid()) source.pending--
    }
    // The registry is weak; each queued/running event owns this separate lease.
    // Taking a job only changes capacity accounting. Keep its owner alive until
    // the suspendable callback completes, including cancellation/error paths.
    const settled = () => {
      onTaken()
      this.objects.release(lease)
    }
    try {
      void this.dispatch({
        callback: lease,
        member: source.type === 'timer' ? 'onTimer' : 'onFire',
        priority: source.mode === 1 ? 0 : source.mode === 2 ? 2 : 1,
        valid,
        source,
        onTaken,
        discardable: source.type === 'timer',
        replace: source.type === 'trigger' && source.cached,
      })
        .finally(settled)
        .catch(this.onError)
    } catch (error) {
      settled()
      this.onError(error)
    }
  }
  private arm(): void {
    const version = ++this.wakeVersion
    this.cancelWake?.()
    this.cancelWake = undefined
    if (this.disposed || this.pausedAt !== undefined) return
    let next = Infinity
    for (const source of this.sources.values())
      if (source.type === 'timer' && source.attached && source.enabled && source.interval > 0)
        next = Math.min(next, source.next)
    if (!Number.isFinite(next)) return
    this.cancelWake = this.clock.schedule(
      () => {
        if (version !== this.wakeVersion) return
        this.cancelWake = undefined
        const now = this.clock.now()
        for (const source of this.sources.values()) {
          if (
            source.type !== 'timer' ||
            !source.attached ||
            !source.enabled ||
            source.interval <= 0 ||
            source.next > now
          )
            continue
          const due = Math.floor((now - source.next) / source.interval) + 1
          // TimerImpl::Execute collapses an excessively late wake before
          // applying the owner's queue capacity. Resume from the current
          // tick in that case, discarding the old partial interval too.
          const overdue = due > 40
          source.next = overdue ? now + source.interval : source.next + due * source.interval
          const count = Math.max(0, Math.min(overdue ? 1 : due, this.queueLimit(source) - source.pending))
          for (let i = 0; i < count; i++) this.post(source)
        }
        this.arm()
      },
      // Keep distant deadlines intact. Passing the whole interval to a
      // browser timer would wrap a delay over 2^31 ms into an immediate wake.
      Math.min(longestTimerWait, Math.max(0, next - this.clock.now())),
    )
  }
  pause(discardTimers = false): void {
    if (discardTimers)
      for (const source of this.sources.values())
        if (source.type === 'timer') {
          source.version++
          source.pending = 0
          this.cancelQueued(source)
        }
    if (this.pausedAt === undefined) this.pausedAt = this.clock.now()
    this.arm()
  }
  resume(): void {
    if (this.pausedAt === undefined) return
    const elapsed = this.clock.now() - this.pausedAt
    for (const source of this.sources.values()) source.next += elapsed
    this.pausedAt = undefined
    this.arm()
  }
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.wakeVersion++
    this.cancelWake?.()
    this.cancelWake = undefined
    for (const id of this.sources.keys()) this.destroy(id)
  }
}
