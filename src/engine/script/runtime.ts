import type { TvpMessage } from '../system/tvp-error.ts'
import { TjsError, type TjsMessage } from '../system/tjs-error.ts'
import type { TextOptions } from '../ports/graphics.ts'

export interface ScriptObject {
  readonly type: 'object'
  readonly id: number
  readonly runtime: number
}

/** A VM-owned observation token; it does not keep the script instance alive.
 * When returned to script, it resolves to a normal owning closure, or null
 * after expiration/revocation, without allocating an extra host handle. */
export interface ScriptWeakObject {
  readonly type: 'weak-object'
  readonly id: number
  readonly runtime: number
}

/** A non-owning native identity token. Explicit script invalidation does not
 * expire it; actual destruction, revocation or VM disposal does. Resolving
 * the token never makes an invalid object callable again. */
export interface ScriptObjectIdentity {
  readonly type: 'object-identity'
  readonly id: number
  readonly runtime: number
}

export interface HostObjectIdentity {
  /** Observe a still-existing instance without retaining it. A resource weak
   * token must still resolve when observation begins; expired input returns
   * undefined, while native allocation failures are errors. */
  observeIdentity(owner: ScriptObject | ScriptWeakObject): ScriptObjectIdentity | undefined
  identityAlive(identity: ScriptObjectIdentity): boolean
  unobserveIdentity(identity: ScriptObjectIdentity): void
  /** Caller owns this independent strong lease and must release it. */
  upgradeIdentity(identity: ScriptObjectIdentity): ScriptObject | undefined
}

/** A revocable native ownership edge, scoped to one VM. */
export interface ScriptDependent {
  readonly type: 'dependent'
  readonly id: number
  readonly runtime: number
}

export interface HostObjectLifetime {
  /** Invalidation must only detach host resources, without executing script. */
  observe(owner: ScriptObject, invalidated: () => void): ScriptWeakObject
  /** Acquire an independent strong lease, or undefined after invalidation. */
  upgrade(owner: ScriptWeakObject): ScriptObject | undefined
  unobserve(owner: ScriptWeakObject): void
}

export interface ScriptRecord {
  readonly type: 'dictionary'
  readonly entries: Record<string, ScriptValue>
}
export interface ScriptList {
  readonly type: 'array'
  readonly items: ScriptValue[]
}
export interface ScriptProxy {
  readonly type: 'proxy'
  readonly namespace: string
  readonly id: number
  readonly className: string
  /** Optional native observation; the proxy does not keep this instance alive. */
  readonly owner?: ScriptObject
}
export interface ScriptClass {
  readonly type: 'class'
  /** Pad is a fixed native factory: id 0, className Pad and no host properties. */
  readonly namespace: string
  readonly id: number
  readonly className: string
  readonly properties: readonly {
    name: string
    writable: boolean
    static: boolean
    boolean: boolean
  }[]
  /** Reject legacy delegate payloads before constructing a native class. */
  readonly systemMethods?: readonly never[]
  readonly systemProperties?: readonly never[]
}
export type ScriptValue =
  | { readonly type: 'native-method'; readonly name: 'getTraceString' | 'midiOut' }
  | { readonly type: 'font-method'; readonly name: string; readonly callback: ScriptObject }
  | { readonly type: 'native-class'; readonly name: 'Scripts' }
  | undefined
  | null
  | string
  | bigint
  | number
  | Uint8Array
  | ScriptObject
  | ScriptWeakObject
  | ScriptObjectIdentity
  | ScriptRecord
  | ScriptList
  | ScriptProxy
  | ScriptClass
export const scriptRecord = (entries: Record<string, ScriptValue>): ScriptRecord => ({
  type: 'dictionary',
  entries,
})
export const scriptList = (items: ScriptValue[]): ScriptList => ({ type: 'array', items })

/** Older kernels forward these operations to the host. Keep object references
 * as variants so a callback, its owner and shared macro values survive intact. */
export function builtinContainer(scope: 'KAG' | 'TVP', list: boolean, args: ScriptValue[]): ScriptRecord | ScriptList {
  const limit = scope === 'KAG' ? 6 : list ? 0 : 16
  if (args.length > limit || (!list && args.length % 2)) throw new TjsError('TJSBadParamCount')
  if (list) return scriptList(args)
  const entries: Record<string, ScriptValue> = Object.create(null)
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i]
    if (typeof key !== 'string') throw new Error('Expected ' + scope + ' field name')
    entries[key] = args[i + 1]
  }
  return scriptRecord(entries)
}

