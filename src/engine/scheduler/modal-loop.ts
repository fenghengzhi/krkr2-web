import {
  isScriptObject,
  type HostContext,
  type HostReply,
  type ScriptObject,
  type ScriptValue,
} from '../script/runtime.ts'
import { ExecutionControl } from './control.ts'
import {
  ModalScopes,
  type ModalOutcome,
  type ModalScopeInfo,
  type ModalScopeOptions,
  type ModalValue,
} from './modal-scopes.ts'

export interface ModalLoopDependencies {
  /** Readiness only; it must neither take work nor enter the VM. */
  hasWork(): boolean
  /** A continuation for the existing event pump, including its frame tail. */
  dispatch(): HostReply
  /** Prepare the current scope's close query/result without taking an event or entering the VM. */
  beforeWait?(token: number): void
  /** Host presentation/state bookkeeping only. */
  changed(phase: 'open' | 'release', kind: ModalScopeInfo['kind']): void
}

const empty = (): HostReply => ({ kind: 'value', value: undefined })

/** One TJS stack owns every nested scope. JavaScript only waits and selects work. */
export class ModalLoop {
  private readonly scopes = new ModalScopes()
  private readonly invoked = new Set<number>()
  // A host receipt or a failed opening has no TJS caller to send Modal.end.
  // An already entered child must still unwind its own frame first.
  private readonly releaseWhenEnded = new Set<number>()
  private readonly outcomes = new Map<number, ModalOutcome>()
  private pump?: ScriptObject
  private disposed = false

  constructor(
    private readonly objects: HostContext,
    private readonly control: ExecutionControl,
    private readonly deps: ModalLoopDependencies,
  ) {}

  get activeToken(): number | undefined {
    return this.scopes.top
  }
  get stopped(): boolean {
    return this.disposed
  }
  get depth(): number {
    return this.scopes.depth
  }
  /** A native/TJS caller owns the event pump until its modal frame releases.
   * Host-only scopes block input but do not consume serialized frame work. */
  get hasTjsContinuation(): boolean {
    return this.invoked.size > 0
  }
  get pendingWaits(): number {
    return this.scopes.pendingWaits
  }
  info(token: number): ModalScopeInfo | undefined {
    return this.scopes.info(token)
  }
  isPending(token: number): boolean {
    return this.scopes.isPending(token)
  }
  /** Blocking lasts until the corresponding native/TJS modal frame unwinds. */
  get modalWindowId(): number | undefined {
    for (let token = this.scopes.top; token !== undefined;) {
      const scope = this.scopes.info(token)!
      if (scope.kind === 'window') return scope.windowId ?? scope.ownerId
      token = scope.parentToken
    }
    return undefined
  }

  /** The nearest Window or system dialog determines which Window can receive input. */
  blockedWindow(windowId: number): boolean {
    for (let token = this.scopes.top; token !== undefined;) {
      const scope = this.scopes.info(token)!
      if (scope.kind === 'system-dialog' || scope.kind === 'pad-save') return true
      if (scope.kind === 'window') return (scope.windowId ?? scope.ownerId) !== windowId
      token = scope.parentToken
    }
    return false
  }

  open(options: ModalScopeOptions, registered?: (token: number) => void): number {
    return this.openScope(options, false, registered)
  }
  /** Auxiliary UI has no suspended TJS caller. It uses the same stack, but a
   * host receipt owns release and cannot release a native/TJS child frame. */
  openHost(options: ModalScopeOptions): number {
    if (options.kind !== 'pad-save') throw new Error('Unsupported host modal scope')
    return this.openScope(options, true)
  }
  finishHost(token: number): boolean {
    if (!this.releaseWhenEnded.has(token) || this.scopes.info(token)?.kind !== 'pad-save') return false
    return this.finish(token)
  }
  private releaseEndedScopes(): void {
    const errors: unknown[] = []
    for (
      let token = this.scopes.top;
      token !== undefined && this.releaseWhenEnded.has(token) && !this.scopes.isPending(token);
      token = this.scopes.top
    ) {
      try {
        this.scopes.release(token)
      } catch (error) {
        errors.push(error)
      }
    }
    if (errors.length === 1) throw errors[0]
    if (errors.length) throw new AggregateError(errors, 'Modal scope cleanup failed')
  }
  private openScope(options: ModalScopeOptions, hostOwned: boolean, registered?: (token: number) => void): number {
    this.control.check()
    if (this.disposed || (!hostOwned && !this.pump))
      throw new Error('Modal dispatcher is unavailable')
    const { kind, cleanup } = options
    const token = this.scopes.open({
      ...options,
      cleanup: () => {
        this.releaseWhenEnded.delete(token)
        this.invoked.delete(token)
        this.outcomes.delete(token)
        const errors: unknown[] = []
        try {
          cleanup?.()
        } catch (error) {
          errors.push(error)
        }
        try {
          this.deps.changed('release', kind)
        } catch (error) {
          errors.push(error)
        }
        if (errors.length === 1) throw errors[0]
        if (errors.length) throw new AggregateError(errors, 'Modal scope cleanup failed')
      },
    })
    if (hostOwned) this.releaseWhenEnded.add(token)
    try {
      // Let a second stack (e.g. recursive popups) transfer its cleanup
      // to this scope before presentation can open a child and throw.
      registered?.(token)
      this.deps.changed('open', kind)
      if (hostOwned) {
        this.control.check()
        if (!this.scopes.isPending(token)) throw new Error('Host modal scope ended during opening')
      }
    } catch (error) {
      // Failure to publish a newly blocked scope must not leave an invisible
      // modal frame behind. Preserve both errors if cleanup also fails.
      try {
        this.abortOpening(token, hostOwned ? 'host-opening-failed' : 'modal-opening-failed')
      } catch (cleanup) {
        throw new AggregateError([error, cleanup], 'Modal opening and cleanup failed')
      }
      throw error
    }
    return token
  }

