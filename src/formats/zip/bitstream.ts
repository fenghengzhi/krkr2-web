import type { ByteSource } from '../../engine/ports/storage.ts'

/** Low bits first, one bounded refill per input page. Decoders request
 * enough lookahead for one complete operation before consuming it. */
export class ZipBits {
  private loaded = 0
  private buffer: Uint8Array = new Uint8Array()
  private bit = 0
  constructor(private readonly source: ByteSource, private readonly start: number,
    private readonly length: number, private readonly check: () => void | Promise<void>,
    readonly invalid: (reason: string) => never) {}
  ready(bytes: number): boolean {
    return this.loaded === this.length || this.buffer.length * 8 - this.bit >= bytes * 8
  }
  async refill(): Promise<void> {
    const from = Math.floor(this.bit / 8), rest = this.buffer.subarray(from)
    await this.check()
    const count = Math.min(65536, this.length - this.loaded)
    const bytes = await this.source.read(this.start + this.loaded, count)
    await this.check()
    if (bytes.length !== count) throw new Error('Short compressed ZIP source read')
    if (rest.length) {
      const joined = new Uint8Array(rest.length + count)
      joined.set(rest); joined.set(bytes, rest.length)
      this.buffer = joined
    } else this.buffer = bytes
    this.bit %= 8
    this.loaded += count
  }
  peek(n: number): number {
    const i = Math.floor(this.bit / 8)
    // Zero-extension is only for table lookup. take() checks the actual bits
    // consumed, including the final short end-of-block symbol.
    const word = (this.buffer[i] ?? 0) | ((this.buffer[i + 1] ?? 0) << 8) | ((this.buffer[i + 2] ?? 0) << 16)
    return (word >>> (this.bit % 8)) & ((1 << n) - 1)
  }
  drop(n: number): void {
    if (this.bit + n > this.buffer.length * 8) this.invalid('truncated code')
    this.bit += n
  }
  take(n: number): number {
    const value = this.peek(n)
    this.drop(n)
    return value
  }
  align() { this.bit = Math.ceil(this.bit / 8) * 8 }
  bytes(n: number): Uint8Array {
    const at = this.bit / 8
    if (at + n > this.buffer.length) this.invalid('truncated stored block')
    this.bit += n * 8
    return this.buffer.subarray(at, at + n)
  }
  finish() {
    if (this.loaded !== this.length || Math.ceil(this.bit / 8) !== this.buffer.length)
      this.invalid('unused compressed bytes')
  }
}

/** A short prefix table handles the usual codes. Longer ones use canonical
 * intervals, keeping even a 16-bit alphabet proportional to its size. */
export class Alphabet {
  private readonly complement: number
  private readonly count = new Uint16Array(17)
  private readonly first = new Uint16Array(17)
  private readonly offset = new Uint16Array(17)
  private readonly symbols: Uint16Array
  private readonly fast: Uint16Array
  private readonly fastBits: number
  private readonly max: number
  constructor(widths: Uint8Array, kind: 'codes' | 'literal' | 'distance' | 'implode', invalid: (reason: string) => never) {
    // Implode numbers same-width codes in reverse order. For a complete
    // tree these are exactly the complements of the usual canonical codes.
    this.complement = kind === 'implode' ? -1 : 0
    let max = 0
    for (const n of widths) if (n) { this.count[n]++; max = Math.max(max, n) }
    this.max = max
    this.fastBits = Math.min(9, max)
    this.fast = new Uint16Array(1 << this.fastBits)
    this.symbols = new Uint16Array(widths.length)
    if (!max && kind === 'distance') return // Literal-only blocks can omit all distances.
    let free = 1
    for (let n = 1; n <= max; n++) {
      free = 2 * free - this.count[n]
      if (free < 0) invalid('oversubscribed Huffman alphabet')
      this.first[n] = (this.first[n - 1] + this.count[n - 1]) * 2
      this.offset[n] = this.offset[n - 1] + this.count[n - 1]
    }
    if (free && (kind === 'codes' || kind === 'implode' || max !== 1)) invalid('incomplete Huffman alphabet')
    const next = this.offset.slice()
    for (let sym = 0; sym < widths.length; sym++) {
      const n = widths[sym]
      if (!n) continue
      const at = next[n]++, code = this.first[n] + at - this.offset[n]
      this.symbols[at] = sym
      if (n > this.fastBits) continue
      let reversed = 0
      for (let bit = 0; bit < n; bit++) reversed = (reversed << 1) | ((code >>> bit) & 1)
      for (let i = reversed; i < this.fast.length; i += 1 << n) this.fast[i] = (sym << 4) | n
    }
  }
  decode(input: ZipBits): number {
    const bits = input.peek(this.max) ^ this.complement, fast = this.fast[bits & (this.fast.length - 1)]
    if (fast) { input.drop(fast & 15); return fast >>> 4 }
    let code = 0
    for (let n = 1; n <= this.max; n++) {
      code = (code << 1) | ((bits >>> (n - 1)) & 1)
      const ordinal = code - this.first[n]
      if (n > this.fastBits && ordinal >= 0 && ordinal < this.count[n]) {
        input.drop(n)
        return this.symbols[this.offset[n] + ordinal]
      }
    }
    return input.invalid('unknown Huffman code')
  }
}
