import {
  isScriptObject,
  type HostReply,
  type ScriptObject,
  type ScriptRuntime,
  type ScriptValue,
} from '../script/runtime.ts'
import { ExecutionCancelled } from './control.ts'
import type { EventClock } from './events.ts'

/** Exclusive, input, normal and idle; continuous callbacks follow all four. */
export type EventPriority = 0 | 1 | 2 | 3
export type EventOutcome =
  | { readonly kind: 'delivered' | 'failed' | 'invalid' }
  | { readonly kind: 'dropped'; readonly reason: 'disabled' | 'source' }
  | { readonly kind: 'aborted' | 'disposed'; readonly error: unknown }
export interface EventAdmission {
  readonly status: 'accepted' | 'discarded'
  /** Event-body completion only; it does not prove a native/frame checkpoint. */
  readonly completion: Promise<void>
}
export interface EventOptions {
  valid?: () => boolean
  priority?: EventPriority
  discardable?: boolean
  /** Native continuation. Its body must gate any user callbacks separately. */
  internal?: boolean
  source?: object
  replace?: boolean
  onTaken?: () => void
  /** Synchronous host bookkeeping, after detachment and before completion settles.
   * Undefined roundToken means the event never entered a native event round. */
  onSettled?: (outcome: EventOutcome, roundToken?: number) => void
}
interface EventJob {
  previous?: EventJob
  next?: EventJob
  source?: object
  internal?: boolean
  sequence: number
  priority: EventPriority
  valid(): boolean
  prepare(): HostReply
  resolve(): void
  reject(error: unknown): void
  onError?(): void
  continuous?: boolean
  onTaken?(): void
  onSettled?: EventOptions['onSettled']
  roundToken?: number
  taken: boolean
  settled: boolean
}
interface PriorityQueue {
  first?: EventJob
  last?: EventJob
  firstInternal?: EventJob
}

// A short Wave loop can post hundreds of labels per second. Do not move the
// rest of that backlog on each take, or scan it for every new input packet.
// The sets keep admission order for teardown, including across priorities.
class PendingEvents {
  private readonly all = new Set<EventJob>()
  private readonly sources = new Map<object, Set<EventJob>>()
  private readonly groups: PriorityQueue[] = [{}, {}, {}, {}]

  get size() { return this.all.size }
  get hasInternal() { return this.groups.some(group => group.firstInternal !== undefined) }
  get onlyInput() { return !this.groups[0].first && !this.groups[2].first && !this.groups[3].first }

  add(job: EventJob): void {
    const group = this.groups[job.priority]
    job.previous = group.last
    if (group.last) group.last.next = job
    else group.first = job
    group.last = job
    if (job.internal) group.firstInternal ??= job
    this.all.add(job)
    if (job.source) {
      let entries = this.sources.get(job.source)
      if (!entries) {
        entries = new Set()
        this.sources.set(job.source, entries)
      }
      entries.add(job)
    }
  }

  private detach(job: EventJob): void {
    const group = this.groups[job.priority]
    if (job.previous) job.previous.next = job.next
    else group.first = job.next
    if (job.next) job.next.previous = job.previous
    else group.last = job.previous
    if (group.firstInternal === job) {
      // While script events are disabled native continuations still run, in
      // their original order. Never consume a script job to reach one.
      let next = job.next
      while (next && !next.internal) next = next.next
      group.firstInternal = next
    }
    job.previous = job.next = undefined
    this.all.delete(job)
    if (job.source) {
      const entries = this.sources.get(job.source)!
      entries.delete(job)
      if (!entries.size) this.sources.delete(job.source)
    }
  }

  take(priority: number, internalOnly: boolean, cutoff: number): EventJob | undefined {
    const group = this.groups[priority]
    const job = internalOnly ? group.firstInternal : group.first
    // Sequences are monotonic within a priority. They reset only with
    // input jobs left, and input is always eligible regardless of cutoff.
    if (!job || (priority !== 1 && job.sequence > cutoff)) return
    this.detach(job)
    return job
  }

  private remove(entries: Set<EventJob> | undefined): EventJob[] {
    // Detach the entire selection before any settlement hook can post a
    // replacement or cancel a different source.
    if (!entries) return []
    const jobs = [...entries]
    for (const job of jobs) this.detach(job)
    return jobs
  }

