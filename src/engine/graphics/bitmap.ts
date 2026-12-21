import type { Pixels, Rect } from '../ports/graphics.ts'
import { blendColor } from './color.ts'
import { blendPixel, blendOpacity, validateBlend } from './blend.ts'
import { blendAlphaRow } from './alpha-row.ts'
import { blendAdditiveRow } from './additive-row.ts'
import type { AffineRaster } from './affine.ts'
import { gammaTable, type GammaChannel } from './gamma.ts'
import { convertAlpha, grayscale } from './processing.ts'
import { ImagePlane, type CheckImageShare } from './image-plane.ts'
import { TvpError } from '../system/tvp-error.ts'
import { colorMap65Row } from './glyph-color.ts'

export const intersect = (a: Rect, b: Rect): Rect => {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  }
}
export const dimension = (value: number): number => {
  if (!Number.isInteger(value) || value < 0 || value > 4096)
    throw new Error('Bitmap dimensions must be integers between 0 and 4096')
  return value
}
const byte = (value: number) => Math.max(0, Math.min(255, Math.trunc(value)))

/** Layer.DrawText selects its face before the bitmap clamps opacity. */
export function textOpacity(face: number, value: number): number {
  if (face !== 0 && face !== 1 && face !== 4)
    throw new TvpError('TVPNotDrawableFaceType', ['drawText'], 'Text drawing requires dfAlpha, dfOpaque or dfAddAlpha')
  if (face === 4 && value < 0)
    throw new TvpError('TVPNegativeOpacityNotSupportedOnThisFace', [], 'Negative text opacity is not supported on dfAddAlpha')
  return Math.max(face === 0 ? -255 : 0, Math.min(255, Math.trunc(value)))
}

let nextRevision = 1

