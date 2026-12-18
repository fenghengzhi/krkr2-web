import { PcmRateConverter } from './pcm-rate.ts'
import type { PcmSource } from './pcm-source.ts'

export const cdRate = 44100

/** A 75 Hz INDEX can fall between two input samples. The offset is the
 * preceding whole sample and the remaining phase uses units of 1/44100. */
export class CddaRateConverter extends PcmRateConverter {
  constructor(decoder: PcmSource, offset: number, length: number, startFrame: number) {
    const phase = (startFrame % 75 * decoder.info.sampleRate % 75) * (cdRate / 75)
    super(decoder, offset, length, cdRate, phase)
  }
}