  cancel(source: object) { return this.remove(this.sources.get(source)) }
  drain() { return this.remove(this.all) }
}

interface ContinuousEntry {
  key: string
  callback?: ScriptObject
}
interface Round {
  /** Native work may finish while script events are disabled. Such a round
   * has its own cutoff and never enters the script/continuous/window tail. */
  internalCutoff?: number
  ownsContinuous: boolean
  emptyContinuous: boolean
  checkExclusive: boolean
  windowUpdateAllowed: boolean
  exhausted: boolean
  group: number
  continuous: number
  tick: number
  current?: EventJob
}
const empty = (): HostReply => ({ kind: 'value', value: undefined })

/** TJS owns each callback stack; TypeScript owns posting, ordering and lifetimes. */
export class SystemEvents {
  disabled = false
  private paused = false
  private pausedAt = 0
  private disposed = false
  private sequence = 0
  private cutoff = 0
  private exclusivePosted = false
  private token = 0
  private queued = false
  private readonly jobs = new PendingEvents()
  private rounds = new Map<number, Round>()
  private pump?: ScriptObject
  private entries: ContinuousEntry[] = []
  private registered = new Map<string, ContinuousEntry>()
  private continuousPending = false
  private continuousProcessing = false
  private nextContinuous = 0
  private cancelWake?: () => void
  private frequency = 0
  private externalContinuous = false
  private externalRemovalPending = false
  private readonly pendingListeners = new Set<() => void>()
  private readonly admissionReservations = new Set<object>()

  constructor(
    private readonly objects: ScriptRuntime,
    private readonly clock: EventClock,
    private readonly execute: (operation: () => HostReply) => Promise<void>,
    private readonly changed: () => void,
    private readonly error: (message: string, handled: boolean) => void,
  ) {}

  /** The native flag ends only after a continuous pass removes tombstones. */
  get continuousActive(): boolean {
    return this.entries.length > 0 || this.externalContinuous || this.externalRemovalPending
  }
  /** Layer transitions already have a frame clock. Only their final removed
   * hook needs a cleanup pass through the same continuous event dispatcher. */
  setExternalContinuous(active: boolean): void {
    if (this.disposed || active === this.externalContinuous) return
    this.externalContinuous = active
    if (!active) {
      this.externalRemovalPending = true
      if (!this.entries.length && !this.cancelWake && !this.continuousPending)
        this.nextContinuous = this.clock.now()
      this.armContinuous()
    }
    this.notifyPending()
  }

  /** Readiness for a fresh nested round, without taking jobs or invoking user predicates. */
  hasDispatchableWork(): boolean {
    if (this.disposed || this.paused || !this.pump) return false
    if (this.disabled) return this.jobs.hasInternal
    // Invalid jobs still need a round to settle them. A pending continuous tick
    // cannot reenter the continuous delivery that owns an outer callback.
    return this.jobs.size > 0 || (this.continuousPending && !this.continuousProcessing)
  }

  /** Return a continuation for the existing TJS pump; never enter the VM from JavaScript. */
  beginNested(options: { windowUpdate?: boolean } = {}): HostReply {
    return options.windowUpdate || this.hasDispatchableWork() ? this.begin() : empty()
  }

  /** Synchronous host-only wakeups. Callers recheck readiness after subscribing. */
  subscribePending(listener: () => void): () => void {
    if (this.disposed) return () => {}
    this.pendingListeners.add(listener)
    return () => {
      this.pendingListeners.delete(listener)
    }
  }

  private notifyPending(): void {
    for (const listener of [...this.pendingListeners]) {
      if (!this.pendingListeners.has(listener)) continue
      try {
        listener()
      } catch (error) {
        // Notification must not orphan a just-posted promise or stop another
        // modal waiter from waking. A failed observer is detached permanently.
        this.pendingListeners.delete(listener)
        this.reportInternal(error)
      }
    }
  }

  private reportInternal(error: unknown): void {
    try {
      this.error(String(error), false)
    } catch {
      /* Reporting must not interrupt owned-job cleanup. */
    }
  }

  private markTaken(job: EventJob): void {
    if (job.taken) return
    job.taken = true
    const callback = job.onTaken
    job.onTaken = undefined
    callback?.()
  }

