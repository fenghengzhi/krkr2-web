import { test, expect } from '@playwright/test'
import { gpuStats, gpuWorker, injectGpu, loseGpu, restoreGpu } from '../helpers/gpu-browser.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'

const source = String.raw`
var panelWindow=new Window();panelWindow.caption="Dialogue updates";panelWindow.setInnerSize(193,83);
var panel=new Layer(panelWindow,null);panelWindow.add(panel);panel.setSize(193,83);panel.holdAlpha=false;
var badge=new Layer(panelWindow,panel);panelWindow.add(badge);badge.setSize(24,16);badge.holdAlpha=false;
badge.fillRect(0,0,24,16,0xffe8c060);badge.fillRect(13,11,4,2,0xff3078b8);
function background(){panel.fillRect(0,0,193,83,0xff18304c);}
function marker(){
 panel.setClip(181,75,12,8);panel.copyRect(176,70,badge,0,0,24,16);panel.setClip();
}
function dialogue(){panel.font.height=-18;panel.drawText(14,8,"Continue",0xffffff);}
var panelStep=0;
panel.onClick=function(){
 global.panelStep++;
 if(global.panelStep==1)global.marker();
 if(global.panelStep==2)global.dialogue();
 if(global.panelStep==3){global.background();global.marker();global.dialogue();}
 global.panelWindow.update();
 global.Debug.message("panel-step:"+global.panelStep);
};
background();panelWindow.visible=true;
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: clipped choice and dialogue uploads match a full redraw and GPU restoration`, async ({ page }, info) => {
    test.setTimeout(90000)
    await injectGpu(page)
    const game = await launchWindowAttention(page, backend, binary, source),
      canvas = game.surface('Dialogue updates').locator('canvas[data-window-id]'),
      worker = await gpuWorker(page), records: unknown[] = [],
      click = async (step: number) => {
        const point = await pointerPixel(canvas, step * 28, 58)
        await page.mouse.click(point.x, point.y)
        await expect(page.getByText('panel-step:' + step, { exact: true })).toBeVisible()
      },
      pixels = () => canvas.evaluate(node => {
        const canvas = node as HTMLCanvasElement
        if (canvas.width !== 193 || canvas.height !== 83) throw new Error('Dialogue canvas size changed')
        const context = new OffscreenCanvas(193, 83).getContext('2d')!
        context.drawImage(canvas, 0, 0)
        return [...context.getImageData(0, 0, 193, 83).data]
      }),
      stats = async (stage: string) => {
        const value = await gpuStats(worker)
        records.push({ stage, ...value })
        expect(value.rowLength).toBe(0)
        return value
      }
    try {
      const background = Array(193 * 83).fill([24, 48, 76, 255]).flat()
      await expect.poll(async () => (await pixels()).every((byte, i) => byte === background[i])).toBe(true)
      const initial = await stats('background')
      await click(1)
      const marked = background.slice()
      for (let y = 75; y < 83; y++) for (let x = 181; x < 193; x++) {
        const index = (y * 193 + x) * 4
        marked.splice(index, 4, ...((x >= 189 && y >= 81) ? [48, 120, 184, 255] : [232, 192, 96, 255]))
      }
      await expect.poll(async () => (await pixels()).findIndex((byte, i) => byte !== marked[i])).toBe(-1)
      const marker = await stats('clipped-choice')
      expect(marker.uploads).toBe(initial.uploads)
      expect(marker.subUploads).toBe(initial.subUploads + 1)
      expect(marker.lastUpdate).toEqual({ x: 181, y: 75, width: 12, height: 8, offset: (75 * 193 + 181) * 4 })
      expect(marker.subPixels - initial.subPixels).toBe(96)
      await click(2)
      await expect.poll(async () => (await gpuStats(worker)).subUploads).toBeGreaterThan(marker.subUploads)
      const text = await pixels(), caption = await stats('dialogue')
      expect(caption.uploads).toBe(marker.uploads)
      expect(caption.subPixels - marker.subPixels).toBeLessThan(193 * 83)
      expect(text.slice(0, 193 * 55 * 4)).not.toEqual(marked.slice(0, 193 * 55 * 4))
      expect(text.slice(193 * 75 * 4)).toEqual(marked.slice(193 * 75 * 4))
      await info.attach('dialogue', { body: await canvas.screenshot(), contentType: 'image/png' })
      await click(3)
      await expect.poll(async () => (await gpuStats(worker)).uploads).toBeGreaterThan(caption.uploads)
      expect(await pixels()).toEqual(text)
      const redrawn = await stats('full-redraw')
      await loseGpu(worker)
      await expect(page.locator('#status')).toHaveText('等待画面恢复')
      await restoreGpu(worker)
      await expect(page.locator('#status')).toHaveText('运行中')
      const restored = await stats('restored')
      expect(restored.uploads).toBeGreaterThan(redrawn.uploads)
      expect(await pixels()).toEqual(text)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } finally {
      await info.attach('dialogue-texture-uploads', { contentType: 'application/json', body: JSON.stringify(records) })
      await game.stop()
    }
  })
