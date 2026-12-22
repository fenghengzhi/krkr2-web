import type { Locator } from '@playwright/test'
import { readScreenshotPng } from './screenshot-png.ts'

/** The original template is 640x480. Sample inside a 32x24 button, before
 * and after an independent lossless screenshot of the visible viewport.
 * Keep one canvas identity throughout; a replacement must not certify it. */
export async function kagButtonPicture(canvas: Locator, x: number, y: number, rgba: number[]) {
  const element = await canvas.elementHandle()
  const read = (prepare: boolean) => element.evaluate(async (node, { x, y, rgba, prepare }) => {
    const surface = node as HTMLCanvasElement
    if (prepare) {
      const bounds = surface.getBoundingClientRect()
      if (bounds.top < 0 || bounds.bottom > innerHeight || bounds.left < 0 || bounds.right > innerWidth)
        surface.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    }
    // In Tests 476 a synchronous drawImage immediately after the viewport
    // screenshot took 10001 ms and returned transparent pixels. Start each
    // read on a fresh paint and take a separate snapshot of the placeholder.
    const scheduled = performance.now()
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    if (!surface.isConnected) throw new Error('KAG canvas detached during the button observation')
    const c = new OffscreenCanvas(24, 16).getContext('2d', { willReadFrequently: true })!
    c.imageSmoothingEnabled = false
    const start = performance.now(), width = surface.width, height = surface.height
    const cropped = width === 640 && height === 480
    let bitmap: ImageBitmap | undefined, fallback: string | undefined
    try {
      if (typeof createImageBitmap === 'function') {
        try {
          bitmap = cropped ? await createImageBitmap(surface, x - 12, y - 8, 24, 16) : await createImageBitmap(surface)
        } catch (error) { fallback = String(error) }
      }
      const captured = performance.now()
      if (bitmap && cropped) c.drawImage(bitmap, 0, 0)
      else c.drawImage(bitmap ?? surface, 12 - x, 8 - y, 640, 480)
      const drawn = performance.now()
      const pixels = c.getImageData(0, 0, 24, 16).data, center = (8 * 24 + 12) * 4
      const bounds = surface.getBoundingClientRect()
      return { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height,
        backing: [width, height], scroll: [scrollX, scrollY],
        connected: surface.isConnected && width === surface.width && height === surface.height,
        cx: Math.floor(bounds.left + bounds.width * x / 640), cy: Math.floor(bounds.top + bounds.height * y / 480),
        method: bitmap ? cropped ? 'crop' : 'bitmap' : 'drawImage', fallback,
        refreshMs: start - scheduled, captureMs: captured - start, drawMs: drawn - captured,
        elapsed: performance.now() - start, center: [...pixels.slice(center, center + 4)],
        difference: pixels.findIndex((byte, at) => byte !== rgba[at % 4]) }
    } finally { bitmap?.close() }
  }, { x, y, rgba, prepare })
  try {
    const before = await read(true)
    const start = Date.now(), png = await canvas.page().screenshot({ type: 'png', scale: 'css' }), elapsed = Date.now() - start
    const after = await read(false), image = readScreenshotPng(png)
    const stable = before.connected && after.connected && before.width > 0 && before.height > 0 &&
      before.left === after.left && before.top === after.top && before.width === after.width && before.height === after.height &&
      before.backing.every((value, index) => value === after.backing[index]) &&
      before.cx >= 0 && before.cx < image.width && before.cy >= 0 && before.cy < image.height
    const at = (before.cy * image.width + before.cx) * 4
    const center = stable ? [...image.rgba.subarray(at, at + 4)] : []
    let difference = -1
    // Project all 384 interior sample centers into the actual CSS viewport.
    for (let i = 0; i < 24 * 16 && stable; i++) {
      const px = Math.floor(before.left + before.width * (x - 12 + i % 24 + .5) / 640)
      const py = Math.floor(before.top + before.height * (y - 8 + Math.floor(i / 24) + .5) / 480)
      const source = (py * image.width + px) * 4
      if (px < 0 || py < 0 || px >= image.width || py >= image.height ||
          rgba.some((channel, j) => image.rgba[source + j] !== channel)) { difference = i; break }
    }
    return { png, before, after, screenshot: { stable, elapsed, width: image.width, height: image.height, center, difference } }
  } finally { await element.dispose() }
}
