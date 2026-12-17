import type { LoopInfo } from '../../engine/ports/audio.ts'
import { OwnedPcmSource, PcmSourceContext } from './pcm-source.ts'

export interface AdpcmWaveFormat {
  codec: 'IMA' | 'Microsoft ADPCM'
  channels: number
  sampleRate: number
  align: number
  samplesPerBlock: number
  blockFrames(length: number): number
  decode(bytes: Uint8Array): Float32Array[]
}

/** Each ADPCM block supplies fresh predictor state. A seek can begin in any
 * block without decoding its predecessors or retaining a whole PCM track. */
export class AdpcmWavePcmSource extends OwnedPcmSource {
  private cached?: { block: number; data: Float32Array[] }
  constructor(context: PcmSourceContext, private readonly format: AdpcmWaveFormat,
    private readonly dataOffset: number, private readonly dataBytes: number, fact: number | undefined, loops: LoopInfo) {
    const complete = Math.floor(dataBytes / format.align), tail = dataBytes % format.align,
      capacity = complete * format.samplesPerBlock + (tail ? format.blockFrames(tail) : 0),
      sampleCount = fact || capacity
    if (sampleCount > capacity) throw new Error(`${format.codec} WAVE fact exceeds encoded samples`)
    super({ sampleRate: format.sampleRate, sampleCount, channels: format.channels, bits: 16, pcmEncoding: 's16', loops }, context)
  }
  protected async readFrames(position: number, frames: number): Promise<Float32Array[]> {
    const { channels, align, samplesPerBlock } = this.format,
      output = Array.from({ length: channels }, () => new Float32Array(frames))
    for (let written = 0; written < frames;) {
      const block = Math.floor((position + written) / samplesPerBlock), offset = (position + written) % samplesPerBlock
      if (this.cached?.block !== block) {
        const bytes = await this.context.read(this.dataOffset + block * align, Math.min(align, this.dataBytes - block * align))
        this.cached = { block, data: this.format.decode(bytes) }
      }
      const data = this.cached.data, count = Math.min(frames - written, data[0]!.length - offset)
      if (count <= 0) throw new Error('Incomplete ADPCM WAVE block')
      for (let channel = 0; channel < channels; channel++) output[channel]!.set(data[channel]!.subarray(offset, offset + count), written)
      written += count
    }
    return output
  }
  protected override async dispose(): Promise<void> { this.cached = undefined }
}
