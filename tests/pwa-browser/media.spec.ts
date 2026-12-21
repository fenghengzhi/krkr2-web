import { test, expect } from '../helpers/library-browser.ts'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { prepareOffline } from '../helpers/offline-browser.ts'
import { pwaServer } from '../helpers/pwa-server.ts'
import { readFileSync } from 'node:fs'
import { evaluate } from '../helpers/browser-expression.ts'
import { checkVideoRefreshCleanup, installVideoSeekRegistrations, observeVideoSeekRegistrations,
  pendingVideoRequests } from '../helpers/video-seek-registration.ts'

const game = `
var w=new Window();w.visible=true;w.setInnerSize(64,48);
var layer=new Layer(w,null);layer.setSize(64,48);layer.fillRect(0,0,64,48,0xff334455);
Debug.message("media-stage:window");
var ogg=new WaveSoundBuffer(null);ogg.open("tone.ogg");ogg.looping=true;ogg.play();
Debug.message("media-stage:vorbis");
var movie=new VideoOverlay(w);movie.visible=true;movie.setBounds(0,0,64,48);movie.open("clip.mp4");
Debug.message("media-stage:movie");
movie.frame=6;Debug.message("offline-media="+ogg.frequency+","+movie.numberOfAudioStream);`

for (const backend of ['asyncify', 'jspi'])
  test(`${backend}: Vorbis, AudioWorklet and MP4 components start offline from the saved game`, async ({
    page,
  }, info) => {
    // Two complete launches, including a fresh navigation after shutdown.
    // Keep the normal 12-second startup assertion on each side.
    test.setTimeout(60000)
    const server = await pwaServer(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const observe = async (phase: string) => {
      const registrations = await observeVideoSeekRegistrations(page)
      const state = await page.evaluate(() => {
        const movie = document.querySelector<HTMLVideoElement>('video[data-video-id]')
        let pixel: number[] | undefined
        if (movie && movie.readyState >= 2 && movie.videoWidth && movie.videoHeight) {
          const context = new OffscreenCanvas(64, 48).getContext('2d')!
          context.drawImage(movie, 0, 0, 64, 48)
          pixel = [...context.getImageData(32, 24, 1, 1).data]
        }
        return {
          at: performance.now(), controlled: !!navigator.serviceWorker.controller,
          status: document.querySelector('#status')?.textContent, logs: document.querySelector('#logs')?.textContent,
          movie: movie && { paused: movie.paused, seeking: movie.seeking, position: movie.currentTime,
            ready: movie.readyState, error: movie.error?.message, pixel },
        }
      })
      await info.attach('media-' + phase, { body: JSON.stringify({ state, registrations, errors }), contentType: 'application/json' })
      return { state, registrations }
    }
    const ready = async (phase: 'online' | 'offline') => {
      try {
        await expect(page.locator('#logs')).toContainText('offline-media=44100,1')
        await expect(page.locator('#evaluate')).toBeEnabled()
        await expect(page.locator('video[data-video-id]')).toBeVisible()
      } catch (error) {
        await observe(phase + '-startup').catch(() => {})
        throw error
      }
      const { state, registrations } = await observe(phase)
      if (phase === 'offline') expect(state.controlled).toBe(true)
      expect(state.logs).toMatch(/media-stage:window[\s\S]*media-stage:vorbis[\s\S]*media-stage:movie/)
      expect(state.movie).toMatchObject({ paused: true, seeking: false })
      expect(state.movie!.position).toBeCloseTo(.5, 5)
      expect(registrations.events.some(event => event.event === 'frame' &&
        Math.abs((event.mediaTime ?? -1) - .5) <= .000001 && (event.presentedFrames ?? 0) > 0)).toBe(true)
      // Frame 6 is the first green picture after the six red ones.
      const [red, green, blue, alpha] = state.movie!.pixel!
      expect(green).toBeGreaterThan(200)
      expect(red).toBeLessThan(35); expect(blue).toBeLessThan(35); expect(alpha).toBe(255)
      await evaluate(page, 'movie.frame+","+movie.position', '6,500')
    }
    try {
      await installVideoSeekRegistrations(page, true)
      await page.goto(server.url + `?backend=${backend}`)
      await page.locator('#files').setInputFiles([
        {
          name: 'startup.tjs',
          mimeType: 'text/plain',
          buffer: Buffer.from(game),
        },
        {
          name: 'tone.ogg',
          mimeType: 'audio/ogg',
          buffer: readFileSync(new URL('../fixtures/audio/tone.ogg', import.meta.url)),
        },
        {
          name: 'clip.mp4',
          mimeType: 'video/mp4',
          buffer: readFileSync(new URL('../fixtures/video/colors-sound.mp4', import.meta.url)),
        },
      ])
      await ready('online')
      await expect(page.locator('#save-library')).toBeEnabled()
      await page.locator('#library-title').fill('Offline media')
      await page.locator('#save-library').click()
      await expect(page.locator('#library-games h3')).toHaveText('Offline media')
      await prepareOffline(page)
      await server.close()
      await page.reload()
      await expect(page.locator('#offline-panel')).toHaveAttribute('data-ready', 'true')
      await expect(page.locator('video[data-video-id]')).toHaveCount(0)
      await expect(page.locator('#logs')).not.toContainText('offline-media=')
      await page.locator('.library-game').getByRole('button', { name: '启动', exact: true }).click()
      await ready('offline')
      await enableGameSound(page)
      await expect
        .poll(() =>
          page
            .locator('#sound-level')
            .evaluate((node) => Number((node as HTMLElement).dataset.maxPeak)),
        )
        .toBeGreaterThan(0.1)
      await evaluate(page, 'movie.numberOfFrame>6', '1')
      await expect(page.locator('video')).toBeVisible()
      await page.locator('#stop').click()
      await expect(page.locator('#stop')).toBeDisabled()
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(page.locator('video[data-video-id]')).toHaveCount(0)
      const { registrations } = await observe('stopped')
      expect(pendingVideoRequests(registrations)).toEqual([])
      checkVideoRefreshCleanup(registrations)
      expect(errors).toEqual([])
    } finally {
      await server.close()
    }
  })
