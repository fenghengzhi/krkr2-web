import {
  defaultSoundSettings,
  type AudioAsset,
  type AudioResult,
  type AudioEvent,
  type LoopLink,
  type MixerCommand,
  type PcmAsset,
  type WaveAsset,
  type PcmReadRequest,
  type SoundEvent,
  type SoundKind,
  type SoundSettings,
  type SoundSnapshot,
  type PhaseVocoderFilter,
  type MidiOutputMessage,
} from '../ports/audio.ts'
import { MidiSynth } from './midi-synth.ts'
import { midiBufferVolume } from './midi-volume.ts'
import { combineSoundVolumes } from './native-audio.ts'
import { midiOutputSteps } from './midi-output.ts'
import { pcmScale, pcmTicks } from './pcm-clock.ts'
import {
  AudioFilterChain,
  audioFilterChainMemoryBytes,
  newAudioFilterBudget,
  playbackBlockFrames,
  type AudioFilterBudget,
} from './audio-filter-chain.ts'
import { FilteredWaveSource, filteredWaveSourceMemoryBytes } from './filtered-wave-source.ts'
import { phaseVocoderMemoryBytes, validatePhaseVocoderParameters } from './phase-vocoder.ts'
import { StreamPcm, streamPageFrames, streamPagesPerVoice, streamRequestsPerVoice, streamPcmReservation } from './stream-pcm.ts'
import { applySliExpression, matchesSliLink } from '../../formats/audio/sli.ts'
import { waveAudioGains } from './wave-audio.ts'
import { validateWaveBuffers, wavePausedUnits, wavePrefetchFrames, waveStartupUnits, waveUnitFrames } from './wave-buffers.ts'
import { convertWaveOutput } from './wave-output.ts'
import { waveRampFrames } from './wave-crossfade.ts'
import { waveVisualization } from './wave-visualization.ts'
import { pcmSpeakerMix, type StereoSpeakerMix } from './wave-speaker-mask.ts'
import { wavePosition, waveSpatialSource, waveSpatialGains } from './wave-spatial.ts'
interface Fade {
  target: number
  delta: number
  count: number
  delay: number
  next: number
}
interface PreparedWaveSeek {
  position: number
  preparation?: number
  flags: number[]
  source: FilteredWaveSource
  chain: AudioFilterChain
}
interface Voice {
  id: number
  kind: SoundKind
  epoch: number
  asset?: AudioAsset
  settings: SoundSettings
  status: SoundSnapshot['status']
  clock: number
  fade?: Fade
  /** Media is retired, but its inherited sound controls survive the next open. */
  unloaded?: boolean
  /** The decoder survives freeDirectSound, but its rendering buffer does not. */
  bufferReleased?: boolean
  flags: number[]
  labelIndex: number
  linkDirty: boolean
  link?: LoopLink
  synth?: MidiSynth
  /** Score position in source frames multiplied by the device sample rate. */
  midiUnits?: number
  filters?: PhaseVocoderFilter[]
  filterChain?: AudioFilterChain
  filterSource?: FilteredWaveSource
  filterBudget?: AudioFilterBudget
  sourcePipeline?: boolean
  smoothLinks?: boolean
  /** Ordinary self-modifying conditional SLI uses WaveImpl's 8 Hz Decode units. */
  decodeUnitFrames?: number
  pausedUnits?: number
  pausedFrames?: number
  preparedSeek?: PreparedWaveSeek
  speakerMix?: StereoSpeakerMix
  expandedQuad?: boolean
  spatialGains?: readonly [number, number]
  outputConversion?: SoundSettings['waveConversion']
  ended?: boolean
  interpolationPreview?: {
    position: number; labelIndex: number; linkDirty: boolean; link?: LoopLink; flags: number[]
    ended?: boolean; status: SoundSnapshot['status']; fade?: Fade
    filterChain?: AudioFilterChain; filterSource?: FilteredWaveSource
  }
  stream?: StreamPcm
  gains?: { volume: number; volume2: number; globalVolume: number; pan: number; focusVolume: number; left: number; right: number }
}
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
// Pure output conversion (i16/i16m, including 3D downmix) does not change
// the number or order of source frames. SLI jumps and filters can do both.
const sequentialSource = (voice: Voice) => !voice.filters?.length && !voice.asset!.loops.links.length
const fixedPlayback = (voice: Voice) => !!voice.stream?.fixedRoute && !voice.filters?.length &&
  (voice.kind === 'wave' || (voice.kind === 'cdda' && !voice.asset!.loops.links.length))
function conditionalDecodeFrames(kind: SoundKind, asset: AudioAsset, filters: readonly PhaseVocoderFilter[]): number | undefined {
  if (kind !== 'wave' || asset.kind === 'midi' || filters.length) return
  // Native Decode selects its next link before rendering each unit, whether
  // flags come from SLI expressions or from the game script. Ordinary flag
  // writes must not replace PCM that StartPlay already queued.
  for (const link of asset.loops.links)
    if (link.condition !== 'no' && link.variable >= 0 && link.variable < 16) return waveUnitFrames(asset.sampleRate)
}
// A ramp reads two source ranges before consuming its first sample.
// Completed ramps cannot overlap in the decoder's output. At most one
// additional ramp (25 ms per side) can extend past the requested units.
function rampReads(voice: Voice, frames: number): number {
  return voice.smoothLinks ? 2 * (frames + 2 * waveRampFrames(voice.asset!.sampleRate)) : 0
}
function waveStartupBudget(voice: Voice): AudioFilterBudget {
  const budget = newAudioFilterBudget(128)
  budget.sourceFrames += rampReads(voice, waveStartupUnits(voice.settings) * voice.decodeUnitFrames!)
  return budget
}
const lowerBound = <T>(items: T[], position: number, key: (item: T) => number): number => {
  let left = 0,
    right = items.length
  while (left < right) {
    const mid = (left + right) >>> 1
    if (key(items[mid]!) < position) left = mid + 1
    else right = mid
  }
  return left
}

/** Deterministic renderer shared by AudioWorklet and headless verification.
 * Positions are source samples; output clock is measured in rendered frames. */
