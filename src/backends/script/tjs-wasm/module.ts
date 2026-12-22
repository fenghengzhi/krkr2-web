export interface NativeModule {
  HEAPU8: Uint8Array
  HEAPU16: Uint16Array
  HEAPU32: Uint32Array
  [exportName: `_${string}`]: (...args: (number | bigint)[]) => number | bigint
  ccall(
    name: string,
    returnType: 'number',
    types: string[],
    args: number[],
    options: { async: true },
  ): Promise<number>
}

export interface ModuleOptions {
  /** Resolve live Layer (1), Font (2), Window (3) state or a VideoOverlay
   * owner (4) or KAGParser state (5). Zero keeps the original host call. */
  immediateState?: (vm: number, kind: number, id: number) => number
  immediateLayerSet?: (vm: number, id: number, key: number, length: number, value: number) => boolean
  /** A read-only Layer sample. Plane 0 is RGB, 1 is mask and 2 is province. */
  immediatePixel?: (vm: number, id: number, x: number, y: number, plane: number) => number
  /** The scalar Dictionary is borrowed only for this import. NaN declines. */
  immediateWidth?: (vm: number, font: number, character: number, words: number, count: number) => number
  /** A borrowed scalar Dictionary followed by ten packed drawing arguments. */
  immediateText?: (vm: number, layer: number, character: number, words: number, count: number, values: number) => boolean
  /** Private scalar import. A null key denotes a numeric argument.
   * NaN requests the full suspendable host call with the original variants. */
  immediateInteger?: (
    vm: number, operation: number, length: number, id: number, key: number, sizeOrToken: number,
  ) => number
  /** Private synchronous entropy import; writes exactly 16 bytes or throws. */
  randomBits: (destination: number, length: number) => void
  objectInvalidated?: (vm: number, token: number) => void
  /** Destruction-only identity revocation; no script or object release here. */
  objectDestroyed?: (vm: number, token: number) => void
  locateFile?: (name: string) => string
  wasmBinary?: Uint8Array
  hostCall: (
    vm: number,
    name: number,
    length: number,
    count: number,
    args: number,
  ) => Promise<number>
  shouldCancel: () => boolean
  /** VM, source preparation, parse/codegen, export, diagnostic dump, or binary input. */
  onYield: (phase?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14) => Promise<void>
  queueWrite: (
    name: number,
    nameLength: number,
    mode: number,
    modeLength: number,
    data: number,
    length: number,
    text: number,
  ) => void
}

export type ModuleFactory = (options: ModuleOptions) => Promise<NativeModule>
export type WasmVariant = 'asyncify' | 'jspi'

export interface WasmManifest {
  abi: number
  capabilities?: {
    cooperativeCompilation?: number
    binaryScripts?: number
    bytecodeLifecycle?: number
    executionBudgets?: number
    objectFinalization?: number
    hostObjectLifetime?: number
    /** Match a borrowed closure's Object against a live weak observation. */
    nativeOwnerComparison?: number
    /** Direct KAG calls, anonymous TVP expressions and hidden tag order. */
    nativeKagDispatch?: number
    /** Host records and lists become native containers on the resumed VM stack. */
    deferredHostContainers?: number
    /** Non-owning identity observation survives invalidate until actual deletion. */
    objectIdentity?: number
    soundObjectLifetime?: number
    videoObjectLifetime?: number
    dependentRevocation?: number
    nativeLifetimeHooks?: number
    windowObjectLifetime?: number
    nativeReleaseState?: number
    nativeClipboard?: number
    /** Version 9 binds System methods and settings without script delegates. */
    nativeSystem?: number
    /** Math.RandomGenerator's default seed uses the host entropy source. */
    nativeRandom?: number
    /** Version 3 also resolves native bad-argument counts through the current literal holder. */
    nativeMessages?: number
    /** Original raw-octet MIDI method argument/conversion policy. */
    nativeMidi?: number
    /** Optional original Window.postInputEvent argument reader; absent kernels
     * retain their explicitly selected legacy script wrapper. */
    nativeWindowInput?: number
    /** Instance-owned Window.add/remove closure list. */
    nativeWindowRegistration?: number
    /** v2 adds the class-callable fullscreen diagnostic. */
    nativeWindowMethods?: number
    /** Font measurement methods do no conversion or measurement without a result destination. */
    nativeFontMetrics?: number
    /** Native receiver, argument count and result checks for Layer pixels. */
    nativeLayerPixels?: number
    nativeLayerDrawing?: number
    nativeLayerTransfers?: number
    nativeLayerInput?: number
    nativeLayerTransitions?: number
    nativeVideoOverlay?: number
    /** SysInitImpl -memusage=low selects single-bucket objects before VM creation. */
    nativeLowMemory?: number
    nativeStorages?: number
    /** Distinct, suspendable text writer preflight before native allocation. */
    nativeTextStreams?: number
    /** Native getLocalName and shellExecute call/conversion policies. */
    nativeHelp?: number
    /** True native Pad instance construction, receiver checks and properties. */
    nativePad?: number
    /** Timer and AsyncTrigger own native action closures and class-specific slots. */
    nativeEvents?: number
    /** Native Wave, MIDI and CDDA receivers and action events. */
    nativeSoundBuffers?: number
    /** v2 releases ownerless slots using the parent and slot returned by Menu.finish. */
    nativeMenuItem?: number
    /** Per-instance PassThroughDrawDevice identities and receiver checks. */
    nativeDrawDevice?: number
    /** Static Debug API with bound Console and Controller classes. */
    nativeDebug?: number
    nativePhaseVocoder?: number
  }
  diagnosticAllocator?: boolean
  toolchain: string
  variants: Partial<
    Record<
      WasmVariant,
      {
        mjs: { file: string; bytes: number; sha256: string }
        wasm: { file: string; bytes: number; sha256: string }
      }
    >
  >
}
