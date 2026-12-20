import type { Page } from '@playwright/test'

export type OpeningMode = 'return' | 'short-range' | 'stop'
export interface DelayedOpening {
  playing?: number
  released?: { at: number; position: number; reported: number; muted: boolean; private: boolean }
  frames: { time: number; count: number; at: number; clock: number; delayed: boolean }[]
  seeks: { from: number; to: number; paused: boolean; pending: number; private: boolean }[]
  original: number[]
  later: number[]
  held: number
  cancelled: number
  pending: number
}
export type DelayedOpeningWindow = Window & { openingTrace(): DelayedOpening; releaseLate(): number }

/** Hold the actual first callback until a later picture. Reproduce WebKit's cached
 * zero until the host writes a clock. The native clock, seek setters, media
 * events, submitted counters and image data are never advanced by this probe. */
export async function installDelayedOpening(page: Page, mode: OpeningMode, releaseAt = 2.1) {
  await page.addInitScript(({ mode, releaseAt }: { mode: OpeningMode; releaseAt: number }) => {
    const request = HTMLVideoElement.prototype.requestVideoFrameCallback,
      cancel = HTMLVideoElement.prototype.cancelVideoFrameCallback,
      clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!,
      pending = new Set<number>(), held = new Map<number, () => void>(), retired: (() => void)[] = []
    const trace: DelayedOpening = { frames: [], seeks: [], original: [], later: [], held: 0, cancelled: 0, pending: 0 }
    const owner = window as unknown as DelayedOpeningWindow
    owner.openingTrace = () => ({ ...trace, held: held.size, pending: pending.size })
    owner.releaseLate = () => {
      const calls = retired.splice(0)
      for (const call of calls) call()
      return calls.length
    }
    let decoder: HTMLVideoElement | undefined, first: (() => void) | undefined
    const observe = (video: HTMLVideoElement) => {
      const quality = video.getVideoPlaybackQuality.bind(video)
      const read = () => {
        const context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
        // Exclude this independent copy from the host readback observer.
        context.drawImage(video, 0, 0, 64, 48)
        return [...context.getImageData(0, 0, 64, 48).data]
      }
      video.getVideoPlaybackQuality = () => {
        const real = quality()
        return video.paused && trace.playing === undefined ? { ...real, totalVideoFrames: 0 } : real
      }
      Object.defineProperty(video, 'currentTime', { configurable: true,
        get: () => !trace.seeks.length && trace.playing !== undefined ? 0 : clock.get!.call(video),
        set(value: number) {
          trace.seeks.push({ from: clock.get!.call(video), to: value, paused: video.paused,
            pending: pending.size, private: !!video.closest('.video-presentation-surface') })
          Reflect.deleteProperty(video, 'seekable')
          clock.set!.call(video, value)
        },
      })
      video.addEventListener('playing', () => {
        trace.playing = performance.now()
        const sample = () => {
          if (!video.isConnected || video.paused || video.ended) return
          const position: number = clock.get!.call(video)
          if (position >= .1 && position < 1 && !trace.original.length) trace.original = read()
          if (position < releaseAt || !first) { setTimeout(sample, 20); return }
          trace.later = read()
          trace.released = { position, at: performance.now(), reported: video.currentTime, muted: video.muted,
            private: !!video.closest('.video-presentation-surface') }
          if (mode === 'short-range') Object.defineProperty(video, 'seekable', { configurable: true,
            get: () => ({ length: 1, start: () => 0, end: () => .75 }) })
          const release = first
          first = undefined
          release()
        }
        sample()
      }, { once: true })
    }
    HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
      const video = this
      if (!decoder && video.dataset.videoId) { decoder = video; observe(video) }
      if (decoder !== video) return request.call(video, callback)
      const initial = trace.frames.length === 0
      const id: number = request.call(video, (now, metadata) => {
        const delayReturn = mode === 'stop' && trace.seeks.some(seek => seek.to === 0) && metadata.mediaTime < 1
        trace.frames.push({ time: metadata.mediaTime, count: metadata.presentedFrames, at: performance.now(),
          clock: clock.get!.call(video), delayed: initial || delayReturn })
        const forward = () => { pending.delete(id); callback(now, metadata) }
        if (initial) first = forward
        else if (delayReturn) held.set(id, forward)
        else forward()
      })
      pending.add(id)
      return id
    }
    HTMLVideoElement.prototype.cancelVideoFrameCallback = function (id) {
      if (this === decoder) {
        pending.delete(id)
        const late = held.get(id)
        if (late) { held.delete(id); retired.push(late); trace.cancelled++ }
      }
      cancel.call(this, id)
    }
  }, { mode, releaseAt })
}