export class AudioMixer {
  private voices = new Map<number, Voice>()
  private nextEpoch = 1
  private paused = false
  private globalVolume = 100000
  private waveMuted = false
  private waveMuteVolume = 0
  private pending: AudioEvent[] = []
  private liveMidi = new MidiSynth()
  // Deadlines in twentieths of an output frame. A 50 ms wait is exactly
  // sampleRate units, even when it ends between two device samples.
  private midiDelayUntil: number | undefined
  private midiPending: { at: number; message: MidiOutputMessage }[] = []
  private midiPendingIndex = 0
  frames = 0
  peak = 0
  constructor(readonly sampleRate: number) {
    if (!Number.isFinite(sampleRate) || sampleRate < 1000 || sampleRate > 384000) throw new Error('Invalid output sample rate')
  }
  get hasClockWork(): boolean {
    if (this.paused) return false
    if (this.liveMidi.activeNotes || this.midiPending.length) return true
    for (const voice of this.voices.values())
      if (voice.fade || (voice.asset && voice.status === 'play' && (!voice.settings.paused || voice.bufferReleased ||
          (!voice.preparedSeek && voice.filterChain?.canDecodePaused))))
        return true
    return false
  }
  inspect(): { voices: number; fadingVoices: number; liveMidiNotes: number; clockWork: boolean } {
    return {
      voices: this.voices.size,
      fadingVoices: [...this.voices.values()].filter((voice) => voice.fade).length,
      liveMidiNotes: this.liveMidi.activeNotes,
      clockWork: this.hasClockWork,
    }
  }
  takeStreamRequests(): PcmReadRequest[] {
    return [...this.voices.values()].flatMap((voice) => voice.stream?.takeRequests() ?? [])
  }
  inspectStreams(): { voices: number; bytes: number; pending: number; reservedBytes: number } {
    const streams = [...this.voices.values()].flatMap((voice) => voice.stream ? [voice.stream] : [])
    return { voices: streams.length,
      bytes: streams.reduce((sum, stream) => sum + stream.inspect().bytes, 0),
      pending: streams.reduce((sum, stream) => sum + stream.inspect().pending, 0),
      reservedBytes: streams.reduce((sum, stream) => sum + streamPcmReservation(stream.asset.channels), 0) }
  }
  private get(id: number): Voice {
    const voice = this.voices.get(id)
    if (!voice) throw new Error('Audio voice is closed')
    return voice
  }
  private waveGains(voice: Voice) {
    const { volume, volume2 } = voice.settings, pan = voice.spatialGains ? 0 : voice.settings.pan, cached = voice.gains,
      focusVolume = this.waveMuted ? this.waveMuteVolume : 100000
    if (cached && cached.volume === volume && cached.volume2 === volume2 && cached.pan === pan &&
        cached.globalVolume === this.globalVolume && cached.focusVolume === focusVolume) return cached
    // Reuse across realtime blocks. Table/pow work is done at module startup;
    // unchanged controls allocate nothing, including silent/unloaded fades.
    return voice.gains = { volume, volume2, pan, globalVolume: this.globalVolume, focusVolume,
      ...waveAudioGains(volume, volume2, this.globalVolume, pan, this.waveMuted, this.waveMuteVolume) }
  }
  /** Device resampling needs the fractional playhead. Script snapshots
   * keep their original integral samplePosition. */
  sourcePosition(id: number): number {
    const voice = this.get(id)
    return voice.bufferReleased ? 0 : voice.settings.position
  }
  snapshot(id: number): SoundSnapshot {
    const voice = this.get(id),
      asset = voice.asset
    return {
      ...voice.settings,
      ...(voice.settings.wavePosition ? { wavePosition: [...voice.settings.wavePosition] as [number, number, number] } : {}),
      ...(voice.spatialGains ? { waveSpatial: true } : {}),
      id,
      epoch: voice.epoch,
      position: voice.bufferReleased ? 0 : Math.floor(voice.settings.position),
      status: voice.status,
      fading: !!voice.fade,
      flags: [...voice.flags],
      sampleRate: asset?.sampleRate ?? 0,
      sampleCount: asset?.sampleCount ?? 0,
      ...(asset?.reportedSampleCount === undefined ? {} : { reportedSampleCount: asset.reportedSampleCount }),
      channels: asset ? voice.expandedQuad ? 4 : voice.outputConversion === 'i16m' ? 1 : asset.channels : 0,
      bits: asset && voice.outputConversion ? 16 : voice.filters?.length ? 32 : (asset?.bits ?? 0),
    }
  }
  private event(voice: Voice, type: SoundEvent['type'], label?: string): void {
    this.pending.push({
      id: voice.id,
      epoch: voice.epoch,
      type,
      label,
      snapshot: this.snapshot(voice.id),
    })
  }
  private create(id: number, settings: SoundSettings, kind: SoundKind = 'wave'): Voice {
    if (!this.voices.has(id) && this.voices.size >= 256)
      throw new Error('Audio voice budget exceeded')
    const { volume, volume2, pan, frequency, looping, paused, position, waveConversion, waveExpandQuad, waveUse3d } = settings
    const { waveL1Units, waveL2Units } = settings
    if (kind === 'wave') validateWaveBuffers(settings)
    if (waveConversion !== undefined && waveConversion !== 'i16' && waveConversion !== 'i16m')
      throw new Error('Invalid Wave output conversion')
    if (waveExpandQuad !== undefined && typeof waveExpandQuad !== 'boolean') throw new Error('Invalid Wave quad expansion')
    if (waveUse3d !== undefined && typeof waveUse3d !== 'boolean') throw new Error('Invalid Wave 3D option')
    const voice: Voice = {
      id,
      kind,
      epoch: this.nextEpoch++,
      settings: { volume, volume2, pan, frequency, looping, paused, position,
        ...(kind === 'wave' && waveL1Units !== undefined ? { waveL1Units } : {}),
        ...(kind === 'wave' && waveL2Units !== undefined ? { waveL2Units } : {}),
        ...(kind === 'wave' && waveConversion ? { waveConversion } : {}),
        ...(kind === 'wave' && waveExpandQuad ? { waveExpandQuad: true } : {}),
        ...(kind === 'wave' && waveUse3d ? { waveUse3d: true, wavePosition: wavePosition(settings.wavePosition) ?? [0, 0, 0] } : {}) },
      status: 'unload',
      clock: 0,
      flags: Array(16).fill(0),
      labelIndex: 0,
      linkDirty: true,
    }
    this.voices.set(id, voice)
    return voice
  }
  /** Validate/reserve the complete replacement before touching the active voice. */
  private filters(
    id: number,
    asset: AudioAsset,
    filters: readonly PhaseVocoderFilter[],
    activeWindows: readonly number[] = [],
    conversion = false,
    decodeUnitFrames?: number,
    pausedUnits?: number,
    preparingSeek = false,
  ): PhaseVocoderFilter[] {
    if (filters.length > 4) throw new Error('Audio filter chain exceeds four stages')
    if (filters.length && asset.kind === 'midi') throw new Error('Audio filters require PCM audio')
    const identities = new Set<number>()
    const next = filters.map((filter, index) => {
      if (
        filter.type !== 'phase-vocoder' ||
        !Number.isSafeInteger(filter.id) ||
        filter.id <= 0 ||
        identities.has(filter.id)
      )
        throw new Error('Invalid or duplicate audio filter identity')
      identities.add(filter.id)
      const parameters = validatePhaseVocoderParameters(filter)
      if (activeWindows[index] !== undefined)
        validatePhaseVocoderParameters({ ...parameters, window: activeWindows[index]! })
      return { ...filter, ...parameters }
    })
    let count = next.length,
      bytes = 0
    const reserve = (
      channels: number,
      items: readonly PhaseVocoderFilter[],
      windows: readonly number[],
      smooth: boolean,
      unitFrames?: number,
      pauseCapacity?: number,
    ) => {
      for (let index = 0; index < items.length; index++) {
        const window = Math.max(items[index]!.window, windows[index] ?? 0)
        bytes += phaseVocoderMemoryBytes(channels, window) + channels * window * 20
      }
      if (items.length || smooth) bytes += audioFilterChainMemoryBytes(channels, unitFrames, pauseCapacity)
    }
    const smooth = asset.kind !== 'midi' && asset.loops.links.some((link) => link.smooth)
    reserve(asset.channels, next, activeWindows, smooth || conversion || !!decodeUnitFrames, decodeUnitFrames, pausedUnits)
    const sourceBytes = asset.kind !== 'midi' && (next.length || smooth) ? filteredWaveSourceMemoryBytes(asset) : 0
    bytes += sourceBytes
    // A live seek owns independent ramp samples as well as independent
    // playback blocks until the target can replace the audible queue.
    if (preparingSeek) bytes += audioFilterChainMemoryBytes(asset.channels, decodeUnitFrames, pausedUnits) + sourceBytes
    for (const voice of this.voices.values()) {
      if (voice.id === id || !voice.asset) continue
      const connected = voice.filters ?? []
      for (const filter of connected)
        if (identities.has(filter.id))
          throw new Error('Audio filter is already connected to a voice')
      count += connected.length
      const otherSmooth = voice.asset.kind !== 'midi' && voice.asset.loops.links.some((link) => link.smooth)
      reserve(voice.asset.channels, connected, voice.filterChain?.windows() ?? [],
        otherSmooth || !!voice.outputConversion || !!voice.decodeUnitFrames, voice.decodeUnitFrames, voice.pausedUnits)
      const otherSource = voice.asset.kind !== 'midi' && (connected.length || otherSmooth)
        ? filteredWaveSourceMemoryBytes(voice.asset) : 0
      bytes += otherSource
      if (voice.preparedSeek)
        bytes += audioFilterChainMemoryBytes(voice.asset.channels, voice.decodeUnitFrames, voice.pausedUnits) + otherSource
    }
    if (count > 16 || bytes > 64 * 1024 * 1024)
      throw new Error('Audio filter session budget exceeded')
    return next
  }
  command(command: MixerCommand): AudioResult {
    const start = this.pending.length
    if (command.op === 'seekSource' && command.cancel) {
      const voice = this.voices.get(command.id)
      if (voice?.stream?.asset.streamId === command.streamId) {
        voice.stream.cancelPlaybackSeek(command.preparation)
        if (voice.preparedSeek?.preparation === command.preparation) voice.preparedSeek = undefined
      }
      return { events: [], sourceReady: true }
    }
    if (command.op === 'streamData') {
      this.voices.get(command.request.id)?.stream?.accept(command.request, command.data, command.error)
      return { events: [] }
    }
    if (command.op === 'shutdown') {
      this.voices.clear()
      this.liveMidi.reset()
      this.midiPending = []
      this.midiPendingIndex = 0
      this.midiDelayUntil = undefined
      this.pending = []
      return { events: [] }
    }
    if (command.op === 'pauseAll') {
      this.paused = command.paused
      return { events: [] }
    }
    if (command.op === 'globalVolume') {
      this.globalVolume = clamp(command.volume, 0, 100000)
      return { events: [] }
    }
    if (command.op === 'waveMuted') {
      const volume = command.volume ?? 0
      if (!Number.isInteger(volume) || volume < 0 || volume > 100000)
        throw new Error('Invalid Wave background volume')
      this.waveMuted = command.muted
      this.waveMuteVolume = volume
      return { events: [] }
    }
    if (command.op === 'midiOut') {
      this.dispatchDueMidi(this.frames)
      this.midiOut(command.data)
      return { events: [] }
    }
    if (command.op === 'midiMessage') {
      this.dispatchDueMidi(this.frames)
      this.deliverMidi(command.message)
      return { events: [] }
    }
    const id = command.id
    if (command.op === 'waveSamples') {
      const voice = this.get(id), asset = voice.asset
      const active = !this.paused && voice.kind === 'wave' && !voice.bufferReleased && voice.status === 'play' &&
        !voice.settings.paused && !voice.preparedSeek
      const waveSamples = active && asset && asset.kind !== 'midi'
        ? waveVisualization(asset, voice, command) : undefined
      return { snapshot: this.snapshot(id), events: [], waveSamples }
    }
    if (command.op === 'create') {
      if (!this.voices.has(id)) this.create(id, command.settings, command.kind)
    } else if (command.op === 'load') {
      const { asset, settings } = command
      if (!Number.isSafeInteger(asset.sampleCount) || asset.sampleCount < 1 ||
          (asset.reportedSampleCount !== undefined && (!Number.isSafeInteger(asset.reportedSampleCount) ||
            asset.reportedSampleCount < asset.sampleCount)) ||
          !Number.isInteger(asset.sampleRate) || asset.sampleRate < 1000 || asset.sampleRate > 384000 ||
          !Number.isInteger(asset.channels) || asset.channels < 1 || asset.channels > 8)
        throw new Error('Invalid decoded audio')
      if (
        asset.kind === 'pcm' &&
        (asset.channels !== asset.data.length ||
          asset.data.some((channel) => channel.length !== asset.sampleCount))
      )
        throw new Error('PCM channel length mismatch')
      if (asset.pcmEncoding !== undefined && (!['u8', 's16', 's24', 's32', 'f32', 'f64'].includes(asset.pcmEncoding) ||
          !Number.isInteger(asset.bits) || asset.bits < 8 || asset.bits > Number(asset.pcmEncoding.slice(1)) ||
          (asset.pcmEncoding.startsWith('f') && asset.bits !== Number(asset.pcmEncoding.slice(1)))))
        throw new Error('Invalid PCM storage encoding')
      const speakerMix = asset.kind === 'midi' ? undefined : pcmSpeakerMix(asset.channels, asset.speakerMask)
      let bytes =
        asset.kind === 'pcm' ? asset.data.reduce((sum, data) => sum + data.byteLength, 0)
          : asset.kind === 'stream' ? streamPcmReservation(asset.channels) : 0
      for (const other of this.voices.values())
        if (other.id !== id && other.asset)
          bytes += other.asset.kind === 'pcm' ? other.asset.data.reduce((sum, data) => sum + data.byteLength, 0)
            : other.asset.kind === 'stream' ? streamPcmReservation(other.asset.channels) : 0
      if (bytes > 128 * 1024 * 1024) throw new Error('Decoded audio exceeds 128 MiB session budget')
      for (const link of asset.loops.links)
        if (
          link.from > asset.sampleCount ||
          link.to >= asset.sampleCount ||
          link.from < 0 ||
          link.to < 0
        )
          throw new Error('SLI link is outside the decoded audio')
      const kind = command.kind ?? (asset.kind === 'midi' ? 'midi' : 'wave'), previous = this.voices.get(id),
        retained = previous?.kind === kind && previous.unloaded ? previous : undefined
      const controls = retained?.settings ?? settings, spatial = waveSpatialSource(kind, controls, asset),
        // DirectSound 3D secondary buffers are mono; WaveImpl's final retry
        // requests 16-bit mono for an ordinary stereo input (lines 2149ff).
        outputConversion = kind === 'wave' ? spatial && asset.channels === 2 ? 'i16m' : controls.waveConversion : undefined,
        decodeUnitFrames = conditionalDecodeFrames(kind, asset, command.filters ?? []),
        pausedUnits = decodeUnitFrames ? wavePausedUnits(controls, decodeUnitFrames) : undefined,
        filters = this.filters(id, asset, command.filters ?? [], [], !!outputConversion, decodeUnitFrames, pausedUnits)
      const stream = asset.kind === 'stream' ? new StreamPcm(id, asset) : undefined
      const voice = this.create(
        id,
        retained?.settings ?? settings,
        kind,
      )
      if (retained) { voice.fade = retained.fade; voice.clock = retained.clock }
      voice.asset = stream ? stream.asset : asset
      voice.speakerMix = speakerMix
      voice.outputConversion = outputConversion
      if (spatial) voice.spatialGains = waveSpatialGains(voice.settings.wavePosition!)
      voice.expandedQuad = kind === 'wave' && !!voice.settings.waveExpandQuad &&
        !voice.settings.waveUse3d &&
        voice.settings.waveConversion !== 'i16m' && asset.kind !== 'midi' &&
        asset.speakerMask === undefined && asset.channels <= 2
      voice.stream = stream
      voice.filters = filters
      voice.decodeUnitFrames = decodeUnitFrames
      voice.pausedUnits = pausedUnits
      voice.smoothLinks = asset.kind !== 'midi' && asset.loops.links.some(link => link.smooth)
      voice.sourcePipeline = asset.kind !== 'midi' && (filters.length > 0 || voice.smoothLinks || !!outputConversion || !!decodeUnitFrames)
      voice.status = 'stop'
      voice.settings.frequency = asset.sampleRate
      voice.settings.position = 0
      voice.settings.paused = false
      if (asset.kind === 'midi') voice.synth = new MidiSynth(asset)
    } else if (command.op === 'unload') {
      const previous = this.voices.get(id)
      if (command.status !== undefined && command.status !== 'unload' && command.status !== 'stop')
        throw new Error('Invalid unloaded sound status')
      if (!previous || (!previous.fade && !previous.unloaded && command.status !== 'stop')) {
        this.voices.delete(id)
        return { events: [] }
      }
      // Create a control-only replacement: no old PCM, stream pages, filter
      // chain, synth, label cursor or loop state survives this boundary.
      const voice = this.create(id, { ...previous.settings, frequency: 0, position: 0, paused: false }, previous.kind)
      // There is no replacement media yet. Keep its control-event identity
      // while decoder cleanup awaits; source replies are independently fenced
      // by streamId, and SoundService cancels events on actual status changes.
      voice.epoch = previous.epoch
      voice.clock = previous.clock
      voice.fade = previous.fade
      voice.unloaded = true
      voice.status = command.status ?? 'unload'
    } else if (command.op === 'close') {
      this.voices.delete(id)
      return { events: [] }
    } else {
      const voice = this.get(id),
        settings = voice.settings
      if (command.op === 'playSource' && (!voice.stream || voice.stream.asset.streamId !== command.streamId))
        throw new Error('Audio source play belongs to a retired stream')
      if (command.op === 'play' || command.op === 'playSource') {
        voice.stream?.finishPlaybackSeek()
        voice.preparedSeek = undefined
      }
      if ((command.op === 'play' || command.op === 'playSource') && voice.asset && (voice.status !== 'play' || voice.bufferReleased)) {
        // Conditional ordinary SLI already uses native 1/8-second Decode
        // units. StartPlay fills up to four even when Paused; decoding flag
        // expressions is separate from delivering the queued audible labels.
        const prime = this.usesConditionalQueue(voice, settings.position)
        if (prime) {
          if (voice.ended || settings.position >= voice.asset.sampleCount) this.seek(voice, 0, true)
          else if (command.op === 'play' || (command.op === 'playSource' && command.restart)) this.resetFilters(voice)
          if (!this.primeWavePlayback(voice, command.op === 'playSource'))
            return { snapshot: this.snapshot(id), events: this.pending.splice(start), sourceReady: false }
        }
        const staged = command.op === 'playSource' && voice.kind === 'wave' && fixedPlayback(voice)
        if (staged) {
          // WaveImpl::StartPlay fills up to four 1/8-second device units
          // before starting playback. Follow known hard jumps without
          // executing any labels or changing the audible cursor. Conditional,
          // crossfaded and time-filtered queues retain their own readiness.
          const position = voice.ended || settings.position >= voice.asset.sampleCount ? 0 : settings.position,
            frames = Math.min(waveStartupUnits(settings) * waveUnitFrames(voice.asset.sampleRate),
              streamPageFrames * (streamPagesPerVoice - 1))
          if (!voice.stream!.readyForPlayback(position, frames, settings.looping))
            return { snapshot: this.snapshot(id), events: this.pending.splice(start), sourceReady: false }
        }
        voice.bufferReleased = false
        if (!prime) {
          if (voice.ended || settings.position >= voice.asset.sampleCount) this.seek(voice, 0, true)
          else this.resetFilters(voice)
        }
        this.prefetchStream(voice, staged && !sequentialSource(voice))
        voice.status = 'play'
        voice.epoch = this.nextEpoch++
      } else if (command.op === 'stop') {
        voice.stream?.finishPlaybackSeek()
        if (voice.asset) voice.status = 'stop'
        voice.epoch = this.nextEpoch++
        this.seek(voice, 0, true)
      } else if (command.op === 'releaseWaveBuffer') {
        if (voice.kind !== 'wave') throw new Error('Only Wave voices have secondary sound buffers')
        // Stop's native rewind occurs after its synchronous status callback.
        this.seek(voice, 0, true)
        voice.bufferReleased = true
        voice.stream?.releaseBuffer()
      } else if (command.op === 'filters') {
        if (!voice.asset) throw new Error('Audio filters require an open voice')
        const previous = voice.filters ?? []
        if (
          previous.length !== command.filters.length ||
          previous.some(
            (filter, index) =>
              filter.id !== command.filters[index]!.id ||
              filter.type !== command.filters[index]!.type,
          )
        )
          throw new Error('Connected audio filter order cannot change before reopen')
        const filters = this.filters(id, voice.asset, command.filters, voice.filterChain?.windows(),
          !!voice.outputConversion, voice.decodeUnitFrames, voice.pausedUnits)
        voice.filterChain?.configure(filters)
        voice.filters = filters
      } else if (command.op === 'seekSource') {
        if (!voice.stream || voice.stream.asset.streamId !== command.streamId)
          throw new Error('Audio source seek belongs to a retired stream')
        const position = command.position
        if (!Number.isFinite(position) || position < 0 || position > voice.asset!.sampleCount)
          throw new Error('Sound position is outside the stream')
        if (command.restart || voice.preparedSeek && (voice.preparedSeek.position !== position ||
            voice.preparedSeek.preparation !== command.preparation)) voice.preparedSeek = undefined
        // WaveImpl chooses whether to restart at SetSamplePosition. A
        // later pause during streamed I/O stops output but must not turn
        // that in-flight restart into a paused decoder-only seek. Above,
        // a new operation (even to the same position) retired the old one.
        if (!voice.preparedSeek && this.retainsPausedWaveQueue(voice, position)) {
          const step = (settings.frequency === 0 ? voice.asset!.sampleRate : settings.frequency) / this.sampleRate
          if (!voice.stream.ready(Math.floor(position), Math.ceil(step) + 2))
            return { snapshot: this.snapshot(id), events: this.pending.splice(start), sourceReady: false }
          this.seekPausedWaveQueue(voice, position)
          return { snapshot: this.snapshot(id), events: this.pending.splice(start), sourceReady: true }
        }
        if (voice.preparedSeek || this.restartsConditionalWave(voice, position)) {
          // Fixed SetSamplePosition stops the device and calls StartPlay,
          // which decodes up to four units before the script can edit its flags.
          // Keep the old public cursor/queue until the candidate is complete.
          // This voice alone is held while its bounded pages are unavailable.
          if (!this.primeWaveSeek(voice, position, command.preparation))
            return { snapshot: this.snapshot(id), events: this.pending.splice(start), sourceReady: false }
          this.prefetchStream(voice)
          voice.epoch = this.nextEpoch++
          return { snapshot: this.snapshot(id), events: this.pending.splice(start), sourceReady: true }
        }
        // A playing ordinary Wave seek follows native SetSamplePosition's
        // StopPlay -> SetPosition -> StartPlay, including its initial L1
        // 1/8-second units. A destination page with only a few samples left
        // cannot declare the resumed transport ready while those units load.
        // Virtual CD audio needs the same bounded handover: a slow encoded
        // track seek must not publish a cursor backed by only a few samples.
        // Its half-second staging policy is Web buffering, not a claim about
        // the original MCI driver's hardware queue.
        // A pause after the first attempt cannot shorten a pending restart.
        // A new seek while paused still only needs its immediate target.
        const step = (voice.kind === 'wave' && settings.frequency === 0
          ? voice.asset!.sampleRate : settings.frequency) / this.sampleRate,
          continuing = !command.restart && voice.stream.continuesPlaybackSeek(command.preparation),
          restartFrames = fixedPlayback(voice) && voice.status === 'play' && (!settings.paused || continuing)
            // Leave two old interpolation pages and all four in-flight old
            // reads room to finish; the unaligned target needs one extra page.
            // At normal rates this holds all requested native startup units.
            ? Math.min(voice.kind === 'wave' ? waveStartupUnits(settings) * waveUnitFrames(voice.asset!.sampleRate)
              : Math.ceil(voice.asset!.sampleRate / 2),
              streamPageFrames * (streamPagesPerVoice - streamRequestsPerVoice - 3)) : 0
        if (!voice.bufferReleased) {
          if (!restartFrames) voice.stream.finishPlaybackSeek()
          const frames = Math.max(Math.ceil(step) + 2, restartFrames),
            ready = restartFrames ? voice.stream.readyForPlaybackSeek(position, frames, voice.clock,
              settings.position, settings.looping, command.preparation)
              : fixedPlayback(voice) ? voice.stream.readyForPlayback(position, frames, settings.looping)
                : voice.stream.ready(Math.floor(position), frames)
          if (!ready) return { snapshot: this.snapshot(id), events: this.pending.splice(start), sourceReady: false }
        }
        this.seek(voice, position)
        if (!voice.bufferReleased) this.prefetchStream(voice, restartFrames > 0 && !sequentialSource(voice))
        voice.epoch = this.nextEpoch++
        return { snapshot: this.snapshot(id), events: this.pending.splice(start), sourceReady: true }
      } else if (command.op === 'wavePosition') {
        if (voice.kind !== 'wave') throw new Error('Spatial position requires a Wave voice')
        const position = wavePosition(command.position)
        if (position) {
          settings.wavePosition = position
          if (voice.spatialGains) voice.spatialGains = waveSpatialGains(position)
        }
      } else if (command.op === 'set') {
        const { property, value } = command
        if (property === 'looping' || property === 'paused') {
          if (property === 'paused' && settings.paused !== !!value) voice.pausedFrames = 0
          settings[property] = !!value
          voice.linkDirty = true
        } else {
          const number = Number(value)
          if (!Number.isFinite(number)) throw new Error('Invalid sound setting')
          if (property === 'volume' || property === 'volume2')
            settings[property] = clamp(Math.trunc(number), 0, 100000)
          else if (property === 'pan') settings.pan = clamp(Math.trunc(number), -100000, 100000)
          else if (property === 'position') {
            if (number < 0 || number > (voice.asset?.sampleCount ?? 0))
              throw new Error('Sound position is outside the stream')
            voice.stream?.finishPlaybackSeek()
            if (this.retainsPausedWaveQueue(voice, number)) {
              this.seekPausedWaveQueue(voice, number)
              return { snapshot: this.snapshot(id), events: this.pending.splice(start) }
            }
            const prime = this.restartsConditionalWave(voice, number)
            if (prime && !voice.stream) {
              voice.preparedSeek = undefined
              if (!this.primeWaveSeek(voice, number)) {
                voice.preparedSeek = undefined
                throw new Error('Buffered Wave seek could not prepare its playback units')
              }
            } else {
              this.seek(voice, number)
              if (prime) this.primeWavePlayback(voice, false)
            }
            // Request a public seek's destination before the next output
            // block, including while paused/stopped. Internal SLI traversal
            // keeps its own atomic range preflight instead of prefetching.
            if (!voice.bufferReleased) this.prefetchStream(voice)
            voice.epoch = this.nextEpoch++
          } else if (property === 'frequency') {
            // WaveImpl forwards zero as DirectSound's DSBFREQUENCY_ORIGINAL.
            // Keep that requested value in the public snapshot; only the
            // render step substitutes this voice's current source rate.
            if (!(voice.kind === 'wave' && number === 0) && (number < 100 || number > 384000))
              throw new Error('Playback frequency is outside range')
            settings.frequency = number
          }
        }
      } else if (command.op === 'flag') {
        if (command.index < 0 || command.index >= 16 || !Number.isInteger(command.index))
          throw new Error('Invalid wave flag')
        voice.flags[command.index] = clamp(Math.trunc(command.value), 0, 9999)
        if (voice.preparedSeek) voice.preparedSeek.flags[command.index] = voice.flags[command.index]!
        voice.linkDirty = true
      } else if (command.op === 'resetFlags') {
        // ClearFlags holds FlagsCS once. Do not expose sixteen intermediate
        // combinations to a playing SLI branch, or replace the array borrowed
        // by a live filtered source. Already decoded PCM stays queued.
        voice.flags.fill(0)
        voice.preparedSeek?.flags.fill(0)
        voice.linkDirty = true
      } else if (command.op === 'fade') {
        if (command.time <= 0 || command.delay < 0)
          throw new Error('Fade requires positive time and non-negative delay')
        // Native Fade keeps the signed target for its delta; SetVolume clamps
        // only each actual update and the eventual target assignment.
        const target = command.target
        voice.fade = {
          target,
          delta: Math.trunc(((target - settings.volume) * 60) / command.time),
          count: Math.floor(command.time / 60),
          delay: command.delay,
          next: voice.clock + 0.06,
        }
        if (command.time < 60 && command.delay === 0) this.finishFade(voice, true)
      } else if (command.op === 'stopFade') this.finishFade(voice, command.finish)
    }
    return { snapshot: this.snapshot(id), events: this.pending.splice(start),
      ...(command.op === 'playSource' ? { sourceReady: true } : {}) }
  }
  private finishFade(voice: Voice, finish: boolean): void {
    if (!voice.fade) return
    if (finish) voice.settings.volume = clamp(voice.fade.target, 0, 100000)
    voice.fade = undefined
    this.event(voice, 'fade')
  }
  private seek(voice: Voice, position: number, rewind = false): void {
    if (voice.decodeUnitFrames) voice.sourcePipeline = this.usesConditionalQueue(voice, position)
    this.moveCursor(voice, position, rewind)
  }
  private moveCursor(voice: Voice, position: number, rewind = false): void {
    voice.ended = false
    voice.settings.position = position
    voice.labelIndex = lowerBound(
      voice.asset?.loops.labels ?? [],
      position,
      (label) => label.position,
    )
    voice.linkDirty = true
    if (voice.synth) {
      voice.midiUnits = undefined
      const time = position / voice.asset!.sampleRate
      if (rewind) voice.synth.rewind(time)
      else voice.synth.seek(time)
    }
    this.resetFilters(voice)
  }
  private resetFilters(voice: Voice): void {
    voice.pausedFrames = 0
    voice.filterChain = undefined
    voice.filterSource = undefined
    voice.preparedSeek = undefined
  }
  private usesConditionalQueue(voice: Voice, position: number): boolean {
    // TJS Wave positions and native Decode units are integral. A direct
    // mixer client can also seek between samples. Preserve that fractional
    // phase with the hard-link interpolator instead of truncating it in
    // FilteredWaveSource. Internal jumps keep that path until the next seek.
    // Smooth sources already use the integer WaveLoopManager decoder,
    // including on a fractional direct seek. Never bypass their ramps.
    return !!voice.decodeUnitFrames && (!!voice.smoothLinks || !!voice.outputConversion || Number.isInteger(position))
  }
  private restartsConditionalWave(voice: Voice, position: number): boolean {
    return this.usesConditionalQueue(voice, position) && voice.status === 'play' && !voice.settings.paused && !voice.bufferReleased
  }
  private retainsPausedWaveQueue(voice: Voice, position: number): boolean {
    return this.usesConditionalQueue(voice, position) && voice.status === 'play' && voice.settings.paused && !voice.bufferReleased &&
      !!voice.filterSource && !!voice.filterChain
  }
  private seekPausedWaveQueue(voice: Voice, position: number): void {
    // Fixed WaveImpl::SetSamplePosition does not StopPlay/StartPlay while its
    // paused device is stopped. GetSamplePosition still reads the old L1
    // segments, and their pending labels remain valid. Keep our existing
    // bounded conditional-Wave queue; only later Decode reads use this seek.
    // The hosted stock paused-Play/seek-1200 observation retains cursor zero
    // and first delivers the old "middle" label at 400. Its L2 queue length
    // is device/thread dependent and is not inferred here.
    voice.preparedSeek = undefined
    voice.stream?.finishPlaybackSeek()
    voice.filterSource!.setPosition(position)
    this.prefetchStream(voice)
  }
  private primeWavePlayback(voice: Voice, waitForSource: boolean): boolean {
    const chain = this.filtered(voice, waveStartupBudget(voice))
    // playSource retries until the whole startup queue is ready. Direct
    // play and position writes cannot wait for I/O, but must still commit
    // the resident prefix and retain the unfinished Decode across page waits.
    // An empty prefix leaves the requested cursor untouched.
    if (!chain.prime(waveStartupUnits(voice.settings)) && waitForSource) return false
    voice.settings.position = chain.queuedStart() ?? voice.settings.position
    return true
  }
  private primeWaveSeek(voice: Voice, position: number, preparation?: number): boolean {
    try {
      if (!voice.preparedSeek) {
        this.filters(voice.id, voice.asset!, voice.filters ?? [], [], !!voice.outputConversion,
          voice.decodeUnitFrames, voice.pausedUnits, true)
        const flags = [...voice.flags], queue = this.filterQueue(voice, position, flags)
        voice.preparedSeek = { position, preparation, flags, ...queue }
      }
      const prepared = voice.preparedSeek
      voice.filterBudget = waveStartupBudget(voice)
      prepared.chain.setBudget(voice.filterBudget)
      if (!prepared.chain.prime(waveStartupUnits(voice.settings))) return false
      this.seek(voice, prepared.chain.queuedStart() ?? position)
      voice.flags = prepared.flags
      voice.filterSource = prepared.source
      voice.filterChain = prepared.chain
      return true
    } catch (error) { voice.preparedSeek = undefined; throw error }
  }
  private filterQueue(voice: Voice, position: number, flags: number[]) {
    const source = new FilteredWaveSource(voice.asset as WaveAsset, position, flags,
      () => voice.settings.looping, () => voice.filterBudget!, voice.stream, !!voice.decodeUnitFrames),
      chain = new AudioFilterChain(voice.asset!.channels, voice.filters ?? [], source,
        voice.outputConversion ? (data, frames) => convertWaveOutput(data, frames,
          voice.outputConversion!, voice.filters?.length ? 'f32' : voice.asset!.pcmEncoding) : undefined,
        voice.decodeUnitFrames, voice.pausedUnits)
    return { source, chain }
  }
  private filtered(voice: Voice, budget: AudioFilterBudget): AudioFilterChain {
    voice.filterBudget = budget
    if (!voice.filterChain) {
      const queue = this.filterQueue(voice, voice.settings.position, voice.flags)
      voice.filterSource = queue.source
      voice.filterChain = queue.chain
    }
    voice.filterChain.setBudget(budget)
    return voice.filterChain
  }
  private link(voice: Voice): LoopLink | undefined {
    if (voice.linkDirty) {
      voice.linkDirty = false
      voice.link = undefined
      const links = voice.asset?.loops.links ?? []
      for (
        let i = lowerBound(links, voice.settings.position, (link) => link.from);
        i < links.length;
        i++
      ) {
        if (matchesSliLink(links[i]!, voice.flags, voice.settings.looping)) {
          voice.link = links[i]
          break
        }
      }
    }
    return voice.link
  }
  private expression(voice: Voice, name: string): boolean {
    if (!applySliExpression(voice.flags, name)) return false
    voice.linkDirty = true
    return true
  }
  private prepareSample(voice: Voice, linksOnly = false): boolean {
    const asset = voice.asset!,
      settings = voice.settings
    let visited: Set<number> | undefined
    for (let guard = 0; guard < 4096; guard++) {
      const link = this.link(voice)
      if (link && settings.position >= link.from) {
        if (visited?.has(settings.position)) break
        ;(visited ??= new Set()).add(settings.position)
        const overshoot = settings.position - link.from
        this.moveCursor(voice, link.to + overshoot)
        continue
      }
      // At the end of an output frame the playhead can already belong to
      // the next segment, but its first sample has not sounded yet.
      if (linksOnly) return true
      if (settings.position >= asset.sampleCount) {
        // A MIDI ProgramChange on the same tick as EOT still reaches the
        // device. Settle only this score's due messages, without rendering an
        // extra sample or applying future events during manual Stop/seek.
        voice.synth?.advanceEvents(asset.sampleCount / asset.sampleRate)
        // WaveLoopManager queues labels before the decoder reports its short
        // final read; WaveImpl flushes those events before natural stop. An
        // explicit link at EOF still wins above, and manual seek/stop never
        // enter this playback boundary.
        this.labelsThrough(voice, asset.sampleCount)
        if (settings.looping) {
          this.moveCursor(voice, settings.position % asset.sampleCount, true)
          continue
        }
        // WaveImpl flushes endpoint labels, then ResetSamplePositions and
        // LoopManager::SetPosition(0), before its asynchronous stop callback.
        // Match the filtered path without restarting labels or decoding here.
        if (voice.kind === 'wave') {
          settings.position = 0
          voice.ended = true
        } else settings.position = asset.sampleCount
        voice.status = 'stop'
        this.event(voice, 'ended')
        return false
      }
      this.labelsThrough(voice, settings.position)
      return true
    }
    voice.status = 'stop'
    voice.fade = undefined
    this.pending.push({
      type: 'error',
      message: `Audio voice ${voice.id}: loop makes no forward progress or exceeds the per-sample link budget`,
    })
    return false
  }
  private labelsThrough(voice: Voice, position: number): void {
    const labels = voice.asset!.loops.labels
    while (voice.labelIndex < labels.length && labels[voice.labelIndex]!.position <= position) {
      const label = labels[voice.labelIndex++]!
      this.expression(voice, label.name)
      this.event(voice, 'label', label.name)
    }
  }
  /** WaveLoopManager concatenates link targets before device resampling. At
   * a fractional position just before a hard jump, the right-hand sample is
   * therefore from that logical output, not the abandoned physical file tail.
   * Preview the existing control walk without publishing labels, flags or EOF.
   * Integer samples and ordinary sequential runs allocate no preview state. */
  private interpolationNeighbor(voice: Voice): number | undefined {
    const position = voice.settings.position, next = Math.ceil(position), asset = voice.asset!
    // A virtual CD loops the selected track, including any partial final
    // sector. Interpolate into its first sample, never the adjacent track
    // or a held tail. The stream preflight must acquire the head page too.
    if (voice.kind === 'cdda' && !voice.sourcePipeline && !asset.loops.links.length)
      return voice.settings.looping && next !== position && next === asset.sampleCount ? 0 : undefined
    if (voice.kind !== 'wave' || next === position || voice.sourcePipeline ||
        next < Math.min(this.link(voice)?.from ?? asset.sampleCount, asset.sampleCount)) return
    // Reuse one tiny snapshot even for deliberately very short looping tones.
    // Streaming's outer preflight has a separate snapshot, so nesting is safe.
    const saved: NonNullable<Voice['interpolationPreview']> = voice.interpolationPreview ??= { position: 0, labelIndex: 0, linkDirty: false,
      flags: Array(16).fill(0), status: 'unload' }, pending = this.pending.length
    saved.position = position; saved.labelIndex = voice.labelIndex; saved.linkDirty = voice.linkDirty
    saved.link = voice.link; saved.ended = voice.ended; saved.status = voice.status
    saved.fade = voice.fade; saved.filterChain = voice.filterChain; saved.filterSource = voice.filterSource
    for (let i = 0; i < voice.flags.length; i++) saved.flags[i] = voice.flags[i]!
    try {
      // The real device-rate accumulator can land a few ULPs below an integer.
      // advance() intentionally drops sub-nanoframe remainders; the interpolation
      // neighbor is nevertheless that exact integer sample, not floor(position).
      if (next - position <= 1e-9) voice.settings.position = next
      else this.advance(voice, next - position)
      if (voice.status === 'play' && this.prepareSample(voice)) return Math.floor(voice.settings.position)
      // A genuinely non-looping EOF retains the existing endpoint hold.
      // Previewing it must neither end the voice nor flush its audible labels.
      return
    } finally {
      voice.settings.position = saved.position
      voice.labelIndex = saved.labelIndex
      voice.linkDirty = saved.linkDirty
      voice.link = saved.link
      for (let i = 0; i < voice.flags.length; i++) voice.flags[i] = saved.flags[i]!
      voice.ended = saved.ended
      voice.status = saved.status
      voice.fade = saved.fade
      voice.filterChain = saved.filterChain
      voice.filterSource = saved.filterSource
      this.pending.length = pending
    }
  }
  private pcm(voice: Voice, channel: number, position: number, neighbor?: number): number {
    if (voice.stream) {
      if (neighbor === undefined) return voice.stream.sample(channel, position)
      const index = Math.floor(position), fraction = position - index
      return voice.stream.sample(channel, index) * (1 - fraction) + voice.stream.sample(channel, neighbor) * fraction
    }
    const asset = voice.asset as PcmAsset
    const data = asset.data[channel]
    if (!data || position < 0 || position >= asset.sampleCount) return 0
    const index = Math.floor(position),
      fraction = position - index
    return data[index]! * (1 - fraction) + (data[neighbor ?? index + 1] ?? data[index]!) * fraction
  }
  private midiTime(voice: Voice): number {
    const rate = voice.asset!.sampleRate
    return voice.midiUnits === undefined ? voice.settings.position / rate : voice.midiUnits / (this.sampleRate * rate)
  }
  private advanceMidi(voice: Voice, frequency: number): void {
    // Avoid accumulating 44100/48000 (or a speed override) as a float.
    // A 24-hour SMF at the maximum device rate still fits in 53 bits.
    const { settings } = voice, length = voice.asset!.sampleCount, cycle = length * this.sampleRate
    let units = (voice.midiUnits ?? settings.position * this.sampleRate) + frequency
    // A boundary exactly on the next output sample is handled just before
    // rendering it. For an earlier crossing, drain final-tick events now and
    // carry the exact remainder through the rewind, even for very short loops.
    while (units > cycle) {
      settings.position = length
      voice.midiUnits = undefined
      if (!this.prepareSample(voice)) return
      units -= cycle
    }
    voice.midiUnits = units
    settings.position = units / this.sampleRate
  }
  private advance(voice: Voice, remaining: number, scale = 1, preflight = false): boolean {
    const asset = voice.asset!,
      settings = voice.settings
    let ready = true
    // Visit source boundaries before skipping over them during resampling.
    // Otherwise short loops and flag-changing labels vanish at high rates.
    for (let guard = 0; remaining > 1e-9 && guard < 4096; guard++) {
      const link = this.link(voice)
      const boundary = Math.min(
        link?.from ?? asset.sampleCount,
        asset.loops.labels[voice.labelIndex]?.position ?? asset.sampleCount,
        asset.sampleCount,
      )
      const start = pcmTicks(settings.position, scale)
      const step = Math.min(remaining, Math.max(0, boundary * scale - start))
      settings.position = (start + step) / scale
      remaining -= step
      if (remaining <= 1e-9) {
        if (preflight) return this.streamReady(voice) && ready
        // WaveSegmentQueue maps [start,end) to its source. A render quantum
        // ending exactly on a hard SLI cut must not expose the abandoned tail
        // to inspect/pause. Leave labels and ordinary EOF to prepareSample
        // when the next sample is actually requested.
        if (voice.kind === 'wave' && link && settings.position === link.from)
          return this.prepareSample(voice, true)
        return true
      }
      if (!this.prepareSample(voice)) return ready
      // A miss cannot stop control preflight: later jumps may exceed the
      // entire cache even when the four pending request slots are already full.
      if (preflight) ready = this.streamReady(voice) && ready
    }
    if (remaining > 1e-9) {
      voice.status = 'stop'
      voice.fade = undefined
      this.pending.push({
        type: 'error',
        message: `Audio voice ${voice.id}: too many source boundaries in one output sample`,
      })
    }
    return !preflight || ((voice.status !== 'play' || this.streamReady(voice)) && ready)
  }
  private streamReady(voice: Voice, advance = 0, scale = 1): boolean {
    const position = voice.settings.position, start = Math.floor(position), stream = voice.stream!,
      end = Math.floor((pcmTicks(position, scale) + advance) / scale) + 2,
      jump = voice.kind === 'wave' && stream.fixedRoute ? this.link(voice) : undefined
    // At a hard jump the extra interpolation sample is at the destination.
    // Do not stall on an unused page immediately past a page-aligned cut.
    return stream.ready(start, Math.max(0, Math.min(end, jump?.from ?? end) - start))
  }
  private streamInterpolationReady(voice: Voice): boolean {
    const neighbor = this.interpolationNeighbor(voice)
    return neighbor === undefined || voice.stream!.ready(neighbor, 1)
  }
  private prefetchStream(voice: Voice, rolling = false): void {
    const stream = voice.stream
    if (!stream) return
    const sequential = sequentialSource(voice), position = Math.floor(voice.settings.position)
    // Old speculative reads can force a serial decoder to seek back and
    // forth. Real render preflight can still request the old playhead.
    if (stream.preparingPlaybackSeek(voice.clock, voice.settings.position, voice.settings.looping)) return
    if (!sequential && fixedPlayback(voice)) {
      const warmup = 3 * streamPageFrames - position % streamPageFrames
      let frames = warmup
      if (rolling) frames = Math.max(warmup, wavePrefetchFrames(voice.settings, stream.asset.sampleRate))
      else {
        // Cold, non-waiting calls keep the short warmup. At a nearby cut
        // the next two physical pages start at the selected destination.
        const link = this.link(voice), boundary = link?.from ?? stream.asset.sampleCount,
          target = link?.to ?? (voice.settings.looping ? 0 : undefined)
        if (target !== undefined && boundary - position <= warmup)
          frames = boundary - position + 2 * streamPageFrames - target % streamPageFrames
      }
      stream.readyForPlayback(voice.settings.position, frames, voice.settings.looping)
      return
    }
    if (voice.sourcePipeline && !sequential) {
      if (voice.decodeUnitFrames && voice.filterSource) {
        // The audible cursor can trail Decode or belong to another phrase
        // after a paused seek. Start with two units at the decoder cursor,
        // then use the L2 window for physical reads only. Decoding extra
        // units here would commit flag expressions and branch choices early.
        const frames = rolling ? wavePrefetchFrames(voice.settings, stream.asset.sampleRate) : 2 * voice.decodeUnitFrames
        stream.prefetchConditional(voice.filterSource.nextReadPosition, frames, voice.settings.looping, voice.flags, rolling)
        return
      }
      // A plain Smooth source can jump in its very first Decode block.
      // Leave capacity for both crossfade ranges instead of filling the
      // remaining slots with speculative pages from the abandoned phrase.
      if (!rolling && !voice.outputConversion && !voice.filters?.length && (!voice.decodeUnitFrames || voice.smoothLinks)) {
        stream.ready(Math.floor(voice.settings.position), playbackBlockFrames)
        return
      }
      // A converted/filtered Decode consumes a block, not just its first two
      // frames. Warm the same bounded physical pages on seek/play as during
      // playback, including the next page when starting near a page boundary.
      // This does not run SLI decisions, filters or audible label callbacks.
      stream.prefetch(voice.settings.position)
      return
    }
    const first = Math.floor(position / streamPageFrames) * streamPageFrames,
      link = this.link(voice),
      boundary = link?.from ?? stream.asset.sampleCount,
      target = link?.to ?? (voice.settings.looping ? 0 : undefined),
      buffered = sequential && (voice.kind === 'wave' || voice.kind === 'cdda'),
      // WaveImpl L2 defaults to 1000 ms. Use the same Web buffering window
      // for CD audio, without assuming a physical MCI device buffer size.
      horizon = buffered ? wavePrefetchFrames(voice.settings, stream.asset.sampleRate) : 0,
      spent = rolling && buffered ? position - first : 0,
      // Leave one request for a superseding seek at a cold cursor and
      // two cache pages for the target at a warm looping cursor.
      warm = stream.ready(position, 1),
      pages = !warm ? streamRequestsPerVoice - 1 : buffered
        ? Math.min(streamPagesPerVoice - (target !== undefined ? 2 : 1),
          Math.max(3, Math.ceil((spent + horizon) / streamPageFrames))) : 3,
      end = Math.min(stream.asset.sampleCount, first + pages * streamPageFrames),
      tailEnd = Math.min(end, Math.floor(boundary) + 2)
    stream.ready(position, Math.max(0, tailEnd - position))
    if (target === undefined || boundary < position || boundary > end) return

    // Keep two pages for an already selected jump, but do not let a
    // one-second queue collapse to 8192 frames on every repeat. Spend
    // unused time at the loop head without touching the audible cursor.
    const targetPage = Math.floor(target / streamPageFrames) * streamPageFrames
    let head = 2 * streamPageFrames
    if (rolling && warm && buffered) {
      // Count the partial last page and the unplayed prefix of an
      // unaligned target. Both ranges must fit the same 16-page cache.
      const tailPages = Math.max(1, Math.ceil((tailEnd - first) / streamPageFrames)),
        room = (streamPagesPerVoice - tailPages) * streamPageFrames,
        needed = horizon - (boundary - position) + (target - targetPage)
      head = Math.min(room, Math.max(head, Math.ceil(needed)))
    }
    stream.ready(targetPage, head)
  }
  private prepareStreamSample(voice: Voice, step: number, scale: number): boolean | 'waiting' {
    const position = voice.settings.position, link = this.link(voice),
      boundary = Math.min(link?.from ?? voice.asset!.sampleCount,
        voice.asset!.loops.labels[voice.labelIndex]?.position ?? Infinity,
        voice.asset!.sampleCount)
    // Straight runs need only a bounded current/interpolation/advance range.
    if (pcmTicks(position, scale) + step < boundary * scale) {
      const current = this.streamReady(voice, step, scale), neighbor = this.streamInterpolationReady(voice)
      return current && neighbor ? true : 'waiting'
    }
    // Preflight the complete output sample, including all skipped labels and
    // SLI jumps at high playback rates. Neither the initial prepare nor advance
    // may publish control changes when any required page is still missing.
    const saved = { position, labelIndex: voice.labelIndex, linkDirty: voice.linkDirty,
      link: voice.link, flags: [...voice.flags],
      ended: voice.ended, status: voice.status, fade: voice.fade,
      filterChain: voice.filterChain, filterSource: voice.filterSource }, pending = this.pending.length
    let terminal = false
    voice.stream!.beginPreflight()
    try {
      // EOF/error at the current position already has its original semantics.
      if (!this.prepareSample(voice)) { terminal = true; return false }
      const current = this.streamReady(voice), neighbor = this.streamInterpolationReady(voice), ready = current && neighbor
      if (!this.advance(voice, step, scale, true) || !ready) return 'waiting'
    } finally {
      voice.stream!.endPreflight()
      if (!terminal) {
        voice.settings.position = saved.position
        voice.labelIndex = saved.labelIndex
        voice.linkDirty = saved.linkDirty
        voice.link = saved.link
        voice.flags.splice(0, voice.flags.length, ...saved.flags)
        voice.ended = saved.ended
        voice.status = saved.status
        voice.fade = saved.fade
        voice.filterChain = saved.filterChain
        voice.filterSource = saved.filterSource
        this.pending.length = pending
      }
    }
    // The restored control path is deterministic and all pages are resident;
    // commit prepare now, then render and commit advance exactly once.
    return this.prepareSample(voice)
  }
  render(left: Float32Array, right: Float32Array): AudioEvent[] {
    if (left.length !== right.length) throw new Error('Audio output lengths differ')
    left.fill(0)
    right.fill(0)
    this.peak = 0
    if (this.paused) return []
    const filterBudget = newAudioFilterBudget(left.length)
    // A queued raw controller also affects the playing scores. Mix all
    // voices up to the next deadline before applying it to the module.
    let start = 0
    do {
      this.dispatchDueMidi(this.frames + start)
      const next = this.midiPending[this.midiPendingIndex]
      const end = next ? Math.min(left.length, Math.ceil(next.at / 20) - this.frames) : left.length
      this.renderSpan(left, right, start, end, filterBudget)
      start = end
    } while (start < left.length)
    // Service paused conditional music only after all audible voices. A
    // suspended application returned above, so it cannot spend this clock.
    this.decodePausedWaves(left.length, filterBudget)
    this.frames += left.length
    return this.pending.splice(0)
  }
  private decodePausedWaves(frames: number, budget: AudioFilterBudget): void {
    // WaveImpl keeps its L2 thread running with a stopped device. Schedule
    // one Decode per 1/8 second of rendered silence instead of racing a
    // second thread against a script setting flags immediately after Play.
    const interval = waveUnitFrames(this.sampleRate)
    for (const voice of this.voices.values()) {
      const chain = voice.filterChain
      if (!voice.decodeUnitFrames || !voice.settings.paused || voice.status !== 'play' ||
          voice.preparedSeek || voice.bufferReleased || !chain?.canDecodePaused) continue
      let elapsed = (voice.pausedFrames ?? 0) + frames
      if (elapsed >= interval) {
        voice.filterBudget = budget
        chain.setBudget(budget)
        try {
          while (elapsed >= interval && chain.canDecodePaused) {
            if (budget.sourceFrames < voice.decodeUnitFrames + rampReads(voice, voice.decodeUnitFrames) ||
                budget.sourceSteps < voice.decodeUnitFrames * 2) break
            elapsed -= interval
            if (!chain.decodePaused()) break
          }
        } catch (error) {
          voice.status = 'stop'
          voice.fade = undefined
          this.resetFilters(voice)
          this.pending.push({ type: 'error', message: error instanceof Error ? error.message : String(error) })
          continue
        }
      }
      // Retain at most one retry when PCM pages or the shared work budget
      // are unavailable. Never burst-decode the entire time spent waiting.
      voice.pausedFrames = Math.min(elapsed, interval)
    }
  }
  private renderSpan(left: Float32Array, right: Float32Array, start: number, end: number, filterBudget: AudioFilterBudget) {
    const dt = 1 / this.sampleRate
    for (const voice of this.voices.values()) {
      const settings = voice.settings,
        asset = voice.asset
      if (voice.bufferReleased && voice.status === 'play') {
        // A Stop callback may itself have called play. Native subsequently
        // destroys that buffer; its next TimerBeat observes !BufferPlaying.
        // Do not publish an extra synchronous status callback from release.
        voice.status = 'stop'
        this.event(voice, 'ended')
      }
      let gains = voice.kind === 'wave' ? this.waveGains(voice) : undefined
      // A synthesized score already scales channel CC7. A PCM-backed
      // MIDI voice, like CDDA, has no synth to apply the buffer controls.
      const pcmVolume = voice.kind !== 'wave' && !voice.synth
      let pcmGain = pcmVolume ? combineSoundVolumes(settings.volume, settings.volume2) / 100000 : 1
      if (voice.synth) voice.synth.setBufferVolume(midiBufferVolume(settings.volume, settings.volume2))
      let chain: AudioFilterChain | undefined, neighbor: number | undefined, waiting = false
      const label = (name: string, position: number) => {
        settings.position = position
        this.event(voice, 'label', name)
      }
      const sample = (channel: number) =>
        chain ? chain.sample(channel) : this.pcm(voice, channel, settings.position, neighbor)
      // The controls are constant during this render span. For ordinary
      // PCM use exact ticks, including during stream preflight. Direct
      // fractional rates, very large assets and MIDI retain their own clocks.
      const frequency = voice.kind === 'wave' && settings.frequency === 0 && asset ? asset.sampleRate : settings.frequency,
        scale = asset && !voice.synth ? pcmScale(settings.position, asset.sampleCount, frequency, this.sampleRate) : 1,
        step = scale === 1 ? frequency / this.sampleRate : frequency
      for (let frame = start; frame < end; frame++) {
        voice.clock += dt
        if (voice.fade && voice.clock + 1e-10 >= voice.fade.next) {
          const previousVolume = settings.volume
          voice.fade.next += 0.06
          if (voice.fade.delay > 0) voice.fade.delay = Math.max(0, voice.fade.delay - 60)
          else if (voice.fade.count === 1) this.finishFade(voice, true)
          else if (voice.fade.count > 1) {
            voice.fade.count--
            settings.volume = clamp(settings.volume + voice.fade.delta, 0, 100000)
          }
          if (gains && settings.volume !== previousVolume) gains = this.waveGains(voice)
          if (pcmVolume && settings.volume !== previousVolume)
            pcmGain = combineSoundVolumes(settings.volume, settings.volume2) / 100000
          if (voice.synth && settings.volume !== previousVolume)
            voice.synth.setBufferVolume(midiBufferVolume(settings.volume, settings.volume2))
        }
        if (!asset || settings.paused || voice.status !== 'play' || waiting || voice.preparedSeek) continue
        try {
          chain = voice.sourcePipeline ? this.filtered(voice, filterBudget) : undefined
          if (chain) {
            if (!chain.canAdvance(step, scale)) { waiting = true; continue }
            if (!chain.prepare(label)) {
              voice.status = 'stop'
              // Original natural EOF rewinds LoopManager independently of the
              // last audible segment position. Replay must start at the source start.
              voice.ended = true
              settings.position = 0
              this.resetFilters(voice)
              this.event(voice, 'ended')
              continue
            }
            settings.position = chain.sourcePosition()
          } else if (voice.stream) {
            const ready = this.prepareStreamSample(voice, step, scale)
            if (ready === 'waiting') { waiting = true; continue }
            if (!ready) continue
          } else if (!this.prepareSample(voice)) continue
          neighbor = asset.kind === 'midi' || chain ? undefined : this.interpolationNeighbor(voice)
          let l: number, r: number
          if (asset.kind === 'midi') {
            voice.synth!.render(this.midiTime(voice), frequency / (this.sampleRate * asset.sampleRate))
            l = voice.synth!.left
            r = voice.synth!.right
          } else if (voice.spatialGains) {
            const mono = sample(0)
            l = mono * voice.spatialGains[0]; r = mono * voice.spatialGains[1]
          } else if (voice.expandedQuad) {
            // WaveImpl copies mono to FL/FR/BL/BR, or stereo to L/R/L/R,
            // after source filtering and forced bit-depth conversion. Keep
            // its source-frame clock and apply our existing quad-to-stereo
            // coefficients without allocating duplicate streaming planes.
            const frontLeft = sample(0), frontRight = asset.channels === 1 ? frontLeft : sample(1)
            l = frontLeft + frontLeft * 0.70710678
            r = frontRight + frontRight * 0.70710678
          } else if (voice.speakerMix && voice.outputConversion !== 'i16m') {
            l = r = 0
            for (let channel = 0; channel < voice.speakerMix.length; channel++) {
              const gains = voice.speakerMix[channel]!
              if (!gains[0] && !gains[1]) continue
              const value = sample(channel)
              l += value * gains[0]
              r += value * gains[1]
            }
          } else {
            l = sample(0)
            const channels = voice.outputConversion === 'i16m' ? 1 : asset.channels
            r = channels === 1 ? l : sample(1)
          }
          const pan = settings.pan / 100000
          left[frame] += l * (gains?.left ?? pcmGain * (pan > 0 ? 1 - pan : 1))
          right[frame] += r * (gains?.right ?? pcmGain * (pan < 0 ? 1 + pan : 1))
          if (chain) {
            chain.advance(step, label, scale)
            settings.position = chain.sourcePosition()
          } else if (voice.synth && !asset.loops.links.length && !asset.loops.labels.length) this.advanceMidi(voice, frequency)
          else this.advance(voice, step, scale)
          if (voice.stream && frame === left.length - 1) this.prefetchStream(voice, true)
        } catch (error) {
          voice.status = 'stop'
          voice.fade = undefined
          this.resetFilters(voice)
          this.pending.push({
            type: 'error',
            message: error instanceof Error ? error.message : String(error),
          })
        }
      }
    }
    for (let frame = start; frame < end; frame++) {
      this.liveMidi.render((this.frames + frame) / this.sampleRate, dt)
      left[frame] = clamp(left[frame]! + this.liveMidi.left, -1, 1)
      right[frame] = clamp(right[frame]! + this.liveMidi.right, -1, 1)
      this.peak = Math.max(this.peak, Math.abs(left[frame]!), Math.abs(right[frame]!))
    }
  }
  private dispatchDueMidi(frame: number): void {
    while (this.midiPendingIndex < this.midiPending.length && this.midiPending[this.midiPendingIndex]!.at <= frame * 20)
      this.deliverMidi(this.midiPending[this.midiPendingIndex++]!.message, frame)
    if (this.midiPending.length && this.midiPendingIndex === this.midiPending.length) {
      this.midiPending = []; this.midiPendingIndex = 0
    }
  }
  private midiOut(bytes: Uint8Array): void {
    // Direct low-level mixer callers have a synchronous API. Keep their
    // delays on the sample clock; public TJS uses MidiOutputExecutor and
    // awaits the host deadline before sending already parsed midiMessage.
    const now = this.frames * 20
    for (const step of midiOutputSteps(bytes)) {
      if (step.kind === 'delay') this.midiDelayUntil = Math.max(now, this.midiPending.at(-1)?.at ?? now) + this.sampleRate
      else {
        const at = Math.max(now, this.midiDelayUntil ?? now, this.midiPending.at(-1)?.at ?? now)
        if (at > now) {
          if (this.midiPending.length >= 65536) throw new Error('MIDI pending message budget exceeded')
          this.midiPending.push({ at, message: step })
        } else this.deliverMidi(step)
        this.midiDelayUntil = undefined
      }
    }
  }
  private deliverMidi(message: MidiOutputMessage, frame = this.frames): void {
    const event = message.kind === 'short' ? { status: message.status, data: message.data }
      : { status: 0xf7, data: Array.from(message.data) }
    this.liveMidi.rawMessage(event, frame / this.sampleRate)
    // Raw note-on belongs to the shared output, not one new note per loaded
    // MIDI file. Global note-off/controllers/resets still affect those voices.
    if ((event.status & 0xf0) !== 0x90 || (event.data[1] ?? 0) === 0)
      for (const voice of this.voices.values())
        if (voice.synth) voice.synth.rawMessage(event, this.midiTime(voice))
  }
}

export const freshVoiceSettings = defaultSoundSettings
