import type { AudioMessage, AudioPacket } from '../../src/protocol/audio.ts'
import type { AudioResult, MixerCommand, SoundSnapshot } from '../../src/engine/ports/audio.ts'

// These functions run in the release page. Each also has to stand alone
// when serialized by Playwright. Share the capture, its reply barrier and
// its budgets with browsers started without a debugging connection.
interface PhaseCompletionPause {
  voiceId: number
  requestContextTime: number
  requestContextFrameEstimate: number
  receiptContextTime?: number
  receiptContextFrameEstimate?: number
  result?: AudioResult
  failureContextTime?: number
  error?: string
}
interface PhasePositionObservation {
  serial: number
  before: number
  after: number
  snapshot: SoundSnapshot
}
interface PhaseCompletionPosition {
  voiceId: number
  requestSerial: number
  requestContextTime: number
  observation?: PhasePositionObservation
  failureContextTime?: number
  error?: string
}
export interface CapturedPhaseAudio {
  sampleRate: number
  startFrame: number
  endFrame: number
  channels: number[][]
  completedAt?: number
  barrierAt?: number
  completionPause?: PhaseCompletionPause
  completionPosition?: PhaseCompletionPosition
  /** AudioContext times on the page. returnReadyAt precedes Playwright's
   * serialization/delivery; it is not an observation of completed transfer. */
  bulkTransfer?: {
    materializeStartedAt: number
    materializeFinishedAt: number
    returnReadyAt?: number
    /** Driver clock, including any outstanding recording and event barrier. */
    evaluateMs?: number
    pcmBytes?: number
  }
  eventRange?: { gapStart: number; start: number; end: number }
  gapEvents?: { contextTime: number; message: AudioMessage }[]
  events: { contextTime: number; message: AudioMessage }[]
}
export type PackedPhaseAudio = Omit<CapturedPhaseAudio, 'channels'> & {
  frames: number
  float32le: string[]
}
interface CapturePacket {
  type: 'armed' | 'complete'
  startFrame: number
  endFrame: number
  channels?: Float32Array[]
}
interface PhaseCaptureState {
  context: AudioContext
  frameLimit: number
  mixer: AudioWorkletNode
  capture: AudioWorkletNode
  silent: GainNode
  ownsContext: boolean
  serial: number
  events: CapturedPhaseAudio['events']
  eventBase: number
  eventCursor: number
  eventTransfer?: { queued: number; peak: number; delivery: Promise<void>; error?: string }
  pending?: Promise<CapturedPhaseAudio>
  labelPackets: number
  packedLabels: number
  largestPacket: number
  observer?: (event: MessageEvent<AudioPacket>) => void
  send(command: MixerCommand): Promise<AudioResult>
}
export type PhaseWindow = typeof globalThis & {
  __phaseNativeMixer?: AudioWorkletNode
  __phaseObservedVoices?: Map<number, SoundSnapshot>
  __phasePausedReplies?: { serial: number; snapshot: SoundSnapshot; rate: number; frame?: number; source?: number }[]
  __phaseCapture?: PhaseCaptureState
  __phaseWriteEvents?: (offset: number, events: CapturedPhaseAudio['events']) => Promise<void>
}

// Long Wave prefetch tests need 3.25 s, including the real button press.
// Use one budget for the processor, the serialized page and the driver.
export const captureSeconds = 4

