import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { test, expect, observeVideoFrames } from '../helpers/video-presentation-browser.ts'
import { launchWindowAttention, observeWindowAttentionStartup, type WindowStartupTiming } from '../helpers/web-window-attention.ts'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { installHandoffReadbacks, type ProbeWindow } from '../helpers/video-handoff-capture.ts'
import { installVideoAudioProbe, observeVideoAudio, observeVideoMedia } from '../helpers/video-audio-probe.ts'
import { installVideoAudioChannelProbe, observeVideoAudioChannels,
  type VideoAudioChannelObservation } from '../helpers/video-audio-channel-probe.ts'
import { checkVideoRefreshCleanup, installVideoSeekRegistrations, observeVideoSeekRegistrations, pendingVideoRequests } from '../helpers/video-seek-registration.ts'

const scene = (prepare: boolean) => String.raw`
var screenWindow=new Window();screenWindow.caption="Story movie";screenWindow.setInnerSize(160,80);
var background=new Layer(screenWindow,null);screenWindow.add(background);background.setSize(160,80);
background.holdAlpha=false;background.fillRect(0,0,160,80,0xff102030);
var stillA=new Layer(screenWindow,background),stillB=new Layer(screenWindow,background);
screenWindow.add(stillA);screenWindow.add(stillB);
stillA.setSize(64,48);stillB.setPos(80,0,64,48);stillA.visible=stillB.visible=true;
var periods=0,pictures=[],watchMovie=false;
function numberOn(image){
 var n=0;
 for(var bit=0;bit<7;bit++)if((image.getMainPixel(8+bit*8,12)&255)>128)n|=1<<bit;
 return n;
}
class StoryMovie extends VideoOverlay {
 function StoryMovie(w){super.VideoOverlay(w);}
 function onFrameUpdate(f){
  if(global.watchMovie)global.pictures.add(f+":"+global.numberOn(global.stillA)+":"+global.numberOn(global.stillB));
 }
 function onPeriod(reason){
  if(reason!=2)return;
  global.periods++;
  pause();position=1000;
  global.Debug.message("story-chosen:"+global.numberOn(global.stillA)+":"+global.numberOn(global.stillB));
 }
}
var sceneMovie=new StoryMovie(screenWindow);sceneMovie.mode=vomLayer;
sceneMovie.layer1=stillA;sceneMovie.layer2=stillB;sceneMovie.open("scene.mp4");sceneMovie.pause();sceneMovie.position=1000;
function storyStatus(){
 return [sceneMovie.__videoStatus,sceneMovie.position,sceneMovie.frame,periods,numberOn(stillA),numberOn(stillB)].join("|");
}
var nextScene=new Layer(screenWindow,background);screenWindow.add(nextScene);nextScene.setPos(0,56,160,24);
nextScene.holdAlpha=false;nextScene.fillRect(0,0,160,24,0xff308060);nextScene.visible=true;
nextScene.onClick=function(){
 global.watchMovie=true;
 ${prepare ? 'global.sceneMovie.prepare();' : 'global.sceneMovie.position=3025;global.Debug.message("story-restored:"+global.pictures.join("|"));'}
};
screenWindow.visible=true;screenWindow.update();
`

interface PrivatePlayback {
  held: number
  attempts: { position: number; rate: number; muted: boolean; hidden: boolean; layers: number[];
    gains: number[]; output: number[] }[]
}
type LayerPage = Window & { layerPlayback: PrivatePlayback; videoAudioChannels(): VideoAudioChannelObservation }

