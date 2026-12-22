import type { Locator } from '@playwright/test'
import { readScreenshotPng } from './screenshot-png.ts'

/** The original template is 640x480. Sample inside a 32x24 button, before
 * and after an independent lossless screenshot of the visible viewport.
 * A locator screenshot can reposition the surface during the readback. */
export async function kagButtonPicture(canvas: Locator, x: number, y: number, rgba: number[]) {
  const read = (prepare: boolean) => canvas.evaluate(async (node, { x, y, rgba, prepare }) => {
    const surface = node as HTMLCanvasElement
    if (prepare) {
      const bounds = surface.getBoundingClientRect()
      if (bounds.top < 0 || bounds.bottom > innerHeight || bounds.left < 0 || bounds.right > innerWidth)
        surface.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    }
    const c = new OffscreenCanvas(24, 16).getContext('2d', { willReadFrequently: true })!
    c.imageSmoothingEnabled = false
    const start = performance.now()
    c.drawImage(surface, 12 - x, 8 - y, 640, 480)
    const pixels = c.getImageData(0, 0, 24, 16).data, center = (8 * 24 + 12) * 4
    const { left, top, width, height } = surface.getBoundingClientRect()
    return { left, top, width, height, backing: [surface.width, surface.height], scroll: [scrollX, scrollY],
      cx: Math.floor(left + width * x / 640), cy: Math.floor(top + height * y / 480),
      elapsed: performance.now() - start, center: [...pixels.slice(center, center + 4)],
      difference: pixels.findIndex((byte, at) => byte !== rgba[at % 4]) }
  }, { x, y, rgba, prepare })
  const before = await read(true)
  const start = Date.now(), png = await canvas.page().screenshot({ type: 'png', scale: 'css' }), elapsed = Date.now() - start
  const after = await read(false), image = readScreenshotPng(png)
  const stable = before.width > 0 && before.height > 0 &&
    before.left === after.left && before.top === after.top && before.width === after.width && before.height === after.height &&
    before.backing.every((value, index) => value === after.backing[index]) &&
    before.cx >= 0 && before.cx < image.width && before.cy >= 0 && before.cy < image.height
  const at = (before.cy * image.width + before.cx) * 4
  const center = stable ? [...image.rgba.subarray(at, at + 4)] : []
  return { png, before, after, screenshot: { stable, elapsed, width: image.width, height: image.height, center } }
}
