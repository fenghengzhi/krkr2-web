import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { installDelayedOpening, type DelayedOpeningWindow } from '../helpers/video-delayed-opening.ts'
import { installHandoffReadbacks, type ProbeWindow } from '../helpers/video-handoff-capture.ts'
import { installVideoAudioProbe, observeVideoAudio, observeVideoMedia } from '../helpers/video-audio-probe.ts'

const source = String.raw`
var introWindow=new Window();introWindow.caption="Opening scene";introWindow.setInnerSize(160,80);
var introRoot=new Layer(introWindow,null);introWindow.add(introRoot);introRoot.setSize(160,80);
introRoot.holdAlpha=false;introRoot.fillRect(0,0,160,80,0xff102030);
var introLeft=new Layer(introWindow,introRoot),introRight=new Layer(introWindow,introRoot);
introWindow.add(introLeft);introWindow.add(introRight);
introLeft.setPos(0,0,64,48);introRight.setPos(80,0,64,48);introLeft.visible=introRight.visible=true;
function introNumber(image){
 var n=0;
 for(var bit=0;bit<7;bit++)if((image.getMainPixel(8+bit*8,12)&255)>128)n|=1<<bit;
 return n;
}
var introFrames=[];
class OpeningMovie extends VideoOverlay{
 function OpeningMovie(w){super.VideoOverlay(w);}
 function onFrameUpdate(f){
  global.introFrames.add(f+"/"+global.introNumber(global.introLeft)+"/"+global.introNumber(global.introRight));
 }
}
var introMovie=new OpeningMovie(introWindow);introMovie.mode=vomLayer;
introMovie.layer1=introLeft;introMovie.layer2=introRight;
function introState(){return [introMovie.__videoStatus,introMovie.position,introMovie.frame,
 introNumber(introLeft),introNumber(introRight)].join("|");}
var introButton=new Layer(introWindow,introRoot);introWindow.add(introButton);
introButton.setPos(0,56,160,24);introButton.holdAlpha=false;
introButton.fillRect(0,0,160,24,0xff406080);introButton.visible=true;
introButton.onClick=function(){
 global.introMovie.open("intro.mp4");global.introMovie.pause();global.introMovie.frame=0;
 global.Debug.message("opening-ready:"+global.introState());
};
introWindow.visible=true;introWindow.update();
`

