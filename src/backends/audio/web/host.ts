import { observePageFocus, type PageFocus } from '../../shared/page-focus.ts'
import { PausableTimeouts } from '../../shared/pausable-timeouts.ts'
import workletUrl from './mixer.worklet.ts?worker&url'
import type {
  AudioAsset,
  WireAudioCommand,
  AudioResult,
  MixerCommand,
} from '../../../engine/ports/audio.ts'
import { emptyLoops, selectPlaybackLoops } from '../../../engine/ports/audio.ts'
import { decodeWav } from '../../../formats/audio/wav.ts'
import { waveNarrowS32 } from '../../../engine/media/wave-output.ts'
import { decodeMidi } from '../../../formats/audio/midi.ts'
import { encodedSampleRate } from '../../../formats/audio/encoded-rate.ts'
import { VoiceOperations } from '../voice-operations.ts'
import { videoAudioGains } from '../../../engine/media/video-audio.ts'
import type {
  AudioMessage,
  AudioPacket,
  AudioRequest,
  AudioState,
  MixerRequest,
} from '../../../protocol/audio.ts'

const mixerTimeout = 15000

export class WebAudioHost {
  private readonly timeouts = new PausableTimeouts()
  setRequestTimeoutsPaused(paused: boolean): void {
    this.timeouts.setPaused(paused)
  }
  private context?: AudioContext
  private node?: AudioWorkletNode
  private starting?: AudioWorkletNode
  private releaseFailure?: Error
  private gain?: GainNode
  private media = new Set<{ peak: number; close(): void }>()
  private workletPeak = 0
  private loading?: Promise<AudioWorkletNode>
  private readonly operations = new VoiceOperations()
  private next = 1
  private closed = false
  private failure?: Error
  private closing?: Promise<void>
  private paused = false
  private pagePaused = false
  private deviceStarted = false
  private resumeRequest?: object
  private globalVolume = 100000
  private focusMode = 0
  private focusMuteVolume = 0
  private readonly focusEvents = new AbortController()
  private focus: PageFocus = { active: false, hidden: true }
  private pending = new Map<
    number,
    { resolve(result: AudioResult): void; reject(error: Error): void }
  >()
  private state: AudioState = { state: 'suspended', muted: false, peak: 0, maxPeak: 0, frames: 0 }
  constructor(
    private readonly port: MessagePort,
    private readonly changed: (state: AudioState) => void,
  ) {
    port.onmessage = (event: MessageEvent<AudioRequest>) => {
      const { serial, command } = event.data
      void this.command(command).then(
        (result) => port.postMessage({ type: 'reply', serial, result } satisfies AudioMessage),
        (error) =>
          port.postMessage({
            type: 'reply',
            serial,
            error: error instanceof Error ? error.message : String(error),
          } satisfies AudioMessage),
      )
    }
    // Called as part of the user's import/play action. resume is deliberately
    // not awaited: autoplay suspension must never block TJS file operations.
    this.activate()
    // Register in the capture phase before PageActivityMonitor. On return,
    // set the Wave level before that listener releases the page pause.
    observePageFocus({ signal: this.focusEvents.signal, capture: true }, (focus, event) => {
      const wasMuted = this.usesBackgroundLevel()
      this.focus = focus
      if (wasMuted !== this.usesBackgroundLevel()) {
        void this.updateFocus().catch((error) =>
          this.fail(error instanceof Error ? error : new Error(String(error))),
        )
      }
      // A suspended AudioContext may be unable to acknowledge a mixer
      // request until resume(). Post the level first, never wait on it here.
      if (event && event.type !== 'blur' && !focus.hidden) this.recoverDevice()
    })
  }
  private notify(): void {
    this.state.peak = this.pagePaused || this.state.state !== 'running'
      ? 0
      : Math.max(this.workletPeak, ...[...this.media].map((source) => source.peak))
    this.state.maxPeak = Math.max(this.state.maxPeak, this.state.peak)
    this.changed({ ...this.state })
  }
  private output(): GainNode {
    if (!this.context || this.closed) throw new Error('Audio context is unavailable')
    if (!this.gain) {
      this.gain = this.context.createGain()
      this.gain.gain.value = this.state.muted || this.pagePaused ? 0 : 1
      this.gain.connect(this.context.destination)
    }
    return this.gain
  }
  connectMedia(element: HTMLMediaElement, gainsFor = videoAudioGains): {
    set(volume: number, balance: number): void
    close(): void
  } {
    const context = this.context
    if (!context || this.closed) throw new Error('Audio context is unavailable')
    const nodes: AudioNode[] = []
    let timer: ReturnType<typeof setInterval> | undefined,
      entry: { peak: number; close(): void } | undefined,
      closed = false
    const own = <T extends AudioNode>(node: T): T => {
      nodes.push(node)
      return node
    }
    const disconnect = () => {
      let primary: unknown,
        failed = false
      while (nodes.length) {
        try {
          nodes.pop()!.disconnect()
        } catch (error) {
          if (!failed) {
            primary = error
            failed = true
          }
        }
      }
      if (failed) throw primary
    }
    try {
      const source = own(context.createMediaElementSource(element)),
        stereo = own(context.createGain()),
        split = own(context.createChannelSplitter(2)),
        left = own(context.createGain()),
        right = own(context.createGain()),
        merge = own(context.createChannelMerger(2)),
        analyser = own(context.createAnalyser())
      stereo.channelCount = 2
      stereo.channelCountMode = 'explicit'
      analyser.fftSize = 256
      source.connect(stereo).connect(split)
      split.connect(left, 0)
      split.connect(right, 1)
      left.connect(merge, 0, 0)
      right.connect(merge, 0, 1)
      merge.connect(analyser).connect(this.output())
      const samples = new Float32Array(256)
      const current: { peak: number; close(): void } = {
        peak: 0,
        close: () => {
          if (closed) return
          closed = true
          if (timer !== undefined) clearInterval(timer)
          this.media.delete(current)
          let primary: unknown,
            failed = false
          try {
            disconnect()
          } catch (error) {
            primary = error
            failed = true
          }
          try {
            this.notify()
          } catch (error) {
            if (!failed) {
              primary = error
              failed = true
            }
          }
          if (failed) throw primary
        },
      }
      entry = current
      timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples)
        current.peak =
          context.state === 'running'
            ? samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0)
            : 0
        this.notify()
      }, 250)
      this.media.add(current)
      return {
        set: (volume, balance) => {
          if (closed) throw new Error('Media audio connection is closed')
          const gains = gainsFor(volume, balance)
          left.gain.value = gains.left
          right.gain.value = gains.right
        },
        close: current.close,
      }
    } catch (error) {
      closed = true
      if (timer !== undefined) clearInterval(timer)
      if (entry) this.media.delete(entry)
      try {
        disconnect()
      } catch {}
      throw error
    }
  }
  private usesBackgroundLevel(): boolean {
    return this.focusMode >= 2 ? !this.focus.active : this.focusMode >= 1 && this.focus.hidden
  }
  private async updateFocus(): Promise<AudioResult> {
    const muted = this.usesBackgroundLevel()
    return this.node && !this.closed
      ? this.send(this.node, { op: 'waveMuted', muted, volume: this.focusMuteVolume })
      : { events: [] }
  }
  private rejectPending(error: Error) {
    for (const job of this.pending.values()) job.reject(error)
    this.pending.clear()
  }
  private clearMixerLevels() {
    this.workletPeak = 0
    this.state.streamVoices = 0
    this.state.streamBytes = 0
    this.state.streamPending = 0
    this.state.streamReservedBytes = 0
  }
  private retireMixer(node: AudioWorkletNode) {
    if (this.starting === node) this.starting = undefined
    else if (this.node === node) this.node = undefined
    else return
    node.onprocessorerror = null
    node.port.onmessage = null
    for (const release of [() => node.disconnect(), () => node.port.close()]) {
      try { release() }
      catch (error) { this.releaseFailure ??= error instanceof Error ? error : new Error(String(error)) }
    }
  }
  private fail(error: Error): void {
    if (this.closed || this.failure) return
    this.failure = error
    this.state.error = error.message
    this.state.state = 'unavailable'
    this.state.peak = 0
    this.clearMixerLevels()
    this.operations.clear()
    this.rejectPending(error)
    const mixer = this.node ?? this.starting
    if (mixer) this.retireMixer(mixer)
    this.port.postMessage({
      type: 'event',
      event: { type: 'error', message: error.message },
    } satisfies AudioMessage)
    this.notify()
  }
  private deviceChanged = () => {
    if (this.closed || this.failure || !this.context) return
    const state = this.context.state
    this.state.state = state === 'running' || state === 'closed' ? state : 'suspended'
    if (state === 'running') {
      this.deviceStarted = true
      this.state.error = undefined
      this.resumeRequest = undefined
    }
    this.notify()
  }
  private recoverDevice(): void {
    // The device can stop before the tab receives visibilitychange. Remember
    // actual playback permission across that ordering, but leave an initially
    // blocked context to the user's next activation.
    if (!this.pagePaused && this.deviceStarted && !this.resumeRequest && this.context &&
        this.context.state !== 'running' && this.context.state !== 'closed') this.activate()
  }
  activate(): void {
    if (this.closed || this.failure) return
    try {
      if (!this.context) {
        this.context = new AudioContext({ latencyHint: 'interactive' })
        this.context.onstatechange = this.deviceChanged
      }
      this.deviceChanged()
      if (this.pagePaused || this.context.state === 'running' || this.context.state === 'closed') return
      // A new explicit user gesture must be able to replace a pending
      // autoplay request. Its late reply cannot overwrite a newer state.
      const request = this.resumeRequest = {}
      const settled = (error?: unknown) => {
        if (this.closed || this.failure || this.resumeRequest !== request) return
        this.resumeRequest = undefined
        if (error !== undefined) this.state.error = String(error)
        this.deviceChanged()
      }
      void this.context.resume().then(() => settled(), settled)
    } catch (error) {
      this.resumeRequest = undefined
      this.state.state = 'unavailable'
      this.state.error = String(error)
      this.notify()
    }
  }
  toggleMute(): void {
    if (this.closed || this.failure || !this.context || this.context.state === 'closed') return
    // The preference also applies to a suspended device and to an output
    // created later. Only an explicit activation should request permission.
    this.state.muted = !this.state.muted
    if (this.gain) this.gain.gain.value = this.state.muted || this.pagePaused ? 0 : 1
    this.notify()
  }
  async setPagePaused(paused: boolean): Promise<void> {
    if (this.closed || this.pagePaused === paused) return
    this.pagePaused = paused
    if (paused) {
      this.resumeRequest = undefined
      if (this.context?.state === 'running') this.deviceStarted = true
    }
    if (this.gain) this.gain.gain.value = paused || this.state.muted ? 0 : 1
    this.workletPeak = 0
    this.notify()
    // Queue the game pause flag first. Some devices cannot acknowledge
    // worklet commands until their context is running again.
    const updated = this.node && this.send(this.node, { op: 'pauseAll', paused: this.paused || this.pagePaused })
    if (!paused) this.recoverDevice()
    await updated
  }
  private receive(node: AudioWorkletNode, message: AudioPacket) {
    if (this.closed || this.failure || (this.node !== node && this.starting !== node)) return
    if (message.type === 'reply') {
      const job = this.pending.get(message.serial)
      if (!job) return
      this.pending.delete(message.serial)
      if (message.error) job.reject(new Error(message.error))
      else job.resolve(message.result ?? { events: [] })
      return
    }
    if (node !== this.node) return
    if (message.type === 'event' || message.type === 'labels' || message.type === 'streamRead') this.port.postMessage(message)
    else {
      this.state.frames = message.frames
      this.workletPeak = message.peak
      this.state.maxPeak = message.maxPeak
      this.state.streamVoices = message.streamVoices ?? 0
      this.state.streamBytes = message.streamBytes ?? 0
      this.state.streamPending = message.streamPending ?? 0
      this.state.streamReservedBytes = message.streamReservedBytes ?? 0
      this.notify()
    }
  }
  private async initialize(): Promise<AudioWorkletNode> {
    if (this.closed) throw new Error('Audio host is closed')
    if (this.failure) throw this.failure
    if (this.node) return this.node
    if (this.loading) return this.loading
    this.loading = this.startMixer()
    try { return await this.loading }
    finally { this.loading = undefined }
  }
  private async startMixer(): Promise<AudioWorkletNode> {
    const context = this.context
    if (!context?.audioWorklet) throw new Error('AudioWorklet is unavailable in this browser context')
    await context.audioWorklet.addModule(workletUrl)
    // No voice, MIDI message or transferable sample may be sent until a
    // node acknowledges its initial controls. Only this empty node can be
    // replaced after processorerror, once, within the same active-time budget.
    const deadline = this.timeouts.deadline(mixerTimeout, () => this.fail(new Error('AudioWorklet startup timed out')))
    const check = () => {
      deadline.check()
      if (this.closed) throw new Error('Audio host closed during initialization')
      if (this.failure) throw this.failure
    }
    try {
      for (let attempt = 1; ; attempt++) {
        check()
        const node = new AudioWorkletNode(context, 'krkr2-mixer', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        })
        this.starting = node
        let fault: Error | undefined
        node.onprocessorerror = (event) => {
          if (this.closed || this.failure || fault || (this.starting !== node && this.node !== node)) return
          const stage = this.node === node ? 'after setup' : 'during setup ' + attempt + '/2'
          const detail = event instanceof ErrorEvent && event.message ? ': ' + event.message : ''
          fault = new Error('AudioWorklet processor failed ' + stage + detail)
          if (this.node === node) this.fail(fault)
          else {
            this.state.mixerStartupError ??= fault.message
            this.rejectPending(fault)
          }
        }
        node.port.onmessage = (event: MessageEvent<AudioPacket>) => {
          if (!fault) this.receive(node, event.data)
        }
        const ready = () => {
          check()
          if (fault) throw fault
        }
        try {
          node.connect(this.output())
          // Pause and focus changes may overtake an acknowledgement. Keep
          // the latest settings authoritative until publication is atomic.
          for (;;) {
            ready()
            const paused = this.paused || this.pagePaused, volume = this.globalVolume
            const muted = this.usesBackgroundLevel(), level = this.focusMuteVolume
            await this.send(node, { op: 'pauseAll', paused })
            ready()
            await this.send(node, { op: 'globalVolume', volume })
            ready()
            await this.send(node, { op: 'waveMuted', muted, volume: level })
            ready()
            if (paused === (this.paused || this.pagePaused) && volume === this.globalVolume &&
                muted === this.usesBackgroundLevel() && level === this.focusMuteVolume) break
          }
          this.starting = undefined
          this.node = node
          return node
        } catch (error) {
          this.retireMixer(node)
          check()
          if (!fault || error !== fault) throw error
          if (attempt >= 2 || this.releaseFailure) {
            this.fail(fault)
            throw fault
          }
          this.notify()
        }
      }
    } finally { deadline.cancel() }
  }
  private send(node: AudioWorkletNode, command: MixerCommand): Promise<AudioResult> {
    if (this.closed) return Promise.reject(new Error('Audio host is closed'))
    if (this.failure) return Promise.reject(this.failure)
    const serial = this.next++
    return new Promise((resolve, reject) => {
      const cancelTimeout = this.timeouts.start(mixerTimeout, () =>
        this.fail(new Error(`AudioWorklet ${command.op} timed out`)),
      )
      this.pending.set(serial, {
        resolve: (result) => {
          cancelTimeout()
          resolve(result)
        },
        reject: (error) => {
          cancelTimeout()
          reject(error)
        },
      })
      const message: MixerRequest = { serial, command }
      const transfer: Transferable[] =
        command.op === 'load' && command.asset.kind === 'pcm'
          ? command.asset.data.map((channel) => channel.buffer as ArrayBuffer)
          : command.op === 'load' && command.asset.kind === 'stream'
            ? command.asset.initial.flatMap((block) => block.data.map((channel) => channel.buffer as ArrayBuffer))
            : command.op === 'streamData' && command.data
              ? command.data.map((channel) => channel.buffer as ArrayBuffer) : []
      try {
        node.port.postMessage(message, transfer)
      } catch (error) {
        this.pending.delete(serial)
        cancelTimeout()
        reject(error)
      }
    })
  }
  private async command(command: WireAudioCommand): Promise<AudioResult> {
    if (command.op === 'shutdown') {
      await this.close()
      return { events: [] }
    }
    if (this.closed) throw new Error('Audio host is closed')
    if (this.failure) {
      // A failed mixer has already stopped and released every voice. Do
      // not turn shutdown's pause/close into a second playback failure.
      if (command.op === 'close' || command.op === 'unload' || (command.op === 'pauseAll' && command.paused))
        return { events: [] }
      throw this.failure
    }
    if (command.op === 'focusMode') {
      if (command.muteVolume !== undefined && (!Number.isInteger(command.muteVolume) || command.muteVolume < 0 || command.muteVolume > 100000))
        throw new Error('Invalid Wave background volume')
      this.focusMode = command.mode
      if (command.muteVolume !== undefined) this.focusMuteVolume = command.muteVolume
      return this.updateFocus()
    }
    if (command.op === 'pauseAll') {
      this.paused = command.paused
      return this.node
        ? this.send(this.node, { op: 'pauseAll', paused: this.paused || this.pagePaused })
        : { events: [] }
    }
    if (command.op === 'globalVolume') {
      this.globalVolume = command.volume
      if (!this.node) return { events: [] }
    }
    if (command.op === 'close' || command.op === 'unload') {
      this.operations.cancel(command.id)
      if (!this.node) return { events: [] }
    }
    if (command.op === 'open' || command.op === 'load' || command.op === 'create')
      return this.createVoice(command)
    return this.send(await this.initialize(), command)
  }
  private async createVoice(
    command: Extract<WireAudioCommand, { op: 'open' | 'load' | 'create' }>,
  ): Promise<AudioResult> {
    const ticket = this.operations.begin(command.id)
    try {
      const node = await this.initialize()
      this.operations.assertCurrent(command.id, ticket)
      if (command.op !== 'open') return await this.send(node, command)
      let asset: AudioAsset | undefined =
        command.kind === 'midi' ? decodeMidi(command.bytes) : decodeWav(command.bytes,
          { samplerLoops: command.kind !== 'wave', narrowS32: waveNarrowS32(command), nativeRiff: command.kind === 'wave' })
      if (!asset) {
        const rate = encodedSampleRate(command.bytes)
        if (rate === undefined && (command.loops.links.length || command.loops.labels.length))
          throw new Error(
            'Cannot apply sample-based SLI data to an audio format with unknown source sample rate',
          )
        const decoder = rate === undefined ? this.context! : new OfflineAudioContext(2, 1, rate)
        const buffer = await decoder.decodeAudioData(Uint8Array.from(command.bytes).buffer)
        // close may overtake a decode, including one whose caller already
        // timed out. Check at the decoder before retaining or posting PCM.
        this.operations.assertCurrent(command.id, ticket)
        if (
          buffer.numberOfChannels > 8 ||
          buffer.length * buffer.numberOfChannels * 4 > 128 * 1024 * 1024
        )
          throw new Error('Decoded audio exceeds channel or memory budget')
        asset = {
          kind: 'pcm',
          sampleRate: buffer.sampleRate,
          sampleCount: buffer.length,
          channels: buffer.numberOfChannels,
          bits: 32,
          data: Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
            Float32Array.from(buffer.getChannelData(channel)),
          ),
          loops: emptyLoops(),
        }
      }
      asset.loops = selectPlaybackLoops(command.kind, command.loops, asset.loops)
      return await this.send(node, {
        op: 'load',
        id: command.id,
        asset,
        settings: command.settings,
        kind: command.kind,
        filters: command.filters,
      })
    } finally {
      this.operations.finish(command.id, ticket)
    }
  }
  close(): Promise<void> {
    if (this.closing) return this.closing
    this.closed = true
    this.focusEvents.abort()
    this.resumeRequest = undefined
    if (this.context) this.context.onstatechange = null
    this.operations.clear()
    this.closing = Promise.resolve().then(async () => {
      let primary: unknown,
        failed = false
      const attempt = async (action: () => unknown) => {
        try {
          await action()
        } catch (error) {
          if (!failed) {
            primary = error
            failed = true
          }
        }
      }
      for (const source of this.media) await attempt(() => source.close())
      this.media.clear()
      this.clearMixerLevels()
      const mixer = this.node ?? this.starting
      if (mixer) this.retireMixer(mixer)
      if (this.releaseFailure && !failed) { primary = this.releaseFailure; failed = true }
      await attempt(() => this.gain?.disconnect())
      this.rejectPending(new Error('Audio host is closed'))
      await attempt(() =>
        this.context && this.context.state !== 'closed' ? this.context.close() : undefined,
      )
      this.state.state = 'closed'
      this.state.error = undefined
      this.state.peak = 0
      await attempt(() => this.notify())
      if (failed) throw primary
    })
    return this.closing
  }
}
