import {
  defaultSoundSettings,
  emptyLoops,
  type AudioBackend,
  type AudioCommand,
  type AudioResult,
  type AudioEvent,
  type SoundKind,
  type SoundSnapshot,
  type LoopInfo,
  type WaveConversion,
} from '../ports/audio.ts'
import { TvpError } from '../system/tvp-error.ts'
import { TjsError } from '../system/tjs-error.ts'
import {
  isScriptObject,
  scriptList,
  scriptRecord,
  type ScriptRuntime,
  type ScriptObject,
  type ScriptWeakObject,
  type ScriptValue,
} from '../script/runtime.ts'
import { PhaseVocoderService, type PhaseVocoderConnection } from './phase-vocoder-service.ts'
import { parseSliBytes, SliSyntaxError, checkSliSize } from '../../formats/audio/sli.ts'
import { WaveFormatError } from '../../formats/audio/wav-format.ts'
import type { Resource } from '../ports/storage.ts'
import { AudioResourceSources, type AudioSourceLease } from '../storage/audio-sources.ts'
import type { EventClock } from '../scheduler/events.ts'
import { MidiOutputExecutor } from './midi-output.ts'
import { CddaDiscs, InvalidCddaDrive, openCddaSelection, type CddaSelection } from '../storage/cdda.ts'
import { waveConversionOption, waveExpandQuadOption } from './wave-output.ts'
import { waveBufferOptions, type WaveBufferSettings } from './wave-buffers.ts'
import { waveUse3dOption, wavePosition } from './wave-spatial.ts'
import { readWaveFocusOptions, type WaveFocusOptions } from './wave-focus.ts'
interface Sound {
  id: number
  kind: SoundKind
  owner: ScriptWeakObject
  snapshot: SoundSnapshot
  ready: boolean
  resourceRequested: boolean
  inflight: Set<Promise<AudioResult>>
  version: number
  labels: ScriptValue
  labelEntries: LoopInfo['labels']
  labelsSorted: boolean
  position: [number, number, number]
  canControlPan: boolean
  /** Native secondary-buffer format survives Clear/Open; initially zero. */
  waveOutputRate: number
  waveOutputBits: number
  waveOutputChannels: number
  filters?: PhaseVocoderConnection
  cdda?: CddaSelection
  preparedCdda: Map<number, CddaSelection>
  cddaWaiters: Map<(error: Error) => void, { drive?: string }>
  discRetiring?: Promise<void>
  retiringDrive?: string
  discFade?: SoundSnapshot
  discGeneration: number
  preparedMidi: Map<number, { read(): Promise<Uint8Array> }>
  resourceWaiters: Set<(error: Error) => void>
}
type Callback = { name: string; args: ScriptValue[] }
export class SoundService {
  private readonly midiOutput: MidiOutputExecutor
  private readonly sources?: AudioResourceSources
  private cancelling?: Promise<void>
  private readonly filters: PhaseVocoderService
  private nextId = 1
  private nextCddaToken = 1
  private nextMidiToken = 1
  private buffers = new Map<number, Sound>()
  private unsubscribe?: () => void
  private globalVolume = 100000
  private globalFocusMode = 0
  private waveOptionsInitialized = false
  private waveBuffers: WaveBufferSettings = {}
  private cddaOptionsInitialized = false
  private waveConversion?: WaveConversion
  private waveExpandQuad = false
  private waveUse3d = false
  private waveFocus: WaveFocusOptions = { mode: 0, volume: 0 }
  private disposed = false
  private closes = new Set<Promise<void>>()
  private closeErrors: unknown[] = []
  constructor(
    private readonly objects: ScriptRuntime,
    private readonly backend: AudioBackend | undefined,
    private readonly read: (name: string) => Promise<Uint8Array>,
    private readonly findSidecar: (name: string) => Promise<Resource | undefined>,
    private readonly dispatch: (
      callback: ScriptObject,
      member: string,
      args: ScriptValue[],
      valid: () => boolean,
      source: object,
    ) => Promise<void>,
    private readonly error: (error: unknown) => void,
    midiClock: EventClock,
    private readonly cddaDiscs: CddaDiscs,
    private readonly cancelQueued: (source: object) => void = () => {},
    private readonly resourceSource?: {
      resolve(name: string): Resource | Promise<Resource>
      checkpoint(): void | Promise<void>
    },
    private readonly getSoundOption: (name: string) => string | undefined = () => undefined,
  ) {
    this.midiOutput = new MidiOutputExecutor(midiClock,
      (message) => this.command({ op: 'midiMessage', message }))
    if (resourceSource) this.sources = new AudioResourceSources(() => resourceSource.checkpoint())
    this.filters = new PhaseVocoderService(objects, async (id, filters) => {
      const sound = this.get(id)
      const result = await this.voiceCommand(sound, { op: 'filters', id, filters })
      if (result.snapshot) sound.snapshot = result.snapshot
      for (const event of result.events) if (event.type === 'error') throw new Error(event.message)
    })
    this.unsubscribe = backend?.listen((event) => this.receive(event))
  }
  get count(): number {
    return this.buffers.size
  }
  get pendingCloses(): number {
    return this.closes.size
  }
  get needsCloseCheckpoint(): boolean {
    return !!(this.closes.size || this.closeErrors.length)
  }
  private cancelEvents(sound: Sound): void {
    sound.version++
    this.cancelQueued(sound)
  }
  private retire(id: number): void {
    const sound = this.buffers.get(id)
    if (!sound) return
    this.buffers.delete(id)
    sound.preparedCdda.clear()
    sound.preparedMidi.clear()
    for (const cancel of sound.resourceWaiters) cancel(new Error('Sound resource owner has closed'))
    sound.resourceWaiters.clear()
    try {
      this.cancelEvents(sound)
    } finally {
      this.objects.unobserve(sound.owner)
    }
    if (!sound.resourceRequested) {
      sound.filters?.release()
      sound.filters = undefined
      return
    }
    // Invalidation is a synchronous native notification. Starting a backend
    // command here could synchronously emit events; defer it until we return.
    const closing = Promise.resolve().then(async () => {
      await Promise.allSettled([...sound.inflight])
      await this.command({ op: 'close', id })
      sound.filters?.release()
      sound.filters = undefined
    })
    this.closes.add(closing)
    void closing.then(
      () => {
        this.closes.delete(closing)
      },
      (error) => {
        this.closes.delete(closing)
        this.closeErrors.push(error)
      },
    )
  }
  async flushCloses(): Promise<void> {
    while (this.closes.size) await Promise.allSettled([...this.closes])
    if (this.closeErrors.length) {
      const error = this.closeErrors[0]
      this.closeErrors.length = 0
      throw error
    }
  }
  private get(id: number): Sound {
    const sound = this.buffers.get(id)
    if (!sound) throw new Error('SoundBuffer has been invalidated')
    return sound
  }
  private async command(command: AudioCommand): Promise<AudioResult> {
    if (!this.backend) throw new Error('This environment has no audio backend')
    return this.backend.command(command)
  }
  private async voiceCommand(sound: Sound, command: AudioCommand): Promise<AudioResult> {
    if (this.buffers.get(sound.id) !== sound) throw new Error('SoundBuffer has been invalidated')
    if (command.op === 'create' || command.op === 'open' || command.op === 'openSource') sound.resourceRequested = true
    const pending = this.command(command)
    sound.inflight.add(pending)
    try {
      const result = await pending
      if (this.buffers.get(sound.id) !== sound) throw new Error('SoundBuffer has been invalidated')
      return result
    } finally {
      sound.inflight.delete(pending)
    }
  }
  private async prepare(sound: Sound): Promise<void> {
    if (sound.ready) return
    const result = await this.voiceCommand(sound, {
      op: 'create',
      id: sound.id,
      settings: sound.snapshot,
      kind: sound.kind,
    })
    sound.ready = true
    if (result.snapshot) sound.snapshot = result.snapshot
  }
  private async unloadMedia(sound: Sound, status?: 'unload' | 'stop'): Promise<SoundSnapshot | undefined> {
    if (!sound.resourceRequested) return
    const result = await this.voiceCommand(sound, { op: 'unload', id: sound.id, ...(status ? { status } : {}) })
    // An unload result exists only for retained sound controls; it owns no
    // decoder or PCM. Its live volume can have advanced during async cleanup.
    return result.snapshot
  }
  private resetMedia(sound: Sound, retained: SoundSnapshot | undefined, status: 'unload' | 'stop'): void {
    sound.filters?.release()
    sound.filters = undefined
    sound.resourceRequested = !!retained
    sound.ready = !!retained
    sound.cdda = undefined
    sound.labels = undefined; sound.labelEntries = []; sound.labelsSorted = false
    sound.snapshot = { ...(retained ?? sound.snapshot), status, epoch: retained?.epoch ?? 0,
      position: 0, paused: false, frequency: 0, sampleRate: 0, sampleCount: 0,
      reportedSampleCount: undefined, channels: 0, bits: 0,
      fading: retained?.fading ?? false, flags: Array(16).fill(0) }
  }
  private waitResource<T>(sound: Sound, work: Promise<T>, disc?: {
    drive?: string; current?(): boolean; releaseLate?(value: T): void
  }): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let settled = false
      const valid = () => !this.disposed && !this.cancelling && this.buffers.get(sound.id) === sound && (disc?.current?.() ?? true),
        clear = () => { sound.resourceWaiters.delete(cancel); sound.cddaWaiters.delete(cancel) },
        cancel = (error: Error) => { settled = true; clear(); reject(error) }
      if (valid()) {
        sound.resourceWaiters.add(cancel)
        if (disc) sound.cddaWaiters.set(cancel, disc)
      }
      else cancel(new Error('Sound resource owner has closed'))
      // Keep both handlers on the actual provider even after Stop has released
      // its waiter. A late file may not publish a replacement voice.
      work.then((value) => {
        clear()
        if (!settled && valid()) { settled = true; resolve(value) }
        else {
          try { disc?.releaseLate?.(value) }
          catch (error) { this.error(error) }
          cancel(new Error('Sound resource owner has closed or its disc changed'))
        }
      }, (error) => { settled = true; clear(); reject(error) })
    })
  }
  private receive(event: AudioEvent): void {
    if (event.type === 'error') {
      this.error(new Error(event.message))
      return
    }
    const sound = this.buffers.get(event.id)
    if (!sound || event.epoch !== sound.snapshot.epoch) return
    if (sound.discRetiring) {
      // Unload drops PCM immediately, but decoder cleanup may still be
      // awaiting I/O. Preserve the inherited fade's one completion without
      // admitting an old transport snapshot or label during that interval.
      if (event.type === 'fade') sound.discFade = event.snapshot
      return
    }
    const inheritedFade = event.type === 'fade'
    sound.snapshot = event.snapshot
    const version = sound.version,
      name =
        event.type === 'ended'
          ? 'onStatusChanged'
          : event.type === 'fade'
            ? 'onFadeCompleted'
            : 'onLabel'
    const args: ScriptValue[] =
      event.type === 'ended' ? ['stop'] : event.type === 'label' ? [event.label ?? ''] : []
    this.postCallback(sound, name, args, () =>
      sound.version === version &&
      // Already admitted fade callbacks belong to the SoundBuffer.
      // Native status changes still revoke them through version; a stale
      // transport event cannot enter here through a retired media epoch.
      (inheritedFade || sound.snapshot.epoch === event.epoch))
  }
  private postCallback(sound: Sound, name: string, args: ScriptValue[], current: () => boolean): void {
    let lease: ScriptObject | undefined
    try {
      lease = this.objects.upgrade(sound.owner)
    } catch (error) {
      this.error(error)
      return
    }
    if (!lease) {
      this.retire(sound.id)
      return
    }
    const held = lease
    const valid = () => this.buffers.get(sound.id) === sound && current()
    try {
      void this.dispatch(held, name, args, valid, sound)
        .finally(() => this.objects.release(held))
        .catch(this.error)
    } catch (error) {
      this.objects.release(held)
      this.error(error)
    }
  }
  private result(value: ScriptValue, callbacks: Callback[]): ScriptValue {
    // The native call owns this packet until all synchronous notifications
    // have returned. It can enter TJS again without retaining a JS handle.
    return scriptList([value, ...callbacks.map(event => scriptList([event.name, ...event.args]))])
  }
  async host(operation: string, args: ScriptValue[]): Promise<ScriptValue> {
    if (operation.startsWith('PhaseVocoder.')) return this.filters.host(operation, args)
    if (operation === 'Sound.class') {
      const className = args[0]
      if (className !== 'WaveSoundBuffer' && className !== 'MIDISoundBuffer' && className !== 'CDDASoundBuffer')
        throw new Error('Unknown sound class')
      return { type: 'class', namespace: 'Sound', id: 0, className, properties: [] }
    }
    const number = (i: number) => {
      const value = Number(args[i])
      if (!Number.isSafeInteger(value)) throw new Error('Invalid sound numeric argument')
      return value
    }
    if (operation === 'Sound.waveOptions') {
      if (this.disposed || this.cancelling) throw new Error('Sound service is disposed')
      return this.waveOptionsInitialized ? undefined : scriptList([
        this.getSoundOption('-wsmute'), this.getSoundOption('-wsmutevol'), this.getSoundOption('-wsforcecnv'),
        this.getSoundOption('-wsexpandquad'), this.getSoundOption('-wsuse3d'),
        this.getSoundOption('-wsl1len'), this.getSoundOption('-wsl2len'),
      ])
    }
    if (operation === 'Sound.initCdda') {
      if (this.disposed || this.cancelling) throw new Error('Sound service is disposed')
      // CDDAImpl initializes before Construct checks the owner. An invalid
      // option throws before the initialized flag is set, allowing a retry.
      // A virtual drive lacks the Windows registry volume data, so direct
      // follows BeforeOpenMedia's fallback to mixer volume.
      if (!this.cddaOptionsInitialized) {
        const value = this.getSoundOption('-cdvol') ?? 'mixer'
        if (value !== 'mixer' && value !== 'direct')
          throw new TvpError('TVPCommandLineParamIgnoredAndDefaultUsed', ['-cdvol', value])
        this.cddaOptionsInitialized = true
      }
      return undefined
    }
    if (operation === 'Sound.initWave') {
      if (this.disposed || this.cancelling) throw new Error('Sound service is disposed')
      // WaveImpl reads its options when allocating the first native instance,
      // even if the action owner later fails the constructor's type check.
      if (!this.waveOptionsInitialized) {
        if (args.length !== 7) throw new Error('Invalid Wave startup options')
        const [mode, percent, conversion, quad, use3d, l1, l2] = args
        if ((mode !== undefined && typeof mode !== 'string') || (percent !== undefined && typeof percent !== 'bigint') ||
            (conversion !== undefined && typeof conversion !== 'string') || (quad !== undefined && typeof quad !== 'string') ||
            (use3d !== undefined && typeof use3d !== 'string') || (l1 !== undefined && typeof l1 !== 'bigint') ||
            (l2 !== undefined && typeof l2 !== 'bigint')) throw new Error('Invalid Wave startup options')
        const focus = readWaveFocusOptions(mode, percent === undefined ? undefined : Number(BigInt.asIntN(32, percent)))
        this.waveConversion = waveConversionOption(conversion)
        this.waveExpandQuad = waveExpandQuadOption(quad, use3d)
        this.waveUse3d = waveUse3dOption(use3d)
        this.waveBuffers = waveBufferOptions(l1, l2)
        this.waveFocus = focus
        this.waveOptionsInitialized = true
        if (this.backend && (focus.mode || focus.volume))
          await this.command({ op: 'focusMode', mode: Math.max(this.globalFocusMode, focus.mode), muteVolume: focus.volume })
        if (this.disposed || this.cancelling) throw new Error('Sound service was closed during Wave initialization')
      }
      return
    }
    if (operation === 'Sound.create') {
      if (this.disposed || this.cancelling) throw new Error('Sound service is disposed')
      const kind = args[0], callback = args[1]
      if ((kind !== 'wave' && kind !== 'midi' && kind !== 'cdda') || !isScriptObject(callback))
        throw new Error('Invalid sound constructor')
      if (this.buffers.size >= 256) throw new Error('Sound buffer budget exceeded')
      const id = this.nextId++
      const owner = this.objects.observe(callback, () => this.retire(id))
      try {
        this.buffers.set(id, {
          id,
          kind,
          owner,
          ready: false,
          resourceRequested: false,
          inflight: new Set(),
          version: 0,
          labels: undefined,
          labelEntries: [],
          labelsSorted: false,
          position: [0, 0, 0],
          canControlPan: false,
          waveOutputRate: 0,
          waveOutputBits: 0,
          waveOutputChannels: 0,
          preparedCdda: new Map(),
          cddaWaiters: new Map(),
          discGeneration: 0,
          preparedMidi: new Map(),
          resourceWaiters: new Set(),
          snapshot: {
            id,
            epoch: 0,
            ...defaultSoundSettings(),
            ...(kind === 'wave' ? this.waveBuffers : {}),
            ...(kind === 'wave' && this.waveConversion ? { waveConversion: this.waveConversion } : {}),
            ...(kind === 'wave' && this.waveExpandQuad ? { waveExpandQuad: true } : {}),
            ...(kind === 'wave' && this.waveUse3d ? { waveUse3d: true, wavePosition: [0, 0, 0] as const } : {}),
            status: 'unload',
            fading: false,
            flags: Array(16).fill(0),
            sampleRate: 0,
            sampleCount: 0,
            channels: 0,
            bits: 0,
          },
        })
      } catch (error) {
        this.objects.unobserve(owner)
        throw error
      }
      return BigInt(id)
    }
    if (operation === 'Sound.global') {
      const property = args[0]
      if (property === 'waveAfter') {
        const after = number(1)
        for (const sound of this.buffers.values())
          if (sound.kind === 'wave' && sound.id > after)
            return scriptList([BigInt(sound.id), sound.owner])
        return
      }
      if (property === 'releaseWaveBuffer') {
        const sound = this.buffers.get(number(1))
        // The preceding synchronous Stop callback may invalidate this owner.
        if (!sound || sound.kind !== 'wave' || !sound.ready) return
        const result = await this.voiceCommand(sound, { op: 'releaseWaveBuffer', id: sound.id })
        if (result.snapshot) sound.snapshot = result.snapshot
        for (const event of result.events) if (event.type === 'error') throw new Error(event.message)
        return
      }
      if (property === 'volume') {
        if (args[1] !== undefined) {
          const volume = typeof args[1] === 'bigint' ? Number(BigInt.asIntN(32, args[1])) : number(1) | 0
          this.globalVolume = Math.max(0, Math.min(100000, volume))
          if (this.backend) await this.command({ op: 'globalVolume', volume: this.globalVolume })
        }
        return BigInt(this.globalVolume)
      }
      if (property === 'focusMode') {
        if (args[1] !== undefined) {
          const mode = number(1)
          if (mode < 0 || mode > 2) throw new Error('Invalid sound global focus mode')
          if (this.backend) await this.command({ op: 'focusMode', mode: Math.max(mode, this.waveFocus.mode), muteVolume: this.waveFocus.volume })
          this.globalFocusMode = mode
        }
        return BigInt(this.globalFocusMode)
      }
      if (property === 'midiOut') {
        if (!(args[1] instanceof Uint8Array)) throw new Error('MIDI output requires an octet')
        await this.midiOutput.send(args[1])
        return
      }
      throw new Error('Unsupported sound global property')
    }
    if (operation === 'Sound.retire') {
      // Do not wait for the backend on the native invalidation stack. A
      // suspended decoder can itself be waiting for this callback to return.
      this.retire(number(0))
      return
    }
    const sound = this.get(number(0))
    // A new script operation may reuse this buffer only after the old disc's
    // decoder has actually retired. Invalidation itself must remain immediate.
    while (sound.discRetiring) await sound.discRetiring
    if (this.buffers.get(sound.id) !== sound) throw new Error('SoundBuffer has been invalidated')
    if (operation === 'Sound.bindLabels') {
      if (!isScriptObject(args[1]) || !isScriptObject(args[2]))
        throw new Error('Sound labels require their sound owner and Dictionary')
      this.objects.bindDependent(args[1], args[2])
      return
    }
    if (operation === 'Sound.flags') {
      if (!isScriptObject(args[1])) throw new Error('WaveFlags requires its sound owner')
      return {
        type: 'proxy',
        namespace: 'Sound.flags',
        id: sound.id,
        className: 'WaveFlags',
        owner: args[1],
      }
    }
    if (operation.startsWith('Sound.flags.')) {
      const property = String(args[1]),
        action = operation.slice('Sound.flags.'.length)
      if (action === 'get' && property === 'count') return 16n
      if (action === 'call' && property === 'reset') {
        if (sound.snapshot.status !== 'unload') {
          const result = await this.voiceCommand(sound, { op: 'resetFlags', id: sound.id })
          if (result.snapshot) sound.snapshot = result.snapshot
          else sound.snapshot.flags.fill(0)
        } else sound.snapshot.flags.fill(0)
        return
      }
      const index = Number(property)
      if (!Number.isInteger(index) || index < 0 || index >= 16)
        throw new Error('Wave flag index is outside 0..15')
      if (action === 'active') return sound.snapshot.status === 'unload' ? 0n : 1n
      if (action === 'get') {
        if (sound.snapshot.status === 'unload') return 0n
        if (sound.ready) {
          const result = await this.voiceCommand(sound, { op: 'inspect', id: sound.id })
          if (result.snapshot) sound.snapshot = result.snapshot
        }
        return BigInt(sound.snapshot.flags[index]!)
      }
      if (action === 'set') {
        if (sound.snapshot.status === 'unload') return
        const value = Math.max(0, Math.min(9999, number(2)))
        sound.snapshot.flags[index] = value
        if (sound.ready) {
          const result = await this.voiceCommand(sound, { op: 'flag', id: sound.id, index, value })
          if (result.snapshot) sound.snapshot = result.snapshot
        }
        return
      }
      throw new Error('Unsupported wave flag operation')
    }
    if (operation !== 'Sound.call' || typeof args[1] !== 'string' || args.length < 3)
      throw new Error('Invalid sound call')
    const method = args[1], filters = args[2], input = args.slice(3)
    const text = (i: number) => {
      if (typeof input[i] !== 'string') throw new Error('Expected sound text argument')
      return input[i] as string
    }
    const numeric = (i: number) => {
      const value = Number(input[i])
      if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
        throw new Error('Invalid sound argument')
      return value
    }
    const positionAxis = (name: string) => name === 'posX' ? 0 : name === 'posY' ? 1 : name === 'posZ' ? 2 : undefined
    const coordinate = (i: number) => {
      // TJS has already performed AsReal, including its native conversion
      // error. D3DVALUE is float32; it has no integer or finite-value clamp.
      if (typeof input[i] !== 'number') throw new Error('Expected a converted sound coordinate')
      return Math.fround(input[i])
    }
    const fadeParameters = () => {
      if (input.length < 2) throw new TjsError('TJSBadParamCount')
      const narrowed = (at: number) => typeof input[at] === 'bigint'
        ? Number(BigInt.asIntN(32, input[at])) : numeric(at) | 0
      const target = narrowed(0), time = narrowed(1), delay = input[2] === undefined ? 0 : narrowed(2)
      if (time <= 0 || delay < 0) throw new TvpError('TVPInvalidParam')
      return { target, time, delay }
    }
    const callbacks: Callback[] = []
    const discGeneration = sound.discGeneration, checkDiscOperation = () => {
      if (sound.discGeneration !== discGeneration) throw new Error('Sound operation was interrupted by a disc change')
    }
    let value: ScriptValue
    const apply = async (command: AudioCommand) => {
      checkDiscOperation()
      const result = await this.voiceCommand(sound, command)
      checkDiscOperation()
      if (result.snapshot) sound.snapshot = result.snapshot
      for (const event of result.events) {
        if (event.type === 'error') throw new Error(event.message)
        callbacks.push({
          name:
            event.type === 'fade'
              ? 'onFadeCompleted'
              : event.type === 'ended'
                ? 'onStatusChanged'
                : 'onLabel',
          args:
            event.type === 'ended' ? ['stop'] : event.type === 'label' ? [event.label ?? ''] : [],
        })
      }
    }
    const submitPosition = async () => {
      if (!sound.snapshot.waveUse3d) return
      // Native stores every converted float and ignores SetPosition's HRESULT.
      // Preserve those public coordinates independently of the last usable
      // render position, including across reopen and before first play.
      const position = wavePosition(sound.position)
      if (!position) return
      sound.snapshot.wavePosition = position
      if (sound.ready) await apply({ op: 'wavePosition', id: sound.id, position })
    }
    if (method === 'prepareMidi') {
      if (sound.kind !== 'midi') throw new Error('Invalid MIDI owner')
      const name = text(0), resource = this.resourceSource
        ? await this.waitResource(sound, Promise.resolve(this.resourceSource.resolve(name))) : undefined,
        bytes = resource ? undefined : await this.waitResource(sound, this.read(name))
      if (this.disposed || this.cancelling || this.buffers.get(sound.id) !== sound)
        throw new Error('MIDI opening lost its sound owner')
      if (!Number.isSafeInteger(this.nextMidiToken)) throw new Error('MIDI opening identity exhausted')
      const token = this.nextMidiToken++
      // Each reentrant Open owns its own stream selection. A Stop callback can
      // open another song without replacing this caller's already-opened file.
      sound.preparedMidi.set(token, { read: resource ? () => resource.read() : async () => bytes! })
      value = BigInt(token)
    } else if (method === 'releaseMidi') {
      sound.preparedMidi.delete(numeric(0))
    } else if (method === 'midiFailure') {
      if (sound.kind !== 'midi') throw new Error('Invalid MIDI owner')
      const previous = sound.snapshot.status
      sound.snapshot.status = 'unload'
      if (previous !== 'unload') {
        this.cancelEvents(sound)
        callbacks.push({ name: 'onStatusChanged', args: ['unload'] })
      }
    } else if (method === 'openMidi') {
      if (sound.kind !== 'midi') throw new Error('Invalid MIDI owner')
      const token = numeric(0), selected = sound.preparedMidi.get(token)
      if (!selected) throw new Error('MIDI opened stream has expired')
      sound.preparedMidi.delete(token)
      const previous = sound.snapshot.status
      const clearMedia = async () => {
        const retained = await this.unloadMedia(sound)
        sound.resourceRequested = !!retained; sound.ready = !!retained
        sound.labels = undefined; sound.labelEntries = []; sound.labelsSorted = false
        sound.snapshot = { ...(retained ?? sound.snapshot), status: previous,
          position: 0, paused: false, frequency: 0, sampleRate: 0, sampleCount: 0,
          reportedSampleCount: undefined, channels: 0, bits: 0, fading: retained?.fading ?? false }
      }
      try {
        await clearMedia()
        const bytes = await this.waitResource(sound, selected.read())
        if (this.disposed || this.cancelling || this.buffers.get(sound.id) !== sound)
          throw new Error('MIDI opened stream lost its sound owner')
        // MIDIImpl reads SMF directly. An unrelated .mid.sli is not a Wave
        // loop-manager input and must not prevent this music from opening.
        await apply({ op: 'open', id: sound.id, kind: 'midi', bytes,
          loops: emptyLoops(), settings: sound.snapshot })
        sound.ready = true
      } catch (error) {
        if (this.buffers.get(sound.id) === sound && !this.cancelling) {
          try { await clearMedia() }
          catch (cleanup) { throw new AggregateError([error, cleanup], 'MIDI open and retirement failed', { cause: error }) }
        }
        throw error
      }
      if (previous !== sound.snapshot.status) {
        this.cancelEvents(sound)
        callbacks.push({ name: 'onStatusChanged', args: [sound.snapshot.status] })
      }
    } else if (method === 'getVisBuffer') {
      if (sound.kind !== 'wave') throw new TjsError('TJSNativeClassCrash')
      if (sound.ready && sound.snapshot.status === 'play') {
        const result = await this.voiceCommand(sound, { op: 'waveSamples', id: sound.id,
          frames: numeric(0), channels: numeric(1), ahead: numeric(2) })
        checkDiscOperation()
        if (result.snapshot) sound.snapshot = result.snapshot
        const samples = result.waveSamples
        if (samples?.length) {
          if (samples.length > 16384) throw new Error('Wave visualization exceeds the sample budget')
          const bytes = new Uint8Array(samples.length * 2), view = new DataView(bytes.buffer)
          for (let i = 0; i < samples.length; i++) view.setInt16(i * 2, samples[i]!, true)
          value = bytes
        }
      }
    } else if (method === 'setPos') {
      if (sound.kind !== 'wave') throw new Error('Position requires a WaveSoundBuffer')
      if (input.length < 3) throw new TjsError('TJSBadParamCount')
      const x = coordinate(0), y = coordinate(1), z = coordinate(2)
      sound.position[0] = x; sound.position[1] = y; sound.position[2] = z
      await submitPosition()
    } else if (method === 'prepareCdda') {
      if (sound.kind !== 'cdda') throw new Error('Invalid CDDA owner')
      const version = sound.version, preparing: { drive?: string } = {}
      let selection: CddaSelection | undefined
      try { selection = await this.waitResource(sound, this.cddaDiscs.prepare(text(0),
        (drive) => { preparing.drive = drive }), preparing) }
      catch (error) {
        if (error instanceof InvalidCddaDrive) return this.result(-1n, [])
        throw error
      }
      if (this.disposed || this.cancelling || this.buffers.get(sound.id) !== sound ||
          (sound.version !== version && sound.discGeneration === discGeneration) ||
          (selection && !this.cddaDiscs.current(selection)))
        throw new Error('CDDA preparation lost its sound owner')
      if (selection) {
        if (!Number.isSafeInteger(this.nextCddaToken)) throw new Error('CDDA preparation identity exhausted')
        const token = this.nextCddaToken++
        // The original Open keeps its drive/track in local variables while
        // Stop/Close callbacks may reenter and select another track.
        sound.preparedCdda.set(token, selection); value = BigInt(token)
      }
    } else if (method === 'releaseCdda') {
      sound.preparedCdda.delete(numeric(0))
    } else if (method === 'invalidCddaDrive') {
      if (sound.kind !== 'cdda') throw new Error('Invalid CDDA owner')
      throw new TvpError('TVPInvalidCDDADrive')
    } else if (method === 'unload' || method === 'unloadCdda') {
      let keepStopped = false
      if (method === 'unloadCdda') {
        const selected = sound.preparedCdda.get(numeric(0))
        if (sound.kind !== 'cdda' || !selected || !this.cddaDiscs.current(selected))
          throw new Error('CDDA prepared track is stale')
        keepStopped = sound.cdda?.drive === selected.drive
      }
      const previous = sound.snapshot.status
      const retained = await this.unloadMedia(sound, keepStopped ? 'stop' : 'unload')
      checkDiscOperation()
      this.resetMedia(sound, retained, keepStopped ? 'stop' : 'unload')
      if (sound.kind === 'midi' || previous !== sound.snapshot.status) this.cancelEvents(sound)
      if (previous !== sound.snapshot.status) callbacks.push({ name: 'onStatusChanged', args: [sound.snapshot.status] })
    } else if (method === 'open' || method === 'openCdda') {
      let selected: CddaSelection | undefined
      if (method === 'openCdda') {
        const token = numeric(0)
        selected = sound.preparedCdda.get(token)
        if (sound.kind !== 'cdda' || !selected || !this.cddaDiscs.current(selected))
          throw new Error('CDDA prepared track is stale')
        sound.preparedCdda.delete(token)
      }
      sound.cdda = selected
      if (sound.kind === 'midi') this.cancelEvents(sound)
      const name = selected?.cue ?? text(0),
        previous = sound.snapshot.status
      if (selected && !selected.parts) {
        // Native open records even an absent track; the device rejects play.
        // Do not invent a platform-specific MCI error string for a Web disc.
        // Retain its stopped device controls even if a fade starts only after
        // this Open; there is deliberately no playable PCM attached to them.
        await this.prepare(sound)
        checkDiscOperation()
        const retained = await this.unloadMedia(sound, 'stop')
        checkDiscOperation()
        sound.ready = !!retained; sound.resourceRequested = !!retained
        if (retained) sound.snapshot = retained
        sound.snapshot.status = 'stop'
        if (previous !== 'stop') {
          this.cancelEvents(sound)
          callbacks.push({ name: 'onStatusChanged', args: ['stop'] })
        }
        return this.result(undefined, callbacks)
      }
      if (sound.filters) throw new Error('Sound must unload before opening a new stream')
      if (sound.kind === 'wave') {
        if (!isScriptObject(filters)) throw new Error('WaveSoundBuffer filters must be an Array')
        sound.filters = this.filters.connect(sound.id, filters)
      }
      let loops: LoopInfo
      let labelEntries: LoopInfo['labels'] = []
      let sourceLease: AudioSourceLease | undefined
      try {
        const sli = name + '.sli'
        loops = emptyLoops()
        const sidecar = selected ? undefined : await this.findSidecar(sli)
        if (sidecar) {
          checkSliSize(sidecar.size)
          const bytes = await sidecar.read()
          if (bytes.length !== sidecar.size) throw new Error('Truncated SLI storage')
          try {
            // Native ReadInformation/GetLabels retains file order. The
            // playback queue sorts separately, on its first decoded span.
            const parsed = parseSliBytes(bytes, { sortLabels: false })
            loops = { links: parsed.links, labels: parsed.labels.slice().sort((a, b) => a.position - b.position) }
            labelEntries = sound.kind === 'wave' ? parsed.labels : loops.labels
          }
          catch (error) {
            if (error instanceof SliSyntaxError)
              throw new TvpError('TVPInvalidLoopInformation', [sli], error.message, { cause: error })
            throw error
          }
        }
        if (selected) {
          if (!this.backend?.streaming || !this.sources) throw new Error('Virtual CDDA requires a streaming audio backend')
          const selection = selected, current = () => !this.disposed && !this.cancelling &&
            this.buffers.get(sound.id) === sound && sound.cdda === selection && this.cddaDiscs.current(selection),
            track = await this.waitResource(sound, openCddaSelection(selection, this.sources, current),
              { drive: selection.drive, current, releaseLate: (late) => late.release() })
          sourceLease = track
          if (!current()) throw new Error('CDDA disc changed while opening its audio')
          await apply({ op: 'openSource', id: sound.id, kind: sound.kind,
            source: track.source, cdda: track.cdda, bufferedBytes: track.bufferedBytes,
            releaseSource: track.release, loops, settings: sound.snapshot })
        } else if ((sound.kind === 'wave' || sound.kind === 'cdda') && this.backend?.streaming && this.sources && this.resourceSource) {
          sourceLease = await this.sources.open(await this.resourceSource.resolve(name),
            () => !this.disposed && !this.cancelling && this.buffers.get(sound.id) === sound)
          await apply({ op: 'openSource', id: sound.id, kind: sound.kind,
            source: sourceLease.source, bufferedBytes: sourceLease.bufferedBytes,
            releaseSource: sourceLease.release, loops, settings: sound.snapshot,
            filters: sound.filters?.settings() })
        } else {
          const bytes = await this.read(name)
          await apply({ op: 'open', id: sound.id, kind: sound.kind, bytes,
            loops, settings: sound.snapshot, filters: sound.filters?.settings() })
        }
      } catch (error) {
        // Backends release after actual decoder cleanup. Idempotence also
        // covers failures before the backend acquired this resource lease.
        sourceLease?.release()
        // A changed drive already owns retirement. This earlier caller may
        // finish after a newer Open; it must never unload that newer media.
        if (sound.discGeneration !== discGeneration || (selected && !this.cddaDiscs.current(selected))) throw error
        // open may already have allocated a backend voice before returning an
        // error. Its serialized close completes before releasing native leases.
        // An expired owner already scheduled close after all inflight work;
        // that task owns its leases until close completes. Releasing them here
        // would let another sound connect while the old decoder is still live.
        if (this.buffers.get(sound.id) !== sound) throw error
        const cleanupErrors: unknown[] = []
        let retained: SoundSnapshot | undefined
        try {
          retained = await this.unloadMedia(sound)
        } catch (failure) {
          cleanupErrors.push(failure)
        }
        if (this.buffers.get(sound.id) !== sound) {
          if (cleanupErrors.length)
            throw new AggregateError([error, ...cleanupErrors], 'Sound open and retirement failed')
          throw error
        }
        // A failed close has not proved the decoder is gone. Keep its Source
        // reservation for the next unload/terminal cleanup rather than permit
        // another sound to reuse the same filter while that decoder may exist.
        if (cleanupErrors.length)
          throw new AggregateError([error, ...cleanupErrors], 'Sound open and rollback failed')
        try {
          sound.filters?.release()
        } finally {
          sound.filters = undefined
          sound.resourceRequested = !!retained
          sound.ready = !!retained
          if (retained) sound.snapshot = retained
        }
        if (sound.kind === 'wave' && error instanceof WaveFormatError)
          throw new TvpError('TVPUnknownWaveFormat', [name], error.message, { cause: error })
        throw error
      }
      checkDiscOperation()
      sound.ready = true
      sound.labels = undefined; sound.labelEntries = labelEntries; sound.labelsSorted = false
      if (sound.snapshot.status !== previous) {
        this.cancelEvents(sound)
        callbacks.push({ name: 'onStatusChanged', args: [sound.snapshot.status] })
      }
    } else if (method === 'play' || method === 'stop' || method === 'stopCdda') {
      if (method === 'stopCdda') {
        const selected = sound.preparedCdda.get(numeric(0))
        if (sound.kind !== 'cdda' || !selected || !this.cddaDiscs.current(selected))
          throw new Error('CDDA prepared track is stale')
      }
      if (method === 'play' && sound.cdda && !sound.cdda.parts)
        throw new Error(`Imported CDDA track ${sound.cdda.track} is absent or is a data track`)
      const previous = sound.snapshot.status
      if (sound.ready) await apply({ op: method === 'play' ? 'play' : 'stop', id: sound.id })
      // Native creates the secondary buffer at StartPlay, not open. Our
      // spatial source uses coordinates instead of the flat pan control.
      // Stop/unload retain this capability just as native Clear.
      if (method === 'play' && sound.kind === 'wave' && sound.snapshot.status === 'play') {
        // StartPlay fills the native sound buffer even when paused; GetLabelAt
        // sorts its source vector during that first decode. A dictionary
        // already returned before Play remains the same script-owned object.
        if (!sound.labelsSorted) {
          sound.labelEntries.sort((a, b) => a.position - b.position)
          sound.labelsSorted = true
        }
        sound.canControlPan = !sound.snapshot.waveSpatial
        sound.waveOutputRate = sound.snapshot.sampleRate
        sound.waveOutputBits = sound.snapshot.bits
        sound.waveOutputChannels = sound.snapshot.channels
      }
      if (sound.snapshot.status !== previous) {
        this.cancelEvents(sound)
        callbacks.push({ name: 'onStatusChanged', args: [sound.snapshot.status] })
      }
    } else if (method === 'prepareFade') {
      fadeParameters()
    } else if (method === 'fade') {
      const { target, time, delay } = fadeParameters()
      await this.prepare(sound)
      await apply({
        op: 'fade',
        id: sound.id,
        target,
        time,
        delay,
      })
    } else if (method === 'stopFade') {
      if (sound.ready) await apply({ op: 'stopFade', id: sound.id, finish: !!numeric(0) })
    } else if (method === 'get') {
      const property = text(0)
      if (property === 'labels') {
        if (sound.labels === undefined) {
          sound.labels = scriptRecord(Object.fromEntries(sound.labelEntries.filter((label) => label.name).map((label) => [
            label.name, scriptRecord({ name: label.name, samplePosition: BigInt(label.position),
              position: BigInt(sound.snapshot.sampleRate ? Math.floor(label.position * 1000 / sound.snapshot.sampleRate) : 0) }),
          ])))
          // The TJS getter owns the resulting dictionary until reopen; its
          // contents must not be rebuilt when playback later sorts labels.
          sound.labelEntries = []
        }
        return this.result(sound.labels, callbacks)
      }
      const axis = positionAxis(property)
      if (axis !== undefined && sound.kind === 'wave') return this.result(sound.position[axis], callbacks)
      if (sound.ready) {
        const result = await this.voiceCommand(sound, { op: 'inspect', id: sound.id })
        if (result.snapshot) sound.snapshot = result.snapshot
      }
      const state = sound.snapshot
      if (sound.kind === 'wave' && (state.waveConversion || state.waveExpandQuad || state.waveUse3d) && (property === 'bits' || property === 'channels'))
        value = BigInt(property === 'bits' ? sound.waveOutputBits : sound.waveOutputChannels)
      else if (property === 'position')
        value = BigInt(
          state.sampleRate ? Math.floor((state.position * 1000) / state.sampleRate) : 0,
        )
      else if (property === 'samplePosition') value = BigInt(state.position)
      else if (property === 'totalTime')
        value = BigInt(
          state.sampleRate ? Math.floor(((state.reportedSampleCount ?? state.sampleCount) * 1000) / state.sampleRate) : 0,
        )
      else if (property === 'status') value = state.status
      else if (
        ['paused', 'looping', 'frequency', 'volume', 'volume2', 'pan', 'bits', 'channels'].includes(
          property,
        )
      )
        value = BigInt(Number(state[property as 'volume']))
      else throw new Error(`Unsupported sound property: ${property}`)
    } else if (method === 'set') {
      const property = text(0)
      const axis = positionAxis(property)
      if (axis !== undefined && sound.kind === 'wave') {
        sound.position[axis] = coordinate(1)
        await submitPosition()
        return this.result(undefined, callbacks)
      }
      // WaveImpl takes a tjs_int, after the public setter's TJS integer
      // conversion. Preserve its low 32 bits before the gain/pan clamp or frequency
      // sentinel dispatch (in particular 2^32 becomes original-frequency zero).
      // MIDIImpl and CDDAImpl use the same narrowing for both volume controls.
      const wavePosition = sound.kind === 'wave' && (property === 'position' || property === 'samplePosition') &&
        sound.snapshot.sampleRate > 0 && sound.snapshot.sampleCount > 0
      // Keep the original int64 until native uint64 arithmetic/range rejection
      // is complete; numeric() deliberately rejects unsafe Number conversion.
      let setting = wavePosition && typeof input[1] === 'bigint' ? 0
        : (property === 'volume' || property === 'volume2' ||
          (sound.kind === 'wave' && (property === 'pan' || property === 'frequency'))) && typeof input[1] === 'bigint'
          ? Number(BigInt.asIntN(32, input[1])) : numeric(1)
      if (property === 'volume' || property === 'volume2')
        setting = Math.max(0, Math.min(100000, setting))
      if (property === 'pan') setting = Math.max(-100000, Math.min(100000, setting))
      if (wavePosition) {
        // WaveIntf converts through tjs_int64 to tjs_uint64. WaveImpl then
        // multiplies milliseconds in uint64 before integer division; a public
        // millisecond seek must never introduce an interpolated PCM position.
        // Format is zero before first play and survives Clear/Open until the
        // next successful StartPlay recreates the secondary-buffer format.
        let samples = BigInt.asUintN(64, typeof input[1] === 'bigint' ? input[1] : BigInt(setting))
        if (property === 'position')
          samples = BigInt.asUintN(64, samples * BigInt(sound.waveOutputRate)) / 1000n
        // Native rejects the endpoint as well as larger/negative positions
        // without rewinding, changing status or resetting SLI traversal.
        if (samples >= BigInt(sound.snapshot.reportedSampleCount ?? sound.snapshot.sampleCount))
          return this.result(undefined, callbacks)
        setting = Number(samples)
      } else if (property === 'position') setting = (setting * sound.snapshot.sampleRate) / 1000
      const key = property === 'samplePosition' || property === 'position' ? 'position' : property
      if (!['volume', 'volume2', 'pan', 'looping', 'paused', 'frequency', 'position'].includes(key))
        throw new Error(`Unsupported sound property: ${property}`)
      const resetPosition = sound.kind === 'wave' && key === 'pan' &&
        sound.snapshot.pan !== setting && !sound.canControlPan
      if (sound.ready)
        await apply({ op: 'set', id: sound.id, property: key as 'volume', value: setting })
      else if (key === 'paused' || key === 'looping') sound.snapshot[key] = !!setting
      else sound.snapshot[key as 'volume'] = setting
      if (resetPosition) {
        // WaveImpl::SetPan also does this before a secondary buffer exists,
        // even with the default 3D option disabled. The inverse does not hold:
        // setPos never changes the public pan property.
        let x = Math.fround(setting / 100000)
        x = Math.fround(x * (x * 0.003))
        sound.position[0] = setting < 0 ? -x : x
        sound.position[1] = Math.fround(0.001); sound.position[2] = 0
        await submitPosition()
      }
    } else throw new Error(`Unsupported sound method: ${method}`)
    return this.result(value, callbacks)
  }
  async pause(paused: boolean): Promise<void> {
    if (this.backend) await this.command({ op: 'pauseAll', paused })
  }
  /** Called at a committed virtual-drive change. Decoder cancellation starts
   * independently of the VM operation which may still be reading that disc. */
  async discChanged(drive: string): Promise<void> {
    const changed = drive.toUpperCase(), pending: Promise<void>[] = []
    for (const sound of this.buffers.values()) {
      if (sound.kind !== 'cdda') continue
      for (const [token, selection] of sound.preparedCdda)
        if (selection.drive === changed) sound.preparedCdda.delete(token)
      for (const [cancel, read] of sound.cddaWaiters)
        if (read.drive === changed) cancel(new Error('CDDA disc changed during resource selection'))
      if (sound.cdda?.drive !== changed) {
        if (sound.retiringDrive === changed && sound.discRetiring) pending.push(sound.discRetiring)
        continue
      }
      const previous = sound.snapshot.status
      sound.cdda = undefined
      sound.ready = false
      sound.discGeneration++
      this.cancelEvents(sound)
      const version = sound.version
      const retirement: Promise<void> = Promise.resolve().then(async () => {
        if (this.buffers.get(sound.id) !== sound) return
        let retained = await this.unloadMedia(sound)
        if (this.buffers.get(sound.id) !== sound) return
        const completedFade = sound.discFade
        sound.discFade = undefined
        if (completedFade) {
          const controls = { volume: completedFade.volume, fading: completedFade.fading }
          if (retained) retained = { ...retained, ...controls }
          else sound.snapshot = { ...sound.snapshot, ...controls }
        }
        this.resetMedia(sound, retained, 'unload')
        if (previous !== 'unload')
          this.postCallback(sound, 'onStatusChanged', ['unload'], () => sound.version === version)
        if (completedFade)
          this.postCallback(sound, 'onFadeCompleted', [], () => sound.version === version)
      }).finally(() => {
        if (sound.discRetiring === retirement) {
          sound.discRetiring = undefined; sound.retiringDrive = undefined; sound.discFade = undefined
        }
      })
      sound.discRetiring = retirement
      sound.retiringDrive = changed
      pending.push(retirement)
    }
    const results = await Promise.allSettled(pending), failures = results.flatMap((result) => result.status === 'rejected' ? [result.reason] : [])
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Changed CDDA sources could not all retire', { cause: failures[0] })
  }
  cancel(): Promise<void> {
    if (this.cancelling) return this.cancelling
    this.midiOutput.cancel()
    this.sources?.dispose()
    // Queue drain waits for TJS host calls. Cancel their source waiters now,
    // before retirement later waits for those same inflight calls to finish.
    this.cancelling = Promise.resolve().then(() =>
      this.backend?.cancel ? this.backend.cancel() : this.pause(true))
    for (const sound of this.buffers.values()) {
      sound.preparedCdda.clear()
      sound.preparedMidi.clear()
      for (const cancel of sound.resourceWaiters) cancel(new Error('Sound resource owner has closed'))
      sound.resourceWaiters.clear()
    }
    void this.cancelling.catch(() => {})
    return this.cancelling
  }
  async dispose(): Promise<void> {
    if (this.disposed) {
      await this.flushCloses()
      return
    }
    this.disposed = true
    this.midiOutput.cancel()
    this.unsubscribe?.()
    if (this.backend?.cancel) void this.cancel()
    for (const id of [...this.buffers.keys()]) this.retire(id)
    let primary: unknown,
      failed = false
    try {
      await this.flushCloses()
    } catch (error) {
      primary = error
      failed = true
    }
    try {
      this.filters.dispose()
    } catch (error) {
      if (!failed) {
        primary = error
        failed = true
      }
    }
    try {
      await this.cancelling
    } catch (error) {
      if (!failed) { primary = error; failed = true }
    }
    try {
      await this.backend?.close()
    } catch (error) {
      if (!failed) throw error
    } finally { this.sources?.dispose() }
    if (failed) throw primary
  }
}
