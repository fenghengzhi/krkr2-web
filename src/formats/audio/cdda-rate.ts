import { pcmSourceLimits, type PcmSource, type PcmSourceContext } from './pcm-source.ts'

export const cdRate = 44100

/** Convert one recorded extent of a mixed-rate CUE to the CD sample clock.
 * Each read derives the input position from the requested track position.
 * Seeking, pausing or changing the page size cannot accumulate phase error. */
export class CddaRateConverter {
  private readonly rate: number
  private readonly initialPhase: number
  private readonly cutoff: number
  private readonly radius: number
  private readonly phases = new Map<number, Float64Array>()
  private tail?: { start: number; planes: Float32Array[] }
  constructor(private readonly decoder: PcmSource, private readonly offset: number, private readonly length: number, startFrame: number) {
    this.rate = decoder.info.sampleRate
    // A 75 Hz INDEX can fall between two samples of a rip, e.g. 32 kHz.
    // offset is the preceding whole sample, phase is in units of 1/44100.
    this.initialPhase = (startFrame % 75 * this.rate % 75) * (cdRate / 75)
    this.cutoff = Math.min(1, cdRate / this.rate)
    this.radius = Math.ceil(16 / this.cutoff)
  }
  framesToEnd(): number {
    return Math.max(1, Math.floor(this.length / this.rate) * cdRate +
      Math.floor((this.length % this.rate * cdRate - this.initialPhase) / this.rate))
  }
  private center(position: number): number {
    return Math.floor(position / cdRate) * this.rate + Math.floor((position % cdRate * this.rate + this.initialPhase) / cdRate)
  }
  // Normalized Blackman-windowed sinc. Reduce the cutoff before downsampling
  // and extend the nearest sample at both INDEX boundaries, never another song.
  private weights(phase: number): Float64Array {
    const cached = this.phases.get(phase)
    if (cached) return cached
    const result = new Float64Array(2 * this.radius)
    let sum = 0
    for (let i = 0; i < result.length; i++) {
      const x = Math.PI * (i + 1 - this.radius - phase / cdRate),
        window = .42 + .5 * Math.cos(x / this.radius) + .08 * Math.cos(2 * x / this.radius),
        value = window * (x === 0 ? this.cutoff : Math.sin(x * this.cutoff) / x)
      result[i] = value
      sum += value
    }
    for (let i = 0; i < result.length; i++) result[i] /= sum
    // 48 kHz needs 147 phases and 32 kHz needs 441. Bound uncommon rates
    // by both phase count and 256 KiB of coefficients per recorded extent.
    if (this.phases.size < 512 && (this.phases.size + 1) * result.byteLength <= 256 * 1024)
      this.phases.set(phase, result)
    return result
  }
  private async range(first: number, end: number, context: PcmSourceContext) {
    const tail = this.tail, count = end - first, skip = tail ? first - tail.start : -1,
      retained = tail && skip >= 0 ? Math.max(0, Math.min(count, tail.planes[0]!.length - skip)) : 0
    if (retained === count) return tail!.planes.map(plane => plane.subarray(skip, skip + count))
    const input = await this.decoder.read(this.offset + first + retained, count - retained)
    context.assertOpen()
    if (input.length !== this.decoder.info.channels || input.some(plane => plane.length !== count - retained))
      throw new Error('Truncated CDDA rate conversion input')
    const planes = !retained ? input : input.map((plane, channel) => {
      const joined = new Float32Array(count)
      joined.set(tail!.planes[channel]!.subarray(skip, skip + retained))
      joined.set(plane, retained)
      return joined
    })
    // Preserve just the filter overlap. A following page should continue a
    // compressed decoder, not repeatedly seek backwards through its stream.
    const keep = Math.min(count, 2 * this.radius)
    this.tail = { start: end - keep, planes: planes.map(plane => plane.slice(-keep)) }
    return planes
  }
  async read(position: number, frames: number, context: PcmSourceContext): Promise<Float32Array[]> {
    const output = Array.from({ length: this.decoder.info.channels }, () => new Float32Array(frames)),
      limit = Math.min(4096, Math.floor((pcmSourceLimits.readFrames - 2 * this.radius - 1) * cdRate / this.rate))
    for (let done = 0; done < frames;) {
      const start = position + done, count = Math.min(limit, frames - done),
        first = Math.max(0, this.center(start) + 1 - this.radius),
        end = Math.min(this.length, this.center(start + count - 1) + this.radius + 1)
      if (first >= end || end - first > pcmSourceLimits.readFrames) throw new Error('Invalid CDDA resampling window')
      const planes = await this.range(first, end, context)
      for (let i = 0; i < count; i++) {
        if (i % 256 === 0) await context.checkpoint()
        const at = start + i, center = this.center(at) - first,
          phase = (at % cdRate * this.rate + this.initialPhase) % cdRate
        if (phase === 0 && this.cutoff === 1) {
          for (let channel = 0; channel < planes.length; channel++)
            output[channel]![done + i] = planes[channel]![Math.min(center, end - first - 1)]!
          continue
        }
        const weights = this.weights(phase)
        for (let channel = 0; channel < planes.length; channel++) {
          const plane = planes[channel]!
          let sample = 0
          for (let j = 0; j < weights.length; j++) {
            const index = center + j + 1 - this.radius
            sample += plane[Math.min(plane.length - 1, Math.max(0, index))]! * weights[j]!
          }
          output[channel]![done + i] = sample
        }
      }
      done += count
    }
    return output
  }
}