export type HostReply =
  | { kind: 'dump' }
  | { kind: 'value'; value: ScriptValue }
  | {
      kind: 'invoke'
      callback: ScriptObject
      args: ScriptValue[]
      member?: string
      statusOnly?: boolean
      /** Native TVP action dispatch ignores negative FuncCall statuses while
       * preserving a successful result and propagating thrown exceptions. */
      ignoreStatus?: boolean
    }
  | {
      kind: 'script'
      source: string | Uint8Array
      name: string
      context?: ScriptObject
      expression?: boolean
      lineOffset?: number
    }

export interface HostContext {
  /** Pure native holder formatting; never invokes TJS or drains releases.
   * Optional only for explicit host-only fixtures without a native runtime. */
  formatTvpMessage?(message: TvpMessage): string
  /** Literal-only existing TJS holder; same no-VM-entry formatting boundary. */
  formatTjsMessage?(message: TjsMessage): string
  retain(object: ScriptObject): ScriptObject
  release(object: ScriptObject): void
  /** Explicit, bounded copy of native Array/Dictionary data, without invoking properties.
   * Arbitrary script objects and cyclic data are rejected; normal values retain identity. */
  snapshot(object: ScriptObject): ScriptRecord | ScriptList
  /** Present on production native runtimes; optional for explicit host-only
   * fixtures which do not model destruction-only identities. */
  observeIdentity?: HostObjectIdentity['observeIdentity']
  identityAlive?: HostObjectIdentity['identityAlive']
  unobserveIdentity?: HostObjectIdentity['unobserveIdentity']
}

export interface HostHandler {
  (operation: string, args: ScriptValue[], context: HostContext): HostReply | Promise<HostReply>
  /** Optional scalar path. No VM reentry, retained arguments or asynchronous
   * work. A miss must leave the operation untouched for normal dispatch. */
  immediateInteger?(operation: string, id: number, argument: string | number): number | undefined
  /** A converted int32 for a local Layer property. No VM reentry or input
   * callbacks. Return false before changing state to use normal dispatch. */
  immediateLayerSet?(id: number, field: string, value: number): boolean
  /** Read the current plane without exposing a storage buffer or entering the VM. */
  immediatePixel?(id: number, x: number, y: number, plane: 'main' | 'mask' | 'province'): number | undefined
  /** One already measured UTF-16 unit on a live Font. A miss preserves the
   * bitmap's last measurement for the full, suspendable operation. */
  immediateWidth?(id: number, character: string, data: ScriptRecord): number | undefined
  /** A cached Layer.drawText for one UTF-16 unit. False leaves the complete
   * operation to the suspendable handler. Never retry a committed draw. */
  immediateText?(id: number, x: number, y: number, character: string, color: number,
    data: ScriptRecord, opacity: number, options: TextOptions): boolean
  /** Return an existing observation only, using the named class's native
   * identifier space. This callback cannot re-enter the VM. */
  immediateState?(operation: 'Layer.state' | 'Font.state' | 'Window.state' | 'Video.identity' | 'KAG.state',
    id: number): ScriptWeakObject | undefined
}
export type ConsoleHandler = (text: string) => HostReply | Promise<HostReply>

export interface ScriptProgress {
  running: boolean
  yields: number
  hostCalls: number
  hostPending: boolean
  lastHost?: string
}