  invoke(token: number): HostReply {
    this.control.check()
    if (!this.pump || this.disposed || !this.scopes.info(token))
      throw new Error('Modal scope has ended')
    if (this.releaseWhenEnded.has(token) || this.scopes.top !== token || this.invoked.has(token))
      throw new Error('Modal continuation must enter the current scope exactly once')
    this.invoked.add(token)
    return { kind: 'invoke', callback: this.pump, args: [BigInt(token)] }
  }

  finish(token: number, value?: ModalValue): boolean {
    const finished = this.scopes.finish(token, value)
    this.releaseEndedScopes()
    return finished
  }
  /** Publication or entry can open another surface before returning or
   * throwing. An uninvoked parent can never run a pump of its own. Keep
   * its cleanup until the last child is gone. A suspended TJS parent,
   * however, still owns its continuation and receives its cancelled result. */
  abortOpening(token: number, reason: string): void {
    if (!this.scopes.info(token)) return
    if (!this.invoked.has(token)) this.releaseWhenEnded.add(token)
    this.cancel(token, reason)
    if (this.scopes.top === token) this.release(token)
  }
  cancel(token: number, reason?: string): boolean {
    const cancelled = this.scopes.cancel(token, reason)
    this.releaseEndedScopes()
    return cancelled
  }
  cancelOwner(kind: ModalScopeInfo['kind'], ownerId: number, reason: string): void {
    // Walk a snapshot: ending an ancestor also cancels its descendants, but
    // their records remain until each matching TJS frame unwinds in LIFO order.
    const matching: number[] = []
    for (let token = this.scopes.top; token !== undefined;) {
      const scope = this.scopes.info(token)!
      if (scope.kind === kind && scope.ownerId === ownerId) matching.push(token)
      token = scope.parentToken
    }
    for (const token of matching) this.scopes.cancel(token, reason)
    this.releaseEndedScopes()
  }
  release(token: number): void {
    const errors: unknown[] = []
    try {
      this.scopes.release(token)
    } catch (error) {
      errors.push(error)
    }
    try {
      this.releaseEndedScopes()
    } catch (error) {
      errors.push(error)
    }
    if (errors.length === 1) throw errors[0]
    if (errors.length) throw new AggregateError(errors, 'Modal frame and host scope cleanup failed')
  }
  notify(): void {
    this.scopes.notify()
  }
  setPaused(paused: boolean): void {
    this.scopes.setPaused(paused)
  }

  async host(operation: string, args: ScriptValue[]): Promise<HostReply> {
    if (operation === 'Modal.end') {
      this.release(this.token(args[0]))
      return empty()
    }
    this.control.check()
    if (this.disposed) throw new Error('Modal dispatcher is unavailable')
    if (operation === 'Modal.bind') {
      if (!isScriptObject(args[0])) throw new Error('Modal pump must be callable')
      const retained = this.objects.retain(args[0]),
        previous = this.pump
      this.pump = retained
      if (previous) this.objects.release(previous)
      return empty()
    }
    const token = this.token(args[0]),
      scope = this.scopes.info(token)
    if (!scope || !this.invoked.has(token)) throw new Error('Modal continuation is not active')
    if (operation === 'Modal.wait') {
      const outcome = await this.scopes.wait(token, () => {
        // The scope installed its wake latch and checked top/paused/terminal
        // state before this hook; it rechecks those facts after the hook too.
        this.deps.beforeWait?.(token)
        return this.deps.hasWork()
      })
      this.control.check()
      if (this.disposed || this.scopes.info(token) !== scope || !this.invoked.has(token))
        throw new Error('Modal scope has ended')
      if (outcome.kind === 'work') return { kind: 'value', value: 1n }
      this.outcomes.set(token, outcome)
      return { kind: 'value', value: 0n }
    }
    if (operation === 'Modal.dispatch')
      return this.scopes.canDispatch(token) ? this.deps.dispatch() : empty()
    if (operation === 'Modal.result') {
      const outcome = this.outcomes.get(token)
      if (!outcome) throw new Error('Modal result is not ready')
      return {
        kind: 'value',
        value:
          outcome.kind === 'completed'
            ? typeof outcome.value === 'boolean'
              ? outcome.value
                ? 1n
                : 0n
              : outcome.value
            : scope.kind === 'menu'
              ? 0n
              : undefined,
      }
    }
    throw new Error(`Unsupported modal operation: ${operation}`)
  }

  private token(value: ScriptValue): number {
    if (
      (typeof value !== 'bigint' && typeof value !== 'number') ||
      !Number.isSafeInteger(Number(value)) ||
      Number(value) <= 0
    )
      throw new Error('Invalid modal scope token')
    return Number(value)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    const pump = this.pump
    this.pump = undefined
    const errors: unknown[] = []
    try {
      this.scopes.stop()
    } catch (error) {
      errors.push(error)
    }
    this.releaseWhenEnded.clear()
    this.invoked.clear()
    this.outcomes.clear()
    try {
      if (pump) this.objects.release(pump)
    } catch (error) {
      errors.push(error)
    }
    if (errors.length === 1) throw errors[0]
    if (errors.length) throw new AggregateError(errors, 'Modal dispatcher cleanup failed')
  }
}
