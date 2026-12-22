import type { WindowPicture } from '../../protocol/surfaces.ts'

// Keep small windows exact and cap both scratch storage and transfer at
// 160 KiB per bound window. Large windows use the same nearest samples on
// both sides. Equal samples do not certify unsampled pixels or scanout.
const columns = 256, rows = 160

/** Page and dedicated Worker performance.now() have different origins. */
export const windowPictureTime = () => performance.timeOrigin + performance.now()

export function validWindowPicture(value: WindowPicture | undefined): value is WindowPicture {
  if (!value || !Number.isSafeInteger(value.width) || value.width <= 0 ||
      !Number.isSafeInteger(value.height) || value.height <= 0 ||
      !(value.pixels instanceof Uint8ClampedArray) ||
      value.pixels.length !== Math.min(value.width, columns) * Math.min(value.height, rows) * 4) return false
  // Both game renderers produce an opaque final window, even for black
  // or empty scenes. Two transparent readback failures cannot confirm it.
  for (let i = 3; i < value.pixels.length; i += 4) if (value.pixels[i]) return true
  return false
}

type Canvas = Parameters<OffscreenCanvasRenderingContext2D['drawImage']>[0] & { width: number; height: number }

/** Read the output without acquiring a different context on its owner or
 * consuming the bitmap. Readback may be unavailable during context loss. */
export function readWindowPicture(canvas: Canvas): WindowPicture | undefined {
  const { width, height } = canvas
  if (!(width > 0 && height > 0)) return
  const w = Math.min(width, columns), h = Math.min(height, rows)
  let scratch: OffscreenCanvas | undefined
  try {
    scratch = new OffscreenCanvas(w, h)
    const context: (OffscreenCanvasRenderingContext2D & { isContextLost?(): boolean }) | null =
      scratch.getContext('2d', { willReadFrequently: true })
    if (!context) return
    context.imageSmoothingEnabled = false
    context.drawImage(canvas, 0, 0, w, h)
    const pixels = context.getImageData(0, 0, w, h).data
    if (canvas.width === width && canvas.height === height && !context.isContextLost?.())
      return { width, height, pixels }
  } catch { return }
  finally { if (scratch) scratch.width = 0 }
}
