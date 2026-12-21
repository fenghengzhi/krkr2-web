import type { Pixels, Rect } from '../ports/graphics.ts'

/** A layer owns its dimensions and a reference to the pixel allocation.
 * Only assigned images need a first-write check against other live layers. */
export type CheckImageShare = (data: Uint8Array, writer: ImagePlane) => boolean
// A raw mutable view may outlive the call that borrowed it. Preserve that
// owner's writes while keeping future assigned images isolated.
const mutableViews = new WeakSet<Uint8Array>()
export class ImagePlane {
  protected storage: Pixels
  private checkShare?: CheckImageShare
  constructor(width: number, height: number, data: Uint8Array) {
    this.storage = { width, height, data }
  }
  get width(): number { return this.storage.width }
  get height(): number { return this.storage.height }
  get bytes(): number { return this.storage.data.length }
  get hasMutableView(): boolean { return mutableViews.has(this.storage.data) }
  /** Resolving an assignment may have to check the budget and copy the plane. */
  get needsShareCheck(): boolean { return !!this.checkShare }
  protected expose() {
    this.independ()
    mutableViews.add(this.storage.data)
    return this.storage
  }
  protected shareWith(other: ImagePlane, check: CheckImageShare): void {
    if (this.hasMutableView) {
      other.storage = { ...this.storage, data: this.storage.data.slice() }
      return
    }
    other.storage = this.storage
    other.checkShare = this.checkShare = check
  }
  independ(copy = true): boolean {
    if (!this.checkShare) return false
    const { data } = this.storage
    const shared = this.checkShare(data, this)
    if (shared) this.storage = { ...this.storage, data: copy ? data.slice() : new Uint8Array(data.length) }
    this.checkShare = undefined
    return shared
  }

  /** Both rectangles are already clipped. Read each source byte as it was
   * before the transfer, even when scrolling within a single allocation. */
  protected transferRows(
    source: Pixels, sx: number, sy: number, target: Rect, pixelBytes: 1 | 4,
    write?: (dest: Uint8Array, to: number, input: Uint8Array, from: number) => void,
  ): void {
    this.independ()
    const dest = this.storage.data, step = this.width * pixelBytes,
      start = target.y * step + target.x * pixelBytes,
      bytes = target.width * pixelBytes, rows = target.height
    let input = source.data, stride = source.width * pixelBytes,
      first = sy * stride + sx * pixelBytes
    const delta = dest.byteOffset + start - (input.byteOffset + first),
      overlap = dest.buffer === input.buffer && delta < (rows - 1) * stride + bytes &&
        -delta < (rows - 1) * step + bytes

    // A caller may supply a differently shaped view of the same buffer.
    // In that case neither traversal direction is necessarily safe.
    if (overlap && stride !== step) {
      const region = new Uint8Array(bytes * rows)
      for (let y = 0; y < rows; y++) {
        const at = first + y * stride
        region.set(input.subarray(at, at + bytes), y * bytes)
      }
      input = region
      first = 0
      stride = bytes
    }
    // Paired blend kernels must keep their left-to-right alignment. Only
    // overlapping pixels on the same row need temporary storage for them.
    const inPlace = input.buffer === dest.buffer && overlap,
      reverse = inPlace && delta > 0,
      row = write && inPlace && Math.abs(delta) < bytes ? new Uint8Array(bytes) : undefined
    for (let i = 0; i < rows; i++) {
      const y = reverse ? rows - i - 1 : i, from = first + y * stride, to = start + y * step
      if (!write) {
        if (input === dest) dest.copyWithin(to, from, from + bytes)
        else dest.set(input.subarray(from, from + bytes), to)
      } else if (row) {
        row.set(input.subarray(from, from + bytes))
        write(dest, to, row, 0)
      } else write(dest, to, input, from)
    }
  }
}
