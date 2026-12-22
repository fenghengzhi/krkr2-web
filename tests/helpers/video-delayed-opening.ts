import type { Page } from '@playwright/test'

export type OpeningMode = 'return' | 'short-range' | 'stop' | 'regressed' | 'stalled' | 'replay'
export interface DelayedOpening {
  playing?: number
  released?: { id: number; at: number; position: number; reported: number; muted: boolean; private: boolean; time: number; count: number }
  ends: number
  retiredOpenings: number
  registrations: { id: number; at: number; ends: number; ended: boolean; paused: boolean; muted: boolean; private: boolean;
    outstanding: number; retired?: { at: number; ends: number; held: boolean } }[]
  frames: { id: number; pending: boolean; time: number; count: number; at: number; clock: number; delayed: boolean }[]
  seeks: { from: number; reported: number; to: number; paused: boolean; pending: number; private: boolean }[]
  samples: { at: number; position: number; picture: number }[]
  captured?: { at: number; position: number; source: 'loadeddata' | 'canplay' | 'callback' | 'playing' }
  progress: { at: number; event: string; position: number; total: number; dropped: number; paused: boolean }[]
  original: number[]
  later: number[]
  held: number
  cancelled: number
  pending: number
}
export type DelayedOpeningWindow = Window & { openingTrace(): DelayedOpening; releaseLate(): number }

/** Hold the actual first callback until a later picture. Reproduce a cached
 * clock until the host writes a time. The native clock, seek setters, media
 * events, submitted counters and image data are never advanced by this probe. */
