import { test, expect, observeVideoFrames } from '../helpers/video-presentation-browser.ts'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import type { Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { evaluate as submitExpression } from '../helpers/browser-expression.ts'
import { installVideoAudioProbe, observeVideoAudio, observeVideoMedia, type VideoAudioObservation } from '../helpers/video-audio-probe.ts'
import { legacyFrameCode } from '../helpers/legacy-video-game.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { installHandoffReadbacks, type ProbeWindow } from '../helpers/video-handoff-capture.ts'
import { checkVideoRefreshCleanup, installVideoSeekRegistrations, observeVideoSeekRegistrations,
  pendingVideoRequests } from '../helpers/video-seek-registration.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { compactPictureAndSound, compactSoundtracks, omitFirstOffsets } from '../helpers/mp4-implicit.ts'

// Firefox can stall the actionability wait for the console button after a
// real language click. Use the console's own submit key for script reads.
const evaluate = (page: Page, expression: string, expected: string) => submitExpression(page, expression, expected, 'enter')

const pausedPicture = (page: Page) => page.evaluate(() => {
  const media = document.querySelector<HTMLVideoElement>('video[data-video-id]')!,
    canvas = document.querySelector<HTMLCanvasElement>('canvas[data-window-id]')!,
    read = (source: HTMLVideoElement | HTMLCanvasElement) => {
      const context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
      context.drawImage(source, 0, 0)
      return [...context.getImageData(0, 0, 64, 48).data]
    }
  return { clock: media.currentTime, paused: media.paused, seeking: media.seeking,
    width: media.videoWidth, height: media.videoHeight, media: read(media), layer: read(canvas) }
})

async function audible(page: Page, frequency: number, viewports: unknown[]) {
  const canvas = page.locator('canvas[data-window-id]'), rectangle = () => canvas.evaluate((node) => {
    const box = node.getBoundingClientRect()
    return { left: box.left, top: box.top, right: box.right, bottom: box.bottom,
      width: box.width, height: box.height, viewportWidth: innerWidth, viewportHeight: innerHeight }
  }), inside = (box: Awaited<ReturnType<typeof rectangle>>) => box.width > 0 && box.height > 0 &&
    box.left >= 0 && box.top >= 0 && box.right <= box.viewportWidth && box.bottom <= box.viewportHeight
  await expect(canvas).toBeVisible()
  const before = await rectangle(), scrolled = !inside(before)
  // The actual bilingual switch already returned while Firefox's subsequent
  // Playwright stability wait never finished. Audio observation needs the
  // real visible canvas, not a second animation-frame stability barrier.
  if (scrolled) await canvas.evaluate((node) => node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }))
  const after = await rectangle()
  viewports.push({ frequency, before, scrolled, after })
  expect(inside(after), 'The complete game canvas is in the viewport before observing its sound').toBe(true)
  await expect(async () => {
    const button = page.getByRole('button', { name: '播放视频', exact: true })
    if (await button.isVisible()) await button.click({ timeout: 500 })
    const observation = await observeVideoAudio(page)
    expect(observation.graphs).toHaveLength(1)
    const graph = observation.graphs[0]!
    expect(graph.state).toBe('running')
    expect(graph.peak).toBeGreaterThan(0.01)
    expect(graph.db).toBeGreaterThan(-55)
    expect(Math.abs(graph.frequency - frequency)).toBeLessThan(25)
  }).toPass({ timeout: 12000 })
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
for (const container of ['multitrack', 'fragmented', 'interleaved', 'inherited', 'implicit', 'compact', 'bilingual-mpeg', 'timed-text-chapters']) {
  test(`${backend}/${binary ? 'bytecode' : 'source'}/${container}: VideoOverlay switches ${container === 'bilingual-mpeg' ? 'AC-3 and DVD LPCM dialogue' : 'real AAC tracks'} while preserving its media clock and layer`, async ({ page }, info) => {
    test.setTimeout(container === 'bilingual-mpeg' ? 180000 : 90000)
    const bilingual = container === 'bilingual-mpeg', chapters = container === 'timed-text-chapters', compact = container === 'compact',
      readTracks = bilingual || chapters || compact || container === 'fragmented' || container === 'interleaved',
      inherited = container === 'inherited' || container === 'implicit' || compact,
      interactive = bilingual || inherited || chapters,
      directory = resolve('out/verification/video-tracks'),
      name = chapters || compact ? 'scene.xp3>movie/river.mp4' : bilingual ? 'legacy-bilingual.mpg' : 'tracks.mp4',
      reference = bilingual ? JSON.parse(readFileSync(resolve(directory, 'dvd-audio-reference.json'), 'utf8')) as {
        complete: boolean; fixtures: { normalizedVideoTimes: number[]; audioTracks: { tone: number }[] }[]
      } : undefined
    const tones = reference?.fixtures[0]?.audioTracks.map((track) => track.tone) ?? [440, 880]
    if (bilingual) { expect(reference?.complete).toBe(true); expect([...tones].sort()).toEqual([440, 880]) }
    const failures: unknown[] = [], errors: string[] = [], inheritedPictures: unknown[] = [], viewports: unknown[] = [],
      opening: { stage: string; at: number }[] = [],
      observations: { stage: string; value: VideoAudioObservation }[] = [],
      capture = async (stage: string) => observations.push({ stage, value: await observeVideoAudio(page) }),
      source = String.raw`
var win=new Window();win.visible=true;win.setInnerSize(96,${interactive ? 88 : 64});
var root=new Layer(win,null);root.setSize(96,${interactive ? 88 : 64});root.fillRect(0,0,96,64,0xff000000);
var image=new Layer(win,root);image.visible=true;
class TrackMovie extends VideoOverlay {
 function TrackMovie(w){super.VideoOverlay(w);}
 function onPeriod(reason){Debug.message("track-period="+reason);}
}
var movie=new TrackMovie(win);movie.mode=vomLayer;movie.layer1=image;
Debug.message("tracks-opening");
movie.open(${JSON.stringify(name)});Debug.message("tracks-opened");
movie.loop=true;movie.play();
${interactive ? `var dub=new Layer(win,root);dub.setPos(0,64,96,24);dub.holdAlpha=false;
dub.fillRect(0,0,96,24,0xff205080);dub.drawText(2,2,"Language 2",0xffffff);dub.visible=true;
dub.onClick=function(){global.movie.position=2000;var before=global.movie.position;
 global.movie.selectAudioStream(1);var after=global.movie.position;
 Debug.message("dub-choice:"+global.movie.enabledAudioStream+","+global.movie.__videoStatus+","+int(before>=2000 && after>=before-1 && after<=before+1000));};` : ''}
Debug.message("tracks-ready="+movie.numberOfAudioStream+","+movie.enabledAudioStream);
`
    await installVideoAudioProbe(page)
    await installVideoSeekRegistrations(page, interactive)
    await observeVideoFrames(page)
    if (readTracks) await installHandoffReadbacks(page)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !(await page.evaluate(() => 'Suspending' in WebAssembly)), 'JSPI unavailable')
    try {
      await page.locator('#files').setInputFiles([
        { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("tracks.tjs","savedata/tracks.cjs",false,true,false);Scripts.execStorage("savedata/tracks.cjs");'
          : 'Scripts.execStorage("tracks.tjs");') },
        { name: 'tracks.tjs', mimeType: 'text/plain', buffer: Buffer.from(source) },
        chapters || compact ? { name: 'scene.xp3', mimeType: 'application/octet-stream', buffer: xp3Fixture({
          'movie/river.mp4': compact ? compactSoundtracks(readFileSync(resolve(directory, 'inherited.mp4')))
            : readFileSync(resolve(directory, container + '.mp4')),
        }, { compressed: true }).bytes }
          : { name, mimeType: bilingual ? 'video/mpeg' : 'video/mp4', buffer: container === 'implicit'
            ? omitFirstOffsets(readFileSync(resolve(directory, 'inherited.mp4')))
            : readFileSync(resolve(directory, bilingual ? name : container + '.mp4')) },
      ])
      // Separate engine startup, the decoder's 15 s opening deadline and
      // the real playing graph. Keep all three observations on the page clock.
      for (const stage of ['tracks-opening', 'tracks-opened', 'tracks-ready=2,0']) {
        const timeout = stage === 'tracks-opened' ? (bilingual ? 90000 : 17000) : undefined
        await expect(page.getByText(stage, { exact: true })).toBeVisible({ timeout })
        opening.push({ stage, at: await page.evaluate(() => performance.now()) })
      }
      await expect(page.locator('#evaluate')).toBeEnabled()
      if (chapters) await evaluate(page, 'movie.numberOfVideoStream+","+movie.numberOfAudioStream', '1,2')
      await enableGameSound(page)
      await audible(page, tones[0]!, viewports)
      await capture('initial-' + tones[0])
      // Keep both clock samples inside one real TJS operation. Starting well
      // into the file makes a restart at zero fail even if its tone is correct.
      if (interactive) {
        const point = await pointerPixel(page.locator('canvas[data-window-id]'), 40, 75)
        await page.mouse.click(point.x, point.y)
        await expect(page.getByText('dub-choice:1,play,1', { exact: true })).toBeVisible({ timeout: 30000 })
      } else await evaluate(page, '(function(){movie.position=2000;var before=movie.position;movie.selectAudioStream(1);var after=movie.position;Debug.message("playing-switch-position="+before+","+after);return movie.enabledAudioStream+","+movie.__videoStatus+","+(before>=2000 && after>=before-1 && after<=before+1000);})()', '1,play,1')
      await audible(page, tones[1]!, viewports)
      await capture('selected-' + tones[1])
      await evaluate(page, '(function(){movie.audioVolume=0;return movie.enabledAudioStream;})()', '1')
      await expect.poll(async () => Math.max(0, ...(await observeVideoAudio(page)).graphs.map((graph) => graph.peak))).toBeLessThan(0.001)
      await capture('disabled')
      const disabledUrls = (await observeVideoAudio(page)).createdUrls
      await evaluate(page, '(function(){movie.enabledAudioStream=1;movie.audioVolume=100000;return movie.enabledAudioStream;})()', '1')
      await audible(page, tones[1]!, viewports)
      expect((await observeVideoAudio(page)).createdUrls).toBe(disabledUrls)

      // A paused switch must retain the same presented video frame. The layer
      // readback comes through the real Worker/TJS API, independently of audio.
      await evaluate(page, '(function(){movie.pause();movie.frame=6;global.beforeFrame=movie.frame;global.beforePosition=movie.position;global.beforePixel=image.getMainPixel(1,1);movie.enabledAudioStream=0;return movie.frame==beforeFrame && Math.abs(movie.position-beforePosition)<=1 && image.getMainPixel(1,1)==beforePixel && movie.__videoStatus=="pause";})()', '1')
      // Also seek/switch a fractional-millisecond PTS. Frame 10 in the regular
      // 12 fps file is 833.333333... ms but Chromium presents 0.833333 seconds.
      // Keep the integer-boundary frame-6 check above and all original limits.
      await evaluate(page, '(function(){movie.frame=10;global.beforeFrame=movie.frame;global.beforePosition=movie.position;global.beforePixel=image.getMainPixel(1,1);movie.enabledAudioStream=1;return beforeFrame==10 && movie.frame==beforeFrame && Math.abs(movie.position-beforePosition)<=1 && image.getMainPixel(1,1)==beforePixel && movie.__videoStatus=="pause";})()', '1')
      const beforePicture = inherited || chapters ? await pausedPicture(page) : undefined
      if (beforePicture) inheritedPictures.push({ stage: 'paused-language-2', ...beforePicture })
      await evaluate(page, '(function(){movie.enabledAudioStream=0;return movie.frame==beforeFrame && image.getMainPixel(1,1)==beforePixel;})()', '1')
      if (beforePicture) {
        const afterPicture = await pausedPicture(page)
        inheritedPictures.push({ stage: 'paused-language-1', ...afterPicture })
        for (const value of [beforePicture, afterPicture]) {
          expect([value.width, value.height]).toEqual([64, 48])
          expect(value.paused).toBe(true); expect(value.seeking).toBe(false)
          expect(value.layer).toEqual(value.media)
        }
        expect(Math.abs(afterPicture.clock - beforePicture.clock)).toBeLessThanOrEqual(0.000001)
        expect(afterPicture.media).toEqual(beforePicture.media)
      }
      if (reference) {
        const expected = reference.fixtures[0]!.normalizedVideoTimes.filter((time) => time <= 10 / 25 + 1e-6).length - 1
        await expect.poll(async () => {
          const pictures = await page.evaluate(() => {
            const picture = (node: HTMLVideoElement | HTMLCanvasElement) => {
              const ctx = new OffscreenCanvas(96, 64).getContext('2d', { willReadFrequently: true })!
              ctx.drawImage(node, 0, 0)
              return [...ctx.getImageData(0, 0, 96, 64).data]
            }
            return [picture(document.querySelector<HTMLVideoElement>('video[data-video-id]')!),
              picture(document.querySelector<HTMLCanvasElement>('canvas[data-window-id]')!)]
          })
          return pictures.map((pixels) => legacyFrameCode(pixels))
        }).toEqual([expected, expected])
      }
      await evaluate(page, '(function(){movie.selectAudioStream(2);movie.enabledAudioStream=-1;return movie.enabledAudioStream==0 && movie.frame==beforeFrame;})()', '1')
      await expect(page.locator('video[data-video-id]')).toHaveCount(1)
      await capture('paused-switch')
      await evaluate(page, '(function(){movie.playRate=2;movie.play();return movie.playRate;})()', '2')
      await audible(page, 2 * tones[0]!, viewports)
      await capture('track-' + tones[0] + '-at-double-rate')
      // The MPEG contains an intentional half-second of silence. Keep the
      // loop in the audible part of each fixture when measuring its language.
      const loop = bilingual ? [16, 38] : [6, 18]
      await evaluate(page, `(function(){movie.playRate=1;movie.selectAudioStream(1);movie.setSegmentLoop(${loop[0]},${loop[1]});return movie.enabledAudioStream;})()`, '1')
      await audible(page, tones[1]!, viewports)
      await expect(page.locator('#logs')).toContainText('track-period=3')
      await page.locator('#pause').click()
      await expect.poll(() => page.locator('video[data-video-id]').evaluate((node) => (node as HTMLVideoElement).paused)).toBe(true)
      await page.locator('#pause').click()
      await audible(page, tones[1]!, viewports)
      await capture('segment-loop-resumed')
      expect((await observeVideoAudio(page)).liveUrls).toBe(1)
      await page.locator('#stop').click()
      await expect(page.locator('#sound-status')).toHaveText('声音已关闭。')
      await expect(page.locator('video')).toHaveCount(0)
      await expect.poll(async () => (await observeVideoAudio(page)).graphs.length).toBe(0)
      const stopped = await observeVideoAudio(page)
      expect(stopped.liveUrls).toBe(0)
      expect(stopped.revokedUrls).toBe(stopped.createdUrls)
      expect(errors).toEqual([])
      await capture('stopped')
    } catch (error) { failures.push(error) }
    try {
      const media = await observeVideoMedia(page).catch((error: unknown) => ({ observationError: String(error) })),
        registrations = await observeVideoSeekRegistrations(page)
          .catch((error: unknown) => ({ observationError: String(error) })),
        readbacks = readTracks ? await page.evaluate(() => (window as unknown as ProbeWindow).handoffReadbacks.readProductions())
          .catch((error: unknown) => ({ observationError: String(error) })) : undefined, production: unknown[] = []
      // These are copies of getImageData results the host already consumed,
      // including a rejected parked candidate. Do not paint, seek or split the
      // single TJS pause/frame/switch operation to gather additional evidence.
      for (const [index, readback] of (readbacks && 'records' in readbacks ? readbacks.records : []).entries()) {
        const { pixels, ...state } = readback, bytes = Buffer.from(pixels), attachment = `video-track-source-${index}-rgba.gz`
        production.push({ ...state, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), attachment })
        try { await info.attach(attachment, { body: gzipSync(bytes), contentType: 'application/gzip' }) }
        catch (error) { failures.push(error) }
      }
      await info.attach('video-track-output', { body: JSON.stringify({ backend, binary, container, opening, observations, errors, viewports,
        media, registrations, inheritedPictures: inherited || chapters ? inheritedPictures : undefined,
        production: readTracks ? production : undefined,
        productionDropped: readbacks && 'dropped' in readbacks ? readbacks.dropped : undefined,
        productionObservationError: readbacks && 'observationError' in readbacks ? readbacks.observationError : undefined,
        logs: await page.locator('#logs').innerText() }, null, 2), contentType: 'application/json' })
      if (registrations && 'dropped' in registrations) expect(registrations.dropped).toBe(0)
      if (readbacks && 'dropped' in readbacks) expect(readbacks.dropped).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Video audio tracks or observation failed', { cause: failures[0] })
  })
}