// This processor only copies its real input. It cannot synthesize a tone, run
// the production DSP, or supply expected samples to the graph under test.
export const captureModule = `
class PhaseCapture extends AudioWorkletProcessor {
  constructor() {
    super(); this.channels = null; this.length = 0; this.written = 0;
    this.port.onmessage = ({ data }) => {
      if (data.type !== 'arm' || !Number.isInteger(data.frames) || data.frames < 1 || data.frames > sampleRate * ${captureSeconds})
        throw new Error('Capture frame budget exceeded');
      this.length = data.frames; this.written = 0;
      this.channels = [new Float32Array(data.frames), new Float32Array(data.frames)];
      this.start = currentFrame;
      this.port.postMessage({ type: 'armed', startFrame: this.start, endFrame: this.start });
    };
  }
  process(inputs, outputs) {
    for (const channel of outputs[0] || []) channel.fill(0);
    if (!this.channels) return true;
    if (!this.written) this.start = currentFrame;
    const count = Math.min(outputs[0][0].length, this.length - this.written);
    for (let channel = 0; channel < 2; channel++) {
      const input = inputs[0] && inputs[0][channel];
      if (input) this.channels[channel].set(input.subarray(0, count), this.written);
    }
    this.written += count;
    if (this.written === this.length) {
      const channels = this.channels; this.channels = null;
      this.port.postMessage({ type: 'complete', startFrame: this.start,
        endFrame: currentFrame + count, channels }, channels.map(channel => channel.buffer));
    }
    return true;
  }
}
registerProcessor('phase-test-capture', PhaseCapture);
`

