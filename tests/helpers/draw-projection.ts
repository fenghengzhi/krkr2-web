import type { Locator } from '@playwright/test'

export const width = 192, height = 120, sourceWidth = 96, sourceHeight = 60
export async function readPixels(canvas: Locator): Promise<Buffer> {
  const bytes = await canvas.evaluate(node => {
    const input = node as HTMLCanvasElement
    const context = new OffscreenCanvas(input.width, input.height).getContext('2d')!
    context.drawImage(input, 0, 0)
    const rgba = context.getImageData(0, 0, input.width, input.height).data
    let binary = ''
    for (let i = 0; i < rgba.length; i += 8192) binary += String.fromCharCode(...rgba.subarray(i, i + 8192))
    return btoa(binary)
  })
  return Buffer.from(bytes, 'base64')
}

// Use the real completed unscaled frame for each backend, including its
// original glyph coverage. No production draw or sampling code is shared.
export function projected(input: Buffer, zoom: number, left: number, top: number, smooth: boolean) {
  const result = Buffer.alloc(width * height * 4)
  const sample = (x: number, y: number, c: number) => input[4 * (
    Math.max(0, Math.min(sourceHeight - 1, y)) * width + Math.max(0, Math.min(sourceWidth - 1, x))) + c]!
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = (y * width + x) * 4
    if (x < left || y < top || x >= left + zoom * sourceWidth || y >= top + zoom * sourceHeight) {
      result.set([8, 10, 15, 255], at)
      continue
    }
    const u = (x - left + .5) / zoom - .5, v = (y - top + .5) / zoom - .5,
      a = Math.floor(u), b = Math.floor(v), fx = u - a, fy = v - b
    for (let c = 0; c < 4; c++)
      result[at + c] = smooth ? Math.round(
        (sample(a, b, c) * (1 - fx) + sample(a + 1, b, c) * fx) * (1 - fy) +
        (sample(a, b + 1, c) * (1 - fx) + sample(a + 1, b + 1, c) * fx) * fy)
        : sample(Math.round(u), Math.round(v), c)
  }
  return result
}
