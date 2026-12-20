import type { RasterGlyph, TextPixels } from '../ports/graphics.ts'
export interface GlyphMask {
  width: number
  height: number
  left: number
  top: number
  coverage: Uint8Array
  /** Mapped TFT and resampled coverage use min(255, nativeLevel * 4). */
  native65?: boolean
}

/** 2.32stable LayerBitmapImpl draws only the BlackBox of each glyph.
 * Canvas also reserves the em box and a safety margin. Keep interior zeroes
 * (they participate in the opaque mask operation), but exclude that padding
 * before clipping or expanding a shadow. Supplied native boxes are exact. */
export function* rasterGlyph(raster: TextPixels | RasterGlyph): Generator<void, GlyphMask> {
  if ('coverage' in raster && !raster.padded) return raster
  const pixels = 'coverage' in raster ? raster.coverage : raster.data,
    stride = 'coverage' in raster ? 1 : 4, alpha = stride - 1
  let x0 = 0, y0 = 0, x1 = raster.width, y1 = raster.height
  if (raster.padded) {
    x0 = raster.width
    y0 = raster.height
    x1 = y1 = 0
    for (let y = 0, i = 0; y < raster.height; y++) {
      for (let x = 0; x < raster.width; x++, i++) {
        if ((i & 4095) === 0) yield
        if (!pixels[i * stride + alpha]) continue
        x0 = Math.min(x0, x)
        y0 = Math.min(y0, y)
        x1 = Math.max(x1, x + 1)
        y1 = y + 1
      }
    }
    if (!y1) return { width: 0, height: 0, left: 0, top: 0, coverage: new Uint8Array() }
  }
  const width = x1 - x0, height = y1 - y0, coverage = new Uint8Array(width * height)
  for (let y = y0, i = 0; y < y1; y++) {
    let src = (y * raster.width + x0) * stride + alpha
    for (let x = x0; x < x1; x++, src += stride) {
      coverage[i++] = pixels[src]!
      if ((i & 4095) === 0) yield
    }
  }
  return { width, height, left: (raster.left ?? 0) + x0, top: (raster.top ?? 0) + y0, coverage }
}

const decode65 = (value: number) => value === 255 ? 64 : value >>> 2
const encode65 = (level: number) => Math.min(255, level * 4)

/** LayerBitmapImpl's Resample4/8 start at the monochrome black box,
 * before applying the shadow. Missing samples along the right and bottom
 * edges stay unlit. Signed bearings divide toward zero. */
export function* resampleGlyph(mask: GlyphMask, scale: 4 | 8): Generator<void, GlyphMask> {
  const width = Math.ceil(mask.width / scale), height = Math.ceil(mask.height / scale),
    coverage = new Uint8Array(width * height), weight = scale === 4 ? 4 : 1
  for (let y = 0; y < height; y++) {
    const bottom = Math.min(mask.height, (y + 1) * scale)
    for (let x = 0; x < width; x++) {
      if (((y * width + x) & 127) === 0) yield
      const right = Math.min(mask.width, (x + 1) * scale)
      let count = 0
      for (let sy = y * scale; sy < bottom; sy++) {
        const row = sy * mask.width
        for (let sx = x * scale; sx < right; sx++) if (mask.coverage[row + sx]! >= 128) count++
      }
      coverage[y * width + x] = encode65(count * weight)
    }
  }
  return { width, height, left: Math.trunc(mask.left / scale) || 0, top: Math.trunc(mask.top / scale) || 0,
    coverage, native65: true }
}

export function* colorGlyph(mask: GlyphMask, color: number): Generator<void, TextPixels> {
  const data = new Uint8Array(mask.coverage.length * 4)
  for (let i = 0; i < mask.coverage.length; i++) {
    data[i * 4] = (color >>> 16) & 255
    data[i * 4 + 1] = (color >>> 8) & 255
    data[i * 4 + 2] = color & 255
    data[i * 4 + 3] = mask.coverage[i]!
    if ((i & 4095) === 0) yield
  }
  return { width: mask.width, height: mask.height, left: mask.left, top: mask.top, data }
}

const shadowWorkLimit = 64 * 1024 * 1024
type ShadowTap = { x: number; y: number; amount: number }