for (const backend of ['asyncify', 'jspi']) for (const packed of [false, true])
for (const layout of ['inherited', 'implicit', 'compact', 'shared'])
  test(`${backend}/${packed ? 'compiled XP3' : 'source file'}: single ${layout} soundtrack stays audible and aligned with the movie layer`,
    async ({ page }, info) => {
      test.setTimeout(90000)
      const original = readFileSync(resolve('out/verification/video-tracks/single-inherited.mp4')),
        implicit = layout !== 'inherited',
        bytes = layout === 'shared' ? compactPictureAndSound(original)
          : layout === 'compact' ? compactSoundtracks(original) : implicit ? omitFirstOffsets(original) : original,
        path = packed ? 'scene.xp3>movie/dialogue.mp4' : 'dialogue.mp4',
        source = `var win=new Window();win.setInnerSize(96,64);win.visible=true;
          var root=new Layer(win,null);root.setSize(96,64);root.fillRect(0,0,96,64,0xff000000);
          var image=new Layer(win,root);image.visible=true;
          var movie=new VideoOverlay(win);movie.mode=vomLayer;movie.layer1=image;
          movie.open(${JSON.stringify(path)});movie.loop=true;movie.play();
          Debug.message("single-tracks="+movie.numberOfVideoStream+","+movie.numberOfAudioStream+","+movie.enabledAudioStream);`,
        viewports: unknown[] = [], errors: string[] = [], observations: unknown[] = []
      await installVideoAudioProbe(page)
      await installVideoSeekRegistrations(page, true)
      await observeVideoFrames(page)
      page.on('pageerror', error => errors.push(error.message))
      await page.goto('/?backend=' + backend)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      try {
        await page.locator('#files').setInputFiles([
          { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(packed
            ? 'Scripts.compileStorage("scene.tjs","savedata/scene.cjs",false,true,false);Scripts.execStorage("savedata/scene.cjs");'
            : 'Scripts.execStorage("scene.tjs");') },
          { name: 'scene.tjs', mimeType: 'text/plain', buffer: Buffer.from(source) },
          packed ? { name: 'scene.xp3', mimeType: 'application/octet-stream',
            buffer: xp3Fixture({ 'movie/dialogue.mp4': bytes }, { compressed: true }).bytes }
            : { name: path, mimeType: 'video/mp4', buffer: bytes },
        ])
        await expect(page.getByText('single-tracks=1,1,0', { exact: true })).toBeVisible({ timeout: 30000 })
        await enableGameSound(page)
        await audible(page, 440, viewports)
        observations.push(await observeVideoAudio(page))
        await evaluate(page, '(function(){movie.pause();movie.frame=10;return movie.__videoStatus+","+movie.frame;})()', 'pause,10')
        const picture = await pausedPicture(page)
        observations.push(picture)
        expect([picture.width, picture.height, picture.paused, picture.seeking]).toEqual([64, 48, true, false])
        expect(picture.media.some((value, i) => i % 4 !== 3 && value > 100)).toBe(true)
        expect(picture.layer).toEqual(picture.media)
        await evaluate(page, '(function(){movie.play();return movie.enabledAudioStream;})()', '0')
        await audible(page, 440, viewports)
        observations.push(await observeVideoAudio(page))
        await page.locator('#stop').click()
        await expect(page.locator('#sound-status')).toHaveText('声音已关闭。')
        await expect(page.locator('video')).toHaveCount(0)
        await expect.poll(async () => (await observeVideoAudio(page)).graphs.length).toBe(0)
        const stopped = await observeVideoAudio(page)
        observations.push(stopped)
        expect(stopped.liveUrls).toBe(0)
        expect(stopped.revokedUrls).toBe(stopped.createdUrls)
        const retired = await observeVideoSeekRegistrations(page)
        checkVideoRefreshCleanup(retired)
        expect(pendingVideoRequests(retired)).toEqual([])
        expect(errors).toEqual([])
      } finally {
        const media = await observeVideoMedia(page).catch(error => ({ error: String(error) }))
        const registrations = await observeVideoSeekRegistrations(page).catch(error => ({ error: String(error) }))
        const logs = await page.evaluate(() => document.getElementById('logs')?.innerText).catch(error => String(error))
        await info.attach('single-' + layout, { contentType: 'application/json', body: JSON.stringify({
          backend, packed, implicit, layout, input: createHash('sha256').update(bytes).digest('hex'), observations, errors, viewports, media,
          registrations, logs,
        }) })
      }
    })

