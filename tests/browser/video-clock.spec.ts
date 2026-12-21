import { test, expect, observeVideoFrames } from '../helpers/video-presentation-browser.ts'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { evaluate } from '../helpers/browser-expression.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { installVideoSeekRegistrations, observeVideoSeekRegistrations } from '../helpers/video-seek-registration.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
for (const container of ['numbered-multitrack', 'numbered-fragmented']) {
  test(`${backend}/${binary ? 'bytecode' : 'source'}/${container}: public video clock follows stream cadence and integral media time`, async ({ page }, info) => {
    test.setTimeout(90000)
    const errors: string[] = [], failures: unknown[] = [], readings: unknown[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await observeVideoFrames(page)
    await installVideoSeekRegistrations(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !(await page.evaluate(() => 'Suspending' in WebAssembly)), 'JSPI unavailable')
    const source = String.raw`
var clockWindow=new Window();clockWindow.visible=true;clockWindow.setInnerSize(96,64);
var clockMovie=new VideoOverlay(clockWindow);clockMovie.visible=true;clockMovie.setBounds(0,0,64,48);
clockMovie.open("clock.mp4");clockMovie.pause();
Debug.message("clock-ready");
`
    try {
      await page.locator('#files').setInputFiles([
        { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("clock.tjs","savedata/clock.cjs",false,true,false);Scripts.execStorage("savedata/clock.cjs");'
          : 'Scripts.execStorage("clock.tjs");') },
        { name: 'clock.tjs', mimeType: 'text/plain', buffer: Buffer.from(source) },
        { name: 'clock.mp4', mimeType: 'video/mp4', buffer: readFileSync(resolve(`out/verification/video-tracks/${container}.mp4`)) },
      ])
      await expect(page.getByText('clock-ready', { exact: true })).toBeVisible()
      const video = page.locator('video[data-video-id]')
      const inspect = () => video.evaluate((element) => {
        const video = element as HTMLVideoElement
        return { position: video.currentTime, duration: video.duration, paused: video.paused,
          seeking: video.seeking, ready: video.readyState, presentedTime: video.dataset.presentedTime }
      })
      const opened = await inspect()
      readings.push({ phase: 'opened', ...opened })
      // Cadence comes from the declared 12 fps source, not count / HTML duration.
      await evaluate(page, 'clockMovie.fps', '12')
      await evaluate(page, 'clockMovie.numberOfFrame', String(Math.trunc(opened.duration * 12 + 0.5)))
      await evaluate(page, 'clockMovie.totalTime', String(Math.trunc(opened.duration * 1000)))
      await evaluate(page, '(function(){clockMovie.frame=10;return clockMovie.frame+","+clockMovie.position;})()', '10,833')
      const sought = await inspect()
      readings.push({ phase: 'script-frame-10', ...sought })
      expect(sought.paused).toBe(true)
      expect(sought.seeking).toBe(false)
      expect(sought.ready).toBeGreaterThanOrEqual(2)
      expect(Math.abs(sought.position - 5 / 6)).toBeLessThanOrEqual(0.000001)
      // Feed the real decoder a sub-millisecond position which the integer TJS
      // setter cannot express. The fragmented fixture's first video PTS is
      // 1/6 s: Firefox correctly clamps 0.1296 to that first sample. Use 1.1296,
      // inside both real source timelines, to isolate getter quantization.
      // No clock getter, callback or image is mocked.
      await video.evaluate((element) => new Promise<void>((resolve, reject) => {
        const video = element as HTMLVideoElement,
          timer = setTimeout(() => done(new Error('Fractional clock fixture seek timed out')), 12000),
          seeked = () => { if (!video.seeking && video.readyState >= 2) done() },
          failed = () => done(new Error('Fractional clock fixture decode failed'))
        function done(error?: Error) {
          clearTimeout(timer); video.removeEventListener('seeked', seeked); video.removeEventListener('error', failed)
          error ? reject(error) : resolve()
        }
        video.addEventListener('seeked', seeked); video.addEventListener('error', failed)
        video.currentTime = 1.1296
      }))
      const fractional = await inspect()
      readings.push({ phase: 'native-decoder-fractional-clock', ...fractional })
      expect(Math.abs(fractional.position - 1.1296)).toBeLessThanOrEqual(0.000001)
      await evaluate(page, 'clockMovie.position+","+clockMovie.frame+","+clockMovie.fps', '1130,14,12')
      await evaluate(page, '(function(){clockMovie.frame=6;return clockMovie.frame+","+clockMovie.position;})()', '6,500')
      readings.push({ phase: 'script-frame-6', ...await inspect() })
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try { await info.attach('public-video-clock', { body: JSON.stringify({ backend, binary, container, readings, errors,
      seekRegistrations: await observeVideoSeekRegistrations(page),
      logs: await page.locator('#logs').innerText() }), contentType: 'application/json' }) }
    catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(page.locator('video,.video-plane')).toHaveCount(0)
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Video clock scenario and cleanup failed', { cause: failures[0] })
  })
}

interface VariableRecovery {
  requests: number
  writes: number[]
  plays: { position: number; rate: number; muted: boolean; opacity: string; cover?: string }[]
  pictures: { time: number; count: number; paused: boolean }[]
  reads: { paused: boolean; pixels: number[] }[]
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
for (const scenario of ['ordinary', 'stalled', 'boundary']) {
  const stalled = scenario !== 'ordinary', boundary = scenario === 'boundary'
  const mode = binary ? 'vomMixer' : 'vomOverlay'
  const description = boundary ? `a covered ${mode} restores an indexed 12 fps picture at the truncated frame 10 clock`
    : stalled ? `a covered ${mode} reacquires VFR picture 1 at the public frame 2 clock`
    : 'a VFR public frame seek accepts a real presentation within its sample interval'
  test(`${backend}/${binary ? 'bytecode' : 'source'}: ${description}`, async ({ page }, info) => {
    test.setTimeout(90000)
    const errors: string[] = [], failures: unknown[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await observeVideoFrames(page, { passive: stalled })
    await installVideoSeekRegistrations(page, true)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !(await page.evaluate(() => 'Suspending' in WebAssembly)), 'JSPI unavailable')
    const source = String.raw`
var variableWindow=new Window();variableWindow.visible=true;variableWindow.setInnerSize(96,64);
var variableMovie=new VideoOverlay(variableWindow);
${stalled ? 'variableMovie.mode=' + mode + ';' : ''}
variableMovie.visible=true;variableMovie.setBounds(0,0,64,48);
variableMovie.open("variable.mp4");variableMovie.pause();Debug.message("variable-ready");
`
    try {
      await page.locator('#files').setInputFiles([
        { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("variable.tjs","savedata/variable.cjs",false,true,false);Scripts.execStorage("savedata/variable.cjs");'
          : 'Scripts.execStorage("variable.tjs");') },
        { name: 'variable.tjs', mimeType: 'text/plain', buffer: Buffer.from(source) },
        { name: 'variable.mp4', mimeType: 'video/mp4', buffer: readFileSync(resolve('out/verification/video-tracks',
          boundary ? 'numbered-multitrack.mp4' : 'numbered-variable.mp4')) },
      ])
      await expect(page.getByText('variable-ready', { exact: true })).toBeVisible()
      await evaluate(page, 'variableMovie.fps', '12')
      if (stalled) await page.locator('video[data-video-id]').evaluate((node, boundary) => {
        const video = node as HTMLVideoElement, request = video.requestVideoFrameCallback.bind(video),
          play = video.play.bind(video), clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
        const state: VariableRecovery = { requests: 0, writes: [], plays: [], pictures: [], reads: [] }
        Reflect.set(window, 'variableRecovery', state)
        if (boundary) {
          const prototype = OffscreenCanvasRenderingContext2D.prototype, read = prototype.getImageData
          prototype.getImageData = function (this: OffscreenCanvasRenderingContext2D, ...args: Parameters<typeof read>) {
            const image = read.apply(this, args)
            if (video.muted && video.style.opacity === '0' && image.width === 64 && image.height === 48 &&
                state.reads.length < 6) state.reads.push({ paused: video.paused, pixels: [...image.data] })
            return image
          }
        }
        // Withhold only the host's first two paused registrations. A real
        // compositor callback must identify the picture in moving playback.
        video.requestVideoFrameCallback = callback => {
          const hold = video.paused && !video.muted && state.requests < 2
          if (hold) state.requests++
          return request((now, metadata) => {
            if (hold) return
            if (video.muted && (!video.paused || boundary))
              state.pictures.push({ time: metadata.mediaTime, count: metadata.presentedFrames, paused: video.paused })
            callback(now, metadata)
          })
        }
        Object.defineProperty(video, 'currentTime', {
          ...clock,
          set(value: number) { state.writes.push(value); clock.set!.call(video, value) },
        })
        video.play = () => {
          const cover = document.querySelector<HTMLCanvasElement>('.video-seek-picture')
          state.plays.push({ position: video.currentTime, rate: video.playbackRate, muted: video.muted,
            opacity: video.style.opacity, cover: cover?.style.opacity })
          return play()
        }
      }, boundary)
      // Nominal VUI frame 2 lies inside the existing uneven interval for
      // decoded picture 1. Keep the original independent barcode observation.
      await evaluate(page, `(function(){variableMovie.frame=${boundary ? 10 : 2};return variableMovie.frame+","+variableMovie.position;})()`,
        boundary ? '10,833' : '2,167')
      const state = await page.locator('video[data-video-id]').evaluate((node, boundary) => {
        const video = node as HTMLVideoElement, canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight),
          context = canvas.getContext('2d', boundary ? { willReadFrequently: true } : undefined)!
        context.drawImage(video, 0, 0)
        return { position: video.currentTime, presentedTime: Number(video.dataset.presentedTime),
          paused: video.paused, seeking: video.seeking, ready: video.readyState,
          width: canvas.width, height: canvas.height, pixels: [...context.getImageData(0, 0, canvas.width, canvas.height).data] }
      }, boundary)
      expect(state.paused).toBe(true)
      expect(state.seeking).toBe(false)
      expect(state.ready).toBeGreaterThanOrEqual(2)
      expect(Math.abs(state.position - (boundary ? 5 : 1) / 6)).toBeLessThanOrEqual(0.000001)
      // The generated first interval is [1/12, 1/4). Both an exact PTS and a
      // requested-position callback must remain inside that same real interval.
      const picture = boundary ? Math.round(state.presentedTime * 12) : 1
      if (boundary) {
        expect([9, 10]).toContain(picture)
        expect(Math.abs(state.presentedTime - picture / 12)).toBeLessThanOrEqual(.000001)
      } else {
        expect(state.presentedTime).toBeGreaterThanOrEqual(1 / 12 - 0.000001)
        expect(state.presentedTime).toBeLessThan(0.25)
      }
      expect([state.width, state.height, state.pixels.length]).toEqual([64, 48, 12288])
      // Decode the seven authored stripes independently. Their interior
      // grayscale values tolerate H.264 quantization. Comparing two copies
      // from the same browser below still requires byte-for-byte equality.
      for (let bit = 0; bit < 7; bit++) {
        const at = (8 * 64 + 8 + bit * 8) * 4
        for (let channel = 0; channel < 3; channel++) {
          if (picture & (1 << bit)) expect(state.pixels[at + channel]).toBeGreaterThan(220)
          else expect(state.pixels[at + channel]).toBeLessThan(40)
        }
        expect(state.pixels[at + 3]).toBe(255)
      }
      if (stalled) {
        const recovery: VariableRecovery = await page.evaluate(() => Reflect.get(window, 'variableRecovery'))
        expect(recovery.requests).toBe(2)
        expect(recovery.writes.slice(0, 2)).toHaveLength(2)
        expect(recovery.writes[0]).toBeCloseTo(boundary ? .8333333 : .1666666, 7)
        expect(recovery.writes[1]).toBe(recovery.writes[0])
        const start = boundary ? .633334 : 0
        expect(recovery.writes[2]).toBe(start)
        expect(recovery.plays).toEqual([{ position: expect.any(Number), rate: .5, muted: true, opacity: '0', cover: '1' }])
        if (boundary) {
          expect(Math.abs(recovery.plays[0]!.position - start)).toBeLessThanOrEqual(.000001)
          expect(recovery.writes.slice(3)).toEqual([recovery.writes[0]])
          const rounded = recovery.pictures.find(p => !p.paused && Math.abs(p.time - 10 / 12) <= .000001)
          expect(rounded).toBeDefined()
          if (picture === 9) {
            expect(recovery.pictures.some(p => !p.paused && p.time === .75 && p.count < rounded!.count)).toBe(true)
            expect(recovery.pictures.some(p => p.paused && p.time === .75 && p.count > rounded!.count)).toBe(true)
          }
          expect(recovery.reads.filter(r => !r.paused).map(r => r.pixels)).toContainEqual(state.pixels)
          expect(recovery.reads.filter(r => r.paused).map(r => r.pixels)).toEqual([state.pixels])
        } else expect(recovery.plays[0]!.position).toBe(0)
        expect(recovery.pictures.some(p => !p.paused && Math.abs(p.time - picture / 12) <= .000001 && p.count > 1)).toBe(true)
        await expect(page.locator('.video-seek-picture')).toHaveCount(0)
        await expect(page.locator('video[data-video-id]')).toHaveJSProperty('muted', false)
        await expect(page.locator('video[data-video-id]')).toHaveJSProperty('playbackRate', 1)
        await evaluate(page, '[variableMovie.__videoStatus,variableMovie.frame,variableMovie.position].join("|")',
          boundary ? 'pause|10|833' : 'pause|2|167')
      }
      await info.attach(boundary ? 'boundary-frame-seek' : 'vfr-frame-seek',
        { body: JSON.stringify({ backend, binary, state }), contentType: 'application/json' })
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try {
      if (stalled) await info.attach(boundary ? 'boundary-private-playback' : 'vfr-private-playback', { contentType: 'application/json',
        body: JSON.stringify(await page.evaluate(() => Reflect.get(window, 'variableRecovery') ?? null)) })
      await info.attach(boundary ? 'boundary-seek-registrations' : 'vfr-seek-registrations', { body: JSON.stringify(await observeVideoSeekRegistrations(page)),
        contentType: 'application/json' })
    } catch (error) { failures.push(error) }
    try {
      await info.attach(boundary ? 'boundary-clock-log' : 'vfr-clock-log',
        { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(page.locator('video,.video-plane')).toHaveCount(0)
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'VFR clock scenario and cleanup failed', { cause: failures[0] })
  })
}

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  test(`${backend}/${binary ? 'bytecode' : 'source'}: a script can read the stopped clock inside onStatusChanged`, async ({ page }, info) => {
    const readings: unknown[] = []
    const game = await launchWindowAttention(page, backend, binary, String.raw`
var pauseWindow=new Window();pauseWindow.setInnerSize(96,64);pauseWindow.visible=true;
var watchClock=false,clockChanges=[],returnedClock="";
class PauseMovie extends VideoOverlay {
 function PauseMovie(w){super.VideoOverlay(w);}
 function readClock(){return __videoStatus+","+position+","+frame;}
 function onStatusChanged(value){
  if(global.watchClock)global.clockChanges.add(value+"|"+readClock());
 }
}
var pauseMovie=new PauseMovie(pauseWindow);pauseMovie.visible=true;pauseMovie.setBounds(0,0,64,48);
pauseMovie.open("numbered.mp4");
function readStoppedClock(action){
 global.clockChanges.clear();global.watchClock=true;
 if(action=="pause")pauseMovie.pause();else pauseMovie.stop();
 global.returnedClock=pauseMovie.readClock();
 if(action=="pause")pauseMovie.pause();else pauseMovie.stop();
 global.watchClock=false;
 return pauseMovie.__videoStatus;
}
`, [{ name: 'numbered.mp4', mimeType: 'video/mp4',
      buffer: readFileSync(resolve('out/verification/video-tracks/numbered-multitrack.mp4')) }])
    try {
      const movie = page.locator('video[data-video-id]')
      await movie.evaluate(element => { (element as HTMLVideoElement).muted = true })
      for (const action of ['pause', 'stop']) {
        const start = await movie.evaluate(element => (element as HTMLVideoElement).currentTime)
        await evaluate(page, '(function(){pauseMovie.play();return pauseMovie.__videoStatus;})()', 'play', 'enter')
        await expect.poll(() => movie.evaluate(element => (element as HTMLVideoElement).currentTime))
          .toBeGreaterThan(start + .05)
        await movie.evaluate(element => {
          const video = element as HTMLVideoElement, pause = video.pause
          delete video.dataset.stopped
          delete video.dataset.requested
          // Let the real playback clock advance before the DOM pause.
          // Never override the clock, dispatch a pause event or supply a frame.
          Object.defineProperty(video, 'pause', { configurable: true, value() {
            Reflect.deleteProperty(video, 'pause')
            const requested = video.currentTime
            video.dataset.requested = String(requested)
            const stop = () => {
              if (video.currentTime < requested + .12) return
              video.removeEventListener('timeupdate', stop)
              pause.call(video)
            }
            video.addEventListener('pause', () => { video.dataset.stopped = String(video.currentTime) }, { once: true })
            video.addEventListener('timeupdate', stop)
          } })
        })
        await evaluate(page, `readStoppedClock("${action}")`, action, 'enter')
        const native = await movie.evaluate(element => {
          const video = element as HTMLVideoElement
          return { requested: Number(video.dataset.requested), stopped: Number(video.dataset.stopped),
            paused: video.paused, position: video.currentTime, ended: video.ended }
        })
        readings.push({ action, start, ...native })
        expect(native.paused).toBe(true)
        expect(native.ended).toBe(false)
        expect(native.stopped).toBeGreaterThanOrEqual(native.requested + .12)
        expect(native.position).toBe(native.stopped)
        const clock = [action, Math.round(native.stopped * 1000), Math.round(native.stopped * 12)].join(',')
        await evaluate(page, 'clockChanges.join(";")+"|"+returnedClock+"|"+pauseMovie.readClock()',
          [action, clock, clock, clock].join('|'), 'enter')
      }
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } finally {
      try {
        await info.attach('script-pause-clock', { contentType: 'application/json',
          body: JSON.stringify({ backend, binary, readings, logs: await page.locator('#logs').innerText() }) })
      } finally { await game.stop() }
    }
  })
}
