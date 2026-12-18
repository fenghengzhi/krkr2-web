import type { FrameLayer, FrameProjection, Rect } from '../../engine/ports/graphics.ts'
import { windowGeometryLimit } from '../../engine/scene/window-geometry.ts'

/** Window output is opaque RGBA. Read the byte order once so full opaque
 * spans can also copy RGB from bitmaps whose stored mask is transparent. */
const alphaMask = new Uint32Array(Uint8Array.of(0, 0, 0, 255).buffer)[0]!
const backdrop = new Uint32Array(Uint8Array.of(8, 10, 15, 255).buffer)[0]!
type Plane = { width: number; height: number; data: Uint8ClampedArray }
const words = (plane: Plane) => new Uint32Array(plane.data.buffer, plane.data.byteOffset, plane.width * plane.height)
const clamp = (value: number, maximum: number) => Math.min(maximum, Math.max(0, value))

function blendRgb(target: Uint8ClampedArray, at: number, data: Uint8Array, from: number,
  alpha: number, amount: number): void {
  const keep = 1 - alpha
  for (let c = 0; c < 3; c++)
    target[at + c] = Math.round(data[from + c]! * amount + target[at + c]! * keep)
}

export function frameByteCount(width: number, height: number): number {
  if (!Number.isInteger(width) || width < 1 || width > windowGeometryLimit ||
      !Number.isInteger(height) || height < 1 || height > windowGeometryLimit)
    throw new RangeError(`Window render dimensions must be between 1 and ${windowGeometryLimit}`)
  return width * height * 4
}

/** The compositor has already resolved all destination-dependent modes.
 * Remaining inputs match the display shader: opaque, straight alpha and
 * additive alpha (including premultiplied groups and transition frames). */
export class SoftwareFrame {
  private primary = new Uint8ClampedArray()
  private readonly column = new Int32Array(windowGeometryLimit)
  private readonly weight = new Float64Array(windowGeometryLimit)

  releasePrimary(): void {
    if (this.primary.length) this.primary = new Uint8ClampedArray()
  }

  /** Return whether this Window uses the shared primary buffer. */
  draw(output: Plane, layers: FrameLayer[], projection?: FrameProjection): boolean {
    const { width, height } = output
    if (output.data.length !== frameByteCount(width, height)) throw new Error('Invalid Window image data')
    if (!projection || !layers.length) {
      this.compose(output, layers)
      return false
    }
    const { sourceWidth, sourceHeight } = projection
    const bytes = frameByteCount(sourceWidth, sourceHeight)
    if (projection.x === 0 && projection.y === 0 && projection.width === width && projection.height === height &&
        width === sourceWidth && height === sourceHeight) {
      this.compose(output, layers)
      return false
    }
    if (this.primary.length < bytes) this.primary = new Uint8ClampedArray(bytes)
    const primary = { width: sourceWidth, height: sourceHeight, data: this.primary }
    this.compose(primary, layers)
    this.project(output, primary, projection)
    return true
  }

