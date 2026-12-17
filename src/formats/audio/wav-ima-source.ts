import type { LoopInfo } from '../../engine/ports/audio.ts'
import { audioView, OwnedPcmSource, PcmSourceContext } from './pcm-source.ts'

export interface ImaWaveFormat { channels: number; sampleRate: number; align: number; samplesPerBlock: number }

/** The ordinary four-bit WAVE_FORMAT_DVI_ADPCM layout. This is a virtual-CD
 * reader, not an extension to the stock WaveSoundBuffer format dispatch. */
export function readImaWaveFormat(bytes: Uint8Array): ImaWaveFormat | undefined {
  if (bytes.length < 2 || audioView(bytes).getUint16(0, true) !== 0x11) return
  if (bytes.length < 20) throw new Error('Truncated IMA WAVE format')
  const view = audioView(bytes), channels = view.getUint16(2, true), sampleRate = view.getUint32(4, true),
    align = view.getUint16(12, true), bits = view.getUint16(14, true), samplesPerBlock = view.getUint16(18, true)
  if ((channels !== 1 && channels !== 2) || sampleRate < 1000 || sampleRate > 384000 || bits !== 4 ||
      view.getUint16(16, true) < 2 || align < 4 * channels || (align - 4 * channels) % (4 * channels) !== 0 ||
      samplesPerBlock !== 1 + (align - 4 * channels) * 2 / channels)
    throw new Error('Unsupported IMA WAVE block format')
  return { channels, sampleRate, align, samplesPerBlock }
}

// Standard IMA index and step tables. WAVE uses low nibble first, with four
// bytes per channel per group. Fixed reference: FFmpeg n5.1.9 adpcm.c,
// ADPCM_IMA_WAV and adpcm_ima_expand_nibble(..., shift=3), not the QuickTime
// shift/add rounding used by IMA4.
const indexChange = [-1, -1, -1, -1, 2, 4, 6, 8] as const
const steps = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45,
  50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307,
  337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552,
  1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484,
  7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385,
  24623, 27086, 29794, 32767] as const

function blockFrames(length: number, channels: number): number {
  if (length < 4 * channels) throw new Error('Incomplete IMA WAVE block header')
  // A short final packet can end with bytes that do not make a complete
  // channel group. FFmpeg's IMA_WAV sample count ignores that remainder.
  return 1 + Math.floor((length - 4 * channels) / (4 * channels)) * 8
}

function decodeBlock(bytes: Uint8Array, channels: number): Float32Array[] {
  const frames = blockFrames(bytes.length, channels), view = audioView(bytes),
    result = Array.from({ length: channels }, () => new Float32Array(frames))
  for (let channel = 0; channel < channels; channel++) {
    let predictor = view.getInt16(channel * 4, true), index = view.getUint16(channel * 4 + 2, true), frame = 1
    if (index > 88) throw new Error('Invalid IMA WAVE step index')
    const output = result[channel]!
    output[0] = predictor / 32768
    for (let group = 4 * channels; group + 4 * channels <= bytes.length; group += 4 * channels) {
      for (let byte = 0; byte < 4; byte++) for (let half = 0; half < 2; half++) {
        const code = (bytes[group + channel * 4 + byte]! >> (half * 4)) & 15,
          delta = ((2 * (code & 7) + 1) * steps[index]!) >> 3
        predictor = Math.max(-32768, Math.min(32767, predictor + (code & 8 ? -delta : delta)))
        index = Math.max(0, Math.min(88, index + indexChange[code & 7]!))
        output[frame++] = predictor / 32768
      }
    }
  }
  return result
}

/** Each block supplies its own predictor/index. Seeking therefore needs one
 * bounded block, with no replay or whole-track PCM allocation. */
export class ImaWavePcmSource extends OwnedPcmSource {
  private cached?: { block: number; data: Float32Array[] }
  constructor(context: PcmSourceContext, private readonly format: ImaWaveFormat,
    private readonly dataOffset: number, private readonly dataBytes: number, fact: number | undefined, loops: LoopInfo) {
    const complete = Math.floor(dataBytes / format.align), tail = dataBytes % format.align,
      capacity = complete * format.samplesPerBlock + (tail ? blockFrames(tail, format.channels) : 0),
      sampleCount = fact || capacity
    if (sampleCount > capacity) throw new Error('IMA WAVE fact exceeds encoded samples')
    super({ sampleRate: format.sampleRate, sampleCount, channels: format.channels, bits: 16, pcmEncoding: 's16', loops }, context)
  }
  protected async readFrames(position: number, frames: number): Promise<Float32Array[]> {
    const { channels, align, samplesPerBlock } = this.format,
      output = Array.from({ length: channels }, () => new Float32Array(frames))
    for (let written = 0; written < frames;) {
      const block = Math.floor((position + written) / samplesPerBlock), offset = (position + written) % samplesPerBlock
      if (this.cached?.block !== block) {
        const bytes = await this.context.read(this.dataOffset + block * align, Math.min(align, this.dataBytes - block * align))
        this.cached = { block, data: decodeBlock(bytes, channels) }
      }
      const data = this.cached.data, count = Math.min(frames - written, data[0]!.length - offset)
      for (let channel = 0; channel < channels; channel++) output[channel]!.set(data[channel]!.subarray(offset, offset + count), written)
      written += count
    }
    return output
  }
  protected override async dispose(): Promise<void> { this.cached = undefined }
}