function pictureNumber(pixels: number[]) {
  let result = 0
  for (let bit = 0; bit < 7; bit++) {
    const sample = pixels[(12 * 64 + 8 + bit * 8) * 4]!
    if (sample > 190) result |= 1 << bit
    else expect(sample).toBeLessThan(60)
  }
  return result
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) for (const prepare of [true, false])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: ${prepare ? 'perPrepare retains a selected picture on two Layers while the decoder rewinds' : 'a stalled Layer seek privately plays through the picture and restores the exact game position'}`, async ({ page }, info) => {
    test.setTimeout(90000)
    const failures: unknown[] = [], images: unknown[] = []
    await installVideoSeekRegistrations(page, true)
    await observeVideoFrames(page, { passive: true })
    await installHandoffReadbacks(page)
    await installVideoAudioProbe(page)
    await installVideoAudioChannelProbe(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const startup = await observeWindowAttentionStartup(page), timing: WindowStartupTiming = {}
    let game: Awaited<ReturnType<typeof launchWindowAttention>> | undefined
    const observed = () => page.evaluate(() => (window as unknown as LayerPage).layerPlayback)
    try {
      game = await launchWindowAttention(page, backend, binary, scene(prepare), [{ name: 'scene.mp4', mimeType: 'video/mp4',
        buffer: readFileSync(resolve('out/verification/video-tracks/numbered-multitrack.mp4')) }], true, timing)
      await enableGameSound(page)
      const canvas = game.surface('Story movie').locator('canvas[data-window-id]')
      const capture = async (stage: string, position: number, decoder: number, displayed: number) => {
        const result = await canvas.evaluate(node => {
          const video = document.querySelector<HTMLVideoElement>('video[data-video-id]')!
          if (!video.paused || video.seeking || video.readyState < 2) throw new Error('Movie is not settled')
          return (window as unknown as ProbeWindow).handoffReadbacks.capture(video, node as HTMLCanvasElement)
        })
        images.push({ stage, ...result })
        expect(result.dropped).toBe(0)
        expect(result.media.position).toBe(position)
        expect(pictureNumber(result.media.pixels)).toBe(decoder)
        expect(result.production?.pixels).toHaveLength(64 * 48 * 4)
        const production = result.production!.pixels
        expect(pictureNumber(production)).toBe(displayed)
        expect([result.paint.width, result.paint.height]).toEqual([160, 80])
        for (const x of [0, 80]) {
          const layer: number[] = []
          for (let i = 0; i < 48; i++) {
            const at = (i * 160 + x) * 4
            layer.push(...result.paint.pixels.slice(at, at + 64 * 4))
          }
          expect(layer).toEqual(production)
        }
        if (decoder === displayed) expect(production).toEqual(result.media.pixels)
        return production
      }
      const initial = await capture('before', 1, 12, 12)
      if (!prepare) await canvas.evaluate(node => {
        const canvas = node as HTMLCanvasElement, view = window as unknown as LayerPage,
          video = document.querySelector<HTMLVideoElement>('video[data-video-id]')!,
          request = video.requestVideoFrameCallback.bind(video),
          playback: PrivatePlayback = { held: 0, attempts: [] }
        view.layerPlayback = playback
        // Withhold the notifications armed for the two destination seeks.
        // An intervening private sample now has its own independent callback.
        const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
        let pending: { hold: boolean } | undefined
        video.requestVideoFrameCallback = callback => {
          const registration = pending = { hold: false }
          return request((now, data) => { if (!registration.hold) callback(now, data) })
        }
        Object.defineProperty(video, 'currentTime', {
          ...clock,
          set(value: number) {
            if (pending && value === 3.025 && video.paused && !video.muted && playback.held < 2) {
              pending.hold = true
              playback.held++
            }
            pending = undefined
            clock.set!.call(video, value)
          },
        })
        video.addEventListener('playing', () => {
          const draw = new OffscreenCanvas(160, 80).getContext('2d', { willReadFrequently: true })!
          draw.drawImage(canvas, 0, 0)
          const sound = view.videoAudioChannels().graphs[0]!
          playback.attempts.push({ position: video.currentTime, rate: video.playbackRate, muted: video.muted,
            hidden: getComputedStyle(video).visibility === 'hidden' && !document.querySelector('.video-seek-picture'),
            layers: [0, 80].flatMap(x => [...draw.getImageData(x, 0, 64, 48).data]),
            gains: sound.gains, output: sound.output.map(channel => channel.peak) })
        })
      })
      const button = await pointerPixel(canvas, 80, 68)
      await page.mouse.click(button.x, button.y)
      if (prepare) {
        await expect(async () => {
          const blocked = page.getByRole('button', { name: '播放视频', exact: true })
          if (await blocked.isVisible()) await blocked.click({ timeout: 500 })
          await expect(page.getByText('story-chosen:12:12', { exact: true })).toHaveCount(1, { timeout: 500 })
        }).toPass({ timeout: 20000 })
        await evaluate(page, 'storyStatus()', 'pause|0|0|1|12|12', 'enter')
        const after = await capture('prepared', 0, 0, 12)
        expect(after).toEqual(initial)
        const { events } = await observeVideoSeekRegistrations(page)
        const finalSeek = events.map(event => event.event === 'seek' ? event.target : undefined).lastIndexOf(0)
        expect(finalSeek).toBeGreaterThan(0)
        expect(events.slice(finalSeek + 1).some(event => event.event === 'frame' && event.mediaTime === 0)).toBe(true)
      } else {
        await expect(page.getByText('story-restored:36:36:36', { exact: true })).toBeVisible({ timeout: 20000 })
        await evaluate(page, 'storyStatus()', 'pause|3025|36|0|36|36', 'enter')
        const after = await capture('restored', 3.025, 36, 36)
        expect(after).not.toEqual(initial)
        const playback = await observed()
        expect(playback.held).toBe(2)
        expect(playback.attempts).toHaveLength(1)
        const preview = playback.attempts[0]!
        expect(preview).toMatchObject({ rate: .5, muted: true, hidden: true, gains: [0, 0], output: [0, 0] })
        expect(preview.position).toBeGreaterThanOrEqual(2.799999)
        expect(preview.layers).toEqual([...initial, ...initial])
        expect((await observeVideoAudioChannels(page)).graphs[0]?.gains).toEqual([1, 1])
      }
      expect(pendingVideoRequests(await observeVideoSeekRegistrations(page))).toEqual([])
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try {
      await info.attach('paused-layer-frames.json.gz', { contentType: 'application/gzip',
        body: gzipSync(JSON.stringify({ images, playback: await observed() })) })
      await info.attach('paused-layer-clocks', { contentType: 'application/json',
        body: JSON.stringify({ timing, startup: await startup.evaluate(({ start, observer }) => { observer.disconnect(); return start }),
          media: await observeVideoMedia(page), registrations: await observeVideoSeekRegistrations(page),
          audio: await observeVideoAudioChannels(page), logs: await page.locator('#logs').innerText() }) })
    } catch (error) { failures.push(error) }
    try { await startup.dispose() } catch (error) { failures.push(error) }
    try {
      if (game) await game.stop()
      else if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      await expect(page.locator('video,.video-plane,.video-seek-picture')).toHaveCount(0)
      const registrations = await observeVideoSeekRegistrations(page)
      expect(pendingVideoRequests(registrations)).toEqual([])
      checkVideoRefreshCleanup(registrations)
      expect((await observeVideoAudio(page)).liveUrls).toBe(0)
      expect(await observeVideoAudioChannels(page)).toMatchObject({ errors: [], graphs: [], liveProbeNodes: 0 })
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Paused Layer presentation or cleanup failed', { cause: failures[0] })
  })