export class Bitmap extends ImagePlane {
  /** Borrow for rendering or as a blit source. Mutating callers use pixels. */
  get readPixels(): Pixels { return this.storage }
  get pixels(): Pixels { return this.expose() }
  writeBytes(bytes: Uint8Array, offset = 0): void {
    this.independ()
    this.storage.data.set(bytes, offset)
    this.touch()
  }
  /** Publish a completed colorRect as a single damage region and revision. */
  writeStrips(area: Rect, strips: readonly Uint8Array[]): void {
    const stride = area.width * 4
    if (![area.x, area.y, area.width, area.height].every(Number.isInteger) ||
        area.width <= 0 || area.height <= 0 || area.x < 0 || area.y < 0 ||
        area.x + area.width > this.width || area.y + area.height > this.height ||
        strips.some(strip => strip.length % stride) ||
        strips.reduce((size, strip) => size + strip.length, 0) !== area.height * stride)
      throw new Error('Invalid bitmap strip dimensions')
    this.independ()
    let y = area.y
    for (const strip of strips)
      for (let at = 0; at < strip.length; at += stride)
        this.storage.data.set(strip.subarray(at, at + stride), (y++ * this.width + area.x) * 4)
    this.touch(area)
  }
  clip: Rect
  /** Layer keeps its script-visible clip if a decoder recreates MainImage
   * and then fails. Native bitmap operations also clip to the new allocation.
   * Province and single-point operations have their own bounds checks. */
  get drawingClip(): Rect {
    const clip = this.clip
    if (clip.x >= 0 && clip.y >= 0 && clip.x + clip.width <= this.width && clip.y + clip.height <= this.height)
      return clip
    return intersect(clip, { x: 0, y: 0, width: this.width, height: this.height })
  }
  revision = nextRevision++
  private frameRevision?: number
  private damage?: Rect
  constructor(width: number, height: number, color = 0x00ffffff) {
    dimension(width)
    dimension(height)
    super(width, height, new Uint8Array(width * height * 4))
    this.clip = { x: 0, y: 0, width, height }
    this.fill(this.clip, color, 0, false)
  }
  touch(area?: Rect): void {
    this.revision = nextRevision++
    // Before a renderer has seen this bitmap there is nothing to patch.
    // Unknown writes, including an escaped mutable view, need a full upload.
    if (this.frameRevision === undefined) return
    if (!area || this.hasMutableView || (area.width === this.width && area.height === this.height)) {
      this.frameRevision = undefined
      this.damage = undefined
      return
    }
    const old = this.damage
    if (!old) this.damage = { ...area }
    else {
      const right = Math.max(old.x + old.width, area.x + area.width),
        bottom = Math.max(old.y + old.height, area.y + area.height)
      old.x = Math.min(old.x, area.x)
      old.y = Math.min(old.y, area.y)
      old.width = right - old.x
      old.height = bottom - old.y
    }
  }
  /** Each ordinary frame still carries the complete image. A skipped or
   * failed presentation leaves the GPU on an older revision, so it cannot
   * consume the next revision's rectangle as a standalone replacement. */
  frameUpdate(): { from: number; area: Rect } | undefined {
    const from = this.frameRevision, area = this.damage
    this.frameRevision = this.revision
    this.damage = undefined
    if (from !== undefined && area && !this.hasMutableView &&
        (area.width < this.width || area.height < this.height)) return { from, area }
  }
  share(check: CheckImageShare): Bitmap {
    const other = new Bitmap(0, 0)
    this.shareWith(other, check)
    other.resetClip()
    return other
  }
  resize(width: number, height: number, color = 0x00ffffff): void {
    const replacement = new Bitmap(width, height, color)
    const rows = Math.min(height, this.height),
      columns = Math.min(width, this.width)
    for (let y = 0; y < rows; y++)
      replacement.storage.data.set(
        this.storage.data.subarray(y * this.width * 4, (y * this.width + columns) * 4),
        y * width * 4,
      )
    this.storage = replacement.storage
    this.resetClip()
    this.touch()
  }
  resetClip(): void {
    this.clip = { x: 0, y: 0, width: this.width, height: this.height }
  }
  setClip(rect: Rect): void {
    if (!Object.values(rect).every(Number.isSafeInteger)) throw new Error('Invalid drawing clip')
    // Native SetClip clamps each far edge to its near edge. Negative extents
    // therefore produce an empty drawing area rather than an invalid size.
    this.clip = intersect(rect, { x: 0, y: 0, width: this.width, height: this.height })
  }
  private offset(x: number, y: number): number {
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      x >= this.width ||
      y >= this.height
    )
      throw new TvpError('TVPOutOfRectangle', [], 'Pixel is outside the image')
    return y * this.width + x
  }
  private writable(x: number, y: number): boolean {
    const c = this.clip
    return x >= c.x && y >= c.y && x < c.x + c.width && y < c.y + c.height
  }
  getPixel(x: number, y: number, plane: 'main' | 'mask'): number {
    const index = this.offset(x, y),
      data = this.storage.data
    return plane === 'mask'
      ? data[index * 4 + 3]!
      : data[index * 4]! * 65536 + data[index * 4 + 1]! * 256 + data[index * 4 + 2]!
  }
  setPixel(x: number, y: number, value: number, plane: 'main' | 'mask'): boolean {
    if (!this.writable(x, y)) return false
    const index = this.offset(x, y)
    this.independ()
    const data = this.storage.data
    if (plane === 'mask') data[index * 4 + 3] = value & 255
    else {
      data[index * 4] = (value >>> 16) & 255
      data[index * 4 + 1] = (value >>> 8) & 255
      data[index * 4 + 2] = value & 255
    }
    this.touch({ x, y, width: 1, height: 1 })
    return true
  }
  adjustGamma(channels: GammaChannel[], additive = false): void {
    if (channels.length !== 3) throw new Error('Gamma adjustment requires three channels')
    const area = this.drawingClip
    if (!area.width || !area.height) return
    const tables = channels.map(gammaTable)
    if (channels.every(({ gamma, floor, ceil }) => gamma === 1 && floor === 0 && ceil === 255))
      return
    this.independ()
    const data = this.storage.data
    for (let y = area.y; y < area.y + area.height; y++)
      for (let x = area.x; x < area.x + area.width; x++) {
        const offset = (y * this.width + x) * 4,
          alpha = data[offset + 3]!
        if (!alpha) continue
        for (let channel = 0; channel < 3; channel++) {
          const color = data[offset + channel]!,
            table = tables[channel]!
          if (!additive || alpha === 255) data[offset + channel] = table[color]!
          else {
            const scale = alpha + (alpha >> 7)
            if (color > alpha) data[offset + channel] = ((table[255]! * scale) >> 8) + color - alpha
            else {
              const reciprocal = Math.min(0x7fff, Math.floor(65536 / alpha))
              data[offset + channel] =
                (table[Math.min(255, (reciprocal * color) >> 8)]! * scale) >> 8
            }
          }
        }
      }
    this.touch(area)
  }
  fill(rect: Rect, color: number, face: number, holdAlpha: boolean): boolean {
    if (face === 3) throw new Error('Province drawing requires a ProvincePlane')
    const area = intersect(this.drawingClip, rect)
    if (!area.width || !area.height) return false
    this.independ()
    const data = this.storage.data
    for (let y = area.y; y < area.y + area.height; y++)
      for (let x = area.x; x < area.x + area.width; x++) {
        const index = y * this.width + x,
          p = index * 4
        if (face === 2) data[p + 3] = color & 255
        else {
          data[p] = (color >>> 16) & 255
          data[p + 1] = (color >>> 8) & 255
          data[p + 2] = color & 255
          if (face !== 1 || !holdAlpha) data[p + 3] = (color >>> 24) & 255
        }
      }
    this.touch(area)
    return true
  }
  copy(
    source: Bitmap,
    left: number,
    top: number,
    rect: Rect,
    face: number,
    holdAlpha = false,
  ): boolean {
    if (face === 3) throw new Error('Province copying requires a ProvincePlane')
    let target = intersect(this.drawingClip, { x: left, y: top, width: rect.width, height: rect.height })
    target = intersect(target, {
      x: left - rect.x,
      y: top - rect.y,
      width: source.width,
      height: source.height,
    })
    if (!target.width || !target.height) return false
    this.independ()
    const pixels = source === this ? source.storage.data.slice() : source.storage.data
    for (let y = target.y; y < target.y + target.height; y++)
      for (let x = target.x; x < target.x + target.width; x++) {
        const src = (y - top + rect.y) * source.width + x - left + rect.x,
          dst = y * this.width + x
        if (face === 2) this.storage.data[dst * 4 + 3] = pixels[src * 4 + 3]!
        else
          for (let c = 0; c < (face === 1 && holdAlpha ? 3 : 4); c++)
            this.storage.data[dst * 4 + c] = pixels[src * 4 + c]!
      }
    this.touch(target)
    return true
  }
  copyPixels(
    source: Pixels,
    left: number,
    top: number,
    rect: Rect,
    holdAlpha = false,
    clip: Rect = this.clip,
  ): boolean {
    const target = intersect(
      intersect(intersect(clip, { x: 0, y: 0, width: this.width, height: this.height }), {
        x: left,
        y: top,
        width: rect.width,
        height: rect.height,
      }),
      { x: left - rect.x, y: top - rect.y, width: source.width, height: source.height },
    )
    if (!target.width || !target.height) return false
    this.independ()
    const data = source.data === this.storage.data ? source.data.slice() : source.data
    for (let y = target.y; y < target.y + target.height; y++)
      for (let x = target.x; x < target.x + target.width; x++) {
        const from = ((y - top + rect.y) * source.width + x - left + rect.x) * 4,
          to = (y * this.width + x) * 4
        for (let c = 0; c < (holdAlpha ? 3 : 4); c++) this.storage.data[to + c] = data[from + c]!
      }
    this.touch(target)
    return true
  }
  color(rect: Rect, color: number, opacity: number, face: number): boolean {
    if (face === 3) throw new Error('Province drawing requires a ProvincePlane')
    if (face === 2) return this.fill(rect, color, face, true)
    const target = intersect(this.clip, rect)
    if (!target.width || !target.height || opacity === 0) return false
    // Stock dfOpaque FillColor clamps a negative opacity to zero, while
    // dfAlpha uses it as an eraser and dfAddAlpha rejects it.
    if (opacity < 0 && face !== 0 && face !== 1)
      throw new TvpError('TVPNegativeOpacityNotSupportedOnThisFace', [], 'Negative opacity requires dfAlpha')
    const area = intersect(target, { x: 0, y: 0, width: this.width, height: this.height })
    if (!area.width || !area.height) return false
    this.independ()
    const data = this.storage.data
    const channels = [(color >>> 16) & 255, (color >>> 8) & 255, color & 255]
    for (let y = area.y; y < area.y + area.height; y++)
      for (let x = area.x; x < area.x + area.width; x++) {
        blendColor(data, (y * this.width + x) * 4, channels, opacity, face)
      }
    this.touch(area)
    return true
  }
  affine(
    raster: AffineRaster | undefined,
    mode: number | 'copy',
    face: number,
    opacity = 255,
    holdAlpha = false,
    clearColor?: number,
  ): boolean {
    validateBlend(mode === 'copy' ? 1 : mode, face)
    if (!raster) return false
    const amount = blendOpacity(opacity)
    if (mode !== 'copy' && !amount) return false
    let changed = false
    const clip = this.drawingClip
    if (!clip.width || !clip.height) return false
    if (clearColor !== undefined) changed = this.fill(clip, clearColor, face, holdAlpha)
    const { pixels, left, top, spans, stockBilinear } = raster,
      stockCopyBlend = mode === 1 && face === 1 && !holdAlpha && amount < 255 ? stockBilinear : undefined
    for (let row = 0; row < pixels.height; row++) {
      const y = row + top
      if (y < clip.y || y >= clip.y + clip.height) continue
      const start = Math.max(left + spans[row * 2]!, clip.x),
        end = Math.min(left + spans[row * 2 + 1]!, clip.x + clip.width)
      if (start >= end) continue
      if (!changed) this.independ()
      changed = true
      if (mode === 'copy' && (face !== 1 || !holdAlpha)) {
        const from = (row * pixels.width + start - left) * 4
        this.storage.data.set(
          pixels.data.subarray(from, from + (end - start) * 4),
          (y * this.width + start) * 4,
        )
      } else
        for (let x = start; x < end; x++) {
          const at = (y * this.width + x) * 4,
            from = (row * pixels.width + x - left) * 4
          if (mode === 'copy')
            for (let c = 0; c < 3; c++) this.storage.data[at + c] = pixels.data[from + c]!
          else if (stockCopyBlend) {
            const inside = x - left >= stockCopyBlend.interior[row * 2]! &&
              x - left < stockCopyBlend.interior[row * 2 + 1]!,
              // Both stock Win32 MMX interiors use opa += opa >> 7.
              // The C++ border keeps the original opacity.
              weight = amount + (inside ? amount >> 7 : 0)
            for (let c = 0; c < 4; c++) {
              const dest = this.storage.data[at + c]!
              this.storage.data[at + c] = dest + (((pixels.data[from + c]! - dest) * weight) >> 8)
            }
          }
          else blendPixel(this.storage.data, at, pixels.data, from, mode, face, amount, holdAlpha)
        }
    }
    if (changed) this.touch(clip)
    return changed
  }
  operate(
    source: Pixels,
    left: number,
    top: number,
    rect: Rect,
    mode: number,
    face: number,
    opacity = 255,
    holdAlpha = false,
    resampled = false,
  ): boolean {
    validateBlend(mode, face)
    const amount = blendOpacity(opacity)
    if (!amount) return false
    const target = intersect(
      intersect(this.drawingClip, { x: left, y: top, width: rect.width, height: rect.height }),
      { x: left - rect.x, y: top - rect.y, width: source.width, height: source.height },
    )
    if (!target.width || !target.height) return false
    this.independ()
    // A copy is essential for overlapping self-operations; each source pixel
    // must observe the bitmap before any part of the rectangle was written.
    const data = source.data === this.storage.data ? source.data.slice() : source.data
    for (let y = target.y; y < target.y + target.height; y++) {
      if (mode === 2 && face === 1 && !holdAlpha && !resampled) {
        blendAlphaRow(this.storage.data, (y * this.width + target.x) * 4, data,
          ((y - top + rect.y) * source.width + target.x - left + rect.x) * 4,
          target.x, target.width, amount)
        continue
      }
      if (mode === 12 && !resampled && blendAdditiveRow(this.storage.data, (y * this.width + target.x) * 4,
        data, ((y - top + rect.y) * source.width + target.x - left + rect.x) * 4,
        target.x, target.width, amount, face, holdAlpha)) continue
      for (let x = target.x; x < target.x + target.width; x++)
        blendPixel(
          this.storage.data,
          (y * this.width + x) * 4,
          data,
          ((y - top + rect.y) * source.width + x - left + rect.x) * 4,
          mode,
          face,
          amount,
          holdAlpha,
        )
    }
    this.touch(target)
    return true
  }
  /** Rasterized glyph input uses straight RGBA; an additive-alpha destination
   * stores premultiplied RGB, while an alpha destination stores straight RGB. */
  composite(
    image: Pixels,
    left: number,
    top: number,
    face: number,
    opacity = 255,
    holdAlpha = false,
    native65 = false,
  ): boolean {
    opacity = textOpacity(face, opacity)
    // Native DrawText returns before font/raster work when opacity clamps to
    // zero. In particular an opaque draw must not clear destination alpha.
    if (!opacity) return false
    const area = intersect(this.drawingClip, { x: left, y: top, width: image.width, height: image.height })
    if (!area.width || !area.height) return false
    this.independ()
    const data = this.storage.data
    if (native65) {
      for (let y = area.y; y < area.y + area.height; y++)
        colorMap65Row(data, (y * this.width + area.x) * 4, image.data,
          ((y - top) * image.width + area.x - left) * 4, area.width, face, opacity, holdAlpha)
      this.touch(area)
      return true
    }
    for (let y = area.y; y < area.y + area.height; y++)
      for (let x = area.x; x < area.x + area.width; x++) {
        const src = ((y - top) * image.width + x - left) * 4,
          dst = (y * this.width + x) * 4
        const coverage = image.data[src + 3]!,
          sa = (coverage * byte(Math.abs(opacity))) / 65025,
          da = data[dst + 3]! / 255
        if (face === 1 && !holdAlpha) {
          // Stock's full-opacity opaque glyph interpolates the mask toward
          // zero. Preserve the host raster's 8-bit coverage between native
          // levels (0, 4, ... 252, 255). The partial-opacity kernel clears it.
          data[dst + 3] = opacity === 255 && coverage !== 255
            ? (data[dst + 3]! * (256 - coverage)) >>> 8 : 0
        }
        if (!sa) continue
        if (opacity < 0) {
          data[dst + 3] = Math.round(data[dst + 3]! * (1 - sa))
          continue
        }
        // holdAlpha selects only the opaque text kernel. Alpha and AddAlpha
        // always update destination alpha, including negative Alpha opacity.
        const alpha = face === 1 ? da : sa + da * (1 - sa)
        for (let c = 0; c < 3; c++) {
          const source = image.data[src + c]!,
            destination = data[dst + c]!
          data[dst + c] = byte(
            Math.round(
              face === 4
                ? source * sa + destination * (1 - sa)
                : face === 1
                  ? source * sa + destination * (1 - sa)
                  : alpha
                    ? (source * sa + destination * da * (1 - sa)) / alpha
                    : 0,
            ),
          )
        }
        if (face !== 1) data[dst + 3] = Math.round(alpha * 255)
      }
    this.touch(area)
    // Native update rectangles follow the clipped glyph box, even when its
    // coverage is entirely zero; they do not compare before/after pixels.
    return true
  }
  flip(horizontal: boolean): void {
    this.independ()
    const area = { x: 0, y: 0, width: this.width, height: this.height },
      data = this.storage.data
    const count = horizontal ? Math.floor(area.width / 2) : Math.floor(area.height / 2)
    const rows = horizontal ? area.height : area.width
    for (let row = 0; row < rows; row++)
      for (let i = 0; i < count; i++) {
        const first = horizontal
          ? (area.y + row) * this.width + area.x + i
          : (area.y + i) * this.width + area.x + row
        const last = horizontal
          ? (area.y + row) * this.width + area.x + area.width - 1 - i
          : (area.y + area.height - 1 - i) * this.width + area.x + row
        for (let c = 0; c < 4; c++) {
          const value = data[first * 4 + c]!
          data[first * 4 + c] = data[last * 4 + c]!
          data[last * 4 + c] = value
        }
      }
    this.touch()
  }
  convert(additive: boolean): void {
    this.independ()
    convertAlpha(this.storage, additive)
    this.touch()
  }
  grayscale(): void {
    const area = this.drawingClip
    if (!area.width || !area.height) return
    this.independ()
    grayscale(this.storage, area)
    this.touch(area)
  }
}
