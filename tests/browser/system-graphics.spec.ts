import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { readPixels } from '../helpers/draw-projection.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { routePanelFiles, routePanelSource, routePixels } from '../helpers/system-graphics.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { exportSystemSaves } from '../helpers/web-system-core.ts'
import { departureArchive, departurePixels, departureScript } from '../helpers/preloaded-chapter.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: a getter appends the selectable XP3 departure and the saved image survives reload`,
    async ({ page }, info) => {
      test.setTimeout(90000)
      const files = [{ name: 'departures.xp3', mimeType: 'application/octet-stream', buffer: departureArchive() }]
      // The launch marker is part of the imported TJS file and its game ID.
      // Reuse those exact bytes on a fresh page with a new session worker.
      const game = await launchWindowAttention(page, backend, binary, departureScript, files)
      let saved: { gameId: string; ticket: Buffer } | undefined
      for (const reopen of [false, true]) {
        if (reopen) await game.reopen()
        try {
          const canvas = game.surface('Departures').locator('canvas[data-window-id]')
          await expect(canvas).toHaveJSProperty('width', 192)
          await expect(canvas).toHaveJSProperty('height', 96)
          const picture = async (night: boolean) => {
            const expected = departurePixels(night)
            await expect.poll(async () => {
              const pixels = await readPixels(canvas)
              return pixels.length === expected.length ? pixels.findIndex((b, i) => b !== expected[i]) : -2
            }).toBe(-1)
          }
          await evaluate(page, 'trainEvents.join(",")', reopen ? 'reopened' : 'next,display,ready')
          if (!reopen) {
            await picture(false)
            await expect(page.locator('#logs')).toContainText('Touching departures.xp3>day.bmp, departures.xp3>night.bmp, departures.xp3>day.bmp (elapsed ')
            const point = await pointerPixel(canvas, 80, 40)
            await page.mouse.click(point.x, point.y)
            await expect(page.getByText('night-train-saved', { exact: true })).toBeVisible()
            await evaluate(page, 'trainEvents.join(",")', 'next,display,ready,saved')
          }
          await picture(true)
          await evaluate(page, 'Scripts.evalStorage(trainFile).name', 'departures.xp3>night.bmp')
          await page.locator('#save-format').selectOption('backup')
          const { gameId, files: slots } = await exportSystemSaves(page)
          const tickets = slots.filter(slot => slot.path === 'savedata/train.kdt')
          expect(tickets).toHaveLength(1)
          const ticket = Buffer.from(tickets[0]!.base64, 'base64')
          expect(ticket.toString('ascii', 0, 8)).toBe('KBAD100\0')
          expect(gameId).toBeTruthy()
          if (reopen) expect({ gameId, ticket }).toEqual(saved)
          else saved = { gameId, ticket }
          await info.attach(reopen ? 'reopened-ticket' : 'selected-ticket', {
            body: ticket, contentType: 'application/octet-stream',
          })
          await expect(page.locator('#logs .error')).toHaveCount(0)
          await info.attach(reopen ? 'restored-train' : 'selected-train',
            { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
        } finally { await game.stop() }
        await expect.poll(() => page.workers().filter(item => item.url().includes('session.worker')).length).toBe(0)
      }
    })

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
