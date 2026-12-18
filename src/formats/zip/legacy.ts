// PKWARE APPNOTE 5.1–5.3. These ZIP methods have no end marker. Check
// both the output size and the compressed byte boundary on the CRC pass.
import type { ByteSource } from '../../engine/ports/storage.ts'
import { CompressionError } from '../binary/compression-error.ts'
import { Alphabet, ZipBits } from './bitstream.ts'

type Check = () => void | Promise<void>
type Token = number | { distance: number; length: number }
const page = 65536, mask = page - 1

/** Reduce uses the previous *encoded* byte, including escape and distance
 * bytes, to select the next set. A one-element set still uses a one-bit index. */
function reducedTokens(input: ZipBits, factor: number): () => Token {
  const counts = new Uint8Array(256), widths = new Uint8Array(256), followers = new Uint8Array(256 * 32)
  for (let i = 255; i >= 0; i--) {
    const n = input.take(6)
    if (n > 32) input.invalid('oversized follower set')
    counts[i] = n
    widths[i] = n <= 1 ? n : 32 - Math.clz32(n - 1)
    for (let j = 0; j < n; j++) followers[i * 32 + j] = input.take(8)
  }
  let previous = 0
  const read = () => {
    const count = counts[previous]
    if (!count || input.take(1)) return previous = input.take(8)
    const index = input.take(widths[previous])
    if (index >= count) input.invalid('unknown follower')
    return previous = followers[previous * 32 + index]
  }
  const lenBits = 8 - factor, long = (1 << lenBits) - 1
  return () => {
    const value = read()
    if (value !== 0x90) return value
    const header = read()
    if (!header) return value
    let length = header & long
    if (length === long) length += read()
    return { distance: ((header >>> lenBits) << 8) + read() + 1, length: length + 3 }
  }
}

function tree(input: ZipBits, size: number) {
  const widths = new Uint8Array(size)
  let pos = 0
  for (let runs = input.take(8) + 1; runs; runs--) {
    const pair = input.take(8), end = pos + (pair >>> 4) + 1
    if (end > size) input.invalid('too many tree symbols')
    widths.fill((pair & 15) + 1, pos, end)
    pos = end
  }
  if (pos !== size) input.invalid('too few tree symbols')
  return new Alphabet(widths, 'implode', input.invalid)
}

function implodedTokens(input: ZipBits, flags: number): () => Token {
  const literal = flags & 4 ? tree(input, 256) : undefined,
    lengths = tree(input, 64), distances = tree(input, 64), lowBits = flags & 2 ? 7 : 6
  return () => {
    if (input.take(1)) return literal ? literal.decode(input) : input.take(8)
    const low = input.take(lowBits), high = distances.decode(input), code = lengths.decode(input)
    return { distance: (high << lowBits) + low + 1,
      length: (literal ? 3 : 2) + code + (code === 63 ? input.take(8) : 0) }
  }
}

/** Keep the preceding output page in place as the sliding dictionary.
 * Before the first output byte, both methods define a zero-filled history. */
async function* expand(input: ZipBits, size: number, method: number, flags: number, check: Check) {
  // Even 256 full follower sets fit in one input page.
  if (!input.ready(256 * (6 + 32 * 8) / 8)) await input.refill()
  const next = method === 6 ? implodedTokens(input, flags) : reducedTokens(input, method - 1)
  const history = new Uint8Array(page)
  let written = 0
  while (written < size) {
    // At most 4 nine-bit Reduce bytes, or 1 + 7 + 16 + 16 + 8 Implode bits.
    if (!input.ready(6)) await input.refill()
    const token = next()
    if (typeof token === 'number') {
      history[written++ & mask] = token
      if (!(written & mask)) { await check(); yield history.slice() }
      continue
    }
    if (token.length > size - written) input.invalid('match exceeds declared size')
    for (let left = token.length; left; left--) {
      history[written & mask] = history[(written - token.distance) & mask]
      if (!(++written & mask)) { await check(); yield history.slice() }
    }
  }
  input.finish()
  if (written & mask) { await check(); yield history.slice(0, written & mask) }
}

const limit = 1 << 13, escape = 256

/** Shrink clears only the leaves present when the control code is read.
 * Track child counts so repeated clears don't rescan all 8192 codes. */
class ShrinkDictionary {
  private readonly prefix = new Int16Array(limit).fill(-1)
  private readonly suffix = new Uint8Array(limit)
  private readonly children = new Uint16Array(limit)
  private readonly leaves = new Set<number>()
  private next = escape + 1
  readonly stack = new Uint8Array(limit)

  clear() {
    for (const leaf of [...this.leaves]) {
      this.leaves.delete(leaf)
      const parent = this.prefix[leaf]
      this.prefix[leaf] = -1
      if (parent > escape && --this.children[parent] === 0 && this.prefix[parent] >= 0)
        this.leaves.add(parent)
      this.next = Math.min(this.next, leaf)
    }
  }

  // A clear can remove the previous word. Keep its index as a prefix
  // even then: a later insertion can supply that prefix before it is used.
  word(code: number, previous: number, first: number, input: ZipBits): number {
    const slot = this.next
    if (previous >= 0 && slot < limit) {
      this.prefix[slot] = previous
      // The next word can itself contain the slot about to be assigned.
      this.suffix[slot] = first
      if (previous > escape && ++this.children[previous] === 1) this.leaves.delete(previous)
      if (!this.children[slot]) this.leaves.add(slot)
      do { this.next++ } while (this.next < limit && this.prefix[this.next] >= 0)
    }
    let at = limit
    while (code > escape) {
      if (this.prefix[code] < 0) input.invalid('unassigned dictionary code')
      if (at <= 1) input.invalid('cyclic dictionary prefix')
      this.stack[--at] = this.suffix[code]
      code = this.prefix[code]
    }
    if (previous >= 0 && slot < limit) this.suffix[slot] = code
    this.stack[--at] = code
    return at
  }
}

async function* unshrink(input: ZipBits, size: number, check: Check) {
  const dict = new ShrinkDictionary(), output = new Uint8Array(page)
  let written = 0, width = 9, previous = -1, first = 0
  while (written < size) {
    if (!input.ready(4)) await input.refill()
    const code = input.take(width)
    if (code === escape) {
      const action = input.take(width)
      if (action === 1 && width < 13) width++
      else if (action === 2) dict.clear()
      else input.invalid('invalid dictionary control')
      continue
    }
    let pos = dict.word(code, previous, first, input)
    if (limit - pos > size - written) input.invalid('word exceeds declared size')
    previous = code
    first = dict.stack[pos]
    while (pos < limit) {
      output[written++ & mask] = dict.stack[pos++]
      if (!(written & mask)) { await check(); yield output.slice() }
    }
  }
  input.finish()
  if (written & mask) { await check(); yield output.slice(0, written & mask) }
}

export function inflateLegacyZip(source: ByteSource, offset: number, length: number, check: Check,
  size: number, method: number, flags: number) {
  const name = method === 1 ? 'Shrink' : method === 6 ? 'Implode' : 'Reduce'
  const input = new ZipBits(source, offset, length, check, (reason) => {
    throw new CompressionError('inflate', 'Invalid ZIP ' + name + ' stream: ' + reason)
  })
  return method === 1 ? unshrink(input, size, check) : expand(input, size, method, flags, check)
}
