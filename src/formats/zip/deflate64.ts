// ZIP method 9 shares the block and Huffman formats of DEFLATE, but uses a
// 64 KiB dictionary, two additional distances and a 16-bit length at code 285.
import { Alphabet, ZipBits as Bits } from './bitstream.ts'
import type { ByteSource } from '../../engine/ports/storage.ts'
import { CompressionError } from '../binary/compression-error.ts'

const windowSize = 65536, mask = windowSize - 1
const lengthBases = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 3]
const lengthBits = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 16]
const codeLengthOrder = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]

function invalid(reason: string): never {
  throw new CompressionError('inflate', 'Invalid Deflate64 stream: ' + reason)
}

const fixed = {
  literal: new Alphabet(new Uint8Array(288).fill(8).fill(9, 144, 256).fill(7, 256, 280), 'literal', invalid),
  distance: new Alphabet(new Uint8Array(32).fill(5), 'distance', invalid),
}
function dynamic(input: Bits): typeof fixed {
  const literals = input.take(5) + 257, distances = input.take(5) + 1, count = input.take(4) + 4
  if (literals > 286) invalid('literal alphabet size')
  const widths = new Uint8Array(19)
  for (let i = 0; i < count; i++) widths[codeLengthOrder[i]] = input.take(3)
  const codes = new Alphabet(widths, 'codes', invalid), all = new Uint8Array(literals + distances)
  for (let at = 0; at < all.length;) {
    const code = codes.decode(input)
    if (code < 16) { all[at++] = code; continue }
    if (code === 16 && !at) invalid('missing previous code length')
    const n = code === 16 ? 3 + input.take(2) : code === 17 ? 3 + input.take(3) : 11 + input.take(7)
    if (at + n > all.length) invalid('code length repeat exceeds alphabet')
    all.fill(code === 16 ? all[at - 1] : 0, at, at + n)
    at += n
  }
  if (!all[256]) invalid('missing end of block')
  return { literal: new Alphabet(all.subarray(0, literals), 'literal', invalid), distance: new Alphabet(all.subarray(literals), 'distance', invalid) }
}

export async function* inflateDeflate64(source: ByteSource, start: number, size: number, check: () => void | Promise<void>) {
  const input = new Bits(source, start, size, check, invalid), history = new Uint8Array(windowSize)
  let written = 0, final = false
  while (!final) {
    await check()
    // The entire dynamic header fits in 512 bytes (at most 318 code lengths).
    if (!input.ready(512)) await input.refill()
    final = !!input.take(1)
    const type = input.take(2)
    if (type === 0) {
      input.align()
      let remaining = input.take(16)
      if ((remaining ^ input.take(16)) !== 0xffff) invalid('stored block length')
      if (!input.ready(remaining)) await input.refill()
      while (remaining) {
        const pos = written & mask, n = Math.min(remaining, windowSize - pos)
        history.set(input.bytes(n), pos)
        written += n; remaining -= n
        if (!(written & mask)) { await check(); yield history.slice() }
      }
      continue
    }
    if (type === 3) invalid('reserved block type')
    const { literal, distance } = type === 1 ? fixed : dynamic(input)
    for (;;) {
      // A length/distance pair needs at most 60 bits.
      if (!input.ready(8)) await input.refill()
      const sym = literal.decode(input)
      if (sym === 256) break
      if (sym < 256) {
        history[written++ & mask] = sym
        if (!(written & mask)) { await check(); yield history.slice() }
        continue
      }
      if (sym > 285) invalid('reserved length code')
      let length = lengthBases[sym - 257] + input.take(lengthBits[sym - 257])
      const slot = distance.decode(input), extra = slot < 4 ? 0 : (slot >>> 1) - 1
      const back = slot < 4 ? slot + 1 : ((2 + (slot & 1)) << extra) + 1 + input.take(extra)
      if (back > written) invalid('distance exceeds available history')
      while (length) {
        const pos = written & mask, n = Math.min(length, windowSize - pos)
        if (back === 1) history.fill(history[(pos - 1) & mask], pos, pos + n)
        else for (let i = pos; i < pos + n; i++) history[i] = history[(i - back) & mask]
        written += n; length -= n
        if (!(written & mask)) { await check(); yield history.slice() }
      }
    }
  }
  input.finish()
  if (written & mask) { await check(); yield history.slice(0, written & mask) }
}
