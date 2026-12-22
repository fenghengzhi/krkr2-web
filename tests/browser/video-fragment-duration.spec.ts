import { readFileSync } from 'node:fs'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { test, expect, observeVideoFrames } from '../helpers/video-presentation-browser.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { boxes, required } from '../helpers/mp4-test-boxes.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { installVideoAudioProbe, observeVideoAudio, observeVideoMedia, type VideoAudioObservation } from '../helpers/video-audio-probe.ts'
import { installHandoffReadbacks } from '../helpers/video-handoff-capture.ts'
import { selectionReadbacks } from '../helpers/video-selection-capture.ts'
import { installVideoSeekRegistrations, observeVideoSeekRegistrations } from '../helpers/video-seek-registration.ts'

function expectColorSpan(pixels: readonly number[], color: 'red' | 'green' | 'blue') {
  const rgba = color === 'red' ? [255, 0, 0, 255] : color === 'green' ? [0, 255, 0, 255] : [0, 0, 255, 255]
  // The authored flat colors pass through H.264 and YUV conversion.
  expect(pixels).toHaveLength(64 * 48 * 4)
  expect(pixels.every((value, at) => at % 4 === 3 ? value === 255 : Math.abs(value - rgba[at % 4]!) < 16)).toBe(true)
}

const source = String.raw`
var fragmentWindow=new Window();fragmentWindow.caption="Cutscene language";fragmentWindow.setInnerSize(160,96);fragmentWindow.visible=true;
var fragmentRoot=new Layer(fragmentWindow,null);fragmentWindow.add(fragmentRoot);fragmentRoot.setSize(160,96);fragmentRoot.holdAlpha=false;fragmentRoot.fillRect(0,0,160,96,0xff102030);
var fragmentImage=new Layer(fragmentWindow,fragmentRoot),fragmentCopy=new Layer(fragmentWindow,fragmentRoot);
fragmentWindow.add(fragmentImage);fragmentWindow.add(fragmentCopy);fragmentImage.visible=fragmentCopy.visible=true;fragmentCopy.left=80;
fragmentImage.setSize(64,48);fragmentImage.holdAlpha=false;fragmentImage.fillRect(0,0,64,48,0xff403020);
fragmentCopy.setSize(64,48);fragmentCopy.holdAlpha=false;fragmentCopy.fillRect(0,0,64,48,0xff203040);
var fragmentMovie=new VideoOverlay(fragmentWindow);fragmentMovie.mode=vomLayer;fragmentMovie.layer1=fragmentImage;fragmentMovie.layer2=fragmentCopy;fragmentMovie.visible=true;
var fragmentUpdates=0;fragmentMovie.onFrameUpdate=function(frame){global.fragmentUpdates++;};
fragmentMovie.open("cutscene.mp4");fragmentMovie.loop=true;fragmentMovie.pause();
var fragmentDuration=fragmentMovie.totalTime,fragmentSerial=0,fragmentCue=__CUE__;
if(fragmentDuration<6000 || fragmentDuration>7000)throw new Exception("Incomplete cutscene duration: "+fragmentDuration);
function fragmentAction(action){
 if(action==0){fragmentMovie.position=fragmentCue;fragmentMovie.play();}
 else if(action==1){
  var before=fragmentMovie.position,state=fragmentMovie.__videoStatus;
  fragmentMovie.selectAudioStream(1-fragmentMovie.enabledAudioStream);
  var after=fragmentMovie.position;
  if(fragmentMovie.__videoStatus!=state || after<before-1 || after>before+(state=="play"?1000:1))throw new Exception("Language changed the cutscene clock");
 }else{fragmentMovie.pause();fragmentMovie.position=fragmentCue;}
 if(fragmentMovie.totalTime!=fragmentDuration)throw new Exception("Language changed the cutscene duration");
 Debug.message("fragment-button:__CONTAINER__:"+(fragmentSerial++)+":"+action+":"+fragmentMovie.__videoStatus+":"+fragmentMovie.enabledAudioStream);
}
var fragmentPlay=new Layer(fragmentWindow,fragmentRoot),fragmentLanguage=new Layer(fragmentWindow,fragmentRoot),fragmentPause=new Layer(fragmentWindow,fragmentRoot);
fragmentWindow.add(fragmentPlay);fragmentWindow.add(fragmentLanguage);fragmentWindow.add(fragmentPause);
fragmentPlay.setPos(0,60,50,32);fragmentLanguage.setPos(55,60,50,32);fragmentPause.setPos(110,60,50,32);
fragmentPlay.holdAlpha=fragmentLanguage.holdAlpha=fragmentPause.holdAlpha=false;
fragmentPlay.fillRect(0,0,50,32,0xff307040);fragmentLanguage.fillRect(0,0,50,32,0xff305080);fragmentPause.fillRect(0,0,50,32,0xff804030);
fragmentPlay.visible=fragmentLanguage.visible=fragmentPause.visible=true;
fragmentPlay.onClick=function(){global.fragmentAction(0);};fragmentLanguage.onClick=function(){global.fragmentAction(1);};fragmentPause.onClick=function(){global.fragmentAction(2);};
Debug.message("fragment-menu-ready:__CONTAINER__");
`

