import { audioView } from './pcm-source.ts'
import type { AdpcmWaveFormat } from './wav-adpcm-source.ts'

// Microsoft Multimedia Data Standards Update (1994), pp. 22–26. The seven
// leading signed 8.8 coefficient pairs have fixed indices. Encoders can
// append more pairs, addressable by the block's one-byte predictor.
const preset = [256, 0, 512, -256, 0, 0, 192, 64, 240, 0, 460, -208, 392, -232] as const
const adaptation = [230, 230, 230, 230, 307, 409, 512, 614, 768, 614, 512, 409, 307, 230, 230, 230] as const
const maxDelta = Math.floor(0x7fffffff / 768) // FFmpeg n5.1.9 adpcm_ms_expand_nibble
export const maxMsAdpcmFormatSize = 22 + 256 * 4

export function readMsAdpcmFormat(bytes: Uint8Array, formatSize: number): AdpcmWaveFormat | undefined {
  if (bytes.length < 2 || audioView(bytes).getUint16(0, true) !== 2) return
  if (bytes.length < 22) throw new Error('Truncated Microsoft ADPCM WAVE format')
  const view = audioView(bytes), channels = view.getUint16(2, true), sampleRate = view.getUint32(4, true),
    align = view.getUint16(12, true), bits = view.getUint16(14, true), extra = view.getUint16(16, true),
    samplesPerBlock = view.getUint16(18, true), pairs = view.getUint16(20, true)
  if ((channels !== 1 && channels !== 2) || sampleRate < 1000 || sampleRate > 384000 || bits !== 4 ||
      samplesPerBlock < 2 || align !== channels * 7 + Math.ceil((samplesPerBlock - 2) * channels / 2))
    throw new Error('Unsupported Microsoft ADPCM WAVE block format')
  if (pairs < 7 || pairs > 256 || extra !== 4 + pairs * 4 || formatSize !== 18 + extra || bytes.length < formatSize)
    throw new Error('Invalid Microsoft ADPCM WAVE coefficient table size')
  const coefficients = Int16Array.from({ length: pairs * 2 }, (_, i) => view.getInt16(22 + i * 2, true))
  if (!preset.every((value, i) => coefficients[i] === value))
    throw new Error('Invalid Microsoft ADPCM WAVE preset coefficients')
  const blockFrames = (length: number) => {
    if (length < channels * 7) throw new Error('Incomplete Microsoft ADPCM WAVE block header')
    // An odd number of mono samples leaves a single unused low nibble.
    return Math.min(samplesPerBlock, 2 + (length - channels * 7) * 2 / channels)
  }
  return { codec: 'Microsoft ADPCM', channels, sampleRate, align, samplesPerBlock, blockFrames,
    decode: block => decodeBlock(block, channels, coefficients, blockFrames(block.length)) }
}

function decodeBlock(bytes: Uint8Array, channels: number, coefficients: Int16Array, frames: number): Float32Array[] {
  const view = audioView(bytes)
  return Array.from({ length: channels }, (_, channel) => {
    const index = bytes[channel]! * 2
    if (index >= coefficients.length) throw new Error('Invalid Microsoft ADPCM WAVE predictor')
    const first = coefficients[index]!, second = coefficients[index + 1]!, plane = new Float32Array(frames)
    let delta = view.getInt16(channels + 2 * channel, true),
      newer = view.getInt16(3 * channels + 2 * channel, true), older = view.getInt16(5 * channels + 2 * channel, true)
    if (delta < 0) throw new Error('Invalid Microsoft ADPCM WAVE delta')
    plane[0] = older / 32768
    plane[1] = newer / 32768
    // Mono takes successive high/low nibbles. Stereo takes high for left,
    // low for right. Signed prediction divides toward zero, including below 0.
    for (let i = 2, nibble = channel; i < frames; i++, nibble += channels) {
      const packed = bytes[7 * channels + (nibble >> 1)]!, code = nibble & 1 ? packed & 15 : packed >> 4,
        predicted = Math.trunc((newer * first + older * second) / 256),
        next = predicted + delta * (code >= 8 ? code - 16 : code)
      older = newer
      newer = Math.max(-32768, Math.min(32767, next))
      plane[i] = newer / 32768
      delta = Math.max(16, Math.min(maxDelta, Math.floor(delta * adaptation[code]! / 256)))
    }
    return plane
  })
}
