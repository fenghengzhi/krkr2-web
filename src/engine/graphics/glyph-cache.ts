import type { GlyphMask } from './glyph.ts'

export interface CharacterRaster {
  mask: GlyphMask
  dx: number
  dy: number
}

// LayerBitmapImpl.cpp keeps up to 1300 character images, including blurs.
// A separate byte cap bounds the cost of large outlines and long family names.
const maxBytes = 8 * 1024 * 1024
export class GlyphCache {
  private readonly entries = new Map<string, { raster: CharacterRaster; bytes: number }>()
  private bytes = 0
  private revision?: number
  private maxEntries = 1300

  useLowMemory(): void {
    this.clear()
    this.maxEntries = 100
  }

  clear(): void {
    this.entries.clear()
    this.bytes = 0
  }
  useRevision(revision: number): void {
    if (revision === this.revision) return
    this.clear()
    this.revision = revision
  }
  /** Check an entire call, including its optional blur, before promoting
   * any of its entries. Misses must leave the eviction order unchanged. */
  peek(key: string, revision: number): CharacterRaster | undefined {
    if (revision === this.revision) return this.entries.get(key)?.raster
  }
  get(key: string): CharacterRaster | undefined {
    const item = this.entries.get(key)
    if (!item) return
    this.entries.delete(key)
    this.entries.set(key, item)
    return item.raster
  }
  put(key: string, { mask, dx, dy }: CharacterRaster): void {
    const bytes = mask.coverage.byteLength + key.length * 2
    if (bytes > maxBytes || this.entries.has(key)) return
    while (this.entries.size >= this.maxEntries || this.bytes + bytes > maxBytes) {
      const [oldest, entry] = this.entries.entries().next().value!
      this.entries.delete(oldest)
      this.bytes -= entry.bytes
    }
    // A backend may use a temporary view into a much larger allocation.
    // Keep only owned coverage. Color, drawing position and opacity belong
    // to the current Layer call and are never stored here.
    const { width, height, left, top, native65 } = mask
    this.entries.set(key, { bytes, raster: { dx, dy, mask: { width, height, left, top, native65,
      coverage: new Uint8Array(mask.coverage) } } })
    this.bytes += bytes
  }
}