const bookmark = String.raw`
function saveCutscene(){
 var m=global.fragmentMovie;
 var b=%[audio:m.enabledAudioStream,clock:m.position,frame:m.frame,frames:m.numberOfFrame];
 (global.Dictionary.saveStruct incontextof b)(System.dataPath+"scene.kdt","b");
 return [b.audio,b.clock,b.frame,b.frames].join("|");
}
function loadCutscene(){
 var b=Scripts.evalStorage(System.dataPath+"scene.kdt"),m=global.fragmentMovie;
 m.selectAudioStream(b.audio);m.position=b.clock;
 if(m.numberOfFrame!==b.frames || m.frame!==b.frame)throw new Exception("Chapter clock changed");
 return [m.enabledAudioStream,m.position,m.frame,m.numberOfFrame].join("|");
}
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
for (const edit of ['', '/offset edit', '/delayed edit', '/single voice']) {
  const single = edit === '/single voice'
  const title = single ? 'a delayed single-language cutscene reopens at a bookmark after the soundtrack ends'
    : 'finite fragmented cutscenes seek past the initial fragment and switch audible languages from real buttons'
  test(`${backend}/${binary ? 'bytecode' : 'source'}${edit}: ${title}`, async ({ page }, info) => {
    test.setTimeout(120000)
    const failures: unknown[] = [], errors: string[] = [], readings: unknown[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await installVideoSeekRegistrations(page)
    // The first (and only) submission at a paused opening can arrive
    // before loadedmetadata. Observe the host's real request from the start.
    await installVideoAudioProbe(page); await installHandoffReadbacks(page)
    await observeVideoFrames(page, { passive: true })
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const canvas = page.locator('.game-window').filter({ has: page.locator('.game-window-title', { hasText: /^Cutscene language$/ }) }).locator('canvas[data-window-id]'),
      audio = async (hz: number) => {
        await expect(async () => {
          const activation = page.getByRole('button', { name: '播放视频', exact: true })
          if (await activation.isVisible()) await activation.click({ timeout: 500 })
          const value = await observeVideoAudio(page)
          expect(value.graphs).toHaveLength(1); expect(value.liveUrls).toBe(1)
          expect(value.graphs[0]!.state).toBe('running'); expect(value.graphs[0]!.peak).toBeGreaterThan(.01)
          expect(Math.abs(value.graphs[0]!.frequency - hz)).toBeLessThan(25)
        }).toPass({ timeout: 12000 })
        return observeVideoAudio(page)
      }, stop = async () => {
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
        await expect(page.locator('#status')).toHaveText('待机')
        await expect(page.locator('video')).toHaveCount(0)
        await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
        const value = await observeVideoAudio(page)
        expect(value.graphs).toHaveLength(0); expect(value.liveUrls).toBe(0); expect(value.createdUrls).toBe(value.revokedUrls)
      }
    try {
      const offsetEdit = edit !== '', delay = single || edit === '/delayed edit' ? .5 : 0, cue = 2 + delay
      const expectedDuration = offsetEdit ? 6 + delay : 37 / 6, firstPts = offsetEdit ? delay : 1 / 6
      const expectSilentOpening = async (movie: Buffer) => {
        const end = required(boxes(movie), 'moov').end
        const result = await page.locator('video[data-video-id]').evaluate(async (node, end) => {
          const video = node as HTMLVideoElement
          const blob = await (await fetch(video.currentSrc || video.src)).blob()
          return { size: blob.size, prefix: Array.from(new Uint8Array(await blob.slice(end - 334, end).arrayBuffer())) }
        }, end)
        readings.push({ phase: 'decoder-audio-opening', ...result })
        expect(result.size).toBe(movie.length)
        const bytes = Buffer.from(result.prefix)
        expect(boxes(bytes).map(box => [box.kind, box.end - box.start])).toEqual([['moof', 188], ['mdat', 146]])
        expect(bytes.toString('ascii', 12, 16)).toBe('mfhd')
        expect(bytes.readUInt32BE(20)).toBe(0)
        expect(bytes.subarray(196)).toEqual(Buffer.concat(Array(23).fill(Buffer.from([0x21, 0x10, 4, 0x60, 0x8c, 0x1c]))))
      }
      const expectDecoderDuration = async (seconds: number, movie: Buffer) => {
        // The offset-only AAC file has 289024 coded samples and one
        // 1024-sample priming packet. Some demuxers return the unedited
        // length even after the picture clock has been restored. Verify
        // that exact raw endpoint independently from the TJS clock.
        if (offsetEdit && !delay && seconds > expectedDuration + .001001)
          expect(Math.abs(seconds - 289024 / 48000)).toBeLessThanOrEqual(.000001)
        else if (delay && !single && Math.abs(seconds - 312576 / 48000) <= .000001) {
          await expectSilentOpening(movie)
          await evaluate(page, 'fragmentMovie.enabledAudioStream+"|"+fragmentMovie.totalTime', '1|6500')
        } else if (delay && seconds > expectedDuration + .001001) {
          // This raw endpoint is possible only on voice zero after the
          // actual decoder gained the 24000 samples in a 344-byte fragment.
          expect(Math.abs(seconds - 313024 / 48000)).toBeLessThanOrEqual(.000001)
          const size = await page.locator('video[data-video-id]').evaluate(async node => {
            const video = node as HTMLVideoElement
            return (await (await fetch(video.currentSrc || video.src)).blob()).size
          })
          expect(size).toBe(movie.length + 344)
          await evaluate(page, 'fragmentMovie.enabledAudioStream+"|"+fragmentMovie.totalTime', '0|6500')
        } else expect(Math.abs(seconds - expectedDuration)).toBeLessThanOrEqual(.001001)
      }
      const filesToOpen = single ? ['single-delayed-edit']
        : offsetEdit ? [delay ? 'fragment-delayed-edit' : 'fragment-open-edit'] : ['fragmented', 'interleaved']
      for (const container of filesToOpen) {
        const startEvent = (await observeVideoSeekRegistrations(page)).events.length
        const movie = readFileSync(`out/verification/video-tracks/${container}.mp4`)
        const files = [
          { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
            ? 'Scripts.compileStorage("language.tjs","savedata/language.cjs",false,true,false);Scripts.execStorage("savedata/language.cjs");'
            : 'Scripts.execStorage("language.tjs");') },
          { name: 'language.tjs', mimeType: 'text/plain', buffer: Buffer.from((offsetEdit
            ? source.replace('open("cutscene.mp4")', 'open("movies.xp3>cutscene.mp4")') + bookmark
            : source).replaceAll('__CONTAINER__', container).replace('__CUE__', String(cue * 1000))) },
          offsetEdit ? { name: 'movies.xp3', mimeType: 'application/octet-stream', buffer: xp3Fixture({ 'cutscene.mp4': movie }).bytes }
            : { name: 'cutscene.mp4', mimeType: 'video/mp4', buffer: movie },
        ]
        await page.locator('#files').setInputFiles(files)
        await expect(page.getByText(`fragment-menu-ready:${container}`, { exact: true })).toBeVisible()
        await expect(page.locator('#evaluate')).toBeEnabled()
        if (single) await evaluate(page, '(fragmentLanguage.visible=false,fragmentMovie.numberOfAudioStream)', '1')
        await enableGameSound(page)
        let serial = 0
        const click = async (action: number, status: string, stream: number) => {
          const point = await pointerPixel(canvas, action * 55 + 25, 76)
          await page.mouse.click(point.x, point.y)
          await expect(page.getByText(`fragment-button:${container}:${serial++}:${action}:${status}:${stream}`, { exact: true })).toBeVisible()
        }, capture = async (label: string, expectedSeconds = cue, displayed: 'movie' | 'title' = 'movie') => {
          const result = await selectionReadbacks(canvas)
          await info.attach(`${container}-${label}`, { contentType: 'application/gzip', body: gzipSync(Buffer.from(JSON.stringify(result))) })
          expect(result.videos).toHaveLength(1)
          const video = result.videos[0]!
          expect(video.error).toBeUndefined(); expect(video.after).toEqual(video.before)
          expect(video.before.paused).toBe(true); expect(video.before.seeking).toBe(false)
          expect(Math.abs(video.before.position - expectedSeconds)).toBeLessThanOrEqual(.000001)
          await expectDecoderDuration(video.before.duration, movie)
          expect(Number(video.before.presentedFrames)).toBeGreaterThan(0)
          const image = video.capture!
          if (expectedSeconds === cue || expectedSeconds === cue + .5) {
            // Each six-frame fragment begins with a sync picture delayed by
            // two 12 fps ticks. Independently observe the decoder callback
            // and require the entire raster of the picture it submitted.
            const pts = Number(video.before.presentedTime)
            const sync = Math.abs(pts - (expectedSeconds + firstPts - delay)) <= .000001
            if (offsetEdit) expect(sync).toBe(true)
            else if (!sync) expect(Math.abs(pts - expectedSeconds)).toBeLessThanOrEqual(.000001)
            expectColorSpan(image.reads.cpu, expectedSeconds === cue
              ? (sync ? 'green' : 'red') : (sync ? 'blue' : 'green'))
          }
          expect([image.media.width, image.media.height]).toEqual([64, 48])
          expect(image.reads.cpuRepeated).toEqual(image.reads.cpu); expect(image.reads.cpuRedrawn).toEqual(image.reads.cpu)
          if (displayed === 'movie') {
            expect(image.production).toBeDefined(); expect(image.production!.willReadFrequently).toBe(true)
            expect(image.production!.source).toBe(video.before.source)
            expect(Math.abs(image.production!.position - video.before.position)).toBeLessThanOrEqual(.000001)
            expect(image.production!.pixels).toEqual(image.reads.cpu)
          }
          expect([result.paint!.width, result.paint!.height]).toEqual([160, 96])
          for (const x of [0, 80]) {
            const panel: number[] = []
            for (let y = 0; y < 48; y++) panel.push(...result.paint!.pixels.slice((y * 160 + x) * 4, (y * 160 + x + 64) * 4))
            if (displayed === 'movie') expect(panel).toEqual(image.reads.cpu)
            else {
              const titleColor = x === 0 ? [64, 48, 32, 255] : [32, 48, 64, 255]
              expect(panel.every((channel, at) => channel === titleColor[at % 4])).toBe(true)
            }
          }
          readings.push({ container, label, state: video.before, rgbaSha256: createHash('sha256').update(Uint8Array.from(image.reads.cpu)).digest('hex') })
          return image.reads.cpu
        }
        const origin = await page.locator('video[data-video-id]').evaluate((node) => {
          const video = node as HTMLVideoElement
          return { source: video.currentSrc || video.src, clock: video.currentTime, duration: video.duration, first: Number(video.dataset.presentedTime),
            frames: Number(video.dataset.presentedFrames),
            seekable: Array.from({ length: video.seekable.length }, (_, at) =>
              [video.seekable.start(at), video.seekable.end(at)]) }
        }), firstClock = origin.seekable[0]?.[0]
        readings.push({ container, phase: 'initial-addressable-clock', ...origin })
        if (offsetEdit) {
          const media = await observeVideoMedia(page), owned = await observeVideoAudio(page)
          const repeated = media.events.filter(event => event.event === 'loadeddata' &&
            event.duration !== null && (Math.abs(event.duration - expectedDuration - 1 / 6) <= .001001 ||
              Math.abs(event.duration - expectedDuration - 37 / 6) <= .001001))
          readings.push({ container, phase: 'edited-opening', repeated, owned })
          expect(media.dropped).toBe(0)
          expect(media.videos).toHaveLength(1)
          expect(media.videos[0]!.source).toBe(origin.source)
          expect(owned.graphs).toHaveLength(1)
          expect(owned.liveUrls).toBe(1)
          if (repeated.length) {
            // A replacement owns its own first submission. The old clock and
            // stale frame counter cannot certify either language's opening.
            expect(repeated).toHaveLength(1)
            expect(media.videos[0]!.identity).not.toBe(repeated[0]!.identity)
            expect(origin.source).not.toBe(repeated[0]!.source)
            expect(owned.revokedUrls).toBeGreaterThanOrEqual(1)
          }
        }
        await expectDecoderDuration(origin.duration, movie)
        const totalTime = offsetEdit ? expectedDuration * 1000 : Math.trunc(origin.duration * 1000)
        if (offsetEdit) {
          // The player must be able to seek past the initially buffered
          // packets with either the completed or the restored headers.
          await expect.poll(async () => {
            const observation = await page.locator('video[data-video-id]').evaluate(node => {
              const video = node as HTMLVideoElement
              const ranges = (times: TimeRanges) => Array.from({ length: times.length }, (_, i) =>
                [times.start(i), times.end(i)])
              return { at: performance.now(), duration: video.duration, position: video.currentTime,
                ready: video.readyState, network: video.networkState, buffered: ranges(video.buffered),
                seekable: ranges(video.seekable) }
            })
            readings.push({ container, phase: 'opening-index', ...observation })
            return observation.seekable.at(-1)?.[1] ?? 0
          }).toBeGreaterThanOrEqual(expectedDuration - .001001)
        }
        await evaluate(page, 'fragmentMovie.totalTime', String(totalTime))
        expect(firstClock).toBeDefined()
        expect(firstClock!).toBeGreaterThanOrEqual(0)
        // The offset-only edit removes two frames of preroll. Without it,
        // engines can expose the gap at zero or start seekable at its end.
        // In either case check the actual submitted PTS.
        expect(firstClock!).toBeLessThanOrEqual(firstPts + .000001)
        expect(Math.abs(origin.first - firstPts)).toBeLessThanOrEqual(.000001)
        expect(origin.frames).toBeGreaterThan(0)
        const observed = await observeVideoSeekRegistrations(page), opened = observed.events.slice(startEvent)
        expect(observed.dropped).toBe(0)
        expect(opened.some(event => event.event === 'frame' && event.source === origin.source &&
          event.presentedFrames === origin.frames && event.mediaTime === origin.first)).toBe(true)
        // Firefox can already have the first real image at zero without
        // ever receiving a seek. Opening keeps that clock (required for a
        // paused language switch). The explicit frame/time setters below
        // must still move to and report the actual seekable start.
        const preroll = firstPts > 0 && origin.clock === 0 && firstClock! > 0
        if (preroll) {
          expect(Math.abs(firstClock! - firstPts)).toBeLessThanOrEqual(.000001)
          expect(opened.filter(event => event.event === 'seek')).toEqual([])
          expect(opened.some(event => event.event === 'frame' && event.currentTime === 0 &&
            event.mediaTime !== undefined && Math.abs(event.mediaTime - firstPts) <= .000001)).toBe(true)
          await evaluate(page, 'fragmentMovie.position+","+fragmentMovie.frame', '0,0')
        } else expect(Math.abs(origin.clock - firstClock!)).toBeLessThanOrEqual(.000001)
        // Open/paused preroll makes the sample available to the decoder.
        // The original layer player leaves the game's own artwork in place
        // until a frame is delivered. Verify the complete two title panels.
        const firstImage = await capture('opened-first-sample', preroll ? 0 : firstClock!, 'title')
        await evaluate(page, 'fragmentUpdates', '0')
        expectColorSpan(firstImage, 'red')
        await evaluate(page, '(function(){fragmentMovie.frame=0;return fragmentMovie.position;})()',
          String(Math.trunc(firstClock! * 1000 + .5)))
        expect(await capture('frame-zero-addressable-sample', firstClock!)).toEqual(firstImage)
        if (preroll) {
          const events = (await observeVideoSeekRegistrations(page)).events.slice(startEvent)
          const requested = events.find(event => event.event === 'seek')?.target
          expect(requested).toBeDefined()
          expect(Math.abs(requested! - firstClock!)).toBeLessThanOrEqual(.000001)
          expect(events.some(event => event.event === 'frame' && event.currentTime !== undefined &&
            Math.abs(event.currentTime - firstClock!) <= .000001 && event.mediaTime !== undefined &&
            Math.abs(event.mediaTime - firstPts) <= .000001)).toBe(true)
        }
        await evaluate(page, '(function(){fragmentMovie.position=0;return fragmentMovie.position;})()',
          String(Math.trunc(firstClock! * 1000 + .5)))
        expect(await capture('time-zero-addressable-sample', firstClock!)).toEqual(firstImage)
        // Exercise unambiguous red and green positions in addition to the
        // two exact decode boundaries and the real language buttons.
        const seek = async (time: number) => evaluate(page,
          '(function(){fragmentMovie.position=' + time * 1000 + ';return fragmentMovie.position;})()', String(time * 1000))
        if (delay) {
          // Voice zero ends at six seconds. Require a real picture and
          // chapter readback in its silent tail before switching languages.
          await seek(6.35)
          const last = await capture('voice-zero-silent-ending', 6.35)
          expectColorSpan(last, 'blue')
          await evaluate(page, 'fragmentMovie.enabledAudioStream', '0')
          await evaluate(page, 'saveCutscene()', '0|6350|76|78')
          await seek(2.25)
          await evaluate(page, 'loadCutscene()', '0|6350|76|78')
          expect(await capture('voice-zero-silent-reloaded', 6.35)).toEqual(last)
        }
        await seek(cue - .25)
        expectColorSpan(await capture('red-interior', cue - .25), 'red')
        await seek(cue + .25)
        const green = await capture('green-interior', cue + .25)
        expectColorSpan(green, 'green')
        expect(green).not.toEqual(firstImage)
        await seek(cue + .5)
        const boundary = await capture('chapter-boundary', cue + .5)
        expect(boundary).not.toEqual(firstImage)
        await click(2, 'pause', 0)
        const before = await capture('initial-button-frame')
        expect(before).not.toEqual(boundary)
        if (single) await click(0, 'play', 0)
        else {
          await click(1, 'pause', 1)
          expect(await capture('paused-language-one')).toEqual(before)
          if (offsetEdit) {
            const media = await observeVideoMedia(page), owned = await observeVideoAudio(page)
            readings.push({ phase: 'alternate-language-index', media, owned })
            expect(media.videos).toHaveLength(1)
            expect(media.videos[0]!.seekable.at(-1)?.[1]).toBeGreaterThanOrEqual(expectedDuration - .001001)
            expect(media.dropped).toBe(0)
            expect(owned.graphs).toHaveLength(1)
            expect(owned.liveUrls).toBe(1)
            const relative = media.events.filter(event => event.event === 'loadeddata' && event.duration !== null &&
              Math.abs(event.position - .478) < .000001 && Math.abs(event.duration - 6.022) < .000001)
            if (relative.length) {
              expect(delay).toBe(.5)
              expect(relative).toHaveLength(1)
              expect(media.videos[0]!.source).not.toBe(relative[0]!.source)
              expect(media.videos[0]!.identity).not.toBe(relative[0]!.identity)
            }
            await evaluate(page, 'fragmentMovie.totalTime', String(totalTime))
          }
          await click(0, 'play', 1); readings.push({ container, phase: 'language-one-playing', audio: await audio(880) })
          await click(1, 'play', 0)
        }
        readings.push({ container, phase: 'language-zero-playing', audio: await audio(440) })
        await click(2, 'pause', 0)
        expect(await capture('returned-button-frame')).toEqual(before)
        if (!single) {
          await click(1, 'pause', 1)
          expect(await capture('paused-language-one-again')).toEqual(before)
        }
        const lastVoice = single ? 0 : 1
        await evaluate(page, 'fragmentMovie.position+"|"+fragmentMovie.__videoStatus+"|"+fragmentMovie.frame',
          [cue * 1000, 'pause', cue * 12].join('|'))
        await info.attach(`${container}-game`, { body: await canvas.screenshot(), contentType: 'image/png' })
        // The final blue span moves back by two frames for the offset edit.
        const closing = offsetEdit ? 5850 + delay * 1000 : 6025, frameCount = offsetEdit ? 72 + delay * 12 : 74
        await evaluate(page, `(function(){fragmentMovie.position=${closing};
          return [fragmentMovie.position,fragmentMovie.__videoStatus,fragmentMovie.enabledAudioStream,
            fragmentMovie.numberOfFrame,fragmentMovie.totalTime].join("|");})()`,
          [closing, 'pause', lastVoice, frameCount, totalTime].join('|'))
        const endImage = await capture('closing-blue', closing / 1000)
        expectColorSpan(endImage, 'blue')
        if (offsetEdit) {
          const saved = [lastVoice, closing, 70 + delay * 12, frameCount].join('|')
          await evaluate(page, 'saveCutscene()', saved)
          await expect(page.locator('#save-status')).toContainText('已保存')
          await expect(page.locator('#logs .error')).toHaveCount(0)
          await info.attach('offset-edit-before-reload', { contentType: 'application/json',
            body: JSON.stringify({ registrations: await observeVideoSeekRegistrations(page),
              media: await observeVideoMedia(page), logs: await page.locator('#logs').innerText() }) })
          await stop()
          await page.reload()
          await page.locator('#files').setInputFiles(files)
          await expect(page.getByText(`fragment-menu-ready:${container}`, { exact: true })).toBeVisible()
          await enableGameSound(page)
          const previous = (await observeVideoMedia(page)).videos[0]!
          await evaluate(page, 'loadCutscene()', saved)
          await evaluate(page, 'fragmentMovie.totalTime', String(totalTime))
          expect(await capture('closing-blue-restored', closing / 1000)).toEqual(endImage)
          if (delay && !single) {
            const media = await observeVideoMedia(page), events = await observeVideoSeekRegistrations(page)
            expect(media.dropped + events.dropped).toBe(0)
            expect(media.videos).toHaveLength(1)
            const restored = media.videos[0]!
            expect(restored.source).not.toBe(previous.source)
            // The game's existing load operation switches language and
            // seeks in one script call. Observe the intervening DOM clock
            // without pausing that operation or adding a frame request.
            const history = events.events.filter(event => event.source === restored.source)
            const resume = history.findIndex(event => event.event === 'seek' && !event.staged && event.target === closing / 1000)
            expect(resume).toBeGreaterThan(0)
            expect(history[resume]!.from).toBe(previous.position)
            expect(history.slice(0, resume).some(event => event.event === 'frame' &&
              event.mediaTime === firstPts && Number(event.presentedFrames) > 0)).toBe(true)
            const delayed = media.events.find(event => event.event === 'loadeddata' && event.position === .478 &&
              event.duration === 6.5 && event.seekable.length === 1 && event.seekable[0]![0] === 0 && event.seekable[0]![1] === 6.5)
            readings.push({ phase: 'bookmark-language-change', previous, delayed, restored, history })
            if (previous.position === 0 && delayed) {
              expect(restored.source).not.toBe(delayed.source)
              await expectSilentOpening(movie)
            }
            serial = 0
            await click(0, 'play', 1)
            readings.push({ container, phase: 'restored-language-playing', audio: await audio(880) })
          }
        }
        await expect(page.locator('#logs .error')).toHaveCount(0)
        await stop()
      }
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try { await info.attach('fragment-cutscene-observations', { body: JSON.stringify({ readings, errors,
      registrations: await observeVideoSeekRegistrations(page),
      media: await observeVideoMedia(page), logs: await page.locator('#logs').innerText() }, null, 2), contentType: 'application/json' }) }
    catch (error) { failures.push(error) }
    try { await stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Fragmented cutscene or cleanup failed', { cause: failures[0] })
  })
}

const tailControls = String.raw`
var tailLoops=0,tailStops=0,tailPlaying=false;
fragmentMovie.onPeriod=function(reason){
 if(reason==0)Debug.message("tail-loop:"+(++global.tailLoops));
};
fragmentMovie.onStatusChanged=function(status){
 if(status=="play")global.tailPlaying=true;
 if(status=="stop" && global.tailPlaying)Debug.message("tail-stop:"+(++global.tailStops));
};
Debug.message("tail-ready:"+fragmentMovie.totalTime+":"+fragmentMovie.numberOfFrame);
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: the selected voice finishes after the last picture on loop and chapter reload`, async ({ page }, info) => {
    test.setTimeout(120000)
    const errors: string[] = [], observations: unknown[] = []
    page.on('pageerror', error => errors.push(error.message))
    await installVideoAudioProbe(page)
    await installHandoffReadbacks(page)
    await observeVideoFrames(page, { passive: true })
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const file = 'out/verification/video-tracks/fragment-audio-tail.mp4', movie = readFileSync(file)
    expect(createHash('sha256').update(movie).digest('hex')).toBe(JSON.parse(readFileSync(file + '.packets.json', 'utf8')).sha256)
    const script = source.replace('open("cutscene.mp4")', 'open("movies.xp3>cutscene.mp4")')
      .replaceAll('__CONTAINER__', 'tail').replace('__CUE__', '5850') + bookmark + tailControls
    const files = [
      { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
        ? 'Scripts.compileStorage("language.tjs","savedata/language.cjs",false,true,false);Scripts.execStorage("savedata/language.cjs");'
        : 'Scripts.execStorage("language.tjs");') },
      { name: 'language.tjs', mimeType: 'text/plain', buffer: Buffer.from(script) },
      { name: 'movies.xp3', mimeType: 'application/octet-stream', buffer: xp3Fixture({ 'cutscene.mp4': movie }).bytes },
    ]
    const canvas = page.locator('.game-window canvas[data-window-id]')
    const stop = async () => {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(page.locator('video')).toHaveCount(0)
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
      const audio = await observeVideoAudio(page)
      expect(audio.graphs).toHaveLength(0)
      expect(audio.liveUrls).toBe(0)
      expect(audio.createdUrls).toBe(audio.revokedUrls)
    }
    const failures: unknown[] = []
    try {
      for (const stream of [0, 1]) {
        if (stream) await page.reload()
        await page.locator('#files').setInputFiles(files)
        await expect(page.getByText('tail-ready:6166:74', { exact: true })).toBeVisible({ timeout: 35000 })
        await enableGameSound(page)
        let serial = 0
        const press = async (index: number, status: string, language: number) => {
          const point = await pointerPixel(canvas, index * 55 + 25, 76)
          await page.mouse.click(point.x, point.y)
          await expect(page.getByText(`fragment-button:tail:${serial++}:${index}:${status}:${language}`, { exact: true })).toBeVisible()
        }
        if (stream) {
          await evaluate(page, 'loadCutscene()', '1|5850|70|74')
          await evaluate(page, '(function(){fragmentMovie.loop=false;return fragmentMovie.totalTime;})()', '6166')
        } else await press(2, 'pause', 0)
        const picture = await selectionReadbacks(canvas)
        expect(picture.videos).toHaveLength(1)
        const closing = picture.videos[0]
        expect(closing.error).toBeUndefined()
        expect(closing.after).toEqual(closing.before)
        expectColorSpan(closing.capture!.reads.cpu, 'blue')
        expect(closing.before.position).toBeCloseTo(5.85, 5)
        expect([picture.paint!.width, picture.paint!.height]).toEqual([160, 96])
        for (const left of [0, 80]) {
          const layer: number[] = []
          for (let y = 0; y < 48; y++) {
            const start = (y * 160 + left) * 4
            layer.push(...picture.paint!.pixels.slice(start, start + 64 * 4))
          }
          expect(layer).toEqual(closing.capture!.reads.cpu)
        }
        const media = await observeVideoMedia(page)
        observations.push({ stream, media })
        expect(media.videos[0].seekable.at(-1)?.[1]).toBeGreaterThanOrEqual(296000 / 48000 - .001001)
        // Sample in the page so a slow console round trip cannot span the
        // entire 1/6 s tail. Never change the decoder clock or its events.
        await page.evaluate(() => {
          type Sample = { position: number; audio: VideoAudioObservation }
          const host = window as unknown as { videoAudioObservation(): VideoAudioObservation; finishTail(): Sample[] }
          const samples: Sample[] = [], video = document.querySelector<HTMLVideoElement>('video[data-video-id]')!
          const timer = window.setInterval(() => {
            if (!video.paused && !video.seeking && video.currentTime >= 5.8 && samples.length < 500)
              samples.push({ position: video.currentTime, audio: host.videoAudioObservation() })
          }, 10)
          host.finishTail = () => { window.clearInterval(timer); return samples }
        })
        await press(0, 'play', stream)
        await expect(page.getByText(stream ? 'tail-stop:1' : 'tail-loop:1', { exact: true })).toBeVisible({ timeout: 10000 })
        const samples = await page.evaluate(() => (window as unknown as {
          finishTail(): { position: number; audio: VideoAudioObservation }[]
        }).finishTail())
        observations.push({ stream, samples })
        expect(samples.some(({ position, audio }) => position > 6.10 && position < 296000 / 48000 &&
          audio.liveUrls === 1 && audio.graphs.length === 1 && audio.graphs[0].peak > .01 &&
          Math.abs(audio.graphs[0].frequency - (stream ? 880 : 440)) < 25)).toBe(true)
        if (!stream) {
          await press(2, 'pause', 0)
          await press(1, 'pause', 1)
          await evaluate(page, 'saveCutscene()', '1|5850|70|74')
          await expect(page.locator('#save-status')).toContainText('已保存')
          await evaluate(page, 'tailLoops+"|"+tailStops', '1|0')
        } else {
          await evaluate(page, 'tailLoops+"|"+tailStops+"|"+fragmentMovie.__videoStatus', '0|1|stop')
          await evaluate(page, 'fragmentMovie.totalTime', '6166')
        }
        await expect(page.locator('#logs .error')).toHaveCount(0)
        await stop()
      }
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try {
      await info.attach('fragment-audio-tail', { body: JSON.stringify({ observations, errors,
        media: await observeVideoMedia(page), logs: await page.locator('#logs').innerText() }), contentType: 'application/json' })
    } catch (error) { failures.push(error) }
    try { await stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Fragment soundtrack or cleanup failed', { cause: failures[0] })
  })
