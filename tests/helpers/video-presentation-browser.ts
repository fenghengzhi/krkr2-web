import { test as base, expect, type Page } from '@playwright/test'

/** Observe the frame submitted for presentation, separately from seek completion. */
export async function observeVideoFrames(page: Page, options: { passive?: boolean } = {}): Promise<void> {
  await page.addInitScript((passive: boolean) => {
    if (passive) {
      // A loadedmetadata subscriber can miss a paused element's sole initial
      // submission. Record the host's already-armed real callback instead of
      // adding another request or treating loadeddata as presentation proof.
      const request = HTMLVideoElement.prototype.requestVideoFrameCallback
      HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
        const video = this
        return request.call(video, function (this: unknown, now, metadata) {
          video.dataset.presentedTime = String(metadata.mediaTime)
          video.dataset.presentedFrames = String(metadata.presentedFrames)
          callback.call(this, now, metadata)
        })
      }
      return
    }
    // A paused decoder removed by a track change may never present again.
    // Keep exactly one independent observation per live element and cancel
    // it on retirement. Moving a decoder from parking to the game in one
    // turn leaves it connected and must not discard its pending request.
    const observers = new Map<HTMLVideoElement, { handle: number }>()
    const retire = (video: HTMLVideoElement) => {
      const observer = observers.get(video)
      if (!observer) return
      observers.delete(video)
      if (!observers.size) removals.disconnect()
      video.cancelVideoFrameCallback(observer.handle)
    }
    const removals = new MutationObserver(() => {
      for (const video of observers.keys()) if (!video.isConnected) retire(video)
    })
    document.addEventListener('emptied', (event) => {
      if (!(event.target instanceof HTMLVideoElement)) return
      retire(event.target)
      delete event.target.dataset.presentedTime
      delete event.target.dataset.presentedFrames
    }, true)
    document.addEventListener(
      'loadedmetadata',
      (event) => {
        if (!(event.target instanceof HTMLVideoElement)) return
        const video = event.target
        retire(video)
        const observer = { handle: 0 }
        const frame: VideoFrameRequestCallback = (_now, metadata) => {
          if (observers.get(video) !== observer) return
          video.dataset.presentedTime = String(metadata.mediaTime)
          video.dataset.presentedFrames = String(metadata.presentedFrames)
          if (video.isConnected) observer.handle = video.requestVideoFrameCallback(frame)
          else {
            observers.delete(video)
            if (!observers.size) removals.disconnect()
          }
        }
        observer.handle = video.requestVideoFrameCallback(frame)
        if (!observers.size) removals.observe(document, { childList: true, subtree: true })
        observers.set(video, observer)
      },
      true,
    )
  }, options.passive === true)
}

type ProbeWindow = Window & { videoPresentation?: unknown[] }
export const test = base.extend<{ presentation: void }>({
  presentation: [
    async ({ page }, use, testInfo) => {
      if (process.env.KRKR_VIDEO_DIAGNOSTIC !== '1') return use()
      await page.addInitScript((firstFrameBarrier: boolean) => {
        const records: unknown[] = []
        const presented = new WeakSet<HTMLVideoElement>()
        ;(window as ProbeWindow).videoPresentation = records
        const source = new OffscreenCanvas(1, 1),
          context = source.getContext('2d')!
        const record = (video: HTMLVideoElement, event: string, extra: unknown = {}) => {
          let pixels: number[] | string = []
          try {
            if (video.readyState >= 2) {
              context.drawImage(video, 0, 0, 1, 1)
              pixels = [...context.getImageData(0, 0, 1, 1).data]
            }
          } catch (error) {
            pixels = String(error)
          }
          records.push({
            event,
            at: performance.now(),
            position: video.currentTime,
            seeking: video.seeking,
            ready: video.readyState,
            paused: video.paused,
            pixels,
            extra,
          })
          if (records.length > 512) records.shift()
        }
        const descriptor = Object.getOwnPropertyDescriptor(
          HTMLMediaElement.prototype,
          'currentTime',
        )!
        Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
          ...descriptor,
          set(this: HTMLMediaElement, value: number) {
            if (this instanceof HTMLVideoElement) record(this, 'seek-request', { value })
            if (firstFrameBarrier && this instanceof HTMLVideoElement && !presented.has(this)) {
              const video = this
              record(video, 'seek-deferred', { value })
              video.requestVideoFrameCallback(() => {
                record(video, 'seek-released', { value })
                descriptor.set!.call(video, value)
              })
              return
            }
            descriptor.set!.call(this, value)
          },
        })
        for (const name of [
          'loadedmetadata',
          'loadeddata',
          'seeking',
          'seeked',
          'play',
          'playing',
          'pause',
          'error',
        ])
          document.addEventListener(
            name,
            (event) => {
              if (!(event.target instanceof HTMLVideoElement)) return
              const video = event.target
              record(video, name)
              if (name === 'loadedmetadata') {
                const frame: VideoFrameRequestCallback = (_now, metadata) => {
                  presented.add(video)
                  record(video, 'presented', metadata)
                  if (video.isConnected) video.requestVideoFrameCallback(frame)
                }
                video.requestVideoFrameCallback(frame)
              }
            },
            true,
          )
      }, process.env.KRKR_VIDEO_FIRST_FRAME_BARRIER === '1')
      await use()
      const data = await page
        .evaluate(() => ({
          records: (window as ProbeWindow).videoPresentation,
          videos: [...document.querySelectorAll('video')].map((video) => ({
            position: video.currentTime,
            seeking: video.seeking,
            ready: video.readyState,
            paused: video.paused,
          })),
        }))
        .catch((error: unknown) => ({ error: String(error) }))
      await testInfo.attach('video-presentation', {
        body: JSON.stringify(data, null, 2),
        contentType: 'application/json',
      })
    },
    { auto: true },
  ],
})
export { expect }
