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
/** Native character blur: integer radial weights and saturating additions. */
export function* shadowGlyph(
  mask: GlyphMask,
  level: number,
  signedWidth: number,
): Generator<void, GlyphMask> {
  if (level === 255 && signedWidth === 0) return mask
  const radius = Math.abs(signedWidth)
  if (!radius) {
    const coverage = Uint8Array.from(mask.coverage, (value) => mask.native65
      ? encode65((decode65(value) * level) >> 8)
      : Math.min(255, (value * level) >> 8))
    return { ...mask, coverage }
  }
  const width = mask.width + radius * 2,
    height = mask.height + radius * 2,
    coverage = new Uint8Array(width * height),
    weights: { x: number; y: number; weight: number }[] = []
  let sum = 0
  for (let y = -radius; y <= radius; y++)
    for (let x = -radius; x <= radius; x++) {
      const a = Math.max(Math.abs(x), Math.abs(y)),
        b = Math.min(Math.abs(x), Math.abs(y)),
        t = b + (b >> 1),
        distance = a - (a >> 5) - (a >> 7) + (t >> 2) + (t >> 6)
      if (distance <= radius) {
        const weight = radius - distance + 1
        weights.push({ x, y, weight })
        sum += weight
      }
    }
  if (weights.length * mask.coverage.length > 64 * 1024 * 1024)
    throw new Error('Glyph shadow work exceeds 64 million samples')
  const scale = Math.floor(262144 / (sum || 1))
  for (const { x, y, weight } of weights) {
    const amount = (weight * scale * level) >> 8
    for (let sy = 0; sy < mask.height; sy++) {
      const src = sy * mask.width,
        dest = (y + sy + radius) * width + x + radius
      for (let sx = 0; sx < mask.width; sx++)
        if (mask.native65) {
          const value = mask.coverage[src + sx]!, existing = coverage[dest + sx]!
          coverage[dest + sx] = encode65(decode65(existing) + ((decode65(value) * amount) >> 18))
        } else coverage[dest + sx] = Math.min(255, coverage[dest + sx]! + ((mask.coverage[src + sx]! * amount) >> 18))
      yield
    }
  }
  return { width, height, left: mask.left - signedWidth, top: mask.top - signedWidth, coverage,
    ...(mask.native65 && { native65: true }) }
}
