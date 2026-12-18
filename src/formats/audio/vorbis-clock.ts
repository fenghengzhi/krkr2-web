export interface VorbisSpan {
  position: number
  count: number
  /** Offset of the first output frame, in 1/outputRate input samples. */
  phase: number
}

function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b]
  return a
}

/** A Wave buffer exposes one frequency and one samplePosition to TJS.
 * Use the highest participating rate to preserve every nonempty section.
 * The page scan limits the number of rates to 256. A common integer time
 * base keeps even very short sections from accumulating rounding errors. */
export function vorbisClock(links: readonly { rate: number; samples: number }[]) {
  let ticks = 1n, rate = 0
  for (const link of links) {
    if (!Number.isInteger(link.rate) || link.rate < 1000 || link.rate > 384000 ||
        !Number.isSafeInteger(link.samples) || link.samples < 0) throw new Error('Invalid Vorbis duration or rate')
    if (!link.samples) continue
    const frequency = BigInt(link.rate)
    ticks = ticks / gcd(ticks, frequency) * frequency
    rate = Math.max(rate, link.rate)
  }
  if (!rate) throw new Error('Vorbis stream has no playable samples')
  const step = ticks / BigInt(rate), spans: VorbisSpan[] = []
  let end = 0n, position = 0n
  for (const link of links) {
    if (!link.samples) { spans.push({ position: Number(position), count: 0, phase: 0 }); continue }
    const frequency = BigInt(link.rate)
    // The carry is always less than one output interval. Only the filter
    // phase is quantized (32 binary fraction bits); boundaries stay exact.
    const carry = position * step - end
    const phase = Number(((carry * frequency) << 32n) / step) / 0x100000000
    end += BigInt(link.samples) * (ticks / frequency)
    const next = (end + step - 1n) / step
    if (next > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Vorbis duration exceeds the sample range')
    spans.push({ position: Number(position), count: Number(next - position), phase })
    position = next
  }
  return { rate, samples: Number(position), spans }
}
