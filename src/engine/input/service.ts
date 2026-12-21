import {
  InputController,
  type InputOperation,
  type InputStep,
  type InputValue,
} from './controller.ts'
import {
  isScriptObject,
  scriptList,
  scriptRecord,
  type HostContext,
  type HostReply,
  type ScriptObject,
  type ScriptObjectIdentity,
  type ScriptWeakObject,
  type ScriptValue,
  type ScriptRuntime,
} from '../script/runtime.ts'
import { InputControllers } from './controllers.ts'
import type { InputPacket } from '../ports/input.ts'
import { TjsError } from '../system/tjs-error.ts'
export class InputService {
  private next = 1
  private operations = new Map<
    number,
    {
      operation: InputOperation
      controller: InputController
      epoch: number
      ownershipEpoch: number
      guard: 'none' | 'lifetime' | 'packet'
      sourceValid?: () => boolean
      onComplete?: () => Promise<void>
      sourceWindow?: ScriptObject | ScriptWeakObject
      pending?: IteratorResult<InputStep, InputValue>
      acknowledgement?: boolean
      identities: Map<number, ScriptObjectIdentity>
      unwinding: boolean
    }
  >()
  private pump?: ScriptObject
  private ownership?: ScriptObject
  readonly controllers: InputControllers
  constructor(
    controller: InputController | InputControllers,
    private readonly objects: HostContext,
    private readonly layer: (id: number) => ScriptObject | ScriptWeakObject | undefined,
    private readonly window: (windowId?: number) => ScriptObject | ScriptWeakObject | undefined,
    // Shutdown suppresses event delivery, not the native identities passed as
    // arguments or held by manager slots while invalidation is in progress.
    private readonly eventLayer: (
      id: number,
    ) => ScriptObject | ScriptWeakObject | undefined = layer,
  ) {
    this.controllers =
      controller instanceof InputControllers ? controller : InputControllers.single(controller)
  }
  get controller(): InputController {
    return this.controllers.active
  }
  private value(value: InputValue): ScriptValue {
    if (typeof value === 'object' && value !== null) return this.layer(value.layer) ?? null
    if (typeof value === 'boolean') return value ? 1n : 0n
    if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value)
    return value
  }
  start(
    operation: InputOperation,
    controller = this.controllers.active,
    options: {
      guard?: 'lifetime' | 'packet'
      sourceValid?: () => boolean
      onComplete?: () => Promise<void>
    } = {},
  ): HostReply {
    if (!this.pump || !this.ownership) throw new Error('Input dispatcher is unavailable')
    if (this.operations.size >= 64) throw new Error('Input callback nesting limit exceeded')
    const token = this.next++
    this.operations.set(token, {
      operation,
      controller,
      epoch: controller.epoch,
      ownershipEpoch: controller.ownershipEpoch,
      guard: options.guard ?? 'none',
      sourceValid: options.sourceValid,
      onComplete: options.onComplete,
      sourceWindow: this.window(controller.sourceWindowId),
      identities: new Map(),
      unwinding: false,
    })
    return { kind: 'invoke', callback: this.pump, args: [BigInt(token), this.ownership] }
  }
  private startInput(operation: InputOperation, controller: InputController): HostReply {
    return this.start(operation, controller, { guard: 'lifetime' })
  }
  packet(packet: InputPacket, sourceValid?: () => boolean): HostReply {
    const controller =
      packet.windowId === undefined
        ? this.controllers.active
        : this.controllers.get(packet.windowId)
    if (!controller) return { kind: 'value', value: undefined }
    return this.start(controller.packet(packet), controller, { guard: 'packet', sourceValid })
  }
  change(action: () => void, controller = this.controllers.active, blurRoot?: number): HostReply {
    return this.start(controller.change(action, undefined, blurRoot), controller)
  }
  detach(
    id: number,
    action: () => void,
    nativeInvalidation = false,
    controller = this.controllers.forLayer(id),
  ): HostReply {
    return this.start(controller.detach(id, action, nativeInvalidation), controller)
  }
  /** For serialized, external reset/clear paths; host calls already drain these
   * commands through their current cooperative Input pump. */
  async synchronize(): Promise<void> {
    if (!this.controllers.ownershipPending || !this.pump || !this.ownership) return
    const runtime = this.objects as HostContext & Pick<ScriptRuntime, 'invoke'>
    if (typeof runtime.invoke !== 'function') throw new Error('Input runtime cannot invoke cleanup')
    const reply = this.start(this.controllers.synchronize())
    if (reply.kind === 'invoke') {
      const result = await runtime.invoke(reply.callback, reply.args)
      if (isScriptObject(result)) runtime.release(result)
    }
  }
  private revokeIdentities(identities: Map<number, ScriptObjectIdentity>): void {
    for (const [layer, identity] of identities) {
      identities.delete(layer)
      this.objects.unobserveIdentity!(identity)
    }
  }
  private step(token: number, unwind: boolean, acknowledgement?: boolean): ScriptValue | Promise<ScriptValue> {
    const record = this.operations.get(token)
    if (!record) {
      if (unwind) return scriptRecord({ done: 1n })
      throw new Error('Input operation has ended')
    }
    if (acknowledgement !== undefined) record.acknowledgement = acknowledgement
    if (
      (unwind ||
        (record.guard !== 'none' && record.ownershipEpoch !== record.controller.ownershipEpoch) ||
        (record.guard === 'packet' && record.epoch !== record.controller.epoch) ||
        (record.sourceValid && !record.sourceValid())) &&
      !record.unwinding
    ) {
      record.unwinding = true
      record.acknowledgement = undefined
      this.revokeIdentities(record.identities)
      record.pending = record.operation.return(undefined)
    }
    for (let guard = 0; guard < 100000; guard++) {
      const ownership = this.controllers.takeOwnership()
      if (ownership)
        return scriptRecord({
          done: 0n,
          ownership: 1n,
          key: ownership.key,
          target: ownership.layer ? (this.layer(ownership.layer) ?? null) : null,
        })
      let next: IteratorResult<InputStep, InputValue>
      if (record.pending) {
        next = record.pending
        record.pending = undefined
      } else {
        const acquired = record.acknowledgement
        record.acknowledgement = undefined
        next = record.operation.next(acquired)
      }
      // An imperative reset/release can enqueue ownership before yielding a
      // callback or returning. Deliver those releases before resolving targets.
      if (this.controllers.ownershipPending) {
        record.pending = next
        continue
      }
      if (next.done) {
        this.operations.delete(token)
        this.revokeIdentities(record.identities)
        const result = scriptRecord({ done: 1n, value: this.value(next.value) })
        // Suspend only the final reply. All callbacks, ownership changes and
        // generator cleanup have finished. A thrown callback takes the unwind
        // path and must never start work for an incomplete operation.
        if (!record.unwinding && record.onComplete) return record.onComplete().then(() => result)
        return result
      }
      const event = next.value
      if (event.kind === 'ownership') {
        // A queued release can itself finalize the source Window before a
        // pending acquisition is delivered. Never restore that retired lease.
        if (
          event.layer &&
          record.guard !== 'none' &&
          record.ownershipEpoch !== record.controller.ownershipEpoch
        )
          continue
        return scriptRecord({
          done: 0n,
          ownership: 1n,
          key: event.key,
          target: event.identity
            ? (record.identities.get(event.layer) ?? null)
            : event.layer ? (this.layer(event.layer) ?? null) : null,
          ...(event.identity ? { acquire: 1n } : {}),
          ...(event.sourceKey ? { sourceKey: event.sourceKey } : {}),
        })
      }
      if (record.unwinding && !(event.kind === 'invoke' && event.unwind)) continue
      if (event.kind === 'invoke')
        return scriptRecord({
          done: 0n,
          ownership: 0n,
          direct: 1n,
          target: event.callback,
          method: '',
          args: scriptList(event.args),
        })
      // Resume against the captured source; global active never rebinds target=0.
      // Generic rendering/cleanup generators retain their own lifecycle guards.
      const target = event.target ? this.eventLayer(event.target) : record.sourceWindow
      if (!target || (event.target && !record.controller.layers.has(event.target))) continue
      if (event.target && event.method === 'onMouseDown' && !record.identities.has(event.target)) {
        // Production runtimes require native identity support. The optional
        // HostContext method only permits the existing live-only unit adapters;
        // without it, a retired target can never be acquired through fallback.
        const identity = this.objects.observeIdentity?.(target)
        if (identity) {
          try { record.identities.set(event.target, identity) }
          catch (error) { this.objects.unobserveIdentity!(identity); throw error }
        }
      }
      return scriptRecord({
        done: 0n,
        ownership: 0n,
        direct: 0n,
        window: event.target ? 0n : 1n,
        target,
        method: event.method,
        args: scriptList(event.args.map((value) => this.value(value))),
      })
    }
    throw new Error('Input event budget exceeded')
  }
  host(name: string, args: ScriptValue[], context: HostContext): HostReply | Promise<HostReply> {
    const reply = (value: ScriptValue): HostReply => ({ kind: 'value', value })
    const number = (i: number) => {
      const n = Number(args[i])
      if (!Number.isSafeInteger(n)) throw new Error('Invalid input argument')
      return n
    }
    if (name === 'Input.bind') {
      if (!isScriptObject(args[0]) || !isScriptObject(args[1]))
        throw new Error('Input pump and ownership state must be objects')
      if (this.pump) context.release(this.pump)
      if (this.ownership) context.release(this.ownership)
      this.pump = context.retain(args[0])
      this.ownership = context.retain(args[1])
      return reply(undefined)
    }
    if (name === 'Input.resume' || name === 'Input.unwind' || name === 'Input.abort') {
      const unwind = name !== 'Input.resume'
      const result = this.step(number(0), unwind, unwind || args[1] === undefined ? undefined : args[1] === 1n)
      return result instanceof Promise ? result.then(reply) : reply(result)
    }
    if (name === 'Input.synchronize') return this.start(this.controllers.synchronize())
    const id = number(0)
    const controller =
      name === 'Input.get' && args[1] === 'keyState'
        ? this.controllers.active
        : (name === 'Input.get' || name === 'Input.focus') && args[2] !== undefined
          ? this.controllers.get(number(2))
          : name === 'Input.moveFocus'
            ? args[1] === undefined
              ? this.controllers.active
              : this.controllers.forLayer(number(1))
            : id
              ? this.controllers.forLayer(id)
              : this.controllers.active
    if (!controller) throw new Error('Input Window is not registered')
    if (name === 'Input.focus')
      return this.startInput(controller.focus(id, args[1] === undefined || !!number(1)), controller)
    if (name === 'Input.choice') {
      controller.choose(id, args[1] === null ? 0 : number(1))
      return reply(undefined)
    }
    if (name === 'Input.hitChoice') {
      if (args.length < 2) throw new TjsError('TJSBadParamCount')
      controller.chooseHit(id, !!number(1))
      return reply(undefined)
    }
    if (name === 'Input.hit') {
      if (args.length < 3) throw new TjsError('TJSBadParamCount')
      const coordinate = (i: number) => {
        const value = args[i]
        return typeof value === 'bigint' ? Number(BigInt.asIntN(32, value)) : number(i) | 0
      }
      return this.startInput(
        controller.getLayerAt(id, coordinate(1), coordinate(2), !!number(3), !!number(4)),
        controller,
      )
    }
    if (name === 'Input.mode')
      return this.startInput(
        number(1) ? controller.setMode(id) : controller.removeMode(id),
        controller,
      )
    if (name === 'Input.search')
      return this.startInput(controller.search(id, !!number(1)), controller)
    if (name === 'Input.moveFocus') return this.startInput(controller.moveFocus(!!id), controller)
    if (name === 'Input.release') {
      controller.release(args[1] === undefined ? undefined : number(1))
      return this.startInput(controller.synchronize(), controller)
    }
    if (name === 'Input.get') {
      if (args[1] === 'focused') return reply(controller.focused === id ? 1n : 0n)
      if (args[1] === 'nodeFocusable') return reply(controller.focusable(id) ? 1n : 0n)
      if (args[1] === 'nodeEnabled') return reply(controller.enabled(id) ? 1n : 0n)
      if (args[1] === 'focusedLayer') return reply(this.layer(controller.focused) ?? null)
      if (args[1] === 'currentModalLayer')
        return reply(this.layer(controller.modal.at(-1) ?? 0) ?? null)
      if (args[1] === 'keyState') return reply(controller.keys.has(id) ? 1n : 0n)
    }
    if (name === 'Input.defaultKey')
      return this.startInput(
        controller.defaultKey(
          id,
          String(args[1]),
          typeof args[2] === 'string' ? args[2] : number(2),
          args[3] === undefined ? 0 : number(3),
        ),
        controller,
      )
    throw new Error(`Unsupported input operation: ${name}`)
  }
  dispose(): void {
    // Session shutdown no longer runs script. Finish JS generator bookkeeping
    // and release the one Dictionary; VM destruction owns terminal reclamation.
    for (const { operation, identities } of this.operations.values()) {
      try {
        let next = operation.return(undefined)
        for (let guard = 0; !next.done && guard < 4096; guard++) next = operation.next()
      } finally { this.revokeIdentities(identities) }
    }
    this.operations.clear()
    if (this.ownership) this.objects.release(this.ownership)
    this.ownership = undefined
    if (this.pump) this.objects.release(this.pump)
    this.pump = undefined
    this.controllers.dispose()
  }
}