  private settle(job: EventJob, outcome: EventOutcome): void {
    if (job.settled) return
    // Callers detach the job from jobs/current first. Hooks can cancel another
    // source or dispose the scheduler without seeing this job a second time.
    job.settled = true
    const callback = job.onSettled
    job.onSettled = undefined
    try {
      this.markTaken(job)
    } catch (error) {
      this.reportInternal(error)
    }
    try {
      callback?.(outcome, job.roundToken)
    } catch (error) {
      this.reportInternal(error)
    }
    if (outcome.kind === 'aborted' || outcome.kind === 'disposed') job.reject(outcome.error)
    else job.resolve()
  }

  post(prepare: () => HostReply, options: EventOptions = {}): Promise<void> {
    try {
      return this.enqueue(prepare, options).completion
    } catch (error) {
      return Promise.reject(error)
    }
  }

  /** Reserve capacity while external resource metadata is prepared. This owns
   * no script value and is not dispatchable work. Consume/release immediately
   * before a synchronous enqueue, or release on cancellation. */
  reserveAdmission(): () => void {
    if (this.disposed) throw new ExecutionCancelled()
    if (this.jobs.size + this.admissionReservations.size >= 65536)
      throw new Error('Event queue budget exceeded')
    const token = {}
    this.admissionReservations.add(token)
    return () => { this.admissionReservations.delete(token) }
  }

  /** Throw before accepting a new job; accepted/discarded jobs own their settlement hook. */
  enqueue(prepare: () => HostReply, options: EventOptions = {}): EventAdmission {
    const {
      valid = () => true,
      priority = 2,
      discardable = false,
      internal = false,
      source,
      replace,
      onTaken,
      onSettled,
    } = options
    if (this.disposed) throw new ExecutionCancelled()
    if (![0, 1, 2, 3].includes(priority)) throw new Error('Invalid event priority')
    const discarded = discardable && this.disabled && !internal
    if (!discarded) {
      if (source && replace) this.cancelSource(source)
      // A replacement's settlement hook may have stopped the scheduler.
      if (this.disposed) throw new ExecutionCancelled()
      if (this.jobs.size + this.admissionReservations.size >= 65536) throw new Error('Event queue budget exceeded')
    }
    let resolve!: () => void, reject!: (error: unknown) => void
    const completion = new Promise<void>((yes, no) => {
      resolve = yes
      reject = no
    })
    const job: EventJob = {
      source,
      internal,
      sequence: this.sequence,
      priority,
      prepare,
      valid,
      resolve,
      reject,
      onTaken,
      onSettled,
      taken: false,
      settled: false,
    }
    if (discarded) {
      this.settle(job, { kind: 'dropped', reason: 'disabled' })
      return { status: 'discarded', completion }
    }
    this.jobs.add(job)
    if (priority === 0 && (!internal || !this.disabled)) this.exclusivePosted = true
    this.notifyPending()
    this.kick()
    return { status: 'accepted', completion }
  }
  cancelSource(source: object): void {
    const removed = this.jobs.cancel(source)
    for (const job of removed) this.settle(job, { kind: 'dropped', reason: 'source' })
    this.notifyPending()
  }