  private compose(target: Plane, layers: FrameLayer[]): void {
    const width = target.width, pixels = target.data, dest = words(target)
    dest.fill(backdrop)
    for (const layer of layers) {
      const { source, clip, opacity, type } = layer
      const { data, width: stride, height: rows } = layer.pixels
      if (opacity <= 0 || layer.width <= 0 || layer.height <= 0 || !stride || !rows ||
          clip.width <= 0 || clip.height <= 0) continue
      const left = Math.max(0, Math.ceil(layer.x - .5), Math.floor(clip.x)),
        top = Math.max(0, Math.ceil(layer.y - .5), Math.floor(clip.y)),
        right = Math.min(width, Math.ceil(layer.x + layer.width - .5), Math.ceil(clip.x + clip.width)),
        bottom = Math.min(target.height, Math.ceil(layer.y + layer.height - .5), Math.ceil(clip.y + clip.height))
      if (right <= left || bottom <= top) continue
      // A backdrop, full-size message layer or completed group can often
      // address the source directly, even through a clipped viewport.
      const dx = source.x - layer.x, dy = source.y - layer.y
      if (opacity === 1 && source.width === layer.width && source.height === layer.height &&
          Number.isInteger(dx) && Number.isInteger(dy) && left + dx >= 0 && top + dy >= 0 &&
          right + dx <= stride && bottom + dy <= rows && !(data.byteOffset & 3)) {
        const src = new Uint32Array(data.buffer, data.byteOffset, stride * rows)
        for (let y = top; y < bottom; y++) {
          let from = (y + dy) * stride + left + dx, to = y * width + left
          if (type === 1) {
            for (let x = left; x < right; x++) dest[to++] = src[from++]! | alphaMask
            continue
          }
          for (let x = left; x < right; x++, from++, to++) {
            const mask = data[from * 4 + 3]!
            if (mask === 255) {
              dest[to] = src[from]!
              continue
            }
            // Additive RGB can remain visible even with a zero mask.
            if (!mask && (type !== 12 || !src[from])) continue
            const alpha = mask / 255
            blendRgb(pixels, to * 4, data, from * 4, alpha, type === 12 ? 1 : alpha)
          }
        }
        continue
      }
      this.columns(layer, source.x, source.width, stride, left, right, false)
      for (let y = top; y < bottom; y++) {
        const sy = source.y + (y + .5 - layer.y) * source.height / layer.height
        const row = clamp(Math.floor(sy), rows - 1) * stride
        let at = (y * width + left) * 4
        for (let x = left; x < right; x++, at += 4) {
          const from = (row + this.column[x]!) * 4
          const alpha = type === 1 ? opacity : data[from + 3]! * opacity / 255
          const amount = type === 12 ? opacity : alpha
          if (!amount) continue
          blendRgb(pixels, at, data, from, alpha, amount)
        }
      }
    }
  }

  private columns(rect: Rect, start: number, length: number, stride: number,
    left: number, right: number, smooth: boolean): void {
    for (let x = left; x < right; x++) {
      const u = clamp(start + (x + .5 - rect.x) * length / rect.width - (smooth ? .5 : 0), stride - 1)
      this.column[x] = Math.floor(u)
      if (smooth) this.weight[x] = u - this.column[x]!
    }
  }

  /** Sample the completed primary in its original destination rectangle.
   * Clipping a scrolled Window must not stretch the remaining pixels. */
  private project(target: Plane, image: Plane, rect: FrameProjection): void {
    const { width, height, data } = image, dest = words(target)
    dest.fill(backdrop)
    const left = Math.max(0, Math.ceil(rect.x - .5)), top = Math.max(0, Math.ceil(rect.y - .5)),
      right = Math.min(target.width, Math.ceil(rect.x + rect.width - .5)),
      bottom = Math.min(target.height, Math.ceil(rect.y + rect.height - .5))
    if (left >= right || top >= bottom) return
    const smooth = rect.smooth && (rect.width !== width || rect.height !== height)
    this.columns(rect, 0, width, width, left, right, smooth)
    const src = words(image)
    for (let y = top; y < bottom; y++) {
      const v = clamp((y + .5 - rect.y) * height / rect.height - (smooth ? .5 : 0), height - 1)
      const first = Math.floor(v), row = first * width
      if (!smooth) {
        for (let x = left; x < right; x++) dest[y * target.width + x] = src[row + this.column[x]!]!
        continue
      }
      const next = Math.min(first + 1, height - 1) * width, fy = v - first
      let at = (y * target.width + left) * 4
      for (let x = left; x < right; x++, at += 4) {
        const a = this.column[x]!, b = Math.min(a + 1, width - 1), fx = this.weight[x]!
        for (let c = 0; c < 3; c++) {
          const above = data[4 * (row + a) + c]! * (1 - fx) + data[4 * (row + b) + c]! * fx
          const below = data[4 * (next + a) + c]! * (1 - fx) + data[4 * (next + b) + c]! * fx
          target.data[at + c] = Math.round(above * (1 - fy) + below * fy)
        }
      }
    }
  }
}
