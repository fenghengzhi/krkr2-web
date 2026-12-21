import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { test, expect } from '../helpers/library-browser.ts'
import { largeVideoGame } from '../helpers/large-video-game.ts'
import { observeVideoFrames } from '../helpers/video-presentation-browser.ts'
import { installVideoSourceObservation, observeVideoSources } from '../helpers/video-source-observation.ts'
import { checkVideoRefreshCleanup, installVideoSeekRegistrations, observeVideoSeekRegistrations } from '../helpers/video-seek-registration.ts'
import { installVideoAudioProbe, observeVideoMedia } from '../helpers/video-audio-probe.ts'

test('a saved XP3 plays its 144 MiB cutscene from verified OPFS blocks after refresh', async ({ page }, info) => {
  test.setTimeout(150000)
  const directory = await mkdtemp(join(tmpdir(), 'krkr-library-cutscene-')), failures: unknown[] = []
  try {
    await observeVideoFrames(page)
    await installVideoSourceObservation(page)
    await installVideoSeekRegistrations(page, true)
    await installVideoAudioProbe(page)
    await page.goto('/?backend=asyncify')
    const { paths, size } = await largeVideoGame(directory, true, `
var w=new Window();w.setInnerSize(96,84);w.visible=true;
var root=new Layer(w,null);root.setSize(96,84);
var button=new Layer(w,root);button.setPos(0,62,96,22);button.fillRect(0,0,96,22,0xff408060);button.visible=true;
var film=new VideoOverlay(w);film.mode=vomMixer;film.visible=true;film.setBounds(0,0,80,60);
button.onClick=function(){
 Debug.message("library-cutscene-stage:opening");global.film.open("cutscene.mp4");
 Debug.message("library-cutscene-stage:opened");global.film.pause();
 Debug.message("library-cutscene-stage:paused");global.film.enabledVideoStream=1;
 Debug.message("library-cutscene-stage:selected");global.film.position=3000;
 Debug.message("library-cutscene-stage:positioned");
 Debug.message("library-cutscene:"+[global.film.enabledVideoStream,global.film.numberOfVideoStream,global.film.position,global.film.__videoStatus].join("|"));
};
Debug.message("library-cutscene-menu");
`)
    await page.locator('#files').setInputFiles(paths)
    await expect(page.getByText('library-cutscene-menu', { exact: true })).toBeVisible()
    await page.locator('#library-title').fill('Cutscene gallery')
    await page.locator('#save-library').click()
    await expect(page.locator('#library-games h3')).toHaveText('Cutscene gallery', { timeout: 60000 })
    await expect(page.locator('#cancel-library')).toBeHidden()
    await page.reload()
    await rm(directory, { recursive: true, force: true })
    await page.locator('.library-game').getByRole('button', { name: '启动', exact: true }).click()
    await expect(page.getByText('library-cutscene-menu', { exact: true })).toBeVisible()
    await page.locator('canvas[data-window-id]').click({ position: { x: 32, y: 74 } })
    await expect(page.getByText('library-cutscene:1|2|3000|pause', { exact: true })).toBeVisible({ timeout: 30000 })
    for (const stage of ['opening', 'opened', 'paused', 'selected', 'positioned'])
      await expect(page.getByText('library-cutscene-stage:' + stage, { exact: true })).toHaveCount(1)
    const sources = await observeVideoSources(page)
    expect(sources.opens).toHaveLength(1)
    expect(sources.opens[0]).toMatchObject({ kind: 'blob', buffered: false, bytes: size })
    expect(sources.opens[0]!.selection).toMatchObject({ boxes: ['ftyp', 'mdat', 'moov'], mediaHeaders: [16] })
    expect(sources.opens[0]!.selection!.bytes).toBeLessThan(1024 * 1024)
    const video = page.locator('video[data-video-id]')
    await expect(video).toHaveAttribute('data-presented-frames', /^[1-9]\d*$/)
    const frame = await video.evaluate((node) => {
      const movie = node as HTMLVideoElement, ctx = new OffscreenCanvas(80, 60).getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(movie, 0, 0)
      return { width: movie.videoWidth, height: movie.videoHeight, clock: movie.currentTime, source: movie.currentSrc,
        muted: movie.muted, rate: movie.playbackRate, opacity: movie.style.opacity,
        paused: movie.paused, frames: Number(movie.dataset.presentedFrames),
        blue: [...ctx.getImageData(30, 25, 1, 1).data], yellow: [...ctx.getImageData(64, 47, 1, 1).data] }
    })
    expect([frame.width, frame.height, frame.clock, frame.paused]).toEqual([80, 60, 3, true])
    expect([frame.muted, frame.rate, frame.opacity]).toEqual([false, 1, '1'])
    await expect(page.locator('.video-seek-picture,.video-presentation-surface')).toHaveCount(0)
    // This track is blue for the entire movie. Its colour alone would
    // also accept a stalled opening picture from zero seconds.
    const registrations = await observeVideoSeekRegistrations(page)
    const submitted = registrations.events.filter(event => event.event === 'frame' && event.source === frame.source)
    const target = submitted.find(event => Math.abs((event.mediaTime ?? -1) - 3) <= .000001)
    expect(target?.presentedFrames).toBeGreaterThan(submitted[0]?.presentedFrames ?? 0)
    expect(target?.identity).toBe(submitted[0]?.identity)
    const lead = registrations.events.filter(event => event.source === frame.source && event.event === 'seek' &&
      Math.abs((event.target ?? -1) - 2.8) <= .000001)
    for (const event of lead) expect(event).toMatchObject({ covered: true, muted: true, rate: .5 })
    if (lead.length) expect(submitted.some(event => event.covered && event.muted && event.rate === .5 &&
      Math.abs((event.mediaTime ?? -1) - 3) <= .000001)).toBe(true)
    expect(frame.frames).toBeGreaterThan(0)
    expect(frame.blue[2]).toBeGreaterThan(175); expect(frame.blue[0]).toBeLessThan(105)
    expect(frame.yellow[0]).toBeGreaterThan(190); expect(frame.yellow[1]).toBeGreaterThan(190); expect(frame.yellow[2]).toBeLessThan(80)
    await info.attach('library-movie', { contentType: 'image/png', body: await video.screenshot() })
    await expect(page.locator('#logs .error')).toHaveCount(0)
  } catch (error) { failures.push(error) }
  // Keep the original frozen operation order. These passive records separate
  // opening, track replacement and the public three-second seek even if its
  // completion marker never arrives. They never complete a product wait.
  try {
    const seek = await observeVideoSeekRegistrations(page), media = await observeVideoMedia(page)
    await info.attach('library-cutscene-stages', { contentType: 'application/json', body: JSON.stringify({
      seek, media, sources: await observeVideoSources(page), logs: await page.locator('#logs').innerText(),
    }) })
    expect(seek.dropped).toBe(0); expect(media.dropped).toBe(0)
    const pictures = await page.evaluate(() => {
      const videos = [...document.querySelectorAll('video')]
      return { count: videos.length, records: videos.slice(0, 4).map((video) => {
        const state = () => ({ position: video.currentTime, paused: video.paused, seeking: video.seeking,
          readyState: video.readyState, presentedTime: video.dataset.presentedTime,
          presentedFrames: video.dataset.presentedFrames }), before = state(),
          width = video.videoWidth, height = video.videoHeight
        let rgba: number[] | undefined
        if (video.readyState >= 2 && width > 0 && height > 0 && width * height <= 256 * 256) {
          const output = new OffscreenCanvas(width, height), context = output.getContext('2d', { willReadFrequently: true })!
          context.drawImage(video, 0, 0)
          rgba = [...context.getImageData(0, 0, width, height).data]
        }
        return { source: video.currentSrc || video.src, videoId: video.dataset.videoId,
          windowId: video.dataset.windowId, width, height, before, after: state(), rgba }
      }) }
    })
    await info.attach('library-cutscene-complete-images.json.gz', { contentType: 'application/gzip', body: gzipSync(JSON.stringify(pictures)) })
    expect(pictures.count).toBeLessThanOrEqual(4)
  } catch (error) { failures.push(error) }
  try {
    if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
    await expect(page.locator('#status')).toHaveText('待机')
    await expect(page.locator('video,.video-seek-picture,.video-presentation-surface,.video-refresh')).toHaveCount(0)
    checkVideoRefreshCleanup(await observeVideoSeekRegistrations(page))
  } catch (error) { failures.push(error) }
  try { await rm(directory, { recursive: true, force: true }) } catch (error) { failures.push(error) }
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, 'Library movie or cleanup failed', { cause: failures[0] })
})
