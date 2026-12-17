import { test, expect, type Locator } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { gpuStats, gpuWorker, injectGpu, loseGpu, restoreGpu } from '../helpers/gpu-browser.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { zoomScene } from '../helpers/draw-options.ts'

const width = 192, height = 120, sourceWidth = 96, sourceHeight = 60
async function readPixels(canvas: Locator): Promise<Buffer> {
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
function projected(input: Buffer, zoom: number, left: number, top: number, smooth: boolean) {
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

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: filter the finished chapter after composition, restore it and choose the clipped route`, async ({ page }, info) => {
    test.setTimeout(120000)
    await injectGpu(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    await page.locator('#project-mode').selectOption('auto')
    const [style, preferred, drawer] = binary ? ['gdi', 2, 1] as const
      : backend === 'asyncify' ? ['auto', 0, 4] as const : ['d3d', 4, 4] as const
    const config = `dbstyle=${style}\r\nusedb=yes\r\nsmoothzoom=no\r\n`,
      files = [{ name: 'Train.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('Game launcher') },
        { name: 'Train.cf', mimeType: 'text/plain', buffer: Buffer.from(config) }],
      game = await launchWindowAttention(page, backend, binary, zoomScene + String.raw`
route.font.height=-10;route.holdAlpha=true;route.drawText(6,5,"East",0xffffff);skyWindow.update();
`, files, true),
      canvas = game.surface('Night train').locator('canvas[data-window-id]'),
      records: unknown[] = [], failures: unknown[] = []
    try {
      const worker = await gpuWorker(page)
      await expect(canvas).toHaveJSProperty('width', width)
      await expect(canvas).toHaveJSProperty('height', height)
      await evaluate(page, 'zoomDevice()', [preferred, drawer, width, height, sourceWidth, sourceHeight].join(','))
      const base = await readPixels(canvas)
      const pixel = (x: number, y: number) => [...base.subarray((y * width + x) * 4, (y * width + x + 1) * 4)]
      expect(pixel(0, 0)).toEqual([28, 40, 81, 255])
      expect(pixel(70, 10)).toEqual([251, 214, 137, 255])
      expect(pixel(62, 42)).toEqual([251, 214, 137, 255])
      expect(pixel(26, 35)).toEqual([219, 128, 99, 255])
      expect(pixel(27, 35)).not.toEqual(pixel(26, 35))
      expect(pixel(27, 35)).not.toEqual([255, 228, 186, 255])
      const compare = async (phase: string, target: Buffer, tolerance: number) => {
        let readback!: Buffer, worst = -1, difference = -1
        try {
          await expect.poll(async () => {
            readback = await readPixels(canvas)
            if (readback.length !== target.length) return Infinity
            difference = 0
            for (let i = 0; i < target.length; i++) {
              const change = Math.abs(target[i]! - readback[i]!)
              if (change > difference) { worst = i; difference = change }
            }
            return difference
          }, { message: phase, timeout: 8000 }).toBeLessThanOrEqual(tolerance)
        } finally {
          records.push({ phase, tolerance, difference, worst, expected: target[worst], actual: readback?.[worst],
            stats: await gpuStats(worker) })
        }
        const stats = await gpuStats(worker)
        expect(stats.defaultOutput).toBe(true)
        expect(stats.rowLength).toBe(0)
        return stats
      }
      await evaluate(page, 'zoomRoute(2,1,0,0)', '2/1')
      const nearest = await compare('configured point sampling', projected(base, 2, 0, 0, false), 0)
      expect(nearest.primarySize).toEqual([96, 60])
      await evaluate(page, '(System.setArgument("-smoothzoom","yes"),zoomDevice())',
        [preferred, drawer, width, height, sourceWidth, sourceHeight].join(','))
      const smooth = await compare('live linear sampling', projected(base, 2, 0, 0, true), 2)
      expect(smooth.primaryBuffers).toBe(nearest.primaryBuffers)
      expect(smooth.uploads).toBe(nearest.uploads)
      await info.attach('smooth-chapter', { body: await canvas.screenshot(), contentType: 'image/png' })
      await evaluate(page, 'zoomRoute(3,2,-4,2)', '3/2')
      const cropped = projected(base, 1.5, -6, 3, true)
      const beforeLoss = await compare('cropped source', cropped, 2)
      await loseGpu(worker)
      await expect(page.locator('#status')).toHaveText('等待画面恢复')
      await restoreGpu(worker)
      await expect(page.locator('#status')).toHaveText('运行中')
      const restored = await compare('restored clipped frame', cropped, 2)
      expect(restored.primaryBuffers).toBeGreaterThan(beforeLoss.primaryBuffers)
      const point = await pointerPixel(canvas, 66, 63)
      await page.mouse.click(point.x, point.y)
      await expect(page.getByText('night-train:21,8', { exact: true })).toBeVisible()
      for (let y = 48; y < 54; y++) for (let x = 8; x < 14; x++)
        base.set([251, 214, 137, 255], (y * width + x) * 4)
      const clicked = await compare('selection marker on the chosen route', projected(base, 1.5, -6, 3, true), 2)
      if (drawer === 4) expect(clicked.subUploads).toBeGreaterThan(restored.subUploads)
      await evaluate(page, 'zoomRoute(1,2,20,16)', '1/2')
      await compare('reduced frame', projected(base, .5, 10, 8, true), 2)
      await evaluate(page, 'zoomRoute(1,1,0,0)', '1/1')
      await compare('returned to original size', base, 0)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try { await info.attach('chapter-zoom-pixels', { body: JSON.stringify({ config, records }, null, 2),
      contentType: 'application/json' }) } catch (error) { failures.push(error) }
    try { await game.stop() } catch (error) { failures.push(error) }
    if (failures.length) throw new AggregateError(failures, 'Chapter zoom or recovery failed', { cause: failures[0] })
  })
