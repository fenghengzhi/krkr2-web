import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { installVideoAudioProbe, observeVideoAudio, observeVideoMedia } from '../helpers/video-audio-probe.ts'
import { observeVideoFrames } from '../helpers/video-presentation-browser.ts'
import { installVideoSeekRegistrations, observeVideoSeekRegistrations, pendingVideoRequests } from '../helpers/video-seek-registration.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { stopGeometryPage } from '../helpers/window-geometry-browser.ts'

const source = `
var mfWindow=new Window();mfWindow.caption="Cutscene";mfWindow.setInnerSize(144,112);mfWindow.visible=true;
var mfRoot=new Layer(mfWindow,null);mfRoot.setSize(144,112);mfRoot.fillRect(0,0,144,112,0xff203040);
class Cutscene extends VideoOverlay {
  var states=[],frames=0,periods=[];
  function Cutscene(w){super.VideoOverlay(w);}
  function onStatusChanged(s){states.add(s);Debug.message("mf-state="+states.join(","));}
  function onFrameUpdate(n){frames++;}
  function onPeriod(reason){
    periods.add(reason);
    if(reason==perLoop) loop=false;
    Debug.message("mf-period="+periods.join(","));
  }
}
var film=new Cutscene(mfWindow);film.mode=vomMFEVR;film.setBounds(8,8,128,96);film.visible=true;
film.open("chapter.mp4");
Debug.message("mf-open="+film.states.join(","));
function mfControls(){
  film.mode=vomLayer;film.prepare();film.frame=12;film.position=2000;film.rewind();
  film.audioVolume=50999;film.audioBalance=-50999;
  film.mixingMovieAlpha=.25;film.mixingMovieBGColor=0xff0000;film.brightness=5;
  film.enabledAudioStream=1;film.enabledVideoStream=1;
  return [film.mode,film.position,film.originalWidth,film.originalHeight,int(film.fps),
    film.audioVolume,film.audioBalance,film.numberOfVideoStream,film.numberOfAudioStream,
    film.enabledAudioStream,film.enabledVideoStream,int(film.mixingMovieAlpha),int(film.brightness)].join(",");
}
function mfJump(){
  film.playRate=.5;film.frame=12;film.position=1900;film.pause();
  return film.states.join(",");
}
function mfStay(){
  var p=film.position,f=film.frame;
  film.position=0;film.frame=0;film.rewind();
  return [int(p==film.position && f==film.frame),film.frames,film.periods.count].join(",");
}
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  test(`${backend}/${binary ? 'bytecode' : 'source'}: MF cutscene reports real transport states and returns to the story after one loop`,
    async ({ page }, info) => {
      test.setTimeout(120000)
      const evidence: unknown[] = [], failures: unknown[] = []
      await installVideoAudioProbe(page)
      await installVideoSeekRegistrations(page)
      await observeVideoFrames(page, { passive: true })
      await page.goto('/?backend=' + backend)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      let game: Awaited<ReturnType<typeof launchWindowAttention>> | undefined
      const inspect = async (phase: string) => {
        const media = await observeVideoMedia(page), audio = await observeVideoAudio(page),
          traces = await observeVideoSeekRegistrations(page)
        evidence.push({ phase, media, audio, traces, logs: await page.locator('#logs').innerText() })
        return { media, audio, traces }
      }
      const state = (list: string) => expect(page.getByText('mf-state=' + list, { exact: true })).toBeVisible()
      const run = (expression: string, value: string) => evaluate(page, expression, value, 'enter')
      try {
        game = await launchWindowAttention(page, backend, binary, source, [{
          name: 'chapter.mp4', mimeType: 'video/mp4',
          buffer: readFileSync(resolve('out/verification/video-tracks/numbered-multitrack.mp4')),
        }], true)
        await expect(page.getByText('mf-open=stop', { exact: true })).toBeVisible()
        await state('stop,ready')
        await enableGameSound(page)
        const video = page.locator('video[data-video-id]')
        const before = await inspect('ready')
        const seeks = async () => (await observeVideoSeekRegistrations(page)).events.filter(e => e.event === 'seek')
        await run('mfControls()', '3,0,64,48,12,50000,-50000,0,0,-1,-1,0,-1')
        expect(await seeks()).toEqual(before.traces.events.filter(e => e.event === 'seek'))
        await expect(video).toBeVisible()
        await expect(video).toHaveCSS('opacity', '1')
        await expect(page.locator('.video-mixing-bitmap')).toHaveCount(0)
        // Deny only the first public start. The retry must use the real
        // activation button and the already opened media element.
        await video.evaluate(element => {
          const media = element as HTMLVideoElement
          Object.defineProperty(media, 'play', { configurable: true, value() {
            Reflect.deleteProperty(media, 'play')
            return Promise.reject(new DOMException('Require activation', 'NotAllowedError'))
          } })
        })
        await run('(film.setPeriodEvent(3),film.setSegmentLoop(2,5),film.play(),film.states.join(","))', 'stop,ready')
        const activate = page.getByRole('button', { name: '播放视频', exact: true })
        await expect(activate).toBeVisible()
        await run('film.__videoStatus', 'ready')
        await activate.click()
        await state('stop,ready,play')
        await video.scrollIntoViewIfNeeded()
        await expect(async () => {
          const graph = (await observeVideoAudio(page)).graphs[0]!
          expect(graph.state).toBe('running')
          expect(graph.peak).toBeGreaterThan(.001)
          expect(Math.abs(graph.frequency - 440)).toBeLessThan(40)
        }).toPass({ timeout: 12000 })
        await inspect('audible')
        await run('mfJump()', 'stop,ready,play')
        await state('stop,ready,play,pause')
        const stopped = await inspect('paused'), first = stopped.media.videos[0]!
        expect(first).toMatchObject({ paused: true, seeking: false, playbackRate: .5 })
        expect(first.position).toBeGreaterThanOrEqual(1.89999)
        const writes = await seeks()
        expect(writes.some(e => Math.abs((e.target ?? -1) - .9999996) < 1e-9)).toBe(true)
        expect(writes.some(e => e.target === 1.9)).toBe(true)
        await run('mfStay()', '1,0,0')
        expect(await seeks()).toEqual(writes)
        expect((await observeVideoMedia(page)).videos[0]!.position).toBe(first.position)
        await run('(film.stop(),film.states.join(","))', 'stop,ready,play,pause')
        await state('stop,ready,play,pause,stop')
        await run('(film.loop=true,film.playRate=2,film.play(),1)', '1')
        await state('stop,ready,play,pause,stop,play')
        await expect(page.getByText('mf-period=0', { exact: true })).toBeVisible()
        await state('stop,ready,play,pause,stop,play,stop')
        await run('[film.frames,film.periods.join("|"),film.__videoStatus].join(",")', '0,0,stop')
        const end = await inspect('ended')
        expect(end.media.videos[0]!.ended).toBe(true)
        expect(end.traces.events.some(e => e.event === 'frame' && (e.mediaTime ?? 0) > 4)).toBe(true)
        await run('(film.close(),film.states.join(","))', 'stop,ready,play,pause,stop,play,stop,unload')
        await expect(video).toHaveCount(0)
        const closed = await inspect('closed')
        expect(closed.audio.graphs).toHaveLength(0)
        expect(closed.audio.liveUrls).toBe(0)
        expect(pendingVideoRequests(closed.traces)).toEqual([])
      } catch (error) { failures.push(error) }
      try { if (failures.length) await inspect('failure') } catch (error) { failures.push(error) }
      await info.attach('mf-cutscene', { contentType: 'application/json', body: JSON.stringify(evidence) })
      try {
        if (game) await game.stop()
        else await stopGeometryPage(page)
      } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'MF cutscene playback and cleanup failed')
    })
}