export async function installDelayedOpening(page: Page, mode: OpeningMode, target: 1 | 2 | 'blue' = 2) {
  await page.addInitScript(({ mode, target }: { mode: OpeningMode; target: 1 | 2 | 'blue' }) => {
    const releaseAt = target === 2 ? 2.1 : 1.1
    const request = HTMLVideoElement.prototype.requestVideoFrameCallback,
      cancel = HTMLVideoElement.prototype.cancelVideoFrameCallback,
      clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!,
      pending = new Set<number>(), held = new Map<number, () => void>(), retired: (() => void)[] = []
    const trace: DelayedOpening = { registrations: [], frames: [], seeks: [], samples: [], progress: [], original: [], later: [],
      held: 0, cancelled: 0, pending: 0, ends: 0, retiredOpenings: 0 }
    const owner = window as unknown as DelayedOpeningWindow
    owner.openingTrace = () => ({ ...trace, held: held.size, pending: pending.size })
    owner.releaseLate = () => {
      const calls = retired.splice(0)
      for (const call of calls) call()
      return calls.length
    }
    let decoder: HTMLVideoElement | undefined, first: { id: number; time: number; count: number; deliver(): void } | undefined
    const read = (video: HTMLVideoElement) => {
      const context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
      // Exclude this independent copy from the host readback observer.
      context.drawImage(video, 0, 0, 64, 48)
      return [...context.getImageData(0, 0, 64, 48).data]
    }
    const captureOpening = (video: HTMLVideoElement, position: number, source: NonNullable<DelayedOpening['captured']>['source']) => {
      if (trace.original.length || trace.released || trace.seeks.length ||
          video.readyState < 2 || video.seeking || !(position >= 0 && position < 1)) return
      const pixels = read(video)
      if (!pixels.some((value, i) => i % 4 === 3 && value)) return
      trace.original = pixels
      trace.captured = { at: performance.now(), position, source }
    }
    const observe = (video: HTMLVideoElement) => {
      const quality = video.getVideoPlaybackQuality.bind(video)
      // Take the first nonempty read while the real decoder is still parked
      // at zero. A delayed rVFC can name sample zero after the image changed.
      // Keep all decoded bytes regardless of which picture number they show.
      for (const name of ['loadeddata', 'canplay', 'playing', 'timeupdate', 'pause', 'emptied'] as const)
        video.addEventListener(name, () => {
          const position: number = clock.get!.call(video)
          if (trace.progress.length < 96) {
            const { totalVideoFrames: total, droppedVideoFrames: dropped } = quality()
            trace.progress.push({ at: performance.now(), event: name, position, total, dropped, paused: video.paused })
          }
          if ((name === 'loadeddata' || name === 'canplay') && video.paused)
            captureOpening(video, position, name)
        })
      video.getVideoPlaybackQuality = () => {
        const real = quality()
        return video.paused && trace.playing === undefined ? { ...real, totalVideoFrames: 0 } : real
      }
      Object.defineProperty(video, 'currentTime', { configurable: true,
        get() {
          if (trace.seeks.length || trace.playing === undefined) return clock.get!.call(video)
          if (mode === 'regressed') return video.paused ? .25 : clock.get!.call(video)
          return 0
        },
        set(value: number) {
          trace.seeks.push({ from: clock.get!.call(video), reported: video.currentTime, to: value, paused: video.paused,
            pending: pending.size, private: !!video.closest('.video-presentation-surface') })
          Reflect.deleteProperty(video, 'seekable')
          clock.set!.call(video, value)
        },
      })
      // WebKit can reach EOF before drawImage shows the late picture.
      // The host retires the old registration and replays the private
      // decoder. Keep holding the new request until the same real image
      // and timing requirements are met on that playback.
      let pass = 0
      video.addEventListener('ended', () => {
        if (video.ended && video.paused) { trace.ends++; pass++ }
      })
      video.addEventListener('playing', () => {
        if (trace.released || trace.seeks.length) return
        trace.playing ??= performance.now()
        const current = ++pass
        const sample = () => {
          if (pass !== current || trace.released || trace.seeks.length || !video.isConnected || video.paused || video.ended) return
          const position: number = clock.get!.call(video)
          captureOpening(video, position, 'playing')
          if (mode === 'replay' && !trace.ends) return
          if (position < releaseAt || !first) { setTimeout(sample, 20); return }
          // The decoded image can lag the media clock (Chromium showed
          // picture 1 at 2.100647 s). Establish the intended *input* to
          // the fault before releasing the stale callback. Keep all observed
          // numbers, and never substitute a reference image for a live one.
          const pixels = read(video)
          let picture = 0
          for (let bit = 0; bit < 7; bit++) if (pixels[(12 * 64 + 8 + bit * 8) * 4]! > 128) picture |= 1 << bit
          if (target === 'blue') picture = pixels[2]!
          trace.samples.push({ at: performance.now(), position, picture })
          if (target === 'blue' ? picture <= 240 : picture !== target) {
            setTimeout(sample, 20)
            return
          }
          trace.later = pixels
          trace.released = { id: first.id, position, at: performance.now(), reported: video.currentTime, muted: video.muted,
            time: first.time, count: first.count,
            private: !!video.closest('.video-presentation-surface') }
          if (mode === 'short-range') Object.defineProperty(video, 'seekable', { configurable: true,
            get: () => ({ length: 1, start: () => 0, end: () => .75 }) })
          const release = first
          first = undefined
          release.deliver()
        }
        sample()
      })
    }
    HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
      const video = this
      if (!decoder && video.dataset.videoId) { decoder = video; observe(video) }
      if (decoder !== video) return request.call(video, callback)
      const initial = !trace.released && !trace.seeks.length
      const id: number = request.call(video, (now, metadata) => {
        // Withhold real opening callbacks at both zero and the midpoint.
        // Release the decoder only when the host leaves that sample again.
        const waitingForVisit = mode === 'stalled' && !trace.seeks.some(seek => seek.to === 2) &&
          (trace.seeks.at(-1)?.to ?? Infinity) < 1
        const delayReturn = (mode === 'stop' && metadata.mediaTime < 1 || waitingForVisit) &&
          trace.seeks.some(seek => seek.to === 0)
        trace.frames.push({ id, pending: pending.has(id), time: metadata.mediaTime, count: metadata.presentedFrames, at: performance.now(),
          clock: clock.get!.call(video), delayed: initial || delayReturn })
        // WebKit can jump from zero past the complete timer sampling window.
        // Preserve the real opening pixels while holding that first callback.
        if (initial && metadata.mediaTime === 0) captureOpening(video, clock.get!.call(video), 'callback')
        const forward = () => { pending.delete(id); callback(now, metadata) }
        if (!pending.has(id)) { forward(); return }
        if (initial) first = { id, time: metadata.mediaTime, count: metadata.presentedFrames, deliver: forward }
        else if (delayReturn) held.set(id, forward)
        else forward()
      })
      if (initial) trace.registrations.push({ id, at: performance.now(), ends: trace.ends,
        ended: video.ended, paused: video.paused, muted: video.muted, outstanding: pending.size,
        private: !!video.closest('.video-presentation-surface') })
      pending.add(id)
      return id
    }
    HTMLVideoElement.prototype.cancelVideoFrameCallback = function (id) {
      if (this === decoder) {
        const registration = trace.registrations.find(entry => entry.id === id)
        if (pending.delete(id) && registration)
          registration.retired = { at: performance.now(), ends: trace.ends, held: first?.id === id }
        if (first?.id === id) { first = undefined; trace.retiredOpenings++ }
        const late = held.get(id)
        if (late) { held.delete(id); retired.push(late); trace.cancelled++ }
      }
      cancel.call(this, id)
    }
  }, { mode, target })
}
