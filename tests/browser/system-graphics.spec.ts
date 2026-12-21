import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { readPixels } from '../helpers/draw-projection.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { routePanelFiles, routePanelSource, routePixels } from '../helpers/system-graphics.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: a preload observer loads a ticket and a click shades and saves only its clipped rectangle`,
    async ({ page, browserName }, info) => {
      test.setTimeout(90000)
      const files = Object.entries(routePanelFiles()).map(([name, buffer]) => ({
        name, mimeType: 'application/octet-stream', buffer,
      }))
      const game = await launchWindowAttention(page, backend, binary, routePanelSource, files)
      try {
        const canvas = game.surface('Station').locator('canvas[data-window-id]')
        await expect(canvas).toHaveJSProperty('width', 256)
        await expect(canvas).toHaveJSProperty('height', 128)
        const worker = page.workers().find(item => item.url().includes('session.worker'))!
        // Observe actual transferable replies inside the Session. Do not
        // replace any calculation or scheduling decision with a test double.
        const platform = await worker.evaluate(() => {
          const events = { created: 0, replies: [] as number[], closed: 0 }
          Reflect.set(globalThis, '__drawingEvents', events)
          const Base = globalThis.Worker
          if (typeof Base === 'function') globalThis.Worker = class extends Base {
            drawing: boolean
            constructor(url: string | URL, options?: WorkerOptions) {
              super(url, options)
              this.drawing = options?.name === 'krkr-color'
              if (!this.drawing) return
              events.created++
              this.addEventListener('message', ({ data }) => events.replies.push(data.byteLength))
            }
            override terminate() {
              if (this.drawing) events.closed++
              super.terminate()
            }
          }
          return { processors: navigator.hardwareConcurrency, nested: typeof Base === 'function' }
        })
        await evaluate(page, 'routeTrace.join(",")', '0,1,ready,loaded,returned')
        await evaluate(page, 'System.processorNum+","+System.drawThreadNum', platform.processors + ',1')
        const picture = async (shaded: boolean) => {
          const expected = routePixels(shaded)
          await expect.poll(async () => {
            const image = await readPixels(canvas)
            return image.length === expected.length ? image.findIndex((value, index) => value !== expected[index]) : -2
          }).toBe(-1)
        }
        await picture(false)
        const point = await pointerPixel(canvas, 116, 65)
        await page.mouse.click(point.x, point.y)
        await expect(page.getByText('station-saved', { exact: true })).toBeVisible()
        await picture(true)
        await evaluate(page, 'int(Storages.isExistentStorage(routeFile))', '1')
        await evaluate(page, '(System.drawThreadNum=1,System.drawThreadNum)', '1')
        const events = await worker.evaluate(() => Reflect.get(globalThis, '__drawingEvents'))
        await info.attach('color-workers', { body: JSON.stringify({ platform, events }), contentType: 'application/json' })
        if (browserName === 'chromium' || platform.nested)
          expect(events).toEqual({ created: 2, closed: 2, replies: [231 * 38 * 4, 231 * 38 * 4] })
        else expect(events).toEqual({ created: 0, closed: 0, replies: [] })
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally { await game.stop() }
      await expect.poll(() => page.workers().filter(item => /session\.worker|color\.worker/.test(item.url())).length).toBe(0)
    })