function* shadowFilter(radius: number, level: number, maximum: number): Generator<void, ShadowTap[]> {
  const taps: ShadowTap[] = []
  let sum = 0
  for (let y = -radius; y <= radius; y++) {
    for (let x = -radius; x <= radius; x++) {
      const a = Math.max(Math.abs(x), Math.abs(y)),
        b = Math.min(Math.abs(x), Math.abs(y)),
        t = b + (b >> 1),
        distance = a - (a >> 5) - (a >> 7) + (t >> 2) + (t >> 6)
      if (distance > radius) continue
      const weight = radius - distance + 1
      taps.push({ x: x + radius, y: y + radius, amount: weight })
      sum += weight
    }
    if ((y + radius) % 32 === 31) yield
  }
  // Normalize against the complete footprint, including offsets whose
  // contribution rounds to zero even at full coverage.
  const scale = Math.floor(262144 / (sum || 1))
  let count = 0
  for (const tap of taps) {
    tap.amount = (tap.amount * scale * level) >> 8
    if ((tap.amount * maximum) >> 18) taps[count++] = tap
  }
  taps.length = count
  return taps
}

/** A constant run of ink adds the same integer to an entire interval for
 * each offset. Schedule its two ends and sum each output row only once.
 * All terms are nonnegative, so saturating the final sum is exact. */
function* shadowRuns(
  mask: GlyphMask,
  taps: ShadowTap[],
  radius: number,
  width: number,
  coverage: Uint8Array,
): Generator<void, void> {
  const stride = width + 1, rows = radius * 2 + 1,
    changes = new Int32Array(rows * stride),
    height = mask.height + 2 * radius
  // Count the input scan, the output scan and each pair of range updates.
  // A fragmented glyph can still exceed the work budget.
  let remaining = Math.floor((shadowWorkLimit - mask.coverage.length - coverage.length) / 2)
  // For faint ink, stop on the first zero instead of visiting the rest.
  taps.sort((a, b) => b.amount - a.amount)
  for (let y = 0; y < height; y++) {
    if (y < mask.height) {
      const source = y * mask.width
      for (let x = 0; x < mask.width;) {
        const start = x, value = mask.coverage[source + x++]!
        while (x < mask.width && mask.coverage[source + x] === value) x++
        const ink = mask.native65 ? decode65(value) : value
        if (!ink) continue
        for (const tap of taps) {
          const add = (ink * tap.amount) >> 18
          if (!add) break
          if (--remaining < 0) throw new Error('Glyph shadow work exceeds 64 million samples')
          const at = ((y + tap.y) % rows) * stride + tap.x
          changes[at + start] += add
          changes[at + x] -= add
          if ((remaining & 2047) === 0) yield
        }
      }
    }
    // Offsets are nonnegative, so later source rows cannot affect this
    // row. Recycle its storage, including the end marker at width.
    const from = (y % rows) * stride, dest = y * width
    let sum = 0
    for (let x = 0; x < width; x++) {
      sum += changes[from + x]!
      coverage[dest + x] = mask.native65 ? encode65(sum) : Math.min(255, sum)
    }
    changes.fill(0, from, from + stride)
    yield
  }
}

/** Native character blur: integer radial weights and saturating additions. */
export function* shadowGlyph(
  mask: GlyphMask,
  level: number,
  signedWidth: number,
): Generator<void, GlyphMask> {
  if (level === 255 && signedWidth === 0) return mask
  const radius = Math.abs(signedWidth)
  if (!radius) {
    const coverage = new Uint8Array(mask.coverage.length)
    for (let i = 0; i < coverage.length; i++) {
      const value = mask.coverage[i]!
      coverage[i] = mask.native65 ? encode65((decode65(value) * level) >> 8) : Math.min(255, (value * level) >> 8)
      if ((i & 4095) === 4095) yield
    }
    return { ...mask, coverage }
  }
  const width = mask.width + radius * 2,
    height = mask.height + radius * 2,
    coverage = new Uint8Array(width * height),
    taps = yield* shadowFilter(radius, level, mask.native65 ? 64 : 255)
  if (taps.length * mask.coverage.length > shadowWorkLimit) {
    yield* shadowRuns(mask, taps, radius, width, coverage)
  } else {
    for (const { x, y, amount } of taps) {
      for (let sy = 0; sy < mask.height; sy++) {
        const src = sy * mask.width,
          dest = (y + sy) * width + x
        for (let sx = 0; sx < mask.width; sx++) {
          const value = mask.coverage[src + sx]!, existing = coverage[dest + sx]!
          coverage[dest + sx] = mask.native65
            ? encode65(decode65(existing) + ((decode65(value) * amount) >> 18))
            : Math.min(255, existing + ((value * amount) >> 18))
        }
        yield
      }
    }
  }
  return { width, height, left: mask.left - signedWidth, top: mask.top - signedWidth, coverage,
    ...(mask.native65 && { native65: true }) }
}