  private abortDispatch(error: unknown): void {
    if (this.disposed) return
    this.disabled = true
    const jobs = this.jobs.drain()
    for (const round of this.rounds.values()) {
      if (round.current) jobs.push(round.current)
      round.current = undefined
    }
    this.rounds.clear()
    this.continuousProcessing = false
    for (const job of jobs) this.settle(job, { kind: 'aborted', error })
    try {
      this.changed()
    } catch (failure) {
      this.reportInternal(failure)
    }
    this.reportInternal(error)
    this.notifyPending()
  }
  private kick(): void {
    if (this.queued || this.rounds.size || !this.hasDispatchableWork()) return
    this.queued = true
    let execution: Promise<void>
    try {
      execution = this.execute(() => this.begin())
    } catch (error) {
      this.abortDispatch(error)
      this.queued = false
      return
    }
    void execution
      .catch((error) => {
        this.abortDispatch(error)
      })
      .finally(() => {
        this.queued = false
        this.kick()
      })
  }
  private begin(): HostReply {
    if (this.disposed || this.paused || !this.pump || (this.disabled && !this.jobs.hasInternal)) return empty()
    if (this.rounds.size >= 64) throw new Error('System event nesting limit exceeded')
    const token = ++this.token
    // Native TVP keeps a global cutoff: a nested delivery advances the cutoff
    // subsequently seen by its suspended parent. Do not restore an older one.
    const cutoff = this.sequence++
    if (!this.disabled) {
      this.cutoff = cutoff
      this.exclusivePosted = false
    }
    this.rounds.set(token, {
      internalCutoff: this.disabled ? cutoff : undefined,
      checkExclusive: false,
      ownsContinuous: false,
      emptyContinuous: false,
      windowUpdateAllowed: false,
      exhausted: false,
      group: 0,
      continuous: -1,
      tick: 0,
    })
    this.notifyPending()
    return { kind: 'invoke', callback: this.pump, args: [BigInt(token)] }
  }
  setDisabled(disabled: boolean): HostReply {
    this.disabled = disabled
    // The native clock keeps one coalesced pending notification while delivery
    // is disabled. Merely assigning false must not invent a reentrant tick.
    this.armContinuous()
    this.changed()
    this.notifyPending()
    // Setting false drains eligible queued events synchronously in the caller's
    // native stack, including when the previous value was already false.
    return disabled ? empty() : this.begin()
  }
  private take(round: Round, token: number): EventJob | undefined {
    if (this.paused) return
    const internalOnly = round.internalCutoff !== undefined
    if (round.checkExclusive) {
      round.checkExclusive = false
      if (!internalOnly && this.exclusivePosted) return
    }
    while (round.group <= 3) {
      const job = this.jobs.take(round.group, internalOnly, round.internalCutoff ?? this.cutoff)
      if (!job) {
        // Exclusive and normal queues finish their eligible group before the
        // native dispatcher checks a newly posted exclusive event.
        if (!internalOnly && (round.group === 0 || round.group === 2) && this.exclusivePosted) return
        round.group++
        if (round.group === 3) {
          // Native TVP enters idle/continuous/window updates through one gate.
          // Exclusive events posted inside that tail do not revoke its paint.
          round.windowUpdateAllowed = !internalOnly && !this.disabled && !this.paused
        }
        continue
      }
      job.roundToken = token
      round.current = job
      let valid: boolean
      try {
        this.markTaken(job)
        if (job.settled || this.rounds.get(token) !== round) return
        valid = job.valid()
      } catch (error) {
        round.current = undefined
        round.windowUpdateAllowed = false
        this.settle(job, { kind: 'aborted', error })
        throw error
      }
      if (job.settled || this.rounds.get(token) !== round) return
      if (!valid) {
        round.current = undefined
        this.settle(job, { kind: 'invalid' })
        if (this.rounds.get(token) !== round) return
        if (!internalOnly && round.group === 1 && this.exclusivePosted) return
        continue
      }
      return job
    }
    if (internalOnly) return
    if (round.continuous < 0) {
      if (!this.continuousPending) return
      this.continuousPending = false
      // Native TVP consumes the notification before its nonreentrant continuous
      // dispatcher rejects a nested call. Preserve that legacy round behavior.
      if (this.continuousProcessing) return
      this.continuousProcessing = true
      round.ownsContinuous = true
      round.continuous = 0
      round.tick = Math.trunc(this.clock.now())
      this.armContinuous()
    }
    while (round.continuous < this.entries.length) {
      const entry = this.entries[round.continuous++]!
      if (!entry.callback) {
        round.emptyContinuous = true
        if (this.exclusivePosted) return
        continue
      }
      return {
        sequence: 0,
        priority: 3,
        valid: () => !!entry.callback,
        prepare: () =>
          entry.callback
            ? { kind: 'invoke', callback: entry.callback, args: [BigInt(round.tick)] }
            : empty(),
        resolve() {},
        reject() {},
        onError: () => this.removeEntry(entry),
        continuous: true,
        roundToken: token,
        taken: true,
        settled: false,
      }
    }
    // Compact only after walking the live list, so self-removal and appends do
    // not shift the index or suppress a newly registered callback in this pass.
    if (round.emptyContinuous) this.entries = this.entries.filter((entry) => entry.callback)
    this.externalRemovalPending = false
    if (!this.entries.length) {
      this.cancelWake?.()
      this.cancelWake = undefined
      this.continuousPending = false
    }
    return
  }
  host(operation: string, args: ScriptValue[]): HostReply {
    if (operation === 'System.bindEvents') {
      if (!isScriptObject(args[0])) throw new Error('System event pump must be callable')
      if (this.pump) this.objects.release(this.pump)
      this.pump = this.objects.retain(args[0])
      this.notifyPending()
      this.kick()
      return empty()
    }
    if (operation === 'System.eventWindowUpdate' && this.disposed)
      return { kind: 'value', value: 0n }
    const token = Number(args[0]),
      round = this.rounds.get(token)
    if (!Number.isSafeInteger(token) || !round) throw new Error('System event round has ended')
    if (operation === 'System.eventWindowUpdate')
      return {
        kind: 'value',
        value:
          !this.disabled &&
          !this.paused &&
          round.windowUpdateAllowed &&
          round.exhausted &&
          !round.current
            ? 1n
            : 0n,
      }
    if (operation === 'System.eventNext') {
      if (round.current) throw new Error('Previous event has not completed')
      round.exhausted = false
      try {
        round.current = this.take(round, token)
        round.exhausted = !round.current
        return { kind: 'value', value: round.current ? 1n : 0n }
      } finally {
        this.notifyPending()
      }
    }
    if (operation === 'System.eventCall') {
      const job = round.current
      if (!job) return empty()
      if (!job.valid()) {
        round.checkExclusive = job.priority === 1 || !!job.continuous
        if (job.continuous) round.emptyContinuous = true
        round.current = undefined
        this.settle(job, { kind: 'invalid' })
        this.notifyPending()
        return empty()
      }
      if (job.settled || this.rounds.get(token) !== round) return empty()
      const reply = job.prepare()
      if (job.settled || this.rounds.get(token) !== round) return empty()
      return reply.kind === 'invoke' ? { ...reply, statusOnly: true } : reply
    }
    if (operation === 'System.eventDone') {
      const job = round.current
      if (!job) return empty()
      round.checkExclusive = job.priority === 1 || !!job.continuous
      round.current = undefined
      this.settle(job, { kind: 'delivered' })
      this.notifyPending()
      return empty()
    }
    if (operation === 'System.eventFailed') {
      const job = round.current
      round.current = undefined
      if (job) round.windowUpdateAllowed = false
      if (round.ownsContinuous) {
        round.ownsContinuous = false
        this.continuousProcessing = false
      }
      try {
        job?.onError?.()
      } finally {
        if (job) this.settle(job, { kind: 'failed' })
        this.notifyPending()
      }
      return empty()
    }
    if (operation === 'System.eventInvalid') {
      const job = round.current
      if (!job) return empty()
      round.checkExclusive = job.priority === 1 || !!job.continuous
      if (job.continuous) round.emptyContinuous = true
      round.current = undefined
      try {
        job.onError?.()
      } finally {
        this.settle(job, { kind: 'invalid' })
        this.notifyPending()
      }
      return empty()
    }
    if (operation === 'System.eventEnd') {
      const job = round.current
      round.current = undefined
      this.rounds.delete(token)
      if (round.ownsContinuous) this.continuousProcessing = false
      if (job) this.settle(job, { kind: 'aborted', error: new Error('System event round aborted') })
      if (round.internalCutoff === undefined && this.jobs.onlyInput) this.sequence = 0
      this.notifyPending()
      if (!this.rounds.size) {
        this.armContinuous()
        this.kick()
      }
      return empty()
    }
    throw new Error(`Unsupported system event operation: ${operation}`)
  }
  application(active: boolean): HostReply {
    return this.pump && !this.disposed
      ? { kind: 'invoke', callback: this.pump, args: [0n, active ? 1n : 0n] } : empty()
  }
  /** Program close posts an immediate query on the current TJS stack.
   * Disabled events leave the form's default permission untouched. */
  closeQuery(target: ScriptObject): HostReply {
    return this.pump && !this.disposed && !this.disabled
      ? { kind: 'invoke', callback: this.pump, args: [0n, undefined, target] } : empty()
  }
  report(message: string, handled: boolean): void {
    if (!handled) this.setDisabled(true)
    this.error(message, handled)
  }
  has(callback: ScriptObject | null): boolean {
    if (callback === null) return this.entries.some((entry) => !entry.callback)
    return this.registered.has(this.objects.objectIdentity(callback))
  }
  add(callback: ScriptObject | null, frequency = this.frequency): void {
    if (this.has(callback)) return
    const key = callback === null ? '' : this.objects.objectIdentity(callback)
    if (this.registered.size >= 65536) throw new Error('Continuous handler budget exceeded')
    if (this.entries.length >= 262144)
      throw new Error('Continuous registry storage budget exceeded')
    if (!Number.isSafeInteger(frequency) || frequency < 0 || frequency > 65536000)
      throw new Error('Continuous frequency must be an integer from 0 to 65536000 Hz')
    this.frequency = frequency
    const entry = { key, callback: callback === null ? undefined : this.objects.retain(callback) }
    if (callback !== null) this.registered.set(key, entry)
    this.entries.push(entry)
    this.restartClock()
    this.notifyPending()
  }
  remove(callback: ScriptObject | null): void {
    if (callback === null) return
    const entry = this.registered.get(this.objects.objectIdentity(callback))
    if (entry) this.removeEntry(entry)
  }
  private removeEntry(entry: ContinuousEntry): void {
    const callback = entry.callback
    if (!callback) return
    this.registered.delete(entry.key)
    entry.callback = undefined
    try {
      this.objects.release(callback)
    } finally {
      this.notifyPending()
    }
  }
  private interval(): number {
    return this.frequency ? Math.floor(65536000 / this.frequency) / 65536 : 0
  }
  private restartClock(): void {
    const interval = this.interval(),
      now = this.clock.now()
    // Begin uses the native 16-bit submillisecond grid, including its immediate
    // first wake at the floor grid point instead of waiting a whole period.
    this.nextContinuous = interval
      ? Math.floor((Math.trunc(now) + 1 / 65536) / interval) * interval
      : now
    this.cancelWake?.()
    this.cancelWake = undefined
    this.armContinuous()
  }
  private armContinuous(): void {
    if (
      this.disposed ||
      this.paused ||
      (!this.entries.length && !this.externalRemovalPending) ||
      this.cancelWake ||
      this.continuousPending
    )
      return
    this.cancelWake = this.clock.schedule(
      () => {
        this.cancelWake = undefined
        if (this.clock.now() < this.nextContinuous) {
          this.armContinuous()
          return
        }
        this.continuousPending = true
        const interval = this.interval(),
          now = this.clock.now()
        this.nextContinuous = interval
          ? now + interval - ((((now - this.nextContinuous) % interval) + interval) % interval)
          : now
        this.notifyPending()
        this.kick()
      },
      Math.max(0, this.nextContinuous - this.clock.now()),
    )
  }
  pause(): void {
    if (this.paused) return
    this.paused = true
    this.pausedAt = this.clock.now()
    this.cancelWake?.()
    this.cancelWake = undefined
    this.notifyPending()
  }
  resume(): void {
    if (!this.paused) return
    this.paused = false
    this.nextContinuous += this.clock.now() - this.pausedAt
    this.armContinuous()
    this.notifyPending()
    this.kick()
  }
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.externalContinuous = false
    this.externalRemovalPending = false
    this.admissionReservations.clear()
    this.cancelWake?.()
    this.cancelWake = undefined
    const jobs = this.jobs.drain()
    for (const round of this.rounds.values()) {
      if (round.current) jobs.push(round.current)
      round.current = undefined
    }
    this.rounds.clear()
    const entries = this.entries,
      pump = this.pump
    this.entries = []
    this.registered.clear()
    this.pump = undefined
    this.continuousPending = false
    this.continuousProcessing = false
    const outcome: EventOutcome = { kind: 'disposed', error: new ExecutionCancelled() }
    for (const job of jobs) this.settle(job, outcome)
    const releaseErrors: unknown[] = []
    for (const entry of entries) {
      const callback = entry.callback
      entry.callback = undefined
      if (callback) {
        try {
          this.objects.release(callback)
        } catch (error) {
          releaseErrors.push(error)
        }
      }
    }
    if (pump) {
      try {
        this.objects.release(pump)
      } catch (error) {
        releaseErrors.push(error)
      }
    }
    this.notifyPending()
    this.pendingListeners.clear()
    // Observer errors are isolated, but actual resource-release failures remain
    // visible to the disposer after every lease and waiter has been processed.
    if (releaseErrors.length === 1) throw releaseErrors[0]
    if (releaseErrors.length > 1)
      throw new AggregateError(releaseErrors, 'System event resources failed to release')
  }
}