/** Preserve the real constructor, DSP and transport; keep only the real node reference. */
export function observeMixerInPage() {
  const NativeNode = AudioWorkletNode
  window.AudioWorkletNode = class extends NativeNode {
    constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
      super(context, name, options)
      if (name === 'krkr2-mixer') {
        const root = globalThis as PhaseWindow
        root.__phaseNativeMixer = this
        const voices = (root.__phaseObservedVoices = new Map())
        this.port.addEventListener('message', (event: MessageEvent<AudioPacket>) => {
          const message = event.data
          if (message.type === 'labels') {
            for (const label of message.events)
              if (label.type !== 'error') voices.set(label.id, label.snapshot)
            return
          }
          const snapshot =
            message.type === 'reply'
              ? message.result?.snapshot
              : message.type === 'event' && message.event.type !== 'error'
                ? message.event.snapshot
                : undefined
          if (snapshot) voices.set(snapshot.id, snapshot)
          // The script can read its flags several device quanta after Play.
          // Keep the actual initial reply as well as the later inspections.
          const replies = root.__phasePausedReplies
          if (replies && replies.length < 32 && message.type === 'reply' && snapshot?.status === 'play' && snapshot.paused)
            replies.push({ serial: message.serial, snapshot, rate: context.sampleRate,
              frame: message.renderCursor?.outputFrame, source: message.renderCursor?.sourcePosition })
        })
      }
    }
  }
}
export async function openCaptureInPage({ releaseUrl, captureModule, captureSeconds }: {
  releaseUrl?: string; captureModule: string; captureSeconds: number
}) {
  const root = globalThis as PhaseWindow,
    observed = root.__phaseNativeMixer,
    context = releaseUrl ? new AudioContext() : (observed?.context as AudioContext | undefined)
  if (!context) throw new Error('The application did not create its real mixer node')
  if (releaseUrl) await context.audioWorklet.addModule(releaseUrl)
  const mixer = releaseUrl
    ? new AudioWorkletNode(context, 'krkr2-mixer', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      })
    : observed!
  const moduleUrl = URL.createObjectURL(new Blob([captureModule], { type: 'text/javascript' }))
  try {
    await context.audioWorklet.addModule(moduleUrl)
  } finally {
    URL.revokeObjectURL(moduleUrl)
  }
  const capture = new AudioWorkletNode(context, 'phase-test-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'discrete',
    }),
    silent = context.createGain()
  silent.gain.value = 0
  mixer.connect(capture)
  capture.connect(silent)
  silent.connect(context.destination)
  const state: PhaseCaptureState = {
    context,
    frameLimit: Math.floor(context.sampleRate * captureSeconds),
    mixer,
    capture,
    silent,
    ownsContext: !!releaseUrl,
    serial: -1000000,
    events: [],
    eventBase: 0,
    eventCursor: 0,
    labelPackets: 0,
    packedLabels: 0,
    largestPacket: 0,
    send(command) {
      return new Promise((resolve, reject) => {
        const serial = --state.serial,
          handler = (event: MessageEvent<AudioPacket>) => {
            const packet = event.data
            if (packet.type !== 'reply' || packet.serial !== serial) return
            clearTimeout(timeout)
            mixer.port.removeEventListener('message', handler)
            if (packet.error) reject(new Error(packet.error))
            else resolve(packet.result ?? { events: [] })
          },
          timeout = setTimeout(() => {
            mixer.port.removeEventListener('message', handler)
            reject(new Error('Actual release mixer reply timed out'))
          }, 5000)
        mixer.port.addEventListener('message', handler)
        mixer.port.postMessage({ serial, command })
      })
    },
  }
  const writeEvents = root.__phaseWriteEvents
  if (writeEvents) state.eventTransfer = { queued: 0, peak: 0, delivery: Promise.resolve() }
  const record = (contextTime: number, message: AudioMessage) => {
    const stream = state.eventTransfer
    const buffered = state.events.length + (stream?.queued ?? 0)
    if (buffered >= 4096) {
      const error = 'Actual worklet event budget exceeded ' + JSON.stringify({ queued: stream?.queued,
        suffix: state.events.length, base: state.eventBase, barrier: state.eventCursor,
        packed: state.packedLabels, packets: state.labelPackets, type: message.type })
      if (stream) stream.error ??= error
      throw new Error(error)
    }
    state.events.push({ contextTime, message })
    if (stream) stream.peak = Math.max(stream.peak, buffered + 1)
    if (stream && writeEvents && !stream.error && state.events.length >= 256) {
      const offset = state.eventBase, chunk = state.events.splice(0, 256)
      state.eventBase += chunk.length
      stream.queued += chunk.length
      stream.delivery = stream.delivery.then(async () => {
        try { await writeEvents(offset, chunk) }
        catch (error) { stream.error ??= String(error) }
        finally { stream.queued -= chunk.length }
      })
    }
  }
  state.observer = ({ data }: MessageEvent<AudioPacket>) => {
    const time = context.currentTime
    if (data.type !== 'labels') return record(time, data)
    if (data.events.length < 2 || data.events.length > 128) throw new Error('Invalid worklet label packet')
    state.labelPackets++
    state.packedLabels += data.events.length
    state.largestPacket = Math.max(state.largestPacket, data.events.length)
    for (const event of data.events) {
      if (event.type !== 'label') throw new Error('Non-label in worklet label packet')
      record(time, { type: 'event', event })
    }
  }
  mixer.port.addEventListener('message', state.observer)
  mixer.port.start()
  root.__phaseCapture = state
  const button = document.createElement('button')
  button.id = 'phase-audio-unlock'
  button.textContent = 'Unlock real phase capture'
  button.onclick = () => {
    void context.resume()
  }
  document.body.append(button)
}
export async function confirmVoiceClosedInPage(id: number) {
  const root = globalThis as PhaseWindow
  if (!root.__phaseObservedVoices?.has(id)) throw new Error('Missing observed voice ' + id)
  try { await root.__phaseCapture!.send({ op: 'inspect', id }) }
  catch (error) {
    if (!(error instanceof Error) || error.message !== 'Audio voice is closed') throw error
    root.__phaseObservedVoices.delete(id)
    return
  }
  throw new Error('Invalidated voice is still open: ' + id)
}
export async function readPositionInPage(voiceId?: number) {
  const root = globalThis as PhaseWindow,
    state = root.__phaseCapture!,
    active = [...(root.__phaseObservedVoices?.values() ?? [])].filter(
      (voice) => voiceId === undefined ? voice.status === 'play' : voice.id === voiceId,
    )
  if (active.length !== 1) throw new Error(voiceId === undefined
    ? 'Expected one observed real playing voice' : `Expected observed real voice ${voiceId}`)
  const serial = state.serial - 1,
    before = state.context.currentTime,
    result = await state.send({ op: 'inspect', id: active[0]!.id }),
    after = state.context.currentTime
  if (!result.snapshot) throw new Error('Actual mixer omitted its position snapshot')
  return { serial, before, after, snapshot: result.snapshot }
}
export async function beginCaptureInPage({ seconds, options }: {
  seconds: number
  options: { pauseVoiceOnComplete?: number; positionVoiceOnComplete?: number }
}) {
  const state = (globalThis as PhaseWindow).__phaseCapture!,
    pauseVoice = options.pauseVoiceOnComplete,
    positionVoice = options.positionVoiceOnComplete
  if (state.pending) throw new Error('Capture already pending')
  const frames = Math.ceil(seconds * state.context.sampleRate)
  // Reject before installing the listener or posting to the Worklet. An
  // invalid arm would otherwise never acknowledge and hide the real error.
  if (!Number.isSafeInteger(frames) || frames < 1 || frames > state.frameLimit)
    throw new Error('Capture frame budget exceeded')
  if (
    pauseVoice !== undefined &&
    (!state.ownsContext || !Number.isSafeInteger(pauseVoice) || pauseVoice < 1)
  )
    throw new Error('Completion pause requires a voice in a direct capture context')
  if (
    positionVoice !== undefined &&
    (!Number.isSafeInteger(positionVoice) || positionVoice < 1 || pauseVoice !== undefined)
  )
    throw new Error('Completion position requires one voice and cannot also pause it')
  // Keep one bounded observer journal. Events after the previous capture's
  // reply barrier belong to its following gap, never silently to this stage.
  const gapStart = state.eventCursor,
    eventStart = state.eventBase + state.events.length
  let armed!: () => void, failArm!: (error: Error) => void
  const ready = new Promise<void>((resolve, reject) => {
    armed = resolve
    failArm = reject
  })
  state.pending = new Promise<CapturedPhaseAudio>((resolve, reject) => {
    const handler = (event: MessageEvent<CapturePacket>) => {
        const packet = event.data
        if (packet.type === 'armed') {
          armed()
          return
        }
        if (packet.type !== 'complete') return
        clearTimeout(timeout)
        state.capture.port.removeEventListener('message', handler)
        const completedAt = state.context.currentTime
        const finish = async (): Promise<CapturedPhaseAudio> => {
          let completionPause: PhaseCompletionPause | undefined,
            completionPosition: PhaseCompletionPosition | undefined
          if (pauseVoice !== undefined) {
            const requestContextTime = state.context.currentTime
            completionPause = {
              voiceId: pauseVoice,
              requestContextTime,
              // Derived from the main-thread AudioContext clock, not an
              // assertion about the worklet's exact command execution frame.
              requestContextFrameEstimate: Math.round(
                requestContextTime * state.context.sampleRate,
              ),
            }
            try {
              completionPause.result = await state.send({
                op: 'set',
                id: pauseVoice,
                property: 'paused',
                value: true,
              })
              completionPause.receiptContextTime = state.context.currentTime
              completionPause.receiptContextFrameEstimate = Math.round(
                completionPause.receiptContextTime * state.context.sampleRate,
              )
            } catch (error) {
              // Preserve captured PCM and the actual failed/timed-out
              // operation for the caller's assertions and failure artifact.
              completionPause.failureContextTime = state.context.currentTime
              completionPause.error = error instanceof Error ? error.message : String(error)
            }
          } else if (positionVoice !== undefined) {
            // Record the actual production mixer's endpoint before copying
            // PCM into JS arrays or returning those arrays to Playwright.
            // The inspect reply is also an exact same-port event barrier.
            const serial = state.serial - 1,
              before = state.context.currentTime
            completionPosition = {
              voiceId: positionVoice,
              requestSerial: serial,
              requestContextTime: before,
            }
            try {
              const result = await state.send({ op: 'inspect', id: positionVoice }),
                after = state.context.currentTime
              if (!result.snapshot)
                throw new Error('Actual mixer omitted its terminal position snapshot')
              completionPosition.observation = {
                serial,
                before,
                after,
                snapshot: result.snapshot,
              }
            } catch (error) {
              completionPosition.failureContextTime = state.context.currentTime
              completionPosition.error = error instanceof Error ? error.message : String(error)
            }
          } else {
            // Capture and mixer use different MessagePorts. This actual
            // same-port reply follows already-emitted events. Empty MIDI
            // data executes no parser iteration and changes no voice state.
            await state.send({ op: 'midiOut', data: new Uint8Array(0) })
          }
          // An explicit pause/inspect reply is itself a same-port barrier.
          // Native playback may continue during PCM transfer, but its
          // terminal position observation has already been retained here.
          const barrierAt =
              completionPause?.error || completionPosition?.error
                ? undefined
                : state.context.currentTime,
            eventEnd = state.eventBase + state.events.length,
            // Blocks can leave during capture. Only the suffix still in the
            // page is returned inline. The driver restores by absolute offset.
            split = Math.max(0, eventStart - state.eventBase),
            gapEvents = state.events.slice(0, split),
            events = state.events.slice(split)
          const materializeStartedAt = state.context.currentTime,
            channels = packet.channels!.map((channel) => Array.from(channel)),
            materializeFinishedAt = state.context.currentTime
          const result: CapturedPhaseAudio = {
            sampleRate: state.context.sampleRate,
            startFrame: packet.startFrame,
            endFrame: packet.endFrame,
            channels,
            completedAt,
            barrierAt,
            completionPause,
            completionPosition,
            bulkTransfer: { materializeStartedAt, materializeFinishedAt },
            eventRange: { gapStart, start: eventStart, end: eventEnd },
            gapEvents,
            events,
          }
          // Flush this suffix at the reply barrier. No later block may
          // include events from both sides of that barrier.
          state.events.splice(0, eventEnd - state.eventBase)
          state.eventBase = state.eventCursor = eventEnd
          return result
        }
        void finish().then(resolve, reject)
      },
      timeout = setTimeout(() => {
        state.capture.port.removeEventListener('message', handler)
        const error = new Error('Actual AudioWorklet capture timed out')
        failArm(error)
        reject(error)
      }, 8000)
    state.capture.port.addEventListener('message', handler)
    state.capture.port.start()
    state.capture.port.postMessage({
      type: 'arm',
      frames,
    })
  })
  // A render failure can precede endPhaseCapture; retain rejection for that
  // consumer without creating an unhandled rejection on the page.
  void state.pending.catch(() => {})
  await ready
}
export function endCaptureInPage(): Promise<CapturedPhaseAudio>
export function endCaptureInPage(pack: true): Promise<PackedPhaseAudio>
export async function endCaptureInPage(pack = false): Promise<CapturedPhaseAudio | PackedPhaseAudio> {
  const state = (globalThis as PhaseWindow).__phaseCapture!
  try {
    const capture = await state.pending!
    if (state.eventTransfer) {
      await state.eventTransfer.delivery
      if (state.eventTransfer.error) throw new Error('Phase event transfer failed: ' + state.eventTransfer.error)
    }
    if (!pack) {
      if (capture.bulkTransfer) capture.bulkTransfer.returnReadyAt = state.context.currentTime
      return capture
    }
    // Playwright otherwise serializes tens of thousands of individual
    // numbers while the real mixer keeps emitting labels. The worklet
    // supplied Float32 samples. Keep that precision, including signed zero.
    const { channels, ...metadata } = capture
    const frames = channels[0]?.length ?? 0
    if (channels.length !== 2 || frames < 1 || frames > state.frameLimit ||
        channels[1]!.length !== frames) throw new Error('Unexpected capture plane size')
    const float32le = channels.map(samples => {
      const bytes = new Uint8Array(frames * 4), view = new DataView(bytes.buffer)
      for (let i = 0; i < frames; i++) view.setFloat32(i * 4, samples[i]!, true)
      let binary = ''
      for (let start = 0; start < bytes.length; start += 8192)
        binary += String.fromCharCode(...bytes.subarray(start, start + 8192))
      return btoa(binary)
    })
    if (metadata.bulkTransfer) metadata.bulkTransfer.returnReadyAt = state.context.currentTime
    return { ...metadata, frames, float32le }
  } finally {
    state.pending = undefined
  }
}
export async function closeCaptureInPage() {
  const root = globalThis as PhaseWindow,
    state = root.__phaseCapture
  if (!state) return
  if (state.observer) state.mixer.port.removeEventListener('message', state.observer)
  state.mixer.disconnect(state.capture)
  state.capture.disconnect()
  state.silent.disconnect()
  if (state.ownsContext) {
    await state.send({ op: 'shutdown' })
    await state.context.close()
  }
  document.getElementById('phase-audio-unlock')?.remove()
  delete root.__phaseCapture
}