function numberOn(pixels: readonly number[]) {
  expect(pixels).toHaveLength(12288)
  let number = 0
  for (let bit = 0; bit < 7; bit++) {
    const at = (12 * 64 + 8 + bit * 8) * 4
    expect(pixels[at + 3]).toBe(255)
    if (pixels[at]! > 190) number |= 1 << bit
    else expect(pixels[at]!).toBeLessThan(60)
  }
  return number
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
for (const mode of ['return', 'short-range', 'stop', 'regressed', 'stalled'] as const)
  test(`${backend}/${binary ? 'bytecode' : 'source'}/${mode}: a late opening cannot give two Layers an old frame at a cached ${mode === 'regressed' ? 'interior clock' : 'zero'}`, async ({ page }, info) => {
    test.setTimeout(60000)
    const directory = resolve('out/verification/video-tracks'), buffer = readFileSync(resolve(directory, 'opening-pictures.mp4'))
    const reference = JSON.parse(readFileSync(resolve(directory, 'opening-clock.json'), 'utf8'))
    expect(reference).toMatchObject({ commit: process.env.GITHUB_SHA, runId: process.env.GITHUB_RUN_ID,
      zeroPackets: [0, 1, 2], zeroSha256: createHash('sha256').update(buffer).digest('hex') })
    const failures: unknown[] = [], pictures: unknown[] = []
    const trace = () => page.evaluate(() => (window as unknown as DelayedOpeningWindow).openingTrace())
    let game: Awaited<ReturnType<typeof launchWindowAttention>> | undefined
    await installHandoffReadbacks(page)
    await installVideoAudioProbe(page)
    const target = mode === 'regressed' && binary ? 1 : 2
    await installDelayedOpening(page, mode, target)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    try {
      game = await launchWindowAttention(page, backend, binary, source,
        [{ name: 'intro.mp4', mimeType: 'video/mp4', buffer }], true)
      const canvas = game.surface('Opening scene').locator('canvas[data-window-id]')
      const ready = page.getByText('opening-ready:pause|0|0|0|0', { exact: true })
      await canvas.click({ position: { x: 80, y: 68 } })
      if (mode === 'stop') {
        await expect.poll(() => page.evaluate(() => (window as unknown as DelayedOpeningWindow).openingTrace().held),
          { timeout: 15000, intervals: [50] }).toBe(1)
        await expect(page.getByText(/^opening-ready:/)).toHaveCount(0)
        await page.locator('#stop').press('Enter')
        await game.waitForStopped()
        const before = await trace()
        expect(before.cancelled).toBeGreaterThan(0)
        expect(before.pending).toBe(0)
        expect(await page.evaluate(() => (window as unknown as DelayedOpeningWindow).releaseLate())).toBe(before.cancelled)
        await expect(page.getByText(/^opening-ready:/)).toHaveCount(0)
        expect((await trace()).seeks).toEqual(before.seeks)
      } else {
        await expect(ready).toBeVisible({ timeout: 20000 })
        if (mode === 'stalled') {
          const recovered = await trace()
          expect(recovered.seeks.slice(-4).map(seek => seek.to)).toEqual([0, .5, 2, 0])
          expect(recovered.cancelled).toBeGreaterThan(0)
          expect(recovered.held).toBe(0)
          // Deliver callbacks that the real compositor produced before the
          // retry. None may change the clock, image or script delivery count.
          expect(await page.evaluate(() => (window as unknown as DelayedOpeningWindow).releaseLate())).toBe(recovered.cancelled)
          expect((await trace()).seeks).toEqual(recovered.seeks)
        }
        await evaluate(page, 'introState()', 'pause|0|0|0|0')
        await evaluate(page, 'introFrames.join(",")', '0/0/0')
        const sample = await canvas.evaluate(node => {
          const video = document.querySelector<HTMLVideoElement>('video[data-video-id]')!
          return (window as unknown as ProbeWindow).handoffReadbacks.capture(video, node as HTMLCanvasElement)
        })
        pictures.push(sample)
        const observed = await trace()
        expect(sample.media).toMatchObject({ position: 0, paused: true, seeking: false, width: 64, height: 48 })
        expect(sample.dropped).toBe(0)
        expect(sample.media.pixels).toEqual(observed.original)
        expect(sample.production?.position).toBe(0)
        expect(sample.production?.pixels).toEqual(observed.original)
        expect([sample.paint.width, sample.paint.height]).toEqual([160, 80])
        for (const x of [0, 80]) {
          const image: number[] = []
          for (let row = 0; row < 48; row++) {
            const from = (row * 160 + x) * 4
            image.push(...sample.paint.pixels.slice(from, from + 64 * 4))
          }
          expect(image).toEqual(observed.original)
        }
        expect(observed.frames.at(-1)).toMatchObject({ time: 0, delayed: false })
        expect(observed.pending).toBe(0)
        await expect(page.locator('.video-presentation-surface')).toHaveCount(0)
      }
      const observed = await trace()
      expect(observed.released).toMatchObject({ muted: true, private: true })
      if (mode === 'regressed') expect(observed.released!.reported).toBeGreaterThanOrEqual(target)
      else expect(observed.released!.reported).toBe(0)
      expect(observed.released!.at - observed.playing!).toBeGreaterThan(1000)
      expect(observed.released!.position).toBeGreaterThanOrEqual(target)
      expect(observed.captured!.at).toBeLessThan(observed.released!.at)
      expect(observed.captured!.position).toBeLessThan(1)
      expect(observed.samples.at(-1)?.picture).toBe(target)
      expect(numberOn(observed.original)).toBe(0)
      expect(numberOn(observed.later)).toBe(target)
      expect(observed.frames[0]).toMatchObject({ time: 0, delayed: true })
      expect(observed.frames.at(-1)!.count).toBeGreaterThan(observed.frames[0]!.count)
      expect(observed.seeks[0]!.from).toBeGreaterThanOrEqual(target)
      expect(observed.seeks[0]!.reported).toBe(mode === 'regressed' ? .25 : 0)
      const other = target === 1 ? 2 : 1
      expect(observed.seeks[0]!.to).toBe(mode === 'short-range' ? 0 : other)
      expect(observed.seeks.at(-1)!.to).toBe(0)
      for (const seek of observed.seeks) expect(seek).toMatchObject({ paused: true, pending: 1, private: true })
      if (mode === 'short-range') expect(observed.seeks.every(s => s.to < .75)).toBe(true)
      else expect(observed.frames.some(f => f.time === other && !f.delayed)).toBe(true)
    } catch (error) { failures.push(error) }
    try {
      await info.attach('delayed-opening', { contentType: 'application/json', body: JSON.stringify({
        trace: await trace(), pictures, media: await observeVideoMedia(page), audio: await observeVideoAudio(page),
        logs: await page.locator('#logs').innerText() }) })
    } catch (error) { failures.push(error) }
    try {
      if (game) await game.stop()
      await expect(page.locator('video,.video-presentation-surface,.video-refresh')).toHaveCount(0)
      expect(await observeVideoAudio(page)).toMatchObject({ liveUrls: 0, graphs: [] })
      expect(await trace()).toMatchObject({ pending: 0, held: 0 })
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Opening playback or cleanup failed', { cause: failures[0] })
  })