interface SilentMovie {
  name: string
  sha256: string
  metadata: {
    streams: { index: number; codec_type: string; time_base: string }[]
    packets: { stream_index: number; pts: number }[]
  }
}

for (const backend of ['asyncify', 'jspi']) for (const packed of [false, true])
  test(`${backend}/${packed ? 'compiled XP3' : 'source file'}: caption-first silent movie resumes the saved numbered picture`, async ({ page }, info) => {
    test.setTimeout(120000)
    const directory = resolve('out/verification/video-tracks')
    const report = JSON.parse(readFileSync(resolve(directory, 'timed-text.json'), 'utf8')) as {
      commit: string; silent: SilentMovie[]
    }
    expect(report.commit).toBe(process.env.GITHUB_SHA)
    const fixture = report.silent.find(item => item.name === 'timed-text-silent.mp4')!
    expect(fixture.metadata.streams.map(stream => stream.codec_type)).toEqual(['subtitle', 'video'])
    const bytes = readFileSync(resolve(directory, fixture.name))
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(fixture.sha256)
    const track = fixture.metadata.streams[1]!, [numerator, denominator] = track.time_base.split('/').map(Number)
    const times = fixture.metadata.packets.filter(packet => packet.stream_index === track.index)
      .map(packet => packet.pts * numerator! * 1000 / denominator!).sort((a, b) => a - b)
    expect(times).toHaveLength(72)
    // Choose interior positions on the independently probed presentation
    // clock. The public movie frame also counts the initial decoder delay.
    const cue = (frame: number) => Math.round((times[frame]! + times[frame + 1]!) / 2)
    const path = packed ? 'story.xp3>movie/ferry.mp4' : 'ferry.mp4'
    const script = `
var ferryWindow=new Window();ferryWindow.setInnerSize(96,64);ferryWindow.visible=true;
var ferryRoot=new Layer(ferryWindow,null);ferryWindow.add(ferryRoot);
ferryRoot.setSize(96,64);ferryRoot.holdAlpha=false;ferryRoot.fillRect(0,0,96,64,0xff203040);
var ferryImage=new Layer(ferryWindow,ferryRoot);ferryWindow.add(ferryImage);
ferryImage.setSize(64,48);ferryImage.visible=true;
var ferry=new VideoOverlay(ferryWindow);ferry.mode=vomLayer;ferry.layer1=ferryImage;ferry.visible=true;
var ferryPath=System.dataPath+"ferry.kdt",ferryLoaded=Storages.isExistentStorage(ferryPath);
ferry.open(${JSON.stringify(path)});ferry.loop=true;ferry.pause();
if(ferryLoaded){
 var mark=Scripts.evalStorage(ferryPath);
 if(mark.storage!==${JSON.stringify(path)})throw new Exception("Wrong ferry chapter");
 ferry.position=mark.clock;
 if(ferry.frame!=mark.frame)throw new Exception("Ferry picture changed");
}else ferry.position=${cue(9)};
ferryWindow.onMouseDown=function(){
 var m=global.ferry;
 if(global.ferryLoaded){m.play();Debug.message("ferry-play");return;}
 m.position=${cue(49)};
 var b=%[storage:${JSON.stringify(path)},clock:m.position,frame:m.frame];
 (global.Dictionary.saveStruct incontextof b)(global.ferryPath,"b");
 Debug.message("ferry-saved");
};
Debug.message("ferry-ready:"+int(ferryLoaded));
`
    const files = [
      { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(packed
        ? 'Scripts.compileStorage("ferry.tjs","savedata/ferry.cjs",false,true,false);Scripts.execStorage("savedata/ferry.cjs");'
        : 'Scripts.execStorage("ferry.tjs");') },
      { name: 'ferry.tjs', mimeType: 'text/plain', buffer: Buffer.from(script) },
      packed ? { name: 'story.xp3', mimeType: 'application/octet-stream',
        buffer: xp3Fixture({ 'movie/ferry.mp4': bytes }, { compressed: true }).bytes }
        : { name: path, mimeType: 'video/mp4', buffer: bytes },
    ]
    const observations: unknown[] = [], failures: unknown[] = [], errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await installVideoAudioProbe(page)
    await installVideoSeekRegistrations(page, true)
    await observeVideoFrames(page)
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const canvas = page.locator('canvas[data-window-id]'), video = page.locator('video[data-video-id]')
    const inspect = async (frame: number) => {
      await evaluate(page, `[ferry.numberOfVideoStream,ferry.numberOfAudioStream,ferry.enabledAudioStream,
        ferry.__videoStatus,int(Math.abs(ferry.position-${cue(frame)})<=1)].join("|")`, '1|0|-1|pause|1')
      const picture = await pausedPicture(page)
      observations.push({ frame, requested: cue(frame), picture })
      expect([picture.width, picture.height, picture.paused, picture.seeking]).toEqual([64, 48, true, false])
      expect(picture.layer).toEqual(picture.media)
      for (let bit = 0; bit < 7; bit++) {
        const pixel = (8 * 64 + 8 + bit * 8) * 4
        for (const channel of picture.layer.slice(pixel, pixel + 3)) {
          if (frame & (1 << bit)) expect(channel).toBeGreaterThan(220)
          else expect(channel).toBeLessThan(40)
        }
        expect(picture.layer[pixel + 3]).toBe(255)
      }
      return picture.layer
    }
    const stop = async () => {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(page.locator('video')).toHaveCount(0)
      await expect.poll(() => page.workers().filter(w => w.url().includes('session.worker')).length).toBe(0)
      const stopped = await observeVideoAudio(page), retired = await observeVideoSeekRegistrations(page)
      observations.push({ stopped, retired })
      expect(stopped.liveUrls).toBe(0)
      expect(stopped.createdUrls).toBeGreaterThan(0)
      expect(stopped.revokedUrls).toBe(stopped.createdUrls)
      checkVideoRefreshCleanup(retired)
      expect(pendingVideoRequests(retired)).toEqual([])
    }
    try {
      let saved: number[] | undefined
      for (const reopen of [false, true]) {
        if (reopen) await page.reload()
        await page.locator('#files').setInputFiles(files)
        await expect(page.getByText(`ferry-ready:${Number(reopen)}`, { exact: true })).toBeVisible({ timeout: 30000 })
        const leave = page.locator('.leave-fullscreen')
        if (await leave.isVisible()) await leave.click()
        if (!reopen) {
          await inspect(9)
          await canvas.click({ position: { x: 12, y: 12 } })
          await expect(page.getByText('ferry-saved', { exact: true })).toBeVisible()
          saved = await inspect(49)
          await expect(page.locator('#save-status')).toContainText('已保存')
        } else {
          expect(await inspect(49)).toEqual(saved)
          await canvas.click({ position: { x: 12, y: 12 } })
          await expect(page.getByText('ferry-play', { exact: true })).toBeVisible()
          await expect.poll(async () => {
            const button = page.getByRole('button', { name: '播放视频', exact: true })
            if (await button.isVisible()) await button.click({ timeout: 1000 })
            return video.evaluate(node => (node as HTMLVideoElement).currentTime)
          }, { timeout: 12000 }).toBeGreaterThan(cue(49) / 1000 + .1)
        }
        await expect(page.locator('#logs .error')).toHaveCount(0)
        expect(errors).toEqual([])
        await stop()
      }
    } catch (error) {
      failures.push(error)
      try {
        observations.push({ logs: await page.locator('#logs').innerText(), media: await observeVideoMedia(page) })
        await stop()
      } catch (cleanup) { failures.push(cleanup) }
    }
    await info.attach('silent-caption-first', { contentType: 'application/json',
      body: JSON.stringify({ sha256: fixture.sha256, backend, packed, observations, errors }) })
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Silent chapter, bookmark or cleanup failed', { cause: failures[0] })
  })
