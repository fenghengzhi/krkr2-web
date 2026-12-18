import { AudioMixer } from '../../../engine/media/mixer.ts'
import type { MixerRequest, AudioMessage } from '../../../protocol/audio.ts'
declare const sampleRate: number
declare const currentFrame: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void
class KrkrMixerProcessor extends AudioWorkletProcessor {
  private readonly mixer = new AudioMixer(sampleRate)
  private lastStats = 0
  private processedFrames = 0
  private nextOutputFrame?: number
  private peak = 0
  private maximum = 0
  constructor() {
    super()
    this.port.onmessage = (event: MessageEvent<MixerRequest>) => {
      const { serial, command } = event.data
      try {
        const result = this.mixer.command(command)
        // Source-seek callers must own the real pending target request before
        // observing a not-ready reply. Other commands keep their ACK order.
        if ((command.op === 'seekSource' || command.op === 'playSource') && result.sourceReady === false) this.readStreams()
        if ((command.op === 'inspect' || command.op === 'play' || command.op === 'fade') &&
            this.nextOutputFrame !== undefined) {
          this.send({ type: 'reply', serial, result, renderCursor: {
            outputFrame: this.nextOutputFrame, sourcePosition: this.mixer.sourcePosition(command.id),
          } })
        } else this.send({ type: 'reply', serial, result })
        this.readStreams()
      } catch (error) {
        this.send({
          type: 'reply',
          serial,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }
  }
  private send(message: AudioMessage): void {
    this.port.postMessage(message)
  }
  private readStreams(): void {
    for (const request of this.mixer.takeStreamRequests()) this.send({ type: 'streamRead', request })
  }
  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [left, right] = outputs[0] ?? []
    if (!left || !right) return true
    for (const event of this.mixer.render(left, right)) this.send({ type: 'event', event })
    this.nextOutputFrame = currentFrame + left.length
    this.readStreams()
    this.peak = Math.max(this.peak, this.mixer.peak)
    this.maximum = Math.max(this.maximum, this.peak)
    // The mixer clock freezes during pause; telemetry still needs to report
    // the silent output quanta instead of leaving the previous peak on screen.
    this.processedFrames += left.length
    if (this.processedFrames - this.lastStats >= sampleRate / 4) {
      this.lastStats = this.processedFrames
      const streams = this.mixer.inspectStreams()
      this.send({
        type: 'stats',
        frames: this.mixer.frames,
        peak: this.peak,
        maxPeak: this.maximum,
        streamVoices: streams.voices,
        streamBytes: streams.bytes,
        streamPending: streams.pending,
        streamReservedBytes: streams.reservedBytes,
      })
      this.peak = 0
    }
    return true
  }
}
registerProcessor('krkr2-mixer', KrkrMixerProcessor)
