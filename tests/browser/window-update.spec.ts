import { expect, test } from '@playwright/test'
import type { WindowSurfaceReply } from '../../src/protocol/surfaces.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { ticketFiles, ticketOffice } from '../helpers/window-ticket.ts'

type Picture = Extract<WindowSurfaceReply, { type: 'pictureResult' }>
type Observation = Picture & {
  width?: number; height?: number; first?: number[]; difference?: number; error?: string
}
type ObservedWindow = Window & { updatePictures: Observation[] }

const source = String.raw`
var story=new Window();story.caption="Page turn";story.setInnerSize(192,96);
var sheet=new Layer(story,null);story.add(sheet);sheet.type=ltOpaque;sheet.setSize(192,96);
sheet.holdAlpha=false;sheet.fillRect(0,0,192,96,0xff18304c);
sheet.onClick=function(){
 global.sheet.fillRect(0,0,192,96,0xff204080);global.story.update();
 global.sheet.fillRect(0,0,192,96,0xffc83c14);global.story.update();
 global.Debug.message("two-pages-done");
};
story.visible=true;
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: two Window.update calls in one click expose both pages`, async ({ page }, info) => {
    test.setTimeout(60000)
    await page.addInitScript(() => {
      const post = MessagePort.prototype.postMessage, records: Observation[] = []
      ;(window as unknown as ObservedWindow).updatePictures = records
      MessagePort.prototype.postMessage = function (this: MessagePort, ...args: unknown[]) {
        const message = args[0] as WindowSurfaceReply | undefined
        if (message?.type === 'pictureResult') {
          // Read the live placeholder before forwarding the unmodified reply.
          // The next TJS statement can overwrite this picture immediately.
          const record: Observation = { ...message }
          try {
            const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-window-id="' + message.windowId + '"]')!
            const { width, height } = canvas
            record.width = width
            record.height = height
            if (width === 192 && height === 96) {
              const context = new OffscreenCanvas(width, height).getContext('2d')!
              context.drawImage(canvas, 0, 0)
              const pixels = context.getImageData(0, 0, width, height).data
              record.first = [...pixels.subarray(0, 4)]
              record.difference = pixels.findIndex((byte, index) => byte !== pixels[index % 4])
            }
          } catch (error) { record.error = String(error) }
          records.push(record)
        }
        Reflect.apply(post, this, args)
      }
    })
    const game = await launchWindowAttention(page, backend, binary, source)
    const records = () => page.evaluate(() => (window as unknown as ObservedWindow).updatePictures)
    try {
      const canvas = game.surface('Page turn').locator('canvas[data-window-id]')
      await expect(canvas).toBeVisible()
      await expect.poll(() => canvas.evaluate(node => {
        const context = new OffscreenCanvas(1, 1).getContext('2d')!
        context.drawImage(node as HTMLCanvasElement, 0, 0)
        return [...context.getImageData(0, 0, 1, 1).data]
      })).toEqual([24, 48, 76, 255])
      expect(await records()).toEqual([])
      const point = await pointerPixel(canvas, 90, 40)
      await page.mouse.click(point.x, point.y)
      await expect(page.getByText('two-pages-done', { exact: true })).toBeVisible()
      const results = await records()
      expect(results).toHaveLength(2)
      const target = Number(await canvas.getAttribute('data-window-id'))
      for (const record of results) {
        expect(record).toMatchObject({ windowId: target, matched: true, width: 192, height: 96, difference: -1 })
        expect(record.error).toBeUndefined()
        expect(record.attempts).toBeGreaterThanOrEqual(1)
        expect(record.attempts).toBeLessThanOrEqual(4)
      }
      expect(results[1]!.surfaceEpoch).toBe(results[0]!.surfaceEpoch)
      expect(results[1]!.serial).toBe(results[0]!.serial + 1)
      expect(results.map(record => record.first)).toEqual([[32, 64, 128, 255], [200, 60, 20, 255]])
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } finally {
      try { await info.attach('window-update-pictures', { body: JSON.stringify(await records()), contentType: 'application/json' }) }
      finally { await game.stop() }
    }
  })

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: a ticket passes between Windows and survives a new page`, async ({ page }, info) => {
    test.setTimeout(90000)
    const game = await launchWindowAttention(page, backend, binary, ticketOffice,
      Object.entries(ticketFiles).map(([name, body]) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(body) })))
    const office = game.surface('Tickets').locator('canvas[data-window-id]')
    const schedule = game.surface('Departures').locator('canvas[data-window-id]')
    const coast = !binary, blue = [38, 111, 165, 255], green = [38, 118, 78, 255]
    const board = async (canvas: typeof office, left: number[], right = left) => {
      await expect.poll(async () => {
        const { width, height, rgba } = await canvasPixels(canvas)
        if (width !== 160 || height !== 80) return { width, height }
        const mismatch = rgba.findIndex((v, i) => v !== (i % (width * 4) < 80 * 4 ? left : right)[i % 4])
        return mismatch === -1 ? null : { mismatch, channel: rgba[mismatch] }
      }, { timeout: 10000 }).toBeNull()
    }
    for (const restore of [false, true]) {
      if (restore) await game.reopen()
      try {
        await board(office, blue, green)
        if (restore) {
          await expect(page.getByText('ticket-resume:1:PLATFORM', { exact: true })).toBeVisible()
          await expect(page.getByText(/^ticket-saved:/)).toHaveCount(0)
        } else {
          await board(schedule, [24, 32, 49, 255])
          const choose = await pointerPixel(office, coast ? 40 : 120, 40)
          await page.mouse.click(choose.x, choose.y)
          await expect(page.getByText(`ticket-saved:${coast ? 65 : 66}:PRSCK:0`, { exact: true })).toBeVisible()
          await expect(page.locator('#save-status')).toContainText(`${binary ? 2 : 1} 个存档文件，已保存`)
        }
        await board(schedule, [211, 146, 48, 255])
        const confirm = await pointerPixel(schedule, 64, 40)
        await page.mouse.click(confirm.x, confirm.y)
        await expect(page.getByText(`ticket-return:${coast ? 'COAST' : 'HILL'}:0`, { exact: true })).toBeVisible()
        await board(schedule, coast ? blue : green)
        await board(office, blue, green)
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally {
        try { await info.attach(restore ? 'departures-reopen' : 'departures-first', {
          body: await page.locator('#logs').innerText(), contentType: 'text/plain',
        }) } finally { await game.stop() }
      }
    }
  })
