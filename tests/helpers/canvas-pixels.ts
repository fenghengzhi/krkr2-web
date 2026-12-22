import type { Locator } from '@playwright/test'

/** Playwright serializes each number in an array separately. Keep the wire
 * payload byte-oriented, then restore the original number[] contract. */
export function decodeRgba(encoded: string, width: number, height: number): number[] {
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length !== width * height * 4 || bytes.toString('base64') !== encoded)
    throw new Error('Invalid RGBA frame transfer')
  return Array.from(bytes)
}

/** Read the displayed canvas at its own pixel resolution. DOM screenshots can
 * include an extra row/column when the CSS box starts at a fractional position. */
export async function canvasPixels(locator: Locator) {
  const { encoded, ...frame } = await locator.evaluate((node) => {
    const canvas = node as HTMLCanvasElement, copy = new OffscreenCanvas(canvas.width, canvas.height),
      context = copy.getContext('2d', { willReadFrequently: true })!
    context.drawImage(canvas, 0, 0)
    const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data
    let binary = ''
    for (let i = 0; i < rgba.length; i += 8192) binary += String.fromCharCode(...rgba.subarray(i, i + 8192))
    return { width: canvas.width, height: canvas.height, encoded: btoa(binary),
      bounds: canvas.getBoundingClientRect().toJSON(), devicePixelRatio: window.devicePixelRatio }
  })
  return { ...frame, rgba: decodeRgba(encoded, frame.width, frame.height) }
}