export interface ScriptRuntime extends HostContext, HostObjectLifetime {
  /** Terminal native trap. Only host-owned writes and teardown remain usable. */
  readonly nativeFailure?: Error
  /** Compare the Object of a borrowed closure to a live observation without
   * dispatching properties, resolving ObjThis or retaining either object. */
  matchesOwner(owner: ScriptWeakObject, candidate: ScriptObject): boolean
  /** JS bookkeeping only. Safe even when a suspendable VM entry is open. */
  executionProgress?(): ScriptProgress
  observeIdentity: HostObjectIdentity['observeIdentity']
  identityAlive: HostObjectIdentity['identityAlive']
  unobserveIdentity: HostObjectIdentity['unobserveIdentity']
  upgradeIdentity: HostObjectIdentity['upgradeIdentity']
  /** Version read from the loaded native TJS kernel, not an emulated SDK version. */
  readonly languageVersion?: string
  readonly nativeWindowInput?: boolean
  /** Window.add/remove own the original TJS closures on the native instance. */
  readonly nativeWindowRegistration?: boolean
  /** Window actions and geometry methods receive the original TJS variants. */
  readonly nativeWindowMethods?: boolean
  readonly nativeWindowCandidates?: boolean
  /** Version 2 adds selection and mapping to measurements. Version 3 adds native glyph rectangles. */
  readonly fontMethodVersion?: 0 | 1 | 2 | 3
  /** Native Layer pixel operations, including discarded reads. */
  readonly nativeLayerPixels?: boolean
  /** Layout, painting and image processing operate directly on TJS arguments. */
  readonly nativeLayerDrawing?: boolean
  /** Layer transfers validate the original source closure and drawing arguments. */
  readonly nativeLayerTransfers?: boolean
  /** Layer input and base event methods receive the original TJS variants. */
  readonly nativeLayerInput?: boolean
  /** Transition entry points preserve the source and options closures. */
  readonly nativeLayerTransitions?: boolean
  /** VideoOverlay operates on TJS receivers and unmodified event arguments. */
  readonly nativeVideoOverlay?: boolean
  /** Select the game's TJS operator conventions after installing the platform classes. */
  setScriptOperators?(globalEval: boolean, compatAsterisk: boolean): void
  /** Original string-variant conversion followed by the native signed32 cast;
   * this does not evaluate the option as a script expression. */
  parseOptionInteger?(text: string): number
  /** Attach a native instance without retaining its owner. Its host operation
   * receives [identifier, owner] during native invalidation, before member deletion.
   * Optional private state is strongly owned until successful native invalidation
   * or actual destruction; references inside it may deliberately retain the owner.
   * Ordinary VM execution may suspend; terminal VM destruction runs no host script. */
  registerNativeLifetime(
    owner: ScriptObject,
    operation: string,
    identifier: number,
    state?: ScriptObject,
  ): void
  /** Read native instance metadata without consulting script fields. Like a
   * native class cast, this still works after explicit script invalidation. */
  nativeLifetimeIdentifier(owner: ScriptObject, operation: string): number | undefined
  /** Cast the real native filter slot. Zero is visible only during its constructor;
   * public interface values and ordinary script fields cannot impersonate it. */
  nativePhaseVocoderIdentifier?(owner: ScriptObject): number | undefined
  /** Snapshot at most 16 genuine native filter entries. Returned leases belong to the caller. */
  snapshotPhaseVocoderFilters?(array: ScriptObject): ScriptObject[]
  /** Install the native class as a static WaveSoundBuffer member. */
  bindPhaseVocoderClass?(owner: ScriptObject): void
  /** Invalidate this owned dependent at a safe boundary after its owner expires. */
  bindDependent(owner: ScriptObject, dependent: ScriptObject): ScriptDependent
  /** Revoke before invalidation begins; release its lease at the next VM boundary.
   * Repeated calls and tokens whose operation already started are harmless. */
  unbindDependent(binding: ScriptDependent): void
  /** Exact function/object plus bound context identity, stable while retained. */
  objectIdentity(object: ScriptObject): string
  execute(source: string | Uint8Array, name?: string, expression?: boolean, role?: 'binding'): Promise<ScriptValue>
  compile(source: string, name?: string, expression?: boolean): Promise<Uint8Array>
  setConsoleOutput(handler: ConsoleHandler | null): void
  invoke(callback: ScriptObject, args?: ScriptValue[], member?: string): Promise<ScriptValue>
  inspect(): {
    handles: number
    memoryBytes: number
    backend: string
    weakOwners: number
    objectIdentities: number
    scriptObjects: number
    pendingHandles: number
    /** Native finalizer/dependent release is still on the current VM stack. */
    drainingReleased: boolean
    dependents: number
    pendingInvalidations: number
  }
  flush(): Promise<void>
  /** Drain queued native releases at a suspendable, serialized VM boundary. */
  collect(): Promise<void>
  dispose(): void
}

export class ScriptError extends Error {
  override readonly name = 'ScriptError'
  constructor(
    message: string,
    readonly source = '',
    readonly line = 0,
    readonly trace = '',
    options?: ErrorOptions,
  ) {
    super(message, options)
  }
}

export function isScriptObject(value: ScriptValue): value is ScriptObject {
  return (
    typeof value === 'object' &&
    value !== null &&
    !(value instanceof Uint8Array) &&
    value.type === 'object'
  )
}
