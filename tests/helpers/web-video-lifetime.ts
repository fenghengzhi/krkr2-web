import { WebVideoHost } from '../../src/backends/video/browser/host.ts'
import { composeCursorBackdrop } from '../../src/backends/input/cursor.ts'
import { PausableTimeouts } from '../../src/backends/shared/pausable-timeouts.ts'
import type { WebAudioHost } from '../../src/backends/audio/web/host.ts'
import {
  defaultVideoSettings,
  type VideoCommand,
  type VideoResult,
  type VideoEvent,
} from '../../src/engine/ports/video.ts'
import type { VideoMessage, VideoRequest } from '../../src/protocol/video.ts'
import { readVideoTimeline } from '../../src/formats/video/mp4.ts'
import { videoFrameAt, videoPresentedFrameAt } from '../../src/engine/media/video-time.ts'
import { selectMp4Tracks } from '../../src/formats/video/mp4-audio.ts'
import { WindowState } from '../../src/engine/scene/window.ts'
import { holdVideoRefresh } from './held-video-refresh.ts'

export type WebVideoLifetimeCase =
  | 'creation-after-audio'
  | 'insertion-after-registration'
  | 'close-first-frame'
  | 'supersede-first-frame'
  | 'shutdown-failure'
  | 'cancel-failure'
  | 'hidden-first-frames'
  | 'converted-loop-controls'
  | 'converted-prepare-resume'
  | 'converted-prepare-pause'
  | 'converted-prepare-stop'
  | 'converted-prepare-close'
  | 'converted-prepare-seek'
  | 'ordinary-prepare-resume'
  | 'converted-prepare-zero-resume'
  | 'converted-prepare-zero-pause'
  | 'converted-prepare-zero-stop'
  | 'converted-prepare-zero-close'
  | 'converted-prepare-zero-seek'
  | 'ordinary-prepare-zero-resume'
  | 'ordinary-loop-controls'
  | 'ordinary-loop-seek'
  | 'prepare-late-layer'
  | 'cue-callback-barrier'
  | 'cue-tail-receipt'
  | 'cue-tail-late'
  | 'cue-tail-absent'
  | 'cue-tail-stop'
  | 'cue-tail-page'
  | 'cue-tail-seek'
  | 'cue-tail-rearm'
  | 'playback-pause-clock'
  | 'playback-pause-boundary'
  | 'playback-pause-transfer'
  | 'playback-pause-retire'
  | 'playback-pause-reset'
  | 'playback-pause-page'
  | 'playback-pause-close'
  | 'playback-pause-selection-deadline'
  | 'playback-pause-handoff'
  | 'playback-pause-early-regression'
  | 'playback-pause-audio-regression'
  | 'playback-pause-video-regression'
  | 'playback-pause-observed-regression'
  | 'switch-pause-clock'
  | 'switch-microsecond-clock'
  | 'switch-opening-clock'
  | 'switch-opening-retry'
  | 'held-edit-retry'
  | 'held-edit-close'
  | 'held-edit-mismatch'
  | 'held-edit-wrong-frame'
  | 'held-edit-deadline'
  | 'fragment-duration-open'
  | 'fragment-duration-close'
  | 'fragment-duration-rejected'
  | 'fragment-audio-tail'
  | 'fragment-tail-after-restore'
  | 'fragment-restore-after-tail'
  | 'switch-selected-opening'
  | 'switch-opening-audio'
  | 'switch-replay-audio'
  | 'switch-frame-boundary'
  | 'switch-cancel-replay'
  | 'edit-return-layer'
  | 'edit-return-overlay'
  | 'edit-return-mixer'
  | 'edit-return-stalled-layer'
  | 'edit-return-stalled-mixer'
  | 'edit-return-stalled-resume-layer'
  | 'edit-return-stalled-resume-mixer'
  | 'edit-return-stalled-replay-layer'
  | 'edit-return-stalled-replay-overlay'
  | 'edit-return-stalled-replay-mixer'
  | 'switch-batch'
  | 'switch-batch-close'
  | 'switch-batch-drift'
  | 'switch-batch-deadline'
  | 'selection-open-timeout'
  | 'selection-switch-timeout'
  | 'selection-switch-close'
  | 'retain-warm-opening'
  | 'displaced-warm-opening'
  | 'displaced-retry-warm-opening'
  | 'reverted-warm-opening'
  | 'cancel-reverted-warm-opening'
  | 'retain-paused-opening'
  | 'forward-paused-opening'
  | 'cancel-forward-paused-opening'
  | 'retry-paused-opening'
  | 'cancel-paused-opening'
  | 'displaced-paused-opening'
  | 'reject-paused-opening'
  | 'retain-zero-opening'
  | 'stalled-private-preroll'
  | 'regressed-private-preroll'
  | 'late-private-preroll'
  | 'reverted-private-preroll'
  | 'cached-private-preroll'
  | 'opening-retry'
  | 'opening-retry-duplicate'
  | 'opening-retry-drift'
  | 'opening-retry-deadline'
  | 'opening-retry-cancel-interior'
  | 'paused-mixer-recovery'
  | 'paused-overlay-recovery'
  | 'paused-layer-playback'
  | 'paused-interior-mixer'
  | 'paused-interior-overlay'
  | 'replace-silent-layer'
  | 'refresh-open'
  | 'refresh-queued-overlay'
  | 'refresh-queued-layer'
  | 'refresh-queued-mixer'
  | 'refresh-empty-mixer'
  | 'refresh-empty-overlay'
  | 'opening-eof-overlay'
  | 'opening-eof-mixer'
  | 'opening-eof-deadline'
  | 'opening-eof-excursion'
  | 'refresh-seek'
  | 'refresh-play'
  | 'refresh-close'
  | 'refresh-rebuilt-stall'
  | 'refresh-rebuilt-layer'
  | 'close-rebuilt-layer'
  | 'reject-rebuilt-audio'
  | 'rebuilt-deadline'
  | 'switch-audio-duration'
  | 'public-seek-index'
  | 'paused-layer-boundary'
  | 'paused-layer-recovery'
  | 'paused-layer-suspend'
const check = (value: unknown, message: string) => {
  if (!value) throw new Error(message)
}
async function until(ready: () => boolean) {
  const end = performance.now() + 10000
  while (!ready()) {
    if (performance.now() >= end)
      throw new Error('Video lifetime fixture did not reach its boundary')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

// Control only the transaction deadline. Native video callbacks, the
// decoder clocks and the ordinary operation timers remain real.
function controlDeadline() {
  const original = PausableTimeouts.prototype.deadline
  let now = 0, arms = 0, due: (() => void) | undefined
  const timers = new PausableTimeouts({
    now: () => now,
    schedule(callback, delay) {
      check(++arms === 1 && delay === 15000, 'Video preparation renewed its deadline')
      due = callback
      return () => { due = undefined }
    },
  })
  PausableTimeouts.prototype.deadline = function (delay, expire) {
    return original.call(timers, delay, expire)
  }
  return {
    cross() {
      if (!due) throw new Error('Video preparation has no live deadline')
      now = 15000
      return due
    },
    restore() { PausableTimeouts.prototype.deadline = original },
  }
}

/** Real DOM and native MP4 decoding; audio close failures are injected at the port boundary. */
export async function exerciseWebVideoLifetime(name: WebVideoLifetimeCase, bytes: Uint8Array, openingTrace: unknown[] = []) {
  const channel = new MessageChannel(),
    pending = new Map<
      number,
      {
        resolve(result: VideoResult): void
        reject(error: Error): void
      }
    >()
  let serial = 0,
    connected = 0,
    audioCloses = 0,
    observerCloses = 0,
    createdUrls = 0,
    revokedUrls = 0,
    cancelledFrames = 0,
    deliveredFrames = 0,
    failAudioClose = false,
    failAudioConnect = false,
    failContainer = false,
    holdFrames = name === 'close-first-frame' || name === 'supersede-first-frame'
  const urls = new Set<string>(),
    audio = new Set<HTMLMediaElement>(),
    frames = new Set<number>(),
    held = new Map<
      number,
      { callback: VideoFrameRequestCallback; now: number; metadata: VideoFrameCallbackMetadata }
    >(),
    messages: string[] = [],
    firstFrames: Array<{ id: string | undefined; paused: boolean; clock: number;
      visibility: string; opacity: string; width: number; height: number }> = [],
    cueEvidence: unknown[] = [], cueEvents: VideoEvent[] = [],
    heldReceipts: Array<{ serial: number; event: VideoEvent & { type: 'frame' } }> = []
  const switchEvidence: unknown[] = [],
    playClocks: Array<{ element: HTMLMediaElement; position: number }> = []
  let refreshBlock: ReturnType<typeof holdVideoRefresh> | undefined
  const refreshRebuilt = name === 'refresh-rebuilt-layer' || name === 'refresh-rebuilt-stall'
  const emptyCounters = name === 'refresh-empty-mixer' || name === 'refresh-empty-overlay'
  const openingEof = name.startsWith('opening-eof-')
  const cachedPreroll = name === 'cached-private-preroll'
  const revertedPreroll = name === 'reverted-private-preroll' || cachedPreroll
  const latePreroll = name === 'late-private-preroll'
  const regressedPreroll = name === 'regressed-private-preroll' || revertedPreroll || latePreroll
  const stalledPreroll = name === 'stalled-private-preroll' || regressedPreroll
  let regressedAt: number | undefined, stoppedPrerollClock: number | undefined
  const exhaustion = { ends: 0, registrations: 0, replay: -1, private: false }
  const rebuilding = name === 'replace-silent-layer' || refreshRebuilt || name === 'close-rebuilt-layer' ||
    name === 'reject-rebuilt-audio' || name === 'rebuilt-deadline'
  const stalled: { element?: HTMLVideoElement; rebuiltAt?: number; mutedClocks: number[] } = { mutedClocks: [] }
  const refreshed: { clock: number; paused: boolean; muted: boolean; held: number }[] = []
  const partialIndex: { element?: HTMLMediaElement; reads: number; presented: boolean } = { reads: 0, presented: false }
  const opening = { reads: 0, writes: [] as number[], first: .166667 }
  const pausedOpening = name.endsWith('-paused-opening')
  const stalledFirst = name.endsWith('forward-paused-opening')
  const rejectOpening = name === 'reject-paused-opening'
  const revertedRewind = name.endsWith('reverted-warm-opening')
  let revertedClock: number | undefined
  const cancelRewind = name === 'cancel-paused-opening' || name === 'cancel-reverted-warm-opening'
  const stuckRewind = revertedRewind || cancelRewind || name === 'retry-paused-opening'
  const retryDisplaced = name === 'displaced-retry-warm-opening'
  const displaceOpening = retryDisplaced || name === 'displaced-warm-opening' || name === 'displaced-paused-opening' || rejectOpening
  const displaced: { pixels?: Uint8ClampedArray } = {}
  const openingReturns: { time: number; frames: number; requested: number }[] = []
  const intermediate: { time: number; frames: number; requested: number }[] = []
  const duplicateOpening = name === 'opening-retry-duplicate'
  const visitedNext = () => Math.abs(opening.writes[5]! - 2.043) < 1e-6
  const stalledReturn = name.startsWith('edit-return-stalled-')
  let traceOpening: ((event: string, id?: number, metadata?: VideoFrameCallbackMetadata) => void) | undefined
  let checkPausedOpening: (() => void) | undefined
  const openingEvents = new AbortController()
  const retiredOpenings: { callback: VideoFrameRequestCallback; now: number; metadata: VideoFrameCallbackMetadata }[] = []
  const heldEdit = name.startsWith('held-edit-'), addressedOpening = name === 'switch-opening-clock' || name === 'switch-opening-retry'
  const edited = addressedOpening || heldEdit
  let waitingForIndex = false
  const durationCase = name.startsWith('fragment-duration-'), audioTail = name === 'fragment-audio-tail',
    shortVoice = name === 'fragment-tail-after-restore' || name === 'fragment-restore-after-tail',
    durations: { decoder: number; actual: number; reported: number; source: string }[] = []
  const interior: { seconds: number; pending: number; width: number }[] = []
  const gain = { volume: 0, balance: 0 }
  let prepareCandidate: ((video: HTMLVideoElement) => void) | undefined
  let holdReceipt = false
  const tailCase = name.startsWith('cue-tail-')
  const holdTail = tailCase && name !== 'cue-tail-receipt' && name !== 'cue-tail-rearm'
  const originalCreate = document.createElement,
    originalDeadline = PausableTimeouts.prototype.deadline,
    originalUrl = URL.createObjectURL,
    originalRevoke = URL.revokeObjectURL,
    originalRequest = HTMLVideoElement.prototype.requestVideoFrameCallback,
    originalCancel = HTMLVideoElement.prototype.cancelVideoFrameCallback,
    originalPlay = HTMLMediaElement.prototype.play,
    originalPause = HTMLMediaElement.prototype.pause,
    originalDisconnect = ResizeObserver.prototype.disconnect
  const node = document.createElement('div'),
    canvas = document.createElement('canvas')
  node.append(canvas)
  document.body.append(node)
  URL.createObjectURL = (blob) => {
    const url = originalUrl.call(URL, blob)
    urls.add(url)
    createdUrls++
    return url
  }
  URL.revokeObjectURL = (url) => {
    if (urls.delete(url)) revokedUrls++
    originalRevoke.call(URL, url)
  }
  ResizeObserver.prototype.disconnect = function () {
    observerCloses++
    originalDisconnect.call(this)
  }
  HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
    if ((emptyCounters || refreshRebuilt && connected === 2) && !this.paused)
      refreshed.push({ clock: this.currentTime, paused: this.paused, muted: this.muted, held: held.size })
    const id = originalRequest.call(this, (now, metadata) => {
      if (name.startsWith('opening-retry') && !frames.has(id)) {
        traceOpening?.('late', id, metadata)
        callback(now, metadata)
        return
      }
      if (partialIndex.element === this) partialIndex.presented = true
      const surface = this.closest<HTMLElement>('.video-presentation-surface')
      if (surface) {
        const rect = this.getBoundingClientRect()
        firstFrames.push({ id: this.dataset.videoId, paused: this.paused, clock: this.currentTime,
          visibility: getComputedStyle(this).visibility, opacity: getComputedStyle(surface).opacity,
          width: rect.width, height: rect.height })
      }
      // Let the decoder drain the private visit to the preceding picture.
      // Keep the initial submission and the return to the target under test.
      const privateVisit = name.startsWith('opening-retry') && (opening.writes.length === 4 ||
        opening.writes.length === 5 && metadata.mediaTime < 1.043 - .000001)
      // Let the real seek to picture two submit. Suppress the first two
      // attempts and the return to the boundary, as in Tests 474.
      const stalledOpening = retryDisplaced && [3, 4, 6].includes(opening.writes.length)
      if (!stalledOpening && ((name.startsWith('opening-retry') && opening.writes.length >= 6) ||
          (displaceOpening && opening.writes.length >= 2))) {
        const extra = name.startsWith('opening-retry') && visitedNext() && opening.writes.length <= 7
        const receipts = extra ? intermediate : openingReturns
        receipts.push({ time: metadata.mediaTime, frames: metadata.presentedFrames, requested: opening.writes.at(-1)! })
      }
      if (stalledOpening || (holdFrames && !privateVisit) || (holdTail && Math.abs(metadata.mediaTime - 17 / 12) < .000001))
        held.set(id, { callback, now, metadata })
      else {
        frames.delete(id)
        deliveredFrames++
        traceOpening?.('delivered', id, metadata)
        callback(now, metadata)
        return
      }
      traceOpening?.('held', id, metadata)
    })
    if (openingEof && this.ended && this.paused) {
      exhaustion.registrations++
      exhaustion.replay = id
      exhaustion.private = this.muted && gain.volume === 0 && frames.size === 0 && held.size === 0 &&
        this.closest<HTMLElement>('.video-presentation-surface')?.style.opacity === '0'
    }
    frames.add(id)
    traceOpening?.('armed', id)
    return id
  }
  HTMLVideoElement.prototype.cancelVideoFrameCallback = function (id) {
    if (frames.delete(id)) cancelledFrames++
    const previous = held.get(id)
    if ((stalledReturn || openingEof) && previous) retiredOpenings.push(previous)
    held.delete(id)
    traceOpening?.('retired', id, previous?.metadata)
    originalCancel.call(this, id)
  }
  const watchPause = name === 'switch-pause-clock' || name.startsWith('playback-pause-')
  const pauseClocks: { decoder: number; event: string; time: number; paused: boolean; at: number }[] = []
  if (watchPause || pausedOpening || revertedRewind || openingEof || name.startsWith('refresh-queued-')) HTMLMediaElement.prototype.play = function () {
    if (this.dataset.videoId) playClocks.push({ element: this, position: this.currentTime })
    return originalPlay.call(this)
  }
  const holdPause = (video: HTMLVideoElement) => {
    // Only defer the DOM call. Both clocks and the event come from the decoder.
    const gate: { requested?: number; frozen?: number; release?: () => void } = {}
    Object.defineProperty(video, 'pause', { configurable: true, value() {
      Reflect.deleteProperty(video, 'pause')
      gate.requested = video.currentTime
      gate.release = () => originalPause.call(video)
    } })
    video.addEventListener('pause', () => { gate.frozen = video.currentTime }, { once: true })
    return gate
  }
  const output = {
    activate() {},
    connectMedia(element: HTMLMediaElement) {
      if (failAudioConnect) { failAudioConnect = false; throw new Error('selected-audio-connect') }
      if (watchPause || name === 'switch-audio-duration' || edited || audioTail || shortVoice) element.muted = true
      audio.add(element)
      connected++
      if (watchPause) {
        const decoder = connected
        for (const event of ['pause', 'seeking', 'seeked', 'play'])
          element.addEventListener(event, () => pauseClocks.push({ decoder, event, time: element.currentTime,
            paused: element.paused, at: performance.now() }))
      }
      if (durationCase || audioTail || shortVoice || edited || name === 'playback-pause-early-regression') {
        const decoder = connected, actual = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'duration')!.get!
        if (shortVoice) {
          // Only the two failed decoders get a staged index. Leave the
          // final seekable range, every picture, callback and seek real.
          const clipped = decoder === (name === 'fragment-tail-after-restore' ? 2 : 1)
          Object.defineProperty(element, 'duration', { configurable: true, get() {
            const native = actual.call(element)
            if (!Number.isFinite(native)) return native
            return decoder === 3 ? 6.521333 : clipped ? 6.5 : 12.666667
          } })
          if (clipped) Object.defineProperty(element, 'seekable', { configurable: true,
            value: { length: 1, start: () => .5, end: () => 6 } })
        }
        // Expose a doubled duration. Keep the browser's reported value
        // separately. Media timestamps and frame callbacks stay real.
        if (audioTail || (durationCase && (decoder === 1 || name === 'fragment-duration-rejected')))
          Object.defineProperty(element, 'duration', { configurable: true, get() {
            const native = actual.call(element)
            return Number.isFinite(native) ? (audioTail && decoder === 2 ? 12.334 : 12.333) : native
          } })
        if (decoder === 2 && name === 'fragment-duration-close') holdFrames = true
        if (decoder === 2 && name === 'fragment-duration-open') {
          // Hold just the size of the indexed interval. The successful value
          // must come from this real unmodified decoder after release.
          Object.defineProperty(element, 'duration', { configurable: true, get() {
            const native = actual.call(element)
            if (element.readyState >= 2 && Number.isFinite(native)) {
              waitingForIndex = true
              return 1.510666
            }
            return native
          } })
        }
        element.addEventListener('loadeddata', () => durations.push({ decoder, actual: actual.call(element),
          reported: element.duration, source: element.currentSrc || element.src }), { once: true })
      }
      if ((openingEof || stalledPreroll) && element instanceof HTMLVideoElement) {
        const quality = element.getVideoPlaybackQuality.bind(element)
        const start = performance.now()
        traceOpening = (event, id, metadata) => {
          if (openingTrace.length < 128) openingTrace.push({
            event, id, ms: Math.round(performance.now() - start), clock: element.currentTime,
            paused: element.paused, muted: element.muted, seeking: element.seeking, ended: element.ended,
            ready: element.readyState, pending: [...frames], held: [...held.keys()], volume: gain.volume,
            mediaTime: metadata?.mediaTime, presentedFrames: metadata?.presentedFrames,
          })
        }
        for (const event of ['loadeddata', 'canplaythrough', 'play', 'playing', 'pause', 'ended', 'seeking', 'seeked'])
          element.addEventListener(event, () => traceOpening?.(event), { signal: openingEvents.signal })
        // Exercise a stalled paused preload. Actual playback, end, rewind,
        // presentation timestamps and pictures are supplied by the browser.
        element.getVideoPlaybackQuality = () => element.paused
          ? { ...quality(), totalVideoFrames: 0, droppedVideoFrames: 0 } : quality()
        if (stalledPreroll) {
          const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!,
            seeking = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'seeking')!.get!
          // Keep the first intermediate request pending. Reissuing it must
          // retire the withheld callback before touching the real clock.
          let delayed = false
          Object.defineProperty(element, 'seeking', { configurable: true,
            get: () => opening.writes.length === 1 || delayed || seeking.call(element) })
          Object.defineProperty(element, 'currentTime', { configurable: true, get() {
            // Preserve the last genuine moving clock. Only the paused
            // read before the first setter sees the stale zero.
            if (cachedPreroll && !opening.writes.length && stoppedPrerollClock !== undefined)
              return element.paused ? 0 : stoppedPrerollClock
            return clock.get!.call(element)
          },
            set(value: number) {
              if (revertedPreroll && !opening.writes.length) {
                if (cachedPreroll) check(element.currentTime === 0, 'The cached pause did not expose zero')
                else stoppedPrerollClock = clock.get!.call(element)
                check(value === .125 && element.paused && stoppedPrerollClock! >= 2 / 12,
                  'Expected the stopped decoder to have passed the requested picture')
              }
              opening.writes.push(value)
              if (regressedPreroll && opening.writes.length === 2) {
                // Tests 458: the second seek ended either back at zero
                // or at the later stopped clock. Seek the real decoder.
                check(value === .125 && held.size === 0 && frames.size === 1 && element.paused,
                  'The stalled request was not retired before the regression')
                if (latePreroll) {
                  // Tests 459: keep the rollback hidden past the second
                  // one-second check. The seek to zero itself remains real.
                  delayed = true
                  const release = window.setTimeout(() => {
                    delayed = false
                    traceOpening?.('late-settlement')
                    element.dispatchEvent(new Event('timeupdate'))
                  }, 1367)
                  openingEvents.signal.addEventListener('abort', () => clearTimeout(release), { once: true })
                }
                clock.set!.call(element, revertedPreroll ? stoppedPrerollClock! : 0)
                traceOpening?.(revertedPreroll ? 'return-to-stop' : 'return-to-zero')
                return
              }
              if (opening.writes.length === (regressedPreroll ? 3 : 2)) {
                check(held.size === 0 && frames.size === 1 && element.paused && gain.volume === 0 &&
                  !!element.closest('.video-presentation-surface'), 'The reissued preroll lost its private decoder')
                if (regressedPreroll) {
                  regressedAt = clock.get!.call(element)
                  check(value === .125 && !element.seeking && (revertedPreroll
                    ? Math.abs(regressedAt! - stoppedPrerollClock!) <= 1e-6
                    : regressedAt! >= 0 && regressedAt! < 1 / 12),
                  'The decoder had not settled at the expected earlier clock')
                }
                holdFrames = false
              }
              clock.set!.call(element, value)
              traceOpening?.('write-' + value)
            } })
        }
        element.addEventListener('ended', event => {
          if (event.isTrusted && element.ended && element.paused) exhaustion.ends++
        }, { signal: openingEvents.signal })
      }
      if (emptyCounters && element instanceof HTMLVideoElement) {
        // Only the quality counters are unavailable. Keep the real moving
        // clock, muted playback, registrations, seeks and presentation data.
        element.getVideoPlaybackQuality = () => ({
          creationTime: performance.now(), totalVideoFrames: 0, droppedVideoFrames: 0, corruptedVideoFrames: 0,
        })
        element.addEventListener('timeupdate', () => {
          if (!element.paused && element.muted) stalled.mutedClocks.push(element.currentTime)
        })
      }
      if (rebuilding && stalled.element) {
        stalled.rebuiltAt = performance.now()
        if (refreshRebuilt && element instanceof HTMLVideoElement) {
          const quality = element.getVideoPlaybackQuality.bind(element)
          element.getVideoPlaybackQuality = () => element.paused ? { ...quality(), totalVideoFrames: 0 } : quality()
        }
      }
      if (rebuilding && (name === 'reject-rebuilt-audio' ? connected === 2 : connected === 1)) {
        if (!(element instanceof HTMLVideoElement)) throw new Error('Expected a video decoder')
        stalled.element = element
        const quality = element.getVideoPlaybackQuality.bind(element)
        // Reproduce the zero-count paused preload. All moving counters,
        // timestamps and withheld callbacks come from the real browser.
        element.getVideoPlaybackQuality = () => element.paused
          ? { creationTime: performance.now(), totalVideoFrames: 0, droppedVideoFrames: 0, corruptedVideoFrames: 0 }
          : quality()
        element.addEventListener('timeupdate', () => {
          if (!element.paused && element.muted) stalled.mutedClocks.push(element.currentTime)
        })
      }
      if (name === 'retain-warm-opening' || revertedRewind || displaceOpening || pausedOpening || name === 'retain-zero-opening' || name.startsWith('opening-retry')) {
        if (!(element instanceof HTMLVideoElement)) throw new Error('Expected a real video element')
        if (name === 'retain-zero-opening') {
          // Trigger the same stalled-preload branch without changing the
          // real clock, delivered callback, image or moving frame count.
          const quality = element.getVideoPlaybackQuality.bind(element)
          element.getVideoPlaybackQuality = () => element.paused
            ? { ...quality(), totalVideoFrames: 0 } : quality()
        }
        const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
        let redirectFrom: number | undefined
        if (pausedOpening || revertedRewind || name.startsWith('opening-retry')) {
          // Hold the first return's seeking flag high for the stalled
          // cases. The native zero seek and decoded pixels stay real.
          const seeking = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'seeking')!.get!
          if (stuckRewind || stalledFirst) Object.defineProperty(element, 'seeking', { configurable: true, get() {
            return (stalledFirst ? opening.writes.length === 1 : opening.writes.length === 2 && opening.writes[1] === 0) ||
              seeking.call(element)
          } })
          traceOpening = (event, id, metadata) => {
            if (revertedRewind && event === 'seeked' && opening.writes.length === 3 && !seeking.call(element))
              revertedClock = clock.get!.call(element)
            if (openingTrace.length >= 128) openingTrace.shift()
            const ranges = element.seekable
            openingTrace.push({ event, id, at: performance.now(), requested: opening.writes.slice(),
              clock: element.currentTime, seeking: element.seeking, nativeSeeking: seeking.call(element),
              paused: element.paused, ready: element.readyState, volume: gain.volume, mediaTime: metadata?.mediaTime,
              presentedFrames: metadata?.presentedFrames, presentationTime: metadata?.presentationTime,
              played: playClocks.length, held: held.size, pending: frames.size, nativeClock: clock.get!.call(element),
              muted: element.muted, private: !!element.closest('.video-presentation-surface'),
              seekable: Array.from({ length: ranges.length }, (_, i) => [ranges.start(i), ranges.end(i)]) })
            checkPausedOpening?.()
          }
          for (const event of ['loadeddata', 'canplaythrough', 'seeking', 'seeked', 'play', 'playing', 'pause', 'ended', 'error'])
            element.addEventListener(event, () => traceOpening?.(event), { signal: openingEvents.signal })
        }
        Object.defineProperty(element, 'currentTime', { configurable: true,
          // Reproduce the WebKit lead-in mismatch. Decode the real second
          // picture and report zero only after its actual frame notification.
          get: () => redirectFrom !== undefined &&
            openingReturns.slice(redirectFrom).some(frame => Math.abs(frame.time - 1.043) < 1e-6) ? 0 : clock.get!.call(element),
          set(value: number) {
            if (redirectFrom !== undefined) {
              const ctx = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
              ctx.drawImage(element, 0, 0)
              displaced.pixels = ctx.getImageData(0, 0, 64, 48).data
              check(!!element.closest('.video-presentation-surface') && element.paused && !element.seeking &&
                gain.volume === 0, 'The displaced frame became public')
            }
            opening.writes.push(value)
            if (name.startsWith('opening-retry') && visitedNext() && opening.writes.length <= 7) {
              const surface = element.closest<HTMLElement>('.video-presentation-surface')
              check(element.paused && !element.seeking && gain.volume === 0 && surface?.style.opacity === '0',
                'The extra intermediate seek lost its private surface')
              if (duplicateOpening) holdFrames = false
            }
            const move = displaceOpening && (opening.writes.length === 2 || rejectOpening) && value === 0
            redirectFrom = move ? openingReturns.length : undefined
            // Reproduce the wrong landing with a native seek, including
            // its real seeked event. Do not substitute the reported clock.
            const revert = revertedRewind && opening.writes.length === 3 && value === 0
            clock.set!.call(element, move ? 1.043 : revert ? .043 : value)
            traceOpening?.('write')
          } })
      }
      if (edited && !element.hasAttribute('data-video-id')) {
        // Reproduce the archived Firefox range on a real replacement.
        // Only the declared range and forwarding of an actual callback
        // are controlled. The old graph's clock must really be zero.
        Object.defineProperty(element, 'seekable', { configurable: true, get() {
          opening.reads++
          return { length: 1, start: () => opening.first, end: () => opening.reads < 2 ? 1.34 : 6.166666 }
        } })
        const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
        Object.defineProperty(element, 'currentTime', { configurable: true,
          get: () => clock.get!.call(element),
          set(value: number) { opening.writes.push(value); clock.set!.call(element, value) } })
      }
      if (connected > 1 && element instanceof HTMLVideoElement) prepareCandidate?.(element)
      if ((name === 'switch-selected-opening' || name === 'switch-opening-audio') && connected > 1 && element instanceof HTMLVideoElement) {
        const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
        Object.defineProperty(element, 'currentTime', { configurable: true,
          get: () => clock.get!.call(element),
          set(value: number) {
            if (value > .001 && value < .08)
              interior.push({ seconds: value, pending: frames.size, width: element.videoWidth })
            clock.set!.call(element, value)
          } })
      }
      if (name === 'switch-pause-clock' && connected >= 2) {
        partialIndex.element = element
        partialIndex.presented = false
        partialIndex.reads = 0
        Object.defineProperty(element, 'seekable', { configurable: true, get() {
          // Count only reads after the first real presentation and after its
          // private startup surface is gone. Startup seeks cannot release the gate.
          if (partialIndex.presented && element.paused && !element.seeking && !element.closest('.video-presentation-surface'))
            partialIndex.reads++
          return { length: 1, start: () => 0, end: () => 1.510667 }
        } })
      }
      if (name === 'switch-audio-duration' && connected === 2) {
        // Controlled browser metadata only; the same real MP4 samples still
        // decode, seek and present through native rVFC. This reproduces the
        // 5.333 ms selected-audio tail in the frozen bilingual Firefox report.
        const duration = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'duration')!.get!
        Object.defineProperty(element, 'duration', { configurable: true,
          get() { return duration.call(element) + 0.005333 } })
      }
      if (name === 'switch-audio-duration' && connected === 3) {
        const width = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, 'videoWidth')!.get!
        Object.defineProperty(element, 'videoWidth', { configurable: true,
          get() { return width.call(element) + 1 } })
      }
      return {
        set(volume: number, balance: number) { gain.volume = volume; gain.balance = balance },
        close() {
          check(audio.delete(element), 'Audio connection closed twice')
          audioCloses++
          if (failAudioClose) {
            failAudioClose = false
            throw new Error('video-audio-close')
          }
        },
      }
    },
  } as unknown as WebAudioHost
  let host: WebVideoHost | undefined
  let cancelledResources:
    { audio: number; urls: number; frames: number; videos: number; error: string } | undefined
  const releasedSources: number[] = []
  const send = (command: VideoCommand, holdSource = false) =>
    new Promise<VideoResult>((resolve, reject) => {
      const id = ++serial
      pending.set(id, { resolve, reject })
      channel.port2.postMessage({ serial: id, command, ...(holdSource && { holdSource: true as const }) } satisfies VideoRequest)
    })
  channel.port2.onmessage = ({ data }: MessageEvent<VideoMessage>) => {
    if (data.type === 'sourceReleased') releasedSources.push(data.serial)
    else if (data.type === 'reply') {
      const job = pending.get(data.serial)
      if (!job) return
      pending.delete(data.serial)
      data.error ? job.reject(new Error(data.error)) : job.resolve(data.result ?? { events: [] })
    } else if (data.type === 'event') {
      if (data.event.type === 'error') messages.push(data.event.message)
      if (tailCase || name === 'cue-callback-barrier' || (audioTail && data.event.type !== 'frame') ||
          ((name === 'converted-loop-controls' || name.startsWith('ordinary-loop-')) && data.event.type !== 'frame'))
        cueEvents.push(data.event)
      if (data.event.type === 'frame' && (holdReceipt || (tailCase && data.event.callbackFrame === 17))) {
        heldReceipts.push({ serial: data.serial, event: { ...data.event, type: 'frame' } })
        return
      }
      channel.port2.postMessage({ type: 'ack', serial: data.serial } satisfies VideoMessage)
    }
  }
  const open = (id = 7, epoch = 1, settings = defaultVideoSettings()) =>
    send({
      op: 'open',
      id,
      epoch,
      name: 'colors.mp4',
      bytes,
      settings,
    })
  const rejected = (promise: Promise<unknown>) =>
    promise.then(
      () => {
        throw new Error('Expected video operation to reject')
      },
      (error) => String(error),
    )
  try {
    host = new WebVideoHost(channel.port1, canvas, output)
    if (name === 'creation-after-audio') {
      failContainer = true
      failAudioClose = true
      document.createElement = function (...args: Parameters<Document['createElement']>) {
        if (failContainer && args[0] === 'div' && audio.size) {
          failContainer = false
          throw new Error('video-container-primary')
        }
        return originalCreate.apply(document, args)
      } as Document['createElement']
      check(
        (await rejected(open())).includes('video-container-primary'),
        'Cleanup replaced creation error',
      )
    } else if (name === 'insertion-after-registration') {
      failAudioClose = true
      const plane = node.querySelector('.video-plane')!
      plane.insertBefore = (() => {
        throw new Error('video-insert-primary')
      }) as typeof plane.insertBefore
      check(
        (await rejected(open())).includes('video-insert-primary'),
        'Cleanup replaced insertion error',
      )
    } else if (name.startsWith('refresh-queued-')) {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.times[0] !== 0) throw new Error('Missing numbered opening at zero')
      const mode: 0 | 1 | 2 = name.endsWith('layer') ? 1 : name.endsWith('mixer') ? 2 : 0
      const settings = { ...defaultVideoSettings(), mode, visible: true, audioVolume: 50000, audioBalance: -25000 } as const
      // Deliver the one-second check before the real submitted rVFC. Hold
      // the check until the browser has supplied that callback and data.
      const schedule = PausableTimeouts.prototype.start
      const gate: { release?: () => void; fallback?: () => void } = {}
      PausableTimeouts.prototype.start = function (delay, expire) {
        // Exercise the paint-first ordering even on a busy hosted display.
        // The separate stalled-paint tests drive the fallback first.
        if (delay === 350 && gate.release) {
          check(!gate.fallback, 'Duplicate fallback for a single pending picture')
          gate.fallback = expire
          return () => { gate.fallback = undefined }
        }
        if (delay !== 1000) return schedule.call(this, delay, expire)
        check(!gate.release, 'Duplicate first-frame warmup check')
        gate.release = expire
        return () => { gate.release = undefined }
      }
      holdFrames = true
      try {
        const loading = send({ op: 'open', id: 7, epoch: 1, name: 'numbered.mp4', bytes, timeline, settings })
        let settled = false
        void loading.then(() => { settled = true }, () => { settled = true })
        await Promise.race([loading, until(() => settled || !!gate.release && held.size === 1 &&
          [...audio][0]?.readyState === 4)])
        if (settled || !gate.release || held.size !== 1) throw new Error('Missing the paused opening submission')
        const video = [...audio][0] as HTMLVideoElement
        const [id, frame] = [...held.entries()][0]!
        const picture = () => {
          const ctx = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
          ctx.drawImage(video, 0, 0)
          return ctx.getImageData(0, 0, 64, 48).data
        }
        const before = picture(), quality = video.getVideoPlaybackQuality.bind(video)
        let checks = 0, seeks = 0
        video.addEventListener('seeking', () => { seeks++ }, { signal: openingEvents.signal })
        video.getVideoPlaybackQuality = () => { checks++; return { ...quality(), totalVideoFrames: 0 } }
        gate.release()
        const late = gate.fallback
        if (!late) throw new Error('Missing the bounded paint wait')
        // Queue behind the player's paint. The callback still belongs to
        // the original paused video, with unmodified timestamps and pixels.
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
        check(!settled && gate.fallback === undefined && checks === 1 &&
          frame.metadata.mediaTime === 0 && frame.metadata.presentedFrames > 0 &&
          !playClocks.length && video.paused && video.currentTime === 0 && !video.muted && gain.volume === 0 &&
          held.size === 1 && frames.size === 1, 'The pending picture triggered warmup or completed the open')
        holdFrames = false
        frames.delete(id); held.delete(id)
        frame.callback(frame.now, frame.metadata)
        const opened = await loading
        late()
        await new Promise(resolve => setTimeout(resolve, 0))
        const after = picture()
        check(gate.release === undefined && gate.fallback === undefined, 'The submitted opening retained a warmup timer')
        check(opened.snapshot?.position === 0 && opened.snapshot.status === 'stop' && !video.seeking &&
          video.currentTime === 0 && video.paused && !video.muted && !seeks && !playClocks.length &&
          gain.volume === settings.audioVolume && gain.balance === settings.audioBalance &&
          after[3] === 255 && after.every((value, at) => value === before[at]) && !frames.size && !held.size,
        'The late opening changed the picture, playback clock or audio controls')
        switchEvidence.push({ phase: name, submitted: frame.metadata, checks, seeks, plays: playClocks.length,
          comparedBytes: after.length, snapshot: opened.snapshot })
      } finally { PausableTimeouts.prototype.start = schedule }
    } else if (name === 'refresh-play') {
      const timeline = await readVideoTimeline(bytes)
      await send({ op: 'open', id: 7, epoch: 1, name: 'numbered.mp4', bytes, timeline,
        settings: { ...defaultVideoSettings(), mode: 1, visible: true } })
      const video = node.querySelector('video')!, delivered = deliveredFrames
      const blocked = refreshBlock = holdVideoRefresh()
      holdFrames = true
      await send({ op: 'play', id: 7, epoch: 2 })
      await until(() => blocked.records.length === 2 && held.size === 1 && video.currentTime > .25)
      const late = held.values().next().value!
      check(deliveredFrames === delivered && !blocked.pending && !video.paused && frames.size === 1,
        'The clock or the independent repaint delivered a game frame')
      blocked.restore()
      const paused = await send({ op: 'pause', id: 7, epoch: 3 })
      blocked.releaseLate()
      late.callback(late.now, late.metadata)
      check(paused.snapshot?.status === 'pause' && video.paused && !held.size && !frames.size &&
        deliveredFrames === delivered, 'Stale refresh resumed paused playback')
      holdFrames = false
      await send({ op: 'play', id: 7, epoch: 4 })
      await until(() => deliveredFrames >= delivered + 2)
      const stopped = await send({ op: 'stop', id: 7, epoch: 5 })
      check(stopped.snapshot?.status === 'stop' && video.paused && !frames.size,
        'Playback after a stalled document did not stop')
      switchEvidence.push({ phase: name, records: blocked.records, paused: paused.snapshot,
        stopped: stopped.snapshot, resumedFrames: deliveredFrames - delivered })
    } else if (name === 'refresh-open' || name === 'refresh-seek' || name === 'refresh-close') {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline) throw new Error('Refresh case needs the real numbered movie index')
      const settings = { ...defaultVideoSettings(), mode: 1 as const, visible: true }
      const start = () => send({ op: 'open', id: 7, epoch: 1, name: 'numbered.mp4', bytes, timeline, settings })
      if (name === 'refresh-seek') {
        await start()
        await send({ op: 'pause', id: 7, epoch: 1 })
      }
      const blocked = refreshBlock = holdVideoRefresh()
      holdFrames = true
      const work = name === 'refresh-seek' ? send({ op: 'seek', id: 7, epoch: 2, position: 3000 }) : start()
      let settled = false
      void work.then(() => { settled = true }, () => { settled = true })
      await until(() => blocked.records.length > 0 || settled)
      const video = [...audio][0] as HTMLVideoElement
      check(!settled && blocked.records[0]?.event === 'attached' && video.isConnected &&
        frames.size === 1 && !video.error && video.readyState >= 2 && blocked.pending === 1 &&
        !document.querySelector('iframe.video-refresh')?.matches(':focus'),
      'The outstanding picture did not keep ownership of the stalled refresh')
      if (name === 'refresh-close') {
        const late = held.values().next().value
        const failure = rejected(work)
        await send({ op: 'close', id: 7, epoch: 2 })
        check((await failure).includes('cancelled'), 'A close with a pending page refresh did not cancel open')
        late?.callback(late.now, late.metadata)
        check(!frames.size && !held.size && !video.isConnected && !audio.size && !urls.size,
          'Closing the stalled page left a live decoder')
        switchEvidence.push({ phase: name, records: blocked.records })
      } else {
        // The child can finish, and the second timer can expire. Neither
        // may substitute for the video callback held by this fixture.
        await until(() => (held.size === 1 && blocked.records.length === 2) || settled)
        check(!settled && blocked.pending === 0 && blocked.late === 1,
          'A page tick or timer completed a media operation')
        blocked.restore()
        blocked.releaseLate()
        const [id, frame] = [...held.entries()][0]!
        check(frame.metadata.presentedFrames > 0 && !settled, 'Missing real pending presentation')
        holdFrames = false
        frames.delete(id); held.delete(id)
        frame.callback(frame.now, frame.metadata)
        const result = await work, position = name === 'refresh-seek' ? 3000 : 0
        check(result.snapshot?.position === position && video.paused && !video.seeking &&
          Math.abs(video.currentTime * 1000 - position) <= .001 && !frames.size && !held.size,
        'A recovered callback changed the frozen clock')
        let comparedBytes = 0
        if (name === 'refresh-seek') {
          const event = result.events.find(value => value.type === 'frame')
          if (event?.type !== 'frame' || !event.pixels) throw new Error('Missing layer frame')
          const image = event.pixels
          const ctx = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
          ctx.drawImage(video, 0, 0)
          const actual = ctx.getImageData(0, 0, 64, 48).data
          check(Math.abs(frame.metadata.mediaTime - 3) <= .000001 && actual[3] === 255 &&
            image.data.length === actual.length && actual.every((channel, i) => image.data[i] === channel),
          'The timed-out page refresh changed the three-second picture')
          comparedBytes = actual.length
        }
        switchEvidence.push({ phase: name, records: blocked.records, submitted: frame.metadata, position, comparedBytes })
      }
      blocked.releaseLate()
      check(blocked.pending === 0 && !document.querySelector('.video-refresh'), 'The page refresh outlived its operation')
      blocked.restore()
    } else if (stalledPreroll) {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.times[0] !== 0 || timeline.times.length !== 72 ||
          Math.abs(timeline.times[1]! - 1000 / 12) > .001) throw new Error('Expected 12 fps numbered pictures')
      holdFrames = true
      const loading = send({ op: 'open', id: 7, epoch: 1, bytes, name: 'numbered.mp4', timeline,
        settings: { ...defaultVideoSettings(), mode: 1 } })
      await Promise.race([loading, until(() => {
        const [element] = audio
        if (!element || element.paused || element.seeking || held.size !== 1) return false
        const moving = element.currentTime
        if (moving < .2) return false
        if (cachedPreroll) {
          const fraction = (moving * 12) % 1
          if (!(fraction > .1 && fraction < .9)) return false
          stoppedPrerollClock = moving
        }
        return true
      })])
      const [video] = audio
      if (!(video instanceof HTMLVideoElement) || held.size !== 1) throw new Error('Missing opening submission')
      const [id, first] = held.entries().next().value!
      check(first.metadata.mediaTime === 0 && first.metadata.presentedFrames > 0 && video.muted && gain.volume === 0,
        'The held callback was not the opening picture')
      held.delete(id); frames.delete(id)
      first.callback(first.now, first.metadata)
      const opened = await loading
      const context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
      context.drawImage(video, 0, 0)
      const data = context.getImageData(0, 0, 64, 48).data
      const submitted = openingTrace.filter((entry): entry is { event: string; mediaTime: number; presentedFrames: number } =>
        !!entry && typeof entry === 'object' && 'event' in entry && entry.event === 'delivered')
      const neighbour = submitted.find(frame => frame.mediaTime >= 1 / 12 - 1e-6 && frame.mediaTime < 2 / 12 - 1e-6)
      check(neighbour && neighbour.presentedFrames > first.metadata.presentedFrames &&
        submitted.some(frame => frame.presentedFrames > neighbour.presentedFrames && frame.mediaTime === 0) &&
        opening.writes[0] === .125 && opening.writes[1] === .125 &&
        (!regressedPreroll || (opening.writes[2] === .125 && regressedAt !== undefined)) &&
        !video.seeking && video.paused && video.currentTime === 0 && !frames.size && !held.size &&
        opened.snapshot?.status === 'stop' && opened.snapshot.position === 0 &&
        data[3] === 255 && Array.from({ length: 7 }, (_, i) => data[(12 * 64 + 8 + i * 8) * 4]!).every(v => v < 60),
      'The private seek did not prove the intermediate and returned pictures')
      switchEvidence.push({ phase: name, writes: opening.writes, stoppedPrerollClock, regressedAt, submitted, snapshot: opened.snapshot })
    } else if (name === 'opening-eof-excursion') {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.times.length !== 18 || timeline.duration !== 1500 || timeline.audioStreams !== 0)
        throw new Error('Expected the silent three-colour movie')
      const gate: { release?: () => void } = {}
      const schedule = PausableTimeouts.prototype.start
      PausableTimeouts.prototype.start = function (delay, expire) {
        if (delay !== 1000) return schedule.call(this, delay, expire)
        gate.release = expire
        return () => { gate.release = undefined }
      }
      try {
        holdFrames = true
        const loading = send({ op: 'open', id: 7, epoch: 1, name: 'colors.mp4', bytes, timeline,
          settings: { ...defaultVideoSettings(), mode: 1 } })
        let outcome: string | undefined
        void loading.then(() => { outcome = 'opened' }, error => { outcome = String(error) })
        const wait = (ready: () => boolean) => until(() => {
          if (outcome !== undefined) throw new Error('Opening ended early: ' + outcome)
          return ready()
        })
        await wait(() => !!gate.release && held.size === 1 && [...audio][0]?.readyState === 4)
        PausableTimeouts.prototype.start = schedule
        const video = [...audio][0] as HTMLVideoElement, url = video.src
        const context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
        const pixels = () => {
          context.drawImage(video, 0, 0)
          return context.getImageData(0, 0, 64, 48).data
        }
        const before = pixels()
        check(video.paused && video.currentTime === 0 && before[0]! > 220 && before[3] === 255,
          'Missing the paused opening picture')
        // Delay actual EOF during the warmup. Restore normal rate on
        // pause and expose WebKit's cached zero until the first write.
        const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
        const seeking = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'seeking')!.get!
        const writes: number[] = []
        let started: number | undefined, landed = false, rateChanged = false
        const signal = openingEvents.signal
        video.addEventListener('playing', () => { started = performance.now() }, { once: true, signal })
        video.addEventListener('seeked', () => {
          if (writes.length === 2 && Math.abs(video.currentTime - .125) <= 1e-6) landed = true
        }, { signal })
        video.addEventListener('ratechange', () => { rateChanged = true }, { once: true, signal })
        video.playbackRate = .25
        await wait(() => rateChanged)
        Object.defineProperty(video, 'seeking', { configurable: true,
          get: () => writes.length === 1 || seeking.call(video) })
        Object.defineProperty(video, 'currentTime', { configurable: true,
          get: () => !writes.length ? 0 : writes.length === 1 ? writes[0] : clock.get!.call(video),
          set(value: number) {
            writes.push(value)
            traceOpening?.('request-clock-' + value)
            if (writes.length === 1) return // stalled until reissue
            if (writes.length === 2) {
              // Preserve the observed delay between the request and the
              // picture. WebKit may backdate this PTS by 1/24 second.
              // Let the host discard any pending playback frame before
              // holding the actual seek submission.
              holdFrames = false
              const deferred = setTimeout(() => {
                holdFrames = true
                clock.set!.call(video, value)
              }, 100)
              signal.addEventListener('abort', () => clearTimeout(deferred), { once: true })
              return
            }
            if (writes.length === 3) {
              check(value === .125 && video.paused && frames.size === 1 && held.size === 0 &&
                video.closest<HTMLElement>('.video-presentation-surface')?.style.opacity === '0' &&
                gain.volume === 0, 'The post-EOF correction lost its private frame request')
              holdFrames = false
              Reflect.deleteProperty(video, 'ended')
            }
            clock.set!.call(video, value)
          } })
        const deliver = () => {
          const [id, receipt] = held.entries().next().value!
          held.delete(id); frames.delete(id)
          traceOpening?.('release', id, receipt.metadata)
          receipt.callback(receipt.now, receipt.metadata)
          return receipt.metadata
        }
        gate.release!()
        await wait(() => started !== undefined && performance.now() - started > 1600 && !video.paused)
        const movingClock = clock.get!.call(video) as number
        check(movingClock > .2 && video.muted && gain.volume === 0, 'Expected private playback past picture one')
        const initial = deliver()
        video.playbackRate = 1
        await wait(() => landed && held.size === 1 && !video.seeking && video.paused)
        const second = held.values().next().value!.metadata
        check(initial.mediaTime === 0 && Math.abs(second.mediaTime - 1 / 12) < 1e-6 &&
          second.presentedFrames > initial.presentedFrames, 'No exact second picture after the repeated seek')
        // Let the real decoder reach the tail before releasing this held
        // browser submission. A paused seek to duration need not fire ended.
        clock.set!.call(video, video.duration)
        await wait(() => !video.seeking && video.readyState >= 2 && video.currentTime === video.duration &&
          pixels()[2]! > 200)
        Object.defineProperty(video, 'ended', { configurable: true, get: () => true })
        traceOpening?.('late-eof')
        deliver()
        const opened = await loading, restored = pixels()
        Reflect.deleteProperty(video, 'currentTime')
        Reflect.deleteProperty(video, 'seeking')
        const submitted = openingTrace.filter((entry): entry is { event: string; mediaTime: number; presentedFrames: number } =>
          !!entry && typeof entry === 'object' && 'event' in entry && entry.event === 'delivered')
        const corrected = submitted.find(item => item.presentedFrames > second.presentedFrames &&
          Math.abs(item.mediaTime - 1 / 12) < 1e-6)
        check(corrected && submitted.some(item => item.presentedFrames > corrected.presentedFrames && item.mediaTime === 0) &&
          before.every((value, index) => restored[index] === value) && video.src === url && video.paused &&
          !video.seeking && video.currentTime === 0 && !video.ended && !held.size && !frames.size &&
          !document.querySelector('.video-presentation-surface'), 'The end correction lost the opening picture or clock')
        switchEvidence.push({ phase: name, writes, movingClock, submitted, initial, second, snapshot: opened.snapshot,
          comparedBytes: restored.length, plays: playClocks.length })
      } finally { PausableTimeouts.prototype.start = schedule }
    } else if (openingEof) {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.times.length !== 18 || timeline.times[0] !== 0 || timeline.audioStreams !== 0)
        throw new Error('Expected the silent three-colour movie')
      const limit = name === 'opening-eof-deadline' ? controlDeadline() : undefined
      const settings = { ...defaultVideoSettings(), visible: true, audioVolume: 57000, audioBalance: -21000,
        mode: name === 'opening-eof-overlay' ? 0 as const : 2 as const }
      // Capture the actual paused picture before starting recovery. A busy
      // display may otherwise deliver the first callback after playback moves.
      const schedule = PausableTimeouts.prototype.start
      const gate: { release?: () => void } = {}
      PausableTimeouts.prototype.start = function (delay, expire) {
        if (delay !== 1000) return schedule.call(this, delay, expire)
        check(!gate.release, 'Duplicate opening warmup')
        gate.release = expire
        return () => { gate.release = undefined }
      }
      try {
        holdFrames = true
        const loading = send({ op: 'open', id: 7, epoch: 1, name: 'colors.mp4', bytes, timeline, settings })
        let outcome: string | undefined
        void loading.then(() => { outcome = 'opened' }, error => { outcome = String(error) })
        const wait = (ready: () => boolean) => until(() => {
          if (outcome !== undefined) throw new Error('Opening ended early: ' + outcome)
          return ready()
        })
        await wait(() => !!gate.release && held.size === 1 && [...audio][0]?.readyState === 4)
        const video = [...audio][0] as HTMLVideoElement, url = video.src
        const ctx = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
        const picture = () => {
          ctx.drawImage(video, 0, 0, 64, 48)
          return ctx.getImageData(0, 0, 64, 48).data
        }
        const before = picture()
        check(video.paused && video.currentTime === 0 && before[0]! > 220 && before[1]! < 30 &&
          before[3] === 255 && !playClocks.length, 'Missing the paused red opening')
        gate.release!()
        await wait(() => held.has(exhaustion.replay))
        const frame = held.get(exhaustion.replay)!
        check(exhaustion.private && exhaustion.registrations === 1 && exhaustion.ends >= 1 &&
          retiredOpenings.length > 0 && video.src === url && audio.has(video) && urls.has(url) &&
          frames.size === 1 && held.size === 1 && video.muted && gain.volume === 0 && playClocks.length === 2,
        'The private replay changed decoder, published audio or retained an old callback')
        for (const old of retiredOpenings) old.callback(old.now, old.metadata)
        await new Promise(resolve => setTimeout(resolve, 0))
        check(outcome === undefined && held.has(exhaustion.replay), 'A retired receipt opened the video')
        if (limit) {
          await wait(() => exhaustion.ends === 2)
          check(playClocks.length === 2 && exhaustion.registrations === 1, 'An exhausted replay ran again')
          limit.cross()()
          const failure = await rejected(loading)
          frame.callback(frame.now, frame.metadata)
          check(failure.includes('first frame timed out') && failure.includes('"recoveryReplayed":true') &&
            !frames.size && !held.size && !video.isConnected && !urls.size && !audio.size &&
            !document.querySelector('.video-presentation-surface'), 'A private replay renewed the deadline or leaked')
          switchEvidence.push({ phase: name, ...exhaustion, failure })
        } else {
          holdFrames = false
          held.delete(exhaustion.replay); frames.delete(exhaustion.replay)
          frame.callback(frame.now, frame.metadata)
          const opened = await loading, after = picture()
          check(opened.snapshot?.position === 0 && opened.snapshot.frame === 0 && video.paused &&
            !video.seeking && !video.muted && video.currentTime === 0 && video.src === url &&
            before.every((channel, i) => after[i] === channel) && opened.snapshot.status === 'stop' &&
            opened.snapshot.enabledAudioStream === -1 && opened.snapshot.audioVolume === settings.audioVolume &&
            gain.volume === 0 && gain.balance === settings.audioBalance && !frames.size && !held.size &&
            !document.querySelector('.video-presentation-surface'), 'Replay did not restore the silent opening and its settings')
          switchEvidence.push({ phase: name, ...exhaustion, position: opened.snapshot?.position,
            comparedBytes: after.length, replayTime: frame.metadata.mediaTime })
        }
      } finally {
        PausableTimeouts.prototype.start = schedule
        limit?.restore()
      }
    } else if (emptyCounters) {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline) throw new Error('Missing the numbered opening timeline')
      const mode = name === 'refresh-empty-mixer' ? 2 as const : 0 as const
      const settings = { ...defaultVideoSettings(), mode, visible: true }
      holdFrames = true
      const loading = send({ op: 'open', id: 7, epoch: 1, name: 'numbered.mp4', bytes, timeline, settings })
      let settled = false
      void loading.then(() => { settled = true }, () => { settled = true })
      await until(() => held.size === 1)
      const video = [...audio][0] as HTMLVideoElement, original = video.currentSrc
      const picture = () => {
        const ctx = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(video, 0, 0)
        return ctx.getImageData(0, 0, 64, 48).data
      }
      const [first, stale] = [...held.entries()][0]!, before = picture()
      await until(() => !held.has(first) && held.size === 1)
      const [id, moving] = [...held.entries()][0]!
      check(!settled && refreshed.length === 1 && refreshed[0]!.clock >= .75 && refreshed[0]!.muted &&
        !refreshed[0]!.held && stalled.mutedClocks.length >= 4 && video.muted && !video.paused &&
        video.closest('.video-presentation-surface') && gain.volume === 0 && cancelledFrames === 1 &&
        moving.metadata.mediaTime > 0 && moving.metadata.presentedFrames > stale.metadata.presentedFrames,
      'The muted opening did not request a fresh presentation on the same decoder')
      stale.callback(stale.now, stale.metadata)
      await new Promise<void>(resolve => setTimeout(resolve, 30))
      check(!settled && held.has(id), 'The cancelled preload callback committed the movie')
      holdFrames = false
      frames.delete(id); held.delete(id)
      moving.callback(moving.now, moving.metadata)
      const opened = await loading, restored = picture()
      check(opened.snapshot?.position === 0 && video.paused && !video.muted && video.currentTime === 0 &&
        !video.seeking && video.currentSrc === original && audio.has(video) && urls.has(original) &&
        gain.volume === settings.audioVolume && !held.size && !frames.size && before[3] === 255 &&
        before.every((value, i) => value === restored[i]) && !document.querySelector('.video-presentation-surface'),
      'The rearmed decoder failed to restore the whole opening and its audio graph')
      switchEvidence.push({ phase: name, refreshed, clocks: stalled.mutedClocks, stale: stale.metadata,
        moving: moving.metadata, comparedBytes: restored.length, position: opened.snapshot?.position })
    } else if (rebuilding) {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.audioStreams !== 2 || timeline.videoStreams !== 1)
        throw new Error('Decoder recovery needs one real picture and two language tracks')
      const settings = { ...defaultVideoSettings(), mode: 1 as const, visible: true }
      const start = () => send({ op: 'open', id: 7, epoch: 1, name: 'numbered.mp4', bytes, timeline, settings })
      const read = (video: HTMLVideoElement) => {
        const drawing = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
        drawing.drawImage(video, 0, 0)
        return drawing.getImageData(0, 0, 64, 48).data
      }
      if (name === 'reject-rebuilt-audio') {
        await start()
        await send({ op: 'pause', id: 7, epoch: 1 })
        await send({ op: 'seek', id: 7, epoch: 1, position: 1000 })
        const first = node.querySelector<HTMLVideoElement>('video')!, before = read(first)
        holdFrames = true
        const switching = rejected(send({ op: 'set', id: 7, epoch: 2, settings: { ...settings, enabledAudioStream: 1 } }))
        await until(() => !!stalled.element && held.size === 1)
        failAudioConnect = true
        const failure = await switching
        check(failure.includes('selected-audio-connect') && !failAudioConnect,
          'The replacement audio connection did not fail as requested')
        const result = await send({ op: 'inspect', id: 7, epoch: 2 }), after = read(first)
        check(result.snapshot?.status === 'pause' && result.snapshot.enabledAudioStream === 0 &&
          result.snapshot.position === 1000 && first.currentTime === 1 && first.isConnected && first.paused &&
          !first.seeking && before.every((value, i) => value === after[i]) &&
          !stalled.element!.isConnected && !held.size && !frames.size && urls.size === 1 && audio.size === 1 &&
          !document.querySelector('.video-parking'), 'Failed decoder replacement changed the committed movie')
        switchEvidence.push({ failure, snapshot: result.snapshot, comparedBytes: after.length, clocks: stalled.mutedClocks })
      } else {
        holdFrames = true
        const started = performance.now(), loading = start()
        let settled = false
        void loading.then(() => { settled = true }, () => { settled = true })
        await until(() => held.size === 1)
        const previous = stalled.element!, original = previous.currentSrc, before = read(previous),
          stale = held.values().next().value!
        await until(() => connected === 2 && held.size === 1)
        const next = [...audio][0] as HTMLVideoElement
        check(!previous.isConnected && !previous.hasAttribute('src') && !audio.has(previous) && audio.size === 1 &&
          next.isConnected && next !== previous && next.currentSrc === original && urls.has(original) && createdUrls === 1 &&
          cancelledFrames === 1 && stalled.mutedClocks.some(clock => clock >= .75),
        'The decoder was not changed in place on the original encoded video')
        stale.callback(stale.now, stale.metadata)
        await new Promise<void>((resolve) => setTimeout(resolve, 30))
        check(!settled && held.size === 1, 'A late callback on the discarded element completed the new opening')
        const [id, actual] = [...held.entries()][0]!
        switchEvidence.push({ original, clocks: stalled.mutedClocks, stale: stale.metadata, fresh: actual.metadata })
        if (refreshRebuilt) {
          if (name === 'refresh-rebuilt-stall') refreshBlock = holdVideoRefresh()
          await until(() => refreshed.length > 0 && held.size === 1)
          if (refreshBlock) {
            check(refreshBlock.records.length === 2 && !refreshBlock.pending && !settled,
              'The stalled refresh did not release its child before rearming the decoder')
            refreshBlock.restore()
            refreshBlock.releaseLate()
          }
          const [movingId, moving] = [...held.entries()][0]!
          check(movingId !== id && moving.metadata.mediaTime > 0 &&
            moving.metadata.presentedFrames > actual.metadata.presentedFrames &&
            refreshed.length === 1 && refreshed[0]!.clock >= .75 && refreshed[0]!.muted &&
            !refreshed[0]!.paused && !refreshed[0]!.held && next.muted && !next.paused && gain.volume === 0 &&
            connected === 2 && createdUrls === 1 && cancelledFrames === 2,
          'The replacement was not rearmed while playing privately')
          actual.callback(actual.now, actual.metadata)
          await new Promise<void>(resolve => setTimeout(resolve, 30))
          check(!settled && held.size === 1, 'A late paused callback completed the refreshed opening')
          holdFrames = false
          frames.delete(movingId); held.delete(movingId)
          moving.callback(moving.now, moving.metadata)
          const opened = await loading, picture = read(next)
          check(opened.snapshot?.position === 0 && next.paused && !next.muted && next.currentTime === 0 &&
            !next.seeking && !held.size && !frames.size && gain.volume === settings.audioVolume &&
            before.every((value, i) => value === picture[i]) && picture[3] === 255 &&
            !document.querySelector('.video-presentation-surface'),
          'Moving refresh did not restore the original opening')
          switchEvidence.push({ refreshed, moving: moving.metadata, comparedBytes: picture.length, records: refreshBlock?.records })
        } else if (name === 'replace-silent-layer') {
          holdFrames = false
          frames.delete(id); held.delete(id)
          actual.callback(actual.now, actual.metadata)
          const opened = await loading, picture = read(next)
          check(opened.snapshot?.position === 0 && next.paused && next.currentTime === 0 && !next.seeking &&
            next.parentElement?.parentElement?.classList.contains('video-plane') &&
            before.every((value, i) => value === picture[i]) && picture[3] === 255 &&
            !document.querySelector('.video-presentation-surface'), 'The real opening picture or layer clock changed')
        } else {
          const stopped = rejected(loading)
          if (name === 'close-rebuilt-layer') await send({ op: 'close', id: 7, epoch: 2 })
          const reason = await stopped, finished = performance.now(), elapsed = finished - started,
            secondWait = finished - stalled.rebuiltAt!
          if (name === 'rebuilt-deadline') {
            check(reason.includes('first frame timed out') && reason.includes('discardedWarmup') &&
              elapsed >= 14500 && secondWait > 0 && secondWait < 14500 && connected === 2,
            'A stalled replacement renewed the deadline or started another decoder')
          } else check(reason.includes('cancelled'), 'Closing the second decoder did not retire its open')
          actual.callback(actual.now, actual.metadata)
          check(!next.isConnected && !audio.size && !urls.size && !frames.size && !held.size &&
            !document.querySelector('.video-presentation-surface'), 'A cancelled or expired rebuild retained resources')
          switchEvidence.push({ reason, elapsed, secondWait })
        }
      }
    } else if (name.startsWith('converted-prepare-') || name.startsWith('ordinary-prepare-')) {
      const timeline = await readVideoTimeline(bytes)
      const first = name.includes('-zero-') ? 0 : 43
      if (!timeline?.audioStreams || timeline.times.length !== 3 ||
          timeline.times.some((time, i) => Math.abs(time - (first + 1000 * i)) > .001))
        throw new Error('Unexpected AAC opening picture timestamps')
      const converted = name.startsWith('converted-'), seek = name.endsWith('-seek')
      const op = name.endsWith('-pause') ? 'pause' : name.endsWith('-stop') ? 'stop' : name.endsWith('-close') ? 'close' : undefined
      const settings = { ...defaultVideoSettings(), mode: 1 as const, playRate: 1.25 }
      await send({ op: 'open', id: 7, epoch: 1, name: 'opening.mp4', bytes, timeline, converted, settings })
      const video = node.querySelector('video')!, original = video.src, load = video.load.bind(video),
        play = video.play.bind(video), ready = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'readyState')!.get!
      video.muted = true
      let blocked = false, reloads = 0
      const starts: number[] = []
      video.load = () => {
        if (video.hasAttribute('src')) {
          check(converted && !seek && video.paused && video.src === original && video.currentTime === 0,
            'Unexpected restart outside the prepared opening')
          blocked = true
          reloads++
        }
        load()
      }
      video.play = () => { starts.push(video.currentTime); return play() }
      Object.defineProperty(video, 'readyState', { configurable: true, get: () => blocked ? 0 : ready.call(video) })
      await send({ op: 'pause', id: 7, epoch: 2 })
      await send({ op: 'rewind', id: 7, epoch: 3, silent: true })
      await send({ op: 'prepare', id: 7, epoch: 3, token: 51 })
      const before = deliveredFrames
      await send({ op: 'play', id: 7, epoch: 4 })
      await until(() => deliveredFrames > before && video.currentTime > .1)
      await send({ op: 'pause', id: 7, epoch: 5 })
      const rewind = await send({ op: 'rewind', id: 7, epoch: 6, silent: true })
      await send({ op: 'prepare', id: 7, epoch: 6, token: 0 })
      check(rewind.snapshot?.status === 'pause' && rewind.snapshot.position === 0 && !rewind.events.length &&
        video.paused && !video.seeking && !reloads && !frames.size, 'Prepare replaced the paused decoder too early')
      // Select the interior of the second picture, away from a PTS edge.
      if (seek) {
        const moved = await send({ op: 'seek', id: 7, epoch: 7, position: 1250 })
        check(moved.snapshot?.position === 1250 && video.paused, 'An explicit seek lost its paused target')
      }
      const expected = seek ? 1.25 : 0
      starts.length = 0
      const playing = send({ op: 'play', id: 7, epoch: 8 })
      if (converted && !seek) {
        await Promise.race([until(() => blocked), playing])
        check(blocked && reloads === 1 && !starts.length && !frames.size && video.paused,
          'Play overtook the opening reload')
        host.setPagePaused(true)
        const inspection = send({ op: 'inspect', id: 7, epoch: 8 })
        if (op === 'close') {
          const cancelled = Promise.all([rejected(playing), rejected(inspection)])
          await send({ op, id: 7, epoch: 9 })
          const failures = await cancelled
          check(failures.every(text => text.includes('cancel')) && !video.isConnected && !audio.size && !urls.size,
            'Close retained a prepared restart ' + JSON.stringify(failures))
        } else {
          const control = op ? send({ op, id: 7, epoch: 8 }) : undefined
          await send({ op: 'pauseAll', paused: true })
          host.setPagePaused(false)
          check(!starts.length && !frames.size && video.paused, 'Visibility change started an incomplete decoder')
          blocked = false
          const [started, seen, stopped] = await Promise.all([playing, inspection, control])
          check(!started.events.length && !seen.events.length && seen.snapshot?.position === 0 &&
            (!op || stopped?.snapshot?.status === op) && !starts.length && video.paused && !frames.size,
          'A suspended decoder started playback or lost the prepared clock')
          await send({ op: 'pauseAll', paused: false })
        }
      } else await playing
      if (op) check(!starts.length && video.paused && !frames.size, 'Revoked playback restarted')
      else {
        await until(() => !video.paused && video.currentTime > expected + .03)
        check(starts.length === 1 && Math.abs(starts[0]! - expected) < 1e-6 && video.src === original &&
          video.playbackRate === settings.playRate && !video.preservesPitch && audio.size === 1 && urls.size === 1,
        'Prepared playback lost its clock, rate or original resources ' + JSON.stringify({ starts, reloads }))
      }
      switchEvidence.push({ phase: name, first, reloads, starts, expected })
    } else if (name === 'converted-loop-controls' || name.startsWith('ordinary-loop-')) {
      // The video port's converted payload is ordinary MP4. Hold only the
      // readiness observation during each reload, after a real natural EOF.
      const timeline = await readVideoTimeline(bytes)
      if (!timeline?.audioStreams) throw new Error('Expected an indexed movie with audio')
      const converted = name === 'converted-loop-controls'
      await send({ op: 'open', id: 7, epoch: 1, name: 'movie.mp4', bytes, timeline, converted,
        settings: { ...defaultVideoSettings(), mode: converted ? 1 : 2, loop: true, playRate: 2 } })
      const video = node.querySelector('video')!, original = video.src, load = video.load.bind(video),
        play = video.play.bind(video), ready = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'readyState')!.get!
      let holdReady = false, restarts = 0, plays = 0
      video.muted = true
      video.play = () => { plays++; return play() }
      const writes: number[] = []
      if (!converted) {
        const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
        Object.defineProperty(video, 'currentTime', { configurable: true, get: () => clock.get!.call(video),
          set(value: number) {
            writes.push(value)
            if (value === 0) {
              check(video.ended && video.src === original, 'Rewind outside the original natural EOF')
              holdReady = true
              restarts++
            }
            clock.set!.call(video, value)
          },
        })
      }
      video.load = () => {
        if (video.hasAttribute('src')) {
          check(converted && video.ended && video.src === original, 'Decoder reloaded outside the original natural EOF')
          holdReady = true
          restarts++
        }
        load()
      }
      Object.defineProperty(video, 'readyState', { configurable: true, get: () => holdReady ? 0 : ready.call(video) })
      const actions = name === 'ordinary-loop-seek' ? ['seek'] as const : ['pause', 'stop', 'close'] as const
      for (const [index, op] of actions.entries()) {
        const epoch = 2 + index * 2
        await send({ op: 'play', id: 7, epoch })
        await until(() => holdReady && restarts === index + 1)
        const received = new Promise<void>((resolve) => {
          const observe = ({ data }: MessageEvent<VideoRequest>) => {
            if (data.command?.op !== op) return
            channel.port1.removeEventListener('message', observe)
            resolve()
          }
          channel.port1.addEventListener('message', observe)
        })
        const waiting = op === 'close' ? rejected(send({ op: 'inspect', id: 7, epoch })) : undefined
        // Exercise a reused epoch for the converted decoder and a new
        // script epoch for a public command during an ordinary zero seek.
        const outcome = op === 'seek' ? send({ op, id: 7, epoch: epoch + 1, position: 200 })
          : send({ op, id: 7, epoch: converted ? epoch : epoch + 1 })
        await received
        if (op === 'seek') {
          await new Promise(resolve => setTimeout(resolve, 30))
          check(video.paused && plays === 1 && writes.length === 1 && writes[0] === 0,
            'Public seek overtook the unfinished loop')
        }
        holdReady = false
        const result = await outcome
        if (op === 'seek') {
          await until(() => !video.paused && !video.seeking && video.currentTime > .2)
          check(result.snapshot?.status === 'play' && plays === 2 && writes.length === 2 && writes[1] === .2 &&
            cueEvents.length === 1 && cueEvents[0]!.type === 'period' && cueEvents[0]!.reason === 0,
          'The new clock must keep playing after one real loop notification')
          cueEvidence.push({ op, plays, writes: [...writes], status: result.snapshot?.status, position: video.currentTime })
          await send({ op: 'close', id: 7, epoch: epoch + 2 })
          break
        }
        if (op === 'close') {
          check((await waiting!).includes('cancelled') && !video.isConnected && !urls.size && !audio.size,
            'Closing a reloading movie did not cancel its waiter and release the graph')
        } else {
          check(result.snapshot?.status === op && result.snapshot.position === 0 && video.paused &&
            video.playbackRate === 2 && video.src === original && audio.size === 1 && urls.size === 1,
          'Reload lost the stopped clock, graph or playback settings')
        }
        check(plays === index + 1 && !cueEvents.length, 'A stale loop restarted playback or notified the game')
        cueEvidence.push({ op, plays, restarts, status: result.snapshot?.status, position: result.snapshot?.position })
      }
    } else if (name === 'paused-mixer-recovery' || name === 'paused-overlay-recovery' || name === 'paused-layer-playback' ||
        name === 'paused-interior-mixer' || name === 'paused-interior-overlay') {
      const timeline = await readVideoTimeline(bytes), mixer = name === 'paused-mixer-recovery' || name === 'paused-interior-mixer',
        layer = name === 'paused-layer-playback', within = layer || name.startsWith('paused-interior-')
      if (!timeline || timeline.times.length !== 72 || Math.abs(timeline.times[36]! - 3000) > .001)
        throw new Error('Expected the numbered 12 fps movie')
      const settings = { ...defaultVideoSettings(), mode: layer ? 1 as const : mixer ? 2 as const : 0 as const, visible: true,
        playRate: 1.25, audioVolume: 74000, audioBalance: -12000, mixingMovieAlpha: .625 }
      await send({ op: 'open', id: 7, epoch: 1, name: 'numbered.mp4', bytes, timeline, settings })
      await send({ op: 'pause', id: 7, epoch: 1 })
      const video = node.querySelector('video')!, writes: number[] = [], samples: number[] = []
      const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
      const ctx = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
      const pixels = (source: HTMLVideoElement | HTMLCanvasElement) => {
        ctx.clearRect(0, 0, 64, 48)
        ctx.drawImage(source, 0, 0)
        return ctx.getImageData(0, 0, 64, 48).data
      }
      const identify = (image: Uint8ClampedArray) => {
        let value = 0
        for (let bit = 0; bit < 7; bit++) {
          const x = 8 + bit * 8
          if (image[(12 * 64 + x) * 4]! > 128) value |= 1 << bit
        }
        return value
      }
      let submitted: Uint8ClampedArray | undefined, unblock: (() => void) | undefined
      // Hold only the two paused requests. All subsequent callbacks, images,
      // seeks and playback on the very same decoder are browser operations.
      const request = video.requestVideoFrameCallback.bind(video)
      video.requestVideoFrameCallback = callback => request((now, data) => {
        if (!video.paused && video.muted) samples.push(data.mediaTime)
        callback(now, data)
      })
      // The callback may precede the decoder's current image. Record the
      // stopped picture before the host restores its exact numeric clock.
      video.addEventListener('pause', () => {
        if (video.muted && samples.some(time => Math.abs(time - 3) <= .000001)) submitted = pixels(video)
      })
      Object.defineProperty(video, 'currentTime', { configurable: true,
        get() { return clock.get!.call(video) },
        set(value: number) {
          writes.push(value)
          if (writes.length === (layer ? 4 : 3)) holdFrames = false
          clock.set!.call(video, value)
        },
      })
      video.play = () => new Promise<void>((resolve, reject) => {
        unblock = () => {
          unblock = undefined
          if (!video.isConnected || !video.muted) return reject(new DOMException('Retired', 'AbortError'))
          void originalPlay.call(video).then(resolve, reject)
        }
      })
      const releasePlay = () => unblock?.()
      for (const [epoch, position] of [[2, within ? 3025 : 3000], [3, within && !layer ? 1525 : 1500]] as const) {
        writes.length = 0
        holdFrames = true
        const operation = send({ op: 'seek', id: 7, epoch, position })
        const failed = epoch === 3 ? rejected(operation) : undefined
        try {
          await Promise.race([until(() => !!unblock), operation.then(() => { throw new Error('Skipped the missing presentations') })])
          // Relayout can occur while the decoder is privately playing.
          // Only the modes with a cover should set its own opacity to zero.
          host.setWindow({ ...new WindowState(), visible: true, width: 320, height: 240 })
          const retained = node.querySelector<HTMLCanvasElement>('.video-seek-picture')
          if (!layer && !retained) throw new Error('No picture covered the private decoder')
          const frozen = retained && pixels(retained), inspection = await send({ op: 'inspect', id: 7, epoch }),
            frame = epoch === 2 ? 36 : 18, lead = (timeline.times[frame]! - 200) / 1000
          check(writes.length === (layer ? 4 : 3) && writes[0] === position / 1000 &&
            (!layer || writes[1] === timeline.times[frame - 1]! / 1000) && writes.at(-2) === writes[0] &&
            writes.at(-1) === lead && Math.abs(video.currentTime - lead) <= .000001 && !video.seeking,
          'Unexpected private lead-in or visible retry target')
          check(inspection.snapshot?.position === position && inspection.snapshot.status === 'pause' &&
            !inspection.events.length && gain.volume === 0 && video.muted && video.playbackRate === .5 &&
            (layer ? !retained && video.style.opacity === '1' && getComputedStyle(video).visibility === 'hidden' :
              video.style.opacity === '0' && retained?.style.opacity === (mixer ? '0.625' : '1') &&
              !!frozen && identify(frozen) === frame), 'Wrong visible picture, gain or public clock during replay')
          if (epoch === 2) {
            releasePlay()
            const restored = await operation, image = pixels(video)
            if (!submitted) throw new Error('Did not observe the actual moving picture at 3 seconds')
            const replayed = restored.events[0]
            check(restored.snapshot?.position === position && restored.snapshot.status === 'pause' && video.paused &&
              !video.seeking && video.currentTime === position / 1000 && !video.muted && video.playbackRate === settings.playRate &&
              gain.volume === settings.audioVolume && gain.balance === settings.audioBalance &&
              video.style.opacity === (mixer ? '0.625' : '1') && !retained?.isConnected && !held.size && !frames.size &&
              restored.events.length === 1 && replayed?.type === 'frame' && identify(image) === 36 &&
              image.every((value, i) => value === submitted![i]) &&
              (layer ? replayed.pixels?.data.length === image.length && image.every((value, i) => value === replayed.pixels!.data[i])
                : !!frozen && image.every((value, i) => value === frozen[i])),
            'The public seek lost the real numbered image, playback state or resource ownership')
            switchEvidence.push({ position, writes: writes.slice(), samples: samples.slice(), frame: identify(image), comparedBytes: image.length })
          } else {
            await send({ op: mixer ? 'close' : 'stop', id: 7, epoch: 4 })
            releasePlay()
            check((await failed!).includes('cancelled') && video.paused && !retained?.isConnected && !frames.size &&
              (mixer ? !video.isConnected : !video.muted && gain.volume === settings.audioVolume),
            'A closed or superseded replay retained a surface, frame callback or muted player')
            switchEvidence.push({ position, writes: writes.slice(), cancelled: true, closed: mixer })
          }
        } finally { releasePlay() }
      }
    } else if (name === 'paused-layer-boundary') {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.times.length !== 18) throw new Error('Expected 18 colour samples')
      await send({ op: 'open', id: 7, epoch: 1, name: 'colors.mp4', bytes, timeline,
        settings: { ...defaultVideoSettings(), mode: 1, visible: true } })
      await send({ op: 'pause', id: 7, epoch: 1 })
      const video = node.querySelector('video')!, clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
      const context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
      const pixels = () => {
        context.drawImage(video, 0, 0)
        return context.getImageData(0, 0, 64, 48).data
      }
      // Keep a real submission of a preceding green picture out of the
      // host's history. Deliver it with a fresh timestamp in the setter
      // for the first blue picture, before the real target can arrive.
      const prior: VideoFrameCallbackMetadata[] = []
      video.requestVideoFrameCallback((_now, metadata) => { prior.push(metadata) })
      video.currentTime = .5
      await until(() => !!prior.length && !video.seeking && video.readyState >= 2)
      const late = prior[0]!
      check(Math.abs(late.mediaTime - .5) <= 1e-6 && pixels()[1]! > 240, 'Expected the first green sample')
      const request = video.requestVideoFrameCallback.bind(video), writes: number[] = []
      let queued: { id: number; deliver: VideoFrameRequestCallback } | undefined
      // The observed WebKit pause was still on the red span. Its next
      // callback at 500 ms belonged to neither the pause nor the seek.
      let report: number | undefined = .2816710833333406, rearmed = false
      video.requestVideoFrameCallback = deliver => {
        const id = request(deliver)
        if (!writes.length) queued = { id, deliver }
        return id
      }
      Object.defineProperty(video, 'currentTime', { configurable: true,
        get() { return report ?? clock.get!.call(video) },
        set(value: number) {
          writes.push(value)
          report = undefined
          if (queued) {
            const { id, deliver } = queued
            queued = undefined
            video.cancelVideoFrameCallback(id)
            const now = performance.now()
            deliver(now, { ...late, presentationTime: now, expectedDisplayTime: now })
            rearmed = frames.size === 1
          }
          clock.set!.call(video, value)
        } })
      for (const [epoch, frame, channel] of [[2, 12, 2], [3, 6, 1], [4, 6, 1]] as const) {
        // The second request sees the correct DOM clock with the wrong
        // picture. The third already has both and must not seek again.
        if (epoch === 3) report = .5
        const before = writes.length
        const result = await send({ op: 'seek', id: 7, epoch, frame })
        const event = result.events[0], actual = pixels()
        if (result.events.length !== 1 || event?.type !== 'frame' || !event.pixels)
          throw new Error('A frame request must deliver exactly one picture')
        const picture = event.pixels.data, position = frame / 12
        check(rearmed && !frames.size && video.paused && !video.seeking && video.currentTime === position &&
          clock.get!.call(video) === position && result.snapshot?.frame === frame &&
          result.snapshot.position === position * 1000 && result.snapshot.status === 'pause' &&
          actual.length === picture.length && actual.every((byte, i) => picture[i] === byte) &&
          actual.every((byte, i) => i % 4 === 3 ? byte === 255 : i % 4 === channel ? byte > 240 : byte < 15),
        'Adjacent picture escaped the Layer seek ' + JSON.stringify({ frame, late, writes, rearmed, snapshot: result.snapshot }))
        const changes = writes.slice(before)
        check(epoch === 4 ? !changes.length : changes[0] === position, 'Incorrect same-clock refresh')
        switchEvidence.push({ epoch, frame, rearmed, changes, comparedBytes: picture.length, late })
      }
    } else if (name === 'paused-layer-recovery' || name === 'paused-layer-suspend') {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.times.length !== 18) throw new Error('Expected the real 18-frame colour movie')
      await send({ op: 'open', id: 7, epoch: 1, name: 'colors.mp4', bytes, timeline,
        settings: { ...defaultVideoSettings(), mode: 1, visible: true } })
      await send({ op: 'pause', id: 7, epoch: 1 })
      const video = node.querySelector('video')!, clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!,
        seeking = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'seeking')!,
        writes: number[] = [], context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
      // Withhold the first submission and delay reporting the intermediate
      // seek as complete until the game has inspected its public clock.
      // All clocks, rVFC metadata and pixels come from the real MP4.
      let inspecting = false
      Object.defineProperty(video, 'seeking', { configurable: true, get() { return inspecting || seeking.get!.call(video) } })
      Object.defineProperty(video, 'currentTime', { configurable: true, get() { return clock.get!.call(video) },
        set(value: number) {
          writes.push(value)
          if (writes.length === 2) { holdFrames = false; inspecting = true }
          clock.set!.call(video, value)
        },
      })
      for (const [epoch, position] of [[2, 1000], [3, 500]] as const) {
        writes.length = 0
        holdFrames = true
        const suspend = name === 'paused-layer-suspend'
        if (suspend) {
          host.setPagePaused(true)
          await send({ op: 'pauseAll', paused: true })
        }
        const pendingSeek = send({ op: 'seek', id: 7, epoch, ...(epoch === 2 ? { frame: 12 } : { position }) })
        let during: VideoResult
        try {
          if (suspend) {
            await Promise.race([until(() => writes.length === 1 && !video.seeking && video.readyState >= 2), pendingSeek])
            // Both pause owners remain active across the one-second retry.
            await new Promise(resolve => setTimeout(resolve, 1150))
            if (epoch === 2) host.setPagePaused(false)
            else await send({ op: 'pauseAll', paused: false })
            const waiting = await send({ op: 'inspect', id: 7, epoch })
            check(writes.length === 1 && video.paused && video.currentTime === position / 1000 &&
              !waiting.events.length && !inspecting, 'One resume released a private Layer seek too soon')
            if (epoch === 2) await send({ op: 'pauseAll', paused: false })
            else host.setPagePaused(false)
          }
          await Promise.race([until(() => inspecting), pendingSeek.then(() => { throw new Error('Skipped private recovery') })])
          during = await send({ op: 'inspect', id: 7, epoch })
          check(during.snapshot?.position === position && during.events.length === 0 && writes.length === 2,
            'The private decoder position escaped through inspection')
        } finally { inspecting = false }
        const result = await pendingSeek, event = result.events.find((value) => value.type === 'frame')
        check(writes.length === 3 && writes[0] === position / 1000 && writes[2] === writes[0] &&
          writes[1] === timeline.times[epoch === 2 ? 11 : 5]! / 1000, 'Expected one private sample and a return to the requested clock')
        check(!held.size && video.paused && !video.seeking && video.currentTime === position / 1000 &&
          result.snapshot?.status === 'pause' && result.snapshot.position === position,
        'The paused decoder did not return to its public clock')
        if (result.events.length !== 1 || event?.type !== 'frame' || !event.pixels)
          throw new Error('Recovery must deliver exactly one game frame')
        context.drawImage(video, 0, 0)
        const rgba = context.getImageData(0, 0, 64, 48).data, expected = epoch === 2 ? 2 : 1
        check(rgba.length === event.pixels.data.length && rgba.every((channel, i) => channel === event.pixels!.data[i]),
          'The game did not receive the complete final decoder image')
        for (let at = 0; at < rgba.length; at += 4)
          check(rgba[at + expected]! > 240 && rgba[at]! < 15 && rgba[at + 3 - expected]! < 15 && rgba[at + 3] === 255,
            'Intermediate colour escaped the private recovery')
        switchEvidence.push({ epoch, writes: writes.slice(), during: during.snapshot, snapshot: result.snapshot, rgba: Array.from(rgba) })
      }
    } else if (name === 'public-seek-index') {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.times.length !== 18) throw new Error('Expected the real 18-frame colour movie')
      let epoch = 0
      for (const property of ['position', 'frame'] as const) {
        epoch++
        await send({ op: 'open', id: 7, epoch, name: 'colors.mp4', bytes, timeline,
          settings: { ...defaultVideoSettings(), mode: 1, visible: true } })
        await send({ op: 'pause', id: 7, epoch })
        const element = node.querySelector('video')!,
          ranges = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'seekable')!.get!,
          clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!,
          writes: number[] = []
        let limited = true, end = 0.25, reads = 0
        // Delay only visibility of the native index. The bytes, real decoder,
        // currentTime setter, seek events, rVFC and pixels stay untouched.
        Object.defineProperty(element, 'seekable', { configurable: true, get() {
          reads++
          return limited ? { length: 1, start: () => 0, end: () => end } : ranges.call(element)
        } })
        Object.defineProperty(element, 'currentTime', { configurable: true,
          get() { return clock.get!.call(element) as number },
          set(value: number) { writes.push(value); clock.set!.call(element, value) },
        })
        let settled = false
        const requested = send({ op: 'seek', id: 7, epoch, ...(property === 'position' ? { position: 1000 } : { frame: 12 }) })
        void requested.then(() => { settled = true }, () => { settled = true })
        await until(() => reads >= 2)
        check(!settled && writes.length === 0 && element.currentTime === 0,
          'The public target was replaced by an incomplete index endpoint')
        const whileWaiting = (await send({ op: 'inspect', id: 7, epoch })).snapshot
        limited = false // The existing bounded recheck observes the real range.
        const result = await requested, event = result.events.find((event) => event.type === 'frame')
        check(result.snapshot?.position === 1000 && result.snapshot.status === 'pause' &&
          writes.length === 1 && writes[0] === 1 && !element.seeking && element.currentTime === 1,
        'A public seek failed to preserve its selected target')
        if (!event || event.type !== 'frame' || !event.pixels) throw new Error('No actual selected target image')
        const context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
        context.drawImage(element, 0, 0)
        const rgba = context.getImageData(0, 0, 64, 48).data
        check(rgba.length === event.pixels.data.length && rgba.every((value, index) => value === event.pixels!.data[index]),
          'The production target differs from the complete native decoded image')
        for (let at = 0; at < rgba.length; at += 4)
          check(rgba[at]! < 15 && rgba[at + 1]! < 15 && rgba[at + 2]! > 240 && rgba[at + 3] === 255,
            'The real target is not the authored blue frame')
        switchEvidence.push({ phase: 'public-' + property, whileWaiting, snapshot: result.snapshot,
          writes: writes.slice(), rgba: Array.from(rgba) })
        if (property === 'frame') {
          limited = true; end = 1.1; const before = reads, written = writes.length
          const pending = rejected(send({ op: 'seek', id: 7, epoch, position: 1250 }))
          await until(() => reads >= before + 2)
          const newer = await send({ op: 'seek', id: 7, epoch: ++epoch, position: 500 })
          check((await pending).includes('superseded'), 'The newer target did not retire the older index wait')
          check(newer.snapshot?.position === 500 && writes.length === written + 1 && writes.at(-1) === 0.5,
            'The old index waiter issued a late setter over the new target')
          const beforeClose = reads
          const closing = rejected(send({ op: 'seek', id: 7, epoch, position: 1250 }))
          await until(() => reads >= beforeClose + 2)
          await send({ op: 'close', id: 7, epoch: ++epoch })
          check((await closing).includes('cancelled'), 'A closed movie retained its incomplete index wait')
          check(writes.length === written + 1, 'Closing the movie issued the old requested setter')
          switchEvidence.push({ phase: 'superseded-and-closed', position: newer.snapshot!.position, writes: writes.slice() })
        }
      }
    } else if (name.startsWith('edit-return-')) {
      const timeline = await readVideoTimeline(bytes), mode = name.endsWith('layer') ? 1 :
        name.endsWith('mixer') ? 2 : 0, position = mode === 2 ? 20 : 0,
        replayReturn = name.startsWith('edit-return-stalled-replay-'), visibleReplay = replayReturn && mode !== 1
      if (!timeline || timeline.times.length !== 3 ||
          timeline.times.some((time, i) => Math.abs(time - (43 + 1000 * i)) > .001))
        throw new Error('Expected three numbered pictures after 43 ms of audio')
      await send({ op: 'open', id: 7, epoch: 1, name: 'opening-clock.mp4', bytes, timeline,
        settings: { ...defaultVideoSettings(), mode, mixingMovieAlpha: .625, visible: true,
          ...(visibleReplay && mode === 2 ? { color: { brightness: 5, contrast: 1, hue: 0, saturation: 1 } } : {}),
          ...(visibleReplay ? { playRate: 1.25, audioVolume: 73000, audioBalance: -13000 } : {}) } })
      await send({ op: 'pause', id: 7, epoch: 1 })
      if (visibleReplay && mode === 2) await send({ op: 'mixing', id: 7, epoch: 1, bitmap: {
        pixels: { width: 1, height: 1, data: new Uint8Array([200, 30, 170, 255]) },
        opacity: .75, destination: { left: .25, top: .25, right: .75, bottom: .75 },
      } })
      const video = node.querySelector('video')!, clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!,
        ctx = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!,
        picture = (source: HTMLVideoElement | HTMLCanvasElement) => {
          ctx.clearRect(0, 0, 64, 48)
          ctx.drawImage(source, 0, 0)
          return ctx.getImageData(0, 0, 64, 48).data
        }, original = picture(video), writes: number[] = []
      const identify = (pixels: Uint8ClampedArray) => {
        let frame = 0
        for (let bit = 0; bit < 7; bit++) if (pixels[(12 * 64 + 8 + bit * 8) * 4] > 128) frame |= 1 << bit
        return frame
      }
      check(video.currentTime === 0 && identify(original) === 0 && original.some(value => value !== 0),
        'The opening did not start at the audio origin with picture zero')
      const cursor = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      const checkScene = (source: HTMLCanvasElement | HTMLVideoElement) => {
        const scene = host!.cursorScene(0, 0)
        if (!scene) throw new Error('No cursor scene during opening rewind')
        const images = scene.layers.filter(item => item.source),
          bitmap = node.querySelector<HTMLCanvasElement>('.video-mixing-bitmap')
        check(images.length === (mode === 2 ? 2 : 1) && images[0].source === source &&
          images[0].opacity === (mode === 2 ? .625 : 1) &&
          (mode !== 2 || (bitmap && images[0].colorMatrix && images[1].source === bitmap && images[1].opacity === .75)),
        'The destination-dependent cursor saw a different picture, opacity or mixing order')
        // Bit 1 is white only on picture 2. Keep this point above the
        // bitmap, then sample the bitmap itself at the movie's centre.
        const rect = images[0].rectangle
        const invert = (x: number, y: number) => composeCursorBackdrop(cursor, canvas, scene, {
          width: 1, height: 1, depth: 1, hotspot: { x: 0, y: 0 }, mode: 'and-xor', encoding: 'dib',
          data: new Uint8Array([255, 255, 255, 255]), andMask: new Uint8Array([255]),
        }, Math.floor(rect.left + x * rect.width / 64), Math.floor(rect.top + y * rect.height / 48)).data
        const bit = invert(16, 8), mixed = mode === 2 ? invert(32, 24) : undefined
        openingTrace.push({ event: 'cursor', retained: source !== video, bit: [...bit], mixed: mixed && [...mixed] })
        check((source === video ? bit[0] > 200 : bit[0] < 128) &&
          (!mixed || (mixed[0] < 130 && mixed[1] > 190)), 'The XOR cursor sampled the wrong movie or bitmap')
      }
      const start = performance.now()
      let epoch = 0, atBoundary = false
      traceOpening = (event, id, metadata) => {
        if (event === 'held' && writes.length === 4) atBoundary = true
        const ranges = video.seekable
        if (openingTrace.length >= 128) openingTrace.shift()
        const now = performance.now()
        openingTrace.push({ event, epoch, now, ms: Math.round(now - start), id, write: writes.length,
          requested: writes.at(-1), clock: video.currentTime, ready: video.readyState, seeking: video.seeking,
          muted: video.muted, rate: video.playbackRate, volume: gain.volume, balance: gain.balance,
          paused: video.paused, ended: video.ended, visibility: document.visibilityState, error: video.error?.code,
          seekable: Array.from({ length: ranges.length }, (_, i) => [ranges.start(i), ranges.end(i)]),
          frames: [...frames], held: [...held.keys()], mediaTime: metadata?.mediaTime,
          counter: metadata?.presentedFrames, presentation: metadata?.presentationTime })
      }
      for (const event of ['seeking', 'seeked', 'error'])
        video.addEventListener(event, () => traceOpening?.(event), { signal: openingEvents.signal })
      Object.defineProperty(video, 'currentTime', { configurable: true,
        get: () => clock.get!.call(video), set(value: number) {
          if (visibleReplay && epoch === 4 && value === 1.043) holdFrames = false
          writes.push(value)
          clock.set!.call(video, value)
          traceOpening?.('write')
        } })
      for (epoch of [2, 4]) {
        writes.length = 0
        await send({ op: 'seek', id: 7, epoch, position: 2043 })
        const later = picture(video)
        check(identify(later) === 2, 'Missing the authored later picture')
        const saved = { muted: video.muted, rate: video.playbackRate, ...gain }
        writes.length = 0
        atBoundary = false
        traceOpening('begin-return')
        retiredOpenings.length = 0
        holdFrames = true
        const result = send(mode === 1 ? { op: 'rewind', id: 7, epoch: epoch + 1 }
          : { op: 'seek', id: 7, epoch: epoch + 1, ...(mode === 2 ? { position } : { frame: 0 }) })
        const failed = epoch === 4 ? rejected(result) : undefined
        let outcome: string | undefined
        void result.then(() => { outcome = 'resolved' }, error => { outcome = String(error) })
        const reach = async (stage: string, condition: () => boolean) => {
          traceOpening?.(stage)
          await until(() => {
            if (outcome !== undefined) throw new Error('Opening finished before ' + stage + ': ' + outcome)
            return condition()
          })
          traceOpening?.('reached-' + stage)
        }
        const expected = stalledReturn ? [.543, .293, 2.043, .043] : [.543]
        if (visibleReplay) await reach('covered', () => writes.length > 0)
        const retainedPicture = node.querySelector<HTMLCanvasElement>('.video-seek-picture')
        const checkCover = () => {
          if (!retainedPicture) throw new Error('The original picture was not retained')
          const pixels = picture(retainedPicture)
          check(video.style.opacity === '0' && video.nextElementSibling === retainedPicture &&
            node.querySelectorAll('.video-seek-picture').length === 1 && later.every((v, i) => v === pixels[i]),
          'The decoder or its private midpoint replaced the outgoing picture')
          checkScene(retainedPicture)
        }
        if (visibleReplay) checkCover()
        if (name.startsWith('edit-return-stalled-resume-')) {
          // Suspend once before the interior retry and once before the
          // private neighbour. No intermediate clock may leak to TJS.
          const count = epoch === 2 ? 1 : 2
          await reach('pause-' + count, () => writes.length === count && !video.seeking && video.readyState >= 2)
          host.setPagePaused(true)
          await send({ op: 'pauseAll', paused: true })
          traceOpening('paused')
          await new Promise(resolve => setTimeout(resolve, 1150))
          if (epoch === 2) host.setPagePaused(false)
          else await send({ op: 'pauseAll', paused: false })
          const waiting = await send({ op: 'inspect', id: 7, epoch: epoch + 1 })
          check(writes.length === count && video.paused && !video.seeking &&
            Math.abs(video.currentTime - expected[count - 1]!) < 1e-6 &&
            !waiting.events.length && waiting.snapshot?.position === position && waiting.snapshot.status === 'pause',
          'A private opening retry ran before both pause owners resumed')
          if (epoch === 2) await send({ op: 'pauseAll', paused: false })
          else host.setPagePaused(false)
          traceOpening('resumed')
        }
        const volumeRestored = () => video.muted === saved.muted && video.playbackRate === saved.rate &&
          gain.volume === saved.volume && gain.balance === saved.balance
        let during: typeof saved | undefined
        if (replayReturn) {
          // Withhold every paused submission, including the last midpoint.
          // Only native playback can now supply a successful receipt.
          const moving = () => !video.paused && !video.seeking && video.readyState >= 2
          await reach('moving', () => writes.length >= 6 && moving())
          if (visibleReplay) {
            host.setWindow({ ...new WindowState(), visible: true, width: 320, height: 240 })
            checkCover()
            if (!failed) {
              // Retire an actual moving registration. Releasing just one
              // pause owner must keep the same decoder and picture parked.
              host.setPagePaused(true)
              await send({ op: 'pauseAll', paused: true })
              if (mode === 2) host.setPagePaused(false)
              else await send({ op: 'pauseAll', paused: false })
              const parked = await send({ op: 'inspect', id: 7, epoch: epoch + 1 })
              check(video.paused && video.muted && gain.volume === 0 && !held.size && !frames.size &&
                !parked.events.length && parked.snapshot?.position === position && parked.snapshot.status === 'pause',
              'A single resume exposed the moving decoder')
              checkCover()
              if (mode === 2) await send({ op: 'pauseAll', paused: false })
              else host.setPagePaused(false)
              await reach('resumed-moving', moving)
              checkCover()
            }
          }
          const state = await send({ op: 'inspect', id: 7, epoch: epoch + 1 })
          during = { muted: video.muted, rate: video.playbackRate, ...gain }
          check([...expected, .543, position / 1000].every((time, i) => Math.abs(writes[i]! - time) < 1e-6) &&
            !state.events.length && state.snapshot?.position === position && state.snapshot.frame === 0 &&
            state.snapshot.status === 'pause' && (mode !== 1 || getComputedStyle(video).visibility === 'hidden') &&
            during.muted && during.volume === 0 && during.rate === .5 && !video.paused,
          'The private edit replay exposed playback or an intermediate clock')
          for (const old of retiredOpenings) old.callback(old.now, old.metadata)
        } else {
          await reach('opening-frame', () => writes.length >= expected.length && held.size === 1 &&
            !video.seeking && video.readyState >= 2)
          // Keep the exact return whenever the decoder submitted there.
          // Only a silent boundary may need another seek inside picture 0.
          if (stalledReturn && !atBoundary && writes.length === 5) expected.push(.543)
          const [handle, frame] = held.entries().next().value!, pictureAtOpening = picture(video),
            cover = node.querySelector<HTMLCanvasElement>('.video-seek-picture'),
            state = await send({ op: 'inspect', id: 7, epoch: epoch + 1 })
          check(writes.length === expected.length && expected.every((time, i) => Math.abs(writes[i]! - time) < 1e-6) &&
            video.paused && Math.abs(video.currentTime - expected.at(-1)!) < 1e-6 && frame.metadata.presentedFrames > 0 &&
            frame.metadata.mediaTime >= .043 - 1e-6 && frame.metadata.mediaTime < 1.043 &&
            state.snapshot?.position === position && state.snapshot.status === 'pause' && state.snapshot.frame === 0 &&
            (mode === 1 ? !cover && getComputedStyle(video).visibility === 'hidden' :
              cover && identify(picture(cover)) === 2 && video.style.opacity === '0') &&
            original.every((value, at) => value === pictureAtOpening[at]),
          'The private decoder changed the public clock, layer or visible picture')
          if (stalledReturn) {
            check(retiredOpenings.length > 0, 'The decoder did not supply the stale callbacks')
            for (const old of retiredOpenings) old.callback(old.now, old.metadata)
            await new Promise<void>(resolve => setTimeout(resolve, 0))
            check(frames.size === 1 && held.has(handle) && writes.length === expected.length,
              'Retired opening callbacks advanced the current clock')
          }
        }
        const waiting = held.entries().next().value, cover = node.querySelector<HTMLCanvasElement>('.video-seek-picture')
        if (visibleReplay) checkCover()
        // A moving callback may still be in the compositor. On cancellation
        // keep holding it until a new seek takes ownership or the movie closes.
        if (!failed || !replayReturn) holdFrames = false
        if (failed) {
          let retained: Uint8ClampedArray | undefined, stopped: number | undefined
          if (mode === 2) {
            const newer = await send({ op: 'seek', id: 7, epoch: 6, position: 1043 })
            stopped = video.currentTime
            retained = picture(video)
            // Compare the exact setter separately from the clock the decoder
            // stopped at. Converting double seconds to integer microseconds
            // can truncate 1.043 to 1042999. Never allow a subsequent change.
            const requested = 1.043, truncated = Math.trunc(requested * 1e6) / 1e6
            check(writes.at(-1) === requested && (stopped === requested || stopped === truncated) &&
              newer.snapshot?.position === 1043 && newer.snapshot.status === 'pause' &&
              video.paused && !video.seeking && identify(retained) === 1,
            'Newer position lost to the return ' + JSON.stringify({ writes, stopped, truncated, frame: identify(retained) }))
          } else await send({ op: 'close', id: 7, epoch: 6 })
          check((await failed).includes('cancelled'), 'The older opening request did not retire')
          const count = writes.length
          holdFrames = false
          if (waiting) waiting[1].callback(waiting[1].now, waiting[1].metadata)
          if (retained) {
            const after = await send({ op: 'inspect', id: 7, epoch: 6 }), pixels = picture(video)
            check(video.isConnected && video.currentTime === stopped && video.paused && !video.seeking &&
              after.snapshot?.position === 1043 && after.snapshot.status === 'pause' && !after.events.length &&
              video.style.opacity === '0.625' && audio.size === 1 && urls.size === 1,
            'Late opening changed the selected movie ' + JSON.stringify({ stopped, now: video.currentTime, writes,
              opacity: video.style.opacity, audio: audio.size, urls: urls.size, position: after.snapshot?.position }))
            if (visibleReplay) {
              checkScene(video)
              check(volumeRestored(), 'The new position inherited the private replay settings')
            }
            check(identify(pixels) === 1 && retained.every((value, at) => value === pixels[at]),
              'Late opening changed the replacement image')
          } else check(!video.isConnected && !audio.size && !urls.size, 'Late opening revived a closed movie')
          check(!held.size && !frames.size && !cover?.isConnected && writes.length === count,
            'Late opening restored retired work ' + JSON.stringify({ held: held.size, frames: frames.size,
              cover: cover?.isConnected, writes, count }))
          switchEvidence.push({ phase: replayReturn && !retained ? 'closed' : 'cancelled',
            ...during, writes: writes.slice(), live: audio.size, stopped, comparedBytes: retained?.length ?? 0 })
        } else {
          if (waiting) {
            const [handle, frame] = waiting
            held.delete(handle); frames.delete(handle)
            traceOpening(replayReturn ? 'release-moving' : 'release-opening', handle, frame.metadata)
            frame.callback(frame.now, frame.metadata)
          }
          const restored = await result, pixels = picture(video), event = restored.events[0]
          check((replayReturn ? Math.abs(writes.at(-2)! - .543) < 1e-6 : writes.length === expected.length + 1) &&
            writes.at(-1) === position / 1000 && video.paused && !video.seeking && volumeRestored() &&
            video.currentTime === position / 1000 && !cover?.isConnected && !frames.size && !held.size &&
            video.style.opacity === (mode === 2 ? '0.625' : '1') &&
            restored.snapshot?.position === position && restored.snapshot.status === 'pause' &&
            restored.events.length === 1 && event?.type === 'frame' && event.snapshot.frame === 0 &&
            original.every((value, at) => value === pixels[at] && (mode !== 1 || event.pixels?.data[at] === value)),
          'The returned clock, audio settings or complete opening picture was lost')
          if (visibleReplay) checkScene(video)
          switchEvidence.push({ phase: replayReturn ? 'replayed' : 'returned', position, ...during, saved,
            writes: writes.slice(), metadata: waiting?.[1].metadata, comparedBytes: pixels.length })
        }
        traceOpening(failed ? 'cancelled' : 'restored')
      }
    } else if (name.startsWith('opening-retry')) {
      const deadline = name === 'opening-retry-deadline', drift = name === 'opening-retry-drift'
      const cancelInterior = name === 'opening-retry-cancel-interior'
      const timeline = await readVideoTimeline(bytes)
      if (timeline?.times.length !== 3 || timeline.times.some((t, i) => Math.abs(t - (43 + 1000 * i)) > .001))
        throw new Error('Missing numbered opening after the audio lead-in')
      holdFrames = true
      const started = performance.now()
      // Record the real deadline. A busy compositor can postpone delivery
      // of an already due timer and of the rejection on the message port.
      type Timing = { armedAt: number; delay: number; checks: number; expiredAt?: number; cancelledAt?: number }
      const timing: Timing[] = []
      if (deadline) PausableTimeouts.prototype.deadline = function (delay, expire) {
        const record: Timing = { armedAt: performance.now() - started, delay, checks: 0 }
        timing.push(record)
        const live = originalDeadline.call(this, delay, () => {
          record.expiredAt = performance.now() - started
          expire()
        })
        return {
          check() { record.checks++; live.check() },
          cancel() { record.cancelledAt ??= performance.now() - started; live.cancel() },
        }
      }
      const loading = send({ op: 'open', id: 7, epoch: 1, name: 'opening-clock.mp4', bytes, timeline,
        settings: { ...defaultVideoSettings(), mode: 1 } })
      await Promise.race([loading, until(() => {
        const [element] = audio
        return !!element && held.size === 1 && !element.paused && !element.seeking && element.currentTime >= .1
      })])
      const [video] = audio
      if (!(video instanceof HTMLVideoElement) || video.currentTime >= 1.043 || !video.muted || held.size !== 1)
        throw new Error('Missing the real first picture during muted warmup')
      const release = (counter?: number) => {
        const [id, value] = held.entries().next().value!
        held.delete(id)
        frames.delete(id)
        const report = counter === undefined ? value.metadata : { ...value.metadata, presentedFrames: counter }
        traceOpening?.(counter === undefined ? 'release' : 'repeat-counter', id, report)
        value.callback(value.now, report)
        return value.metadata
      }
      const context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
      const picture = () => {
        context.clearRect(0, 0, 64, 48)
        context.drawImage(video, 0, 0)
        return context.getImageData(0, 0, 64, 48).data
      }
      const original = picture(), copies: Uint8ClampedArray[] = []
      const prototype = Object.getPrototypeOf(context) as OffscreenCanvasRenderingContext2D
      const readback = prototype.getImageData
      let changed = 0
      // Force loss of the first retained image. Leave media time, seeked
      // events, decoding and every compositor timestamp under browser control.
      prototype.getImageData = function (this: OffscreenCanvasRenderingContext2D, ...args: Parameters<typeof readback>) {
        const image = readback.apply(this, args)
        if (this !== context && image.width === 64 && image.height === 48) {
          if (copies.length === 1 || drift && copies.length === 3) {
            image.data[image.data.length - 2] ^= 1
            changed++
          }
          copies.push(image.data.slice())
        }
        return image
      }
      try {
        const first = release()
        const returning = performance.now()
        await until(() => opening.writes.length >= 3 && !video.seeking)
        const delayed = held.values().next().value
        await until(() => opening.writes.length >= 5 && !video.seeking)
        const writes = opening.writes.slice()
        check(!!video.closest('.video-presentation-surface') && video.paused && gain.volume === 0 &&
          writes.length === 5 && [.043, 0, 1.043, .043, 1.543].every((t, i) => Math.abs(t - writes[i]!) < 1e-6) &&
          Math.abs(video.currentTime - 1.543) < 1e-6 && changed === 1 && copies.length === 2,
        'A private retry changed the wrong clock or published its picture')
        delayed?.callback(delayed.now, delayed.metadata)
        check(opening.writes.length === 5, 'A retired registration advanced the opening')
        let reason: string | undefined, retried: VideoFrameCallbackMetadata | undefined
        const repeated = duplicateOpening ? first.presentedFrames : undefined
        if (!deadline) {
          await until(() => held.size === 1)
          // Repeat only the counter of the first picture. Keep the real
          // submission time, PTS and pixels, then release all callbacks
          // once the decoder actually seeks forward to picture two.
          holdFrames = cancelInterior || duplicateOpening
          retried = release(repeated)
          check(retried.presentedFrames > first.presentedFrames && retried.mediaTime >= 1.043 - .000001 &&
            retried.mediaTime < 2.043, 'The browser did not resubmit the intermediate picture')
        }
        if (cancelInterior) {
          // Withhold the new decoder callbacks throughout the return from
          // the private visit. It may reach the second midpoint but never
          // deliver the visit or install a Layer before the caller closes it.
          await until(() => opening.writes.length >= 10 && !video.seeking)
          const expected = [.043, 0, 1.043, .043, 1.543, .043, .543, 2.043, .043, .543]
          check(opening.writes.length === expected.length && expected.every((t, i) => Math.abs(t - opening.writes[i]!) < 1e-6) &&
            video.paused && Math.abs(video.currentTime - .543) < 1e-6 && gain.volume === 0 && copies.length === 2 &&
            !!video.closest('.video-presentation-surface'), 'The second private midpoint was not isolated')
          const heldReturn = held.values().next().value, cancelled = rejected(loading)
          await send({ op: 'close', id: 7, epoch: 2 })
          reason = await cancelled
          heldReturn?.callback(heldReturn.now, heldReturn.metadata)
          check(reason.includes('cancelled') && !video.isConnected && !audio.size && !urls.size &&
            opening.writes.length === expected.length && copies.length === 2, 'The closed midpoint published a picture')
        } else if (drift || deadline) {
          reason = await rejected(loading)
          check(reason.includes(deadline ? 'timed out restoring its opening clock' : 'lost its recovered opening picture'),
            'Unexpected private opening failure: ' + reason)
          if (deadline) {
            const [budget] = timing
            check(timing.length === 1 && budget.delay === 15000 && budget.checks > 0 &&
              budget.armedAt <= returning - started && budget.armedAt + budget.delay - (returning - started) < 14500 &&
              budget.expiredAt !== undefined && budget.expiredAt - budget.armedAt >= 14500 &&
              budget.cancelledAt !== undefined && budget.expiredAt <= budget.cancelledAt &&
              performance.now() - started >= 14500 && opening.writes.length === 5,
            'A private retry changed the opening deadline')
            check(reason.includes('"phase":"excursion"') && reason.includes('"paused":true') &&
              reason.includes('"seeking":false'), 'The timeout lost the stopped decoder state: ' + reason)
          }
          delayed?.callback(delayed.now, delayed.metadata)
          check(!video.isConnected && !audio.size && !urls.size, 'The rejected private decoder survived')
        } else {
          const result = await loading
          const actual = picture()
          check(video.paused && !video.seeking && video.currentTime === 0 && result.snapshot?.position === 0 &&
            original.some(value => value !== 0) && original.every((value, at) => actual[at] === value),
          'The private sample was exposed to the game')
        }
        if (!deadline && !cancelInterior) {
          // After a stalled boundary a later sample may be followed by the
          // first PTS and, when necessary, one more private midpoint.
          const recovered = intermediate.at(-1)
          if (duplicateOpening || visitedNext()) {
            check(visitedNext() && Math.abs(opening.writes[6]! - 1.543) < 1e-6 &&
              recovered && recovered.requested === opening.writes[6] && recovered.frames > retried!.presentedFrames &&
              recovered.time >= 1.043 - .000001 && recovered.time < 2.043 &&
              intermediate.slice(0, -1).every(entry => entry.frames < recovered.frames),
            'Missing a fresh intermediate picture after the forward visit')
          }
          const restoring = opening.writes.slice(visitedNext() ? 7 : 5)
          // Tests 476 delivered PTS .043 twice, at the first video
          // address (counter 7) and after the audio rewind (counter 8).
          // Only a submission before that rewind can authorize it.
          const zero = openingReturns.findIndex(row => row.requested === 0)
          const beforeZero = zero < 0 ? openingReturns : openingReturns.slice(0, zero)
          const atZero = openingReturns.slice(beforeZero.length)
          const returned = beforeZero.at(-1), last = restoring.length - 1
          const midway = Math.abs(restoring[1]! - .543) < 1e-6
          const excursion = (last === 4 || last === 5 && Math.abs(restoring[4]! - .543) < 1e-6) &&
            midway && [1.043, 2.043].some(time => Math.abs(restoring[2]! - time) < 1e-6) &&
            Math.abs(restoring[3]! - .043) < 1e-6 && returned &&
            beforeZero.slice(0, -1).every(entry => entry.frames < returned.frames)
          check(copies.length === 4 && (last === 1 || last === 2 && midway || excursion) &&
            Math.abs(restoring[0]! - .043) < 1e-6 && restoring[last] === 0 &&
            returned && returned.requested === restoring[last - 1] && returned.frames > (recovered?.frames ?? retried!.presentedFrames) &&
            returned.time >= .043 - .000001 && returned.time < 1.043 &&
            atZero.every((entry, i) => entry.requested === 0 &&
              entry.frames > (i ? atZero[i - 1]!.frames : returned.frames) &&
              entry.time >= .043 - .000001 && entry.time < 1.043) &&
            original.every((value, i) => copies[2]![i] === value &&
              copies[3]![i] === (drift && i === original.length - 2 ? value ^ 1 : value)),
          'The complete recovered frame did not survive the return to zero')
        }
        check(!frames.size && !held.size && !document.querySelector('.video-presentation-surface'),
          'A private picture or callback outlived its owner')
        switchEvidence.push({ phase: name, writes: opening.writes.slice(), first, retried, repeated, intermediate,
          openingReturns, delayed: delayed?.metadata, timing, returningAt: returning - started,
          comparedBytes: deadline || cancelInterior ? 0 : original.length, changed, reason, elapsed: performance.now() - started })
      } catch (error) {
        const observation = { name, writes: opening.writes, intermediate, openingReturns, timing, changed, copies: copies.length,
          clock: video.currentTime, paused: video.paused, seeking: video.seeking, ready: video.readyState,
          pending: frames.size, held: [...held.values()].map(item => item.metadata), elapsed: performance.now() - started }
        throw new Error(String(error) + ' ' + JSON.stringify(observation), { cause: error })
      } finally {
        prototype.getImageData = readback
        holdFrames = false
        if (deadline) openingTrace.push({ event: 'deadline', timing })
      }
    } else if (stalledFirst) {
      const timeline = await readVideoTimeline(bytes), cancel = name === 'cancel-forward-paused-opening'
      if (!timeline || timeline.audioStreams !== 1 || Math.abs(timeline.times[0]! - 43) > .001)
        throw new Error('Expected the recorded 43 ms video edit')
      // Withhold delivery of the real video callback. Keep seeking true on
      // the first native setter, just as in the recorded WebKit timeout.
      holdFrames = true
      const loading = send({ op: 'open', id: 7, epoch: 1, name: 'opening-clock.mp4', bytes, timeline,
        settings: { ...defaultVideoSettings(), mode: 2, visible: true, mixingMovieAlpha: .625 } })
      const failure = cancel ? rejected(loading) : undefined
      await Promise.race([loading, until(() => opening.writes.length > 0)])
      const [video] = audio
      if (!(video instanceof HTMLVideoElement)) throw new Error('The staged mixer decoder disappeared')
      host.setPagePaused(true)
      await send({ op: 'pauseAll', paused: true })
      await new Promise(resolve => setTimeout(resolve, 1150))
      host.setPagePaused(false)
      openingTrace.push({ event: 'page-resumed', at: performance.now(), writes: opening.writes.slice(), seeking: video.seeking })
      const request = [...frames][0]
      check(video.paused && video.seeking && opening.writes.length === 1 && request !== undefined &&
        Math.abs(video.currentTime - .043) < .000001 && gain.volume === 0 && !playClocks.length &&
        !!video.closest('.video-presentation-surface'), 'An opening seek escaped suspension or became public')
      if (cancel) await send({ op: 'close', id: 7, epoch: 2 })
      await send({ op: 'pauseAll', paused: false })
      if (cancel) {
        const reason = await failure
        await new Promise(resolve => setTimeout(resolve, 1100))
        check(reason?.includes('cancelled') && opening.writes.length === 1 && !video.isConnected &&
          !frames.size && !held.size && !audio.size && !urls.size && !playClocks.length,
        'A cancelled first-sample seek survived the closing decoder')
        switchEvidence.push({ phase: name, writes: opening.writes.slice(), reason, plays: playClocks.length, comparedBytes: 0 })
      } else {
        await Promise.race([loading, until(() => opening.writes.length >= 2 && !video.seeking && held.size === 1)])
        const [id, frame] = held.entries().next().value!
        check(opening.writes.length === 2 && opening.writes.every(value => Math.abs(value - .043) < .000001) &&
          id === request && video.paused && !video.seeking && !playClocks.length && gain.volume === 0 &&
          Math.abs(frame.metadata.mediaTime - .043) < .000001 && frame.metadata.presentedFrames > 0 &&
          !!video.closest('.video-presentation-surface'), 'The retry lost the real opening submission or started playback')
        const ctx = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
        const picture = () => {
          ctx.clearRect(0, 0, 64, 48)
          ctx.drawImage(video, 0, 0)
          return ctx.getImageData(0, 0, 64, 48).data
        }
        const before = picture()
        held.delete(id); frames.delete(id); holdFrames = false
        frame.callback(frame.now, frame.metadata)
        const opened = await loading, after = picture()
        check(video.paused && !video.seeking && video.currentTime === 0 && !playClocks.length &&
          before.some(value => value !== 0) && before.every((value, i) => value === after[i]) &&
          !frames.size && !document.querySelector('.video-presentation-surface'),
        'The first picture did not survive restoring the audio origin')
        switchEvidence.push({ phase: name, writes: opening.writes.slice(), snapshot: opened.snapshot,
          plays: playClocks.length, comparedBytes: before.length, metadata: frame.metadata })
      }
    } else if (name === 'retain-warm-opening' || revertedRewind || displaceOpening || pausedOpening || name === 'retain-zero-opening') {
      const zero = name === 'retain-zero-opening', start = zero ? 0 : 43
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.audioStreams !== (zero ? 0 : 1) || timeline.videoStreams !== 1 ||
          timeline.times.length !== 3 || timeline.times.some((time, i) => Math.abs(time - (start + 1000 * i)) > .001))
        throw new Error('Expected three indexed opening pictures')
      // Delay the real callback until either the initial paused seek or
      // private playback. Redirect only the requested returns to zero.
      holdFrames = true
      const loading = send({ op: 'open', id: 7, epoch: 1, name: 'opening-clock.mp4', bytes, timeline,
        settings: { ...defaultVideoSettings(), mode: zero ? 2 : pausedOpening ? 0 : 1, visible: zero || pausedOpening } })
      const openingReady = () => {
        const [element] = audio
        return !!element && held.size === 1 && !element.seeking && (pausedOpening
          ? element.paused && opening.writes.length === 1 && Math.abs(element.currentTime - .043) < 1e-6
          : !element.paused && element.currentTime >= .1)
      }
      if (pausedOpening) {
        // The last paused rVFC and the warmup task can run less than a
        // polling interval apart. Release the real frame in the microtask
        // after both it and the stopped clock have arrived, in either order.
        let timer: number | undefined
        const submitted = new Promise<void>((resolve, reject) => {
          timer = window.setTimeout(() => reject(new Error('Missing the paused opening submission')), 10000)
          checkPausedOpening = () => {
            if (playClocks.length) reject(new Error('Playback began before a paused opening was submitted'))
            else if (openingReady()) resolve()
          }
          checkPausedOpening()
        })
        try { await Promise.race([loading, submitted]) }
        finally { window.clearTimeout(timer); checkPausedOpening = undefined }
      } else await Promise.race([loading, until(openingReady)])
      const [video] = audio
      if (!(video instanceof HTMLVideoElement) || held.size !== 1)
        throw new Error('Missed real opening callback during private loading')
      const [id, heldFrame] = held.entries().next().value!, before = video.currentTime,
        picture = () => {
          const ctx = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
          ctx.drawImage(video, 0, 0)
          return ctx.getImageData(0, 0, 64, 48).data
        }, original = picture()
      check((pausedOpening ? video.paused && !playClocks.length && gain.volume === 0 : video.muted && before >= .1) &&
        before < 1 + start / 1000 && !!video.closest('.video-presentation-surface') &&
        Math.abs(heldFrame.metadata.mediaTime - start / 1000) < .000001 && heldFrame.metadata.presentedFrames > 0 &&
        original.some(value => value !== 0), 'The decoder did not present the first picture privately')
      held.delete(id); frames.delete(id); holdFrames = false
      heldFrame.callback(heldFrame.now, heldFrame.metadata)
      const failure = rejectOpening || cancelRewind ? rejected(loading) : undefined
      if (stuckRewind) {
        await until(() => opening.writes.length === 2 && video.currentTime === 0 && video.seeking)
        host.setPagePaused(true)
        await send({ op: 'pauseAll', paused: true })
        await new Promise(resolve => setTimeout(resolve, 1150))
        host.setPagePaused(false)
        openingTrace.push({ event: 'page-resumed', at: performance.now(), writes: opening.writes.slice(), seeking: video.seeking })
        check(video.paused && video.seeking && opening.writes.length === 2 &&
          Math.abs(opening.writes[0]! - .043) < 1e-6 && playClocks.length === (revertedRewind ? 1 : 0) &&
          !!video.closest('.video-presentation-surface') && gain.volume === 0,
        'A pending opening clock became public or retried before both pause owners resumed')
        if (cancelRewind && !revertedRewind) await send({ op: 'close', id: 7, epoch: 2 })
        await send({ op: 'pauseAll', paused: false })
        if (revertedRewind) {
          await until(() => revertedClock !== undefined)
          check(Math.abs(revertedClock! - .043) < 1e-6 && video.currentTime === revertedClock &&
            video.paused && !video.seeking && gain.volume === 0 && !!video.closest('.video-presentation-surface'),
          'A wrong seeked landing was hidden or committed')
          if (cancelRewind) await send({ op: 'close', id: 7, epoch: 2 })
        }
      }
      const reason = await failure
      const opened = failure ? undefined : await loading
      if (displaceOpening) {
        if (retryDisplaced) {
          const prefix = [.043, 0, .043, .543, 2.043, .043, .543]
          check(prefix.every((time, index) => Math.abs(opening.writes[index]! - time) < 1e-6) &&
            !frames.size && !held.size, 'Missing or unreleased opening retry: ' + JSON.stringify(opening.writes))
        }
        const moved = openingReturns.find(frame => frame.requested === 0 && Math.abs(frame.time - 1.043) < 1e-6)
        const restored = openingReturns.find(frame => frame.requested > 0 && frame.frames > (moved?.frames ?? Infinity) &&
          frame.time >= .043 - 1e-6 && frame.time < 1.043 - 1e-6)
        const marker = (12 * 64 + 8) * 4
        check(moved && moved.frames > heldFrame.metadata.presentedFrames && restored && displaced.pixels &&
          displaced.pixels[marker]! > 190 && original[marker]! < 60 && opening.writes[1] === 0 &&
          Math.abs(opening.writes[2]! - .043) <= 1e-6 && opening.writes.at(-1) === 0 &&
          !opening.writes.some(time => Math.abs(time - 1.043) < 1e-6),
        'An already presented neighbour was requested again: ' + JSON.stringify({ opening, openingReturns }))
      }
      if (pausedOpening) check(!playClocks.length && !frames.size && !held.size &&
        !document.querySelector('.video-presentation-surface'), 'Paused preparation played or left a private surface')
      if (cancelRewind) {
        check(reason?.includes('cancelled') && opening.writes.length === (revertedRewind ? 3 : 2) && !video.isConnected &&
          !audio.size && !urls.size, 'A cancelled opening reissued the zero seek')
      } else if (rejectOpening) {
        const shifted = openingReturns.filter(frame => frame.requested === 0 && Math.abs(frame.time - 1.043) < 1e-6)
        check(reason?.includes('lost its recovered opening picture') && shifted.length === 2 &&
          shifted[1]!.frames > shifted[0]!.frames && opening.writes.filter(value => value === 0).length === 2 &&
          !video.isConnected && !audio.size && !urls.size, 'A second displaced picture was accepted or not retired: ' + reason)
      } else {
        const result = picture()
        check(video.paused && !video.seeking && video.currentTime === 0 && opened?.snapshot?.position === 0 &&
          (displaceOpening ? opening.writes.length >= 4 && Math.abs(opening.writes[0]! - .043) < 1e-6 :
            revertedRewind ? opening.writes.length === 4 && opening.writes.slice(1).every(value => value === 0) :
            stuckRewind ? opening.writes.length === 3 && opening.writes[1] === 0 && opening.writes[2] === 0 :
            zero ? opening.writes.length === 1 && opening.writes[0] === 0 :
            opening.writes.length === 2 && Math.abs(opening.writes[0]! - .043) < .000001 && opening.writes[1] === 0) &&
          original.every((value, at) => value === result[at]) && !frames.size &&
          !document.querySelector('.video-presentation-surface'), 'The confirmed opening was replaced or took an extra seek')
      }
      switchEvidence.push({ phase: displaceOpening || pausedOpening || revertedRewind ? name : 'warm-opening',
        before, metadata: heldFrame.metadata, revertedClock,
        openingReturns, displacedBytes: displaced.pixels?.length, writes: opening.writes.slice(),
        snapshot: opened?.snapshot, comparedBytes: failure ? 0 : original.length, plays: playClocks.length, reason })
    } else if (name === 'switch-selected-opening' || name === 'switch-opening-audio') {
      const timeline = await readVideoTimeline(bytes), language = name === 'switch-opening-audio',
        width = language ? 64 : 80, height = language ? 48 : 60
      if (timeline?.videoStreams !== (language ? 1 : 2) || language && timeline.audioStreams !== 2 ||
          timeline.videoTracks?.[language ? 0 : 1]?.times[0] !== 0)
        throw new Error('Expected the indexed opening of the multi-track cutscene')
      const settings = { ...defaultVideoSettings(), mode: 2 as const, visible: true }
      await send({ op: 'open', id: 7, epoch: 1, name: 'cutscene.mp4', bytes, timeline, settings })
      await send({ op: 'pause', id: 7, epoch: 1 })
      const first = node.querySelector('video')!, requested = language ? .025613874999862674 : .014537291666783858
      // Set the outgoing decoder to the archived WebKit time. Read its
      // actual stopped clock back, including the browser's own rounding.
      first.currentTime = requested
      await until(() => first.paused && !first.seeking && first.readyState >= 2 && Math.abs(first.currentTime - requested) < 1e-6)
      const frozen = first.currentTime, context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!,
        pixels = (video: HTMLVideoElement) => {
          context.clearRect(0, 0, width, height)
          context.drawImage(video, 0, 0)
          return context.getImageData(0, 0, width, height).data
        }, previous = language ? pixels(first) : undefined
      const property = language ? 'enabledAudioStream' : 'enabledVideoStream'
      // Mixer frame events carry timing only. Observe the real private
      // readbacks and compare both to an independent draw after commit.
      const prototype = Object.getPrototypeOf(context) as OffscreenCanvasRenderingContext2D,
        readback = prototype.getImageData, captured: Uint8ClampedArray[] = []
      let selected: VideoResult
      prototype.getImageData = function (this: OffscreenCanvasRenderingContext2D, ...args: Parameters<typeof readback>) {
        const data = readback.apply(this, args)
        if (data.width === width && data.height === height) captured.push(data.data.slice())
        return data
      }
      try { selected = await send({ op: 'set', id: 7, epoch: 2, settings: { ...settings, [property]: 1 } }) }
      finally { prototype.getImageData = readback }
      const second = node.querySelector('video')!, image = pixels(second),
        event = selected.events.find(row => row.type === 'frame')
      check(second !== first && second.paused && !second.seeking && second.videoWidth === width && second.videoHeight === height &&
        Math.abs(second.currentTime - frozen) < 1e-6 && interior.length === 1 && interior[0].seconds === frozen &&
        interior[0].width === width && !interior[0].pending && selected.snapshot?.[property] === 1 &&
        selected.snapshot?.status === 'pause' && (previous
          ? previous.some(value => value !== 0) && previous.every((value, i) => image[i] === value)
          : image[(25 * 80 + 30) * 4 + 2] > 175 && image[(47 * 80 + 64) * 4] > 190) &&
        event?.type === 'frame' && event.snapshot.frame === 0 && event.snapshot.position === Math.round(frozen * 1000) &&
        captured.length >= 2 && captured.slice(-2).every(data => image.every((value, at) => value === data[at])) && !frames.size,
      'The selected picture was not retained at the original first-sample clock')
      switchEvidence.push({ phase: 'selected-opening', ...interior[0], requested, frozen,
        selected: selected.snapshot, comparedBytes: image.length })

      // Switch back. Change a single channel of the private decoder's
      // second readback only. The already published decoder must survive.
      const stopped = second.currentTime
      let changedBytes = 0, failure: string
      prototype.getImageData = function (this: OffscreenCanvasRenderingContext2D, ...args: Parameters<typeof readback>) {
        const data = readback.apply(this, args)
        if (data.width === 64 && data.height === 48 && interior.length === 2 && !changedBytes) {
          data.data[data.data.length - 2] ^= 1
          changedBytes++
        }
        return data
      }
      try { failure = await rejected(send({ op: 'set', id: 7, epoch: 3, settings })) }
      finally { prototype.getImageData = readback }
      const preserved = await send({ op: 'inspect', id: 7, epoch: 3 }), still = pixels(second)
      check(failure.includes(language ? 'did not preserve the complete presented image' : 'changed the confirmed opening picture') && changedBytes === 1 &&
        interior.length === 2 && interior[1].seconds === stopped && !interior[1].pending &&
        preserved.snapshot?.[property] === 1 && node.querySelector('video') === second &&
        second.paused && second.currentTime === stopped && image.every((value, at) => value === still[at]) &&
        audio.size === 1 && urls.size === 1 && !frames.size,
      'A mismatched private opening was published or damaged the previous decoder')
      switchEvidence.push({ phase: 'rejected-opening', ...interior[1], changedBytes, failure,
        preserved: preserved.snapshot?.[property], stopped })
    } else if (name === 'switch-replay-audio' || name === 'switch-cancel-replay' || name === 'switch-frame-boundary') {
      const timeline = await readVideoTimeline(bytes), cancel = name === 'switch-cancel-replay'
      const boundary = name === 'switch-frame-boundary', position = boundary ? 833 : 3025
      if (!timeline || timeline.audioStreams !== 2 || timeline.times.length !== 72 || timeline.times[36] !== 3000)
        throw new Error('Expected the real numbered bilingual movie')
      const settings = { ...defaultVideoSettings(), mode: 1 as const, visible: true,
        playRate: 1.25, audioVolume: 74000, audioBalance: -12000 }
      await send({ op: 'open', id: 7, epoch: 1, name: 'numbered.mp4', bytes, timeline, settings })
      await send({ op: 'pause', id: 7, epoch: 1 })
      const seek = await send({ op: 'seek', id: 7, epoch: 1, ...(boundary ? { frame: 10 } : { position }) }),
        first = node.querySelector('video')!, stopped = first.currentTime, event = seek.events[0],
        before = event?.type === 'frame' && event.pixels?.data
      if (!before || before.length !== 12288 || Math.abs(stopped - (boundary ? .8333333 : 3.025)) > 1e-6)
        throw new Error('Missing the paused source picture')
      // Read the outgoing frame's own seven-bit stripe independently of
      // either frame-number API. The public frame clock is always 10 here.
      let stripe = 0
      for (let bit = 0; bit < 7; bit++) if (before[(12 * 64 + 8 + bit * 8) * 4] > 128) stripe |= 1 << bit
      if (boundary) check((stripe === 9 || stripe === 10) && seek.snapshot?.frame === 10 &&
        seek.snapshot.position === 833, 'The original clock did not address either adjacent picture')
      const presentation = boundary ? stripe / 12 : 3
      const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!,
        writes: number[] = [], samples: number[] = []
      const playback: { video?: HTMLVideoElement; resume?: () => void } = {}
      let targets = 0
      prepareCandidate = video => {
        playback.video = video
        // Withhold the two paused destination notifications. Return the real
        // browser callbacks again when the private replay seeks its lead-in.
        const request = video.requestVideoFrameCallback.bind(video)
        video.requestVideoFrameCallback = callback => request((now, metadata) => {
          if (!video.paused && video.muted && targets >= 2) samples.push(metadata.mediaTime)
          callback(now, metadata)
        })
        Object.defineProperty(video, 'currentTime', { configurable: true, get: () => clock.get!.call(video),
          set(value: number) {
            writes.push(value)
            if (value === stopped) targets++
            holdFrames = value === stopped && targets <= 2
            clock.set!.call(video, value)
          } })
        video.play = () => targets < 2 ? originalPlay.call(video) : new Promise<void>((resolve, reject) => {
          playback.resume = () => {
            playback.resume = undefined
            if (!video.isConnected || !video.muted) return reject(new DOMException('Cancelled', 'AbortError'))
            void originalPlay.call(video).then(resolve, reject)
          }
        })
      }
      const request = send({ op: 'set', id: 7, epoch: 2, settings: { ...settings, enabledAudioStream: 1 } })
      const failed = cancel ? rejected(request) : undefined
      await Promise.race([until(() => !!playback.resume), request])
      const { video: candidate, resume } = playback, frozen = await send({ op: 'inspect', id: 7, epoch: 2 })
      if (!candidate || !resume) throw new Error('Missing the private replacement player')
      check(first.paused && first.currentTime === stopped && first.isConnected && node.querySelector('video') === first &&
        frozen.snapshot?.position === position && frozen.snapshot.enabledAudioStream === 0 &&
        candidate.muted && candidate.playbackRate === .5 && candidate.paused && candidate.closest('.video-parking') &&
        gain.volume === 0 && gain.balance === 0 && Math.abs(candidate.currentTime - (presentation - .2)) <= .000001 &&
        targets === 2 && !held.size && audio.size === 2 && urls.size === 2, 'A parked replay changed the game before commit')
      if (failed) {
        await send({ op: 'pause', id: 7, epoch: 3 })
        resume()
        const failure = await failed, retained = await send({ op: 'inspect', id: 7, epoch: 3 })
        check(failure.includes('cancelled') && !candidate.isConnected && first.isConnected &&
          retained.snapshot?.enabledAudioStream === 0 && retained.snapshot.position === 3025 &&
          first.paused && first.currentTime === stopped && !samples.length, 'A late replay survived cancellation')
      } else {
        resume()
        const selected = await request, frame = selected.events[0]
        check(!first.isConnected && candidate.isConnected && candidate.paused && !candidate.muted &&
          !candidate.seeking && Math.abs(candidate.currentTime - stopped) <= 1e-6 &&
          candidate.playbackRate === settings.playRate && gain.volume === settings.audioVolume && gain.balance === settings.audioBalance &&
          samples.some(time => Math.abs(time - presentation) <= .000001) && writes.at(-1) === stopped &&
          selected.snapshot?.enabledAudioStream === 1 && selected.snapshot.status === 'pause' && selected.snapshot.position === position &&
          (!boundary || selected.snapshot.frame === 10) &&
          frame?.type === 'frame' && before.every((value, at) => value === frame.pixels?.data[at]),
        'The recovered language did not keep the exact stopped clock, sound settings and complete image')
      }
      check(!frames.size && !held.size && audio.size === 1 && urls.size === 1 && !document.querySelector('.video-seek-picture'),
        'A replacement replay leaked callback, audio, cover or URL')
      switchEvidence.push({ phase: name, stopped, stripe, presentation, writes, samples, targets, live: audio.size,
        comparedBytes: cancel ? 0 : before.length })
    } else if (shortVoice) {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline?.openEndedFragmentEdit || timeline.audioStreams !== 1 || timeline.duration !== 6500)
        throw new Error('Expected a single voice ending half a second before the picture')
      const settings = { ...defaultVideoSettings(), mode: 1 as const, visible: true }
      const opened = await send({ op: 'open', id: 7, epoch: 1, name: 'closing.mp4', bytes, timeline, settings })
      const video = node.querySelector('video')!, url = video.currentSrc || video.src
      check(connected === 3 && createdUrls === 3 && urls.size === 1 && urls.has(url) && audio.size === 1 &&
        opened.snapshot?.totalTime === 6500 && opened.snapshot.numberOfFrame === 78 && deliveredFrames > 0,
      'The single voice lost its ending, retained a decoder or exposed AAC priming')
      const actual = new Uint8Array(await (await fetch(url)).arrayBuffer())
      const selected = await selectMp4Tracks(bytes, { video: 0, audio: 0 }, { preserveTrackHeaders: true })
      const timing = await selectMp4Tracks(bytes, { video: 0, audio: 0 },
        { preserveTrackHeaders: true, completeFragmentDurations: true })
      const tail = timing?.completedDuration?.silentTail
      if (!selected || !tail || timing?.completedDuration?.fragmentHeader)
        throw new Error('Expected a single voice without space for mehd')
      check(actual.length === bytes.length + 344 &&
        selected.bytes.every((value, at) => actual[at < tail.offset ? at : at + 344] === value),
      'A duration rollback changed retained media or duplicated the tail')
      await send({ op: 'pause', id: 7, epoch: 1 })
      const closing = await send({ op: 'seek', id: 7, epoch: 2, position: 6350 })
      const frame = closing.events.find(event => event.type === 'frame')
      check(closing.snapshot?.position === 6350 && closing.snapshot.frame === 76 && video.paused &&
        !video.seeking && Math.abs(video.currentTime - 6.35) < .000001 &&
        frame?.type === 'frame' && frame.pixels?.data.length === 64 * 48 * 4 &&
        frame.pixels.data.every((value, i) => Math.abs(value - (i % 4 < 2 ? 0 : 255)) < 16),
      'The real decoder did not deliver the final blue picture')
      const invalid = await rejected(send({ op: 'seek', id: 7, epoch: 3, position: 6501 }))
      check(invalid.includes('outside the stream'), 'An excluded priming packet was seekable')
      switchEvidence.push({ phase: name, bytes: actual.length, closing: closing.snapshot, invalid,
        seekable: Array.from({ length: video.seekable.length }, (_, i) => [video.seekable.start(i), video.seekable.end(i)]) })
    } else if (audioTail) {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.audioStreams !== 2 || timeline.duration !== 6000)
        throw new Error('Missing the edited picture with two extended soundtracks')
      const settings = { ...defaultVideoSettings(), mode: 1 as const, visible: true }
      const opened = await send({ op: 'open', id: 7, epoch: 1, name: 'tail.mp4', bytes, timeline, settings })
      check(connected === 1 && opened.snapshot?.totalTime === 6166 && opened.snapshot.numberOfFrame === 74,
        'The first voice lost its completed decoder or its audio endpoint')
      await send({ op: 'pause', id: 7, epoch: 1 })
      await send({ op: 'seek', id: 7, epoch: 2, position: 5850 })
      const alternate = await send({ op: 'set', id: 7, epoch: 3, settings: { ...settings, enabledAudioStream: 1 } })
      const active = node.querySelector('video')!
      check(alternate.snapshot?.status === 'pause' && alternate.snapshot.enabledAudioStream === 1 &&
        alternate.snapshot.totalTime === 6166 && alternate.snapshot.position === 5850 &&
        connected === 2 && createdUrls === 2 && urls.size === 1 && urls.has(active.currentSrc || active.src),
      'A longer second voice displaced its own corrected clock')
      // Removing the synthetic header durations here would discard the
      // selected language's index. Compare the committed Blob byte for byte.
      const selected = await selectMp4Tracks(bytes, { video: 0, audio: 1 }, { completeFragmentDurations: true })
      if (!selected?.completedDuration?.audioTailMatchesVideo) throw new Error('No matching audio endpoint')
      const patch = selected.completedDuration.fragmentHeader
      if (patch) selected.bytes.set(patch.bytes, patch.offset)
      const actual = new Uint8Array(await (await fetch(active.currentSrc || active.src)).arrayBuffer())
      check(selected.bytes.length === actual.length && selected.bytes.every((value, i) => value === actual[i]),
        'Committed fragment header or packets changed')
      const invalid = await rejected(send({ op: 'seek', id: 7, epoch: 4, position: 6168 }))
      check(invalid.includes('outside the stream'), 'A seek entered the duplicate clock')
      await send({ op: 'play', id: 7, epoch: 5 })
      await until(() => cueEvents.some(event => event.type === 'ended'))
      const final = (await send({ op: 'inspect', id: 7, epoch: 5 })).snapshot
      check(final?.status === 'stop' && final.frame === 74 && final.totalTime === 6166 &&
        final.position >= 6165 && final.position <= 6167 && cueEvents.filter(event => event.type === 'ended').length === 1,
      'The final audio packet was skipped or the doubled duration was exposed')
      switchEvidence.push({ phase: name, totalTime: final?.totalTime, comparedBytes: actual.length, invalid, final })
    } else if (durationCase) {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.audioStreams !== 2) throw new Error('Expected a fragmented language selection')
      const settings = { ...defaultVideoSettings(), mode: 1 as const, visible: true }
      const loading = send({ op: 'open', id: 7, epoch: 1, name: 'scene.mp4', bytes, timeline, settings })
      if (name === 'fragment-duration-rejected') {
        const reason = await rejected(loading)
        check(reason.includes('repeated fragment timing') && connected === 2 &&
          !audio.size && !frames.size && !urls.size && !document.querySelector('video'),
        'A second doubled duration was accepted or started a third decoder')
        switchEvidence.push({ phase: 'rejected', reason })
      } else if (name === 'fragment-duration-close') {
        const failure = rejected(loading)
        await Promise.race([until(() => held.size === 1), loading])
        const late = held.values().next().value!
        check(!!late && connected === 2 && audio.size === 1 && urls.size === 1, 'No pending corrected decoder')
        await send({ op: 'close', id: 7, epoch: 2 })
        check((await failure).includes('cancelled'), 'Close did not cancel fragment recovery')
        late.callback(late.now, late.metadata)
        check(!audio.size && !frames.size && !urls.size && !document.querySelector('video'),
          'A late frame restored the cancelled candidate')
        switchEvidence.push({ phase: 'cancelled', late: late.metadata.mediaTime })
      } else {
        let finished = false
        const complete = loading.then(result => { finished = true; return result })
        await Promise.race([until(() => waitingForIndex), complete])
        const second = [...audio][0]!
        check(!finished && second.duration === 1.510666 && connected === 2 && audio.size === 1,
          'The incomplete fragment index was published to script')
        Reflect.deleteProperty(second, 'duration')
        const opened = await complete
        check(opened.snapshot?.status === 'stop' && connected === 2 && deliveredFrames > 0,
          'The selected fragments did not return through a live second decoder')
        const inspect = async (index: number, result: VideoResult) => {
          const video = node.querySelector('video')!, source = video.currentSrc || video.src,
            selected = await selectMp4Tracks(bytes, { video: 0, audio: index }),
            actual = new Uint8Array(await (await fetch(source)).arrayBuffer())
          check(!!selected && selected.bytes.length === actual.length &&
            selected.bytes.every((byte, at) => actual[at] === byte), 'The restored URL changed selected media')
          check(video.paused && !video.seeking && video.readyState >= 2 && video.duration > 6 && video.duration < 7 &&
            result.snapshot?.totalTime === Math.trunc(video.duration * 1000) && result.snapshot.enabledAudioStream === index &&
            audio.size === 1 && urls.size === 1 && urls.has(source), 'Wrong duration or ownership after recovery')
          switchEvidence.push({ phase: 'fragment', index, source, duration: video.duration,
            total: result.snapshot?.totalTime, comparedBytes: actual.length })
        }
        await inspect(0, opened)
        await send({ op: 'pause', id: 7, epoch: 1 })
        const selected = await send({ op: 'set', id: 7, epoch: 2, settings: { ...settings, enabledAudioStream: 1 } })
        await inspect(1, selected)
        check(connected === 3 && createdUrls === 3 && selected.snapshot?.status === 'pause',
          'The language switch repeated duration recovery or resumed playback')
        const committed = node.querySelector('video')!, stopped = committed.currentTime
        // Let the next decoder load with its real duration. Only after its
        // first submitted image does the reported end jump to two copies.
        let changed = false
        prepareCandidate = video => {
          const request = video.requestVideoFrameCallback.bind(video)
          video.requestVideoFrameCallback = callback => request((now, metadata) => {
            changed = true
            Object.defineProperty(video, 'duration', { configurable: true, value: 12.333 })
            callback(now, metadata)
          })
        }
        const reason = await rejected(send({ op: 'set', id: 7, epoch: 3, settings }))
        const retained = await send({ op: 'inspect', id: 7, epoch: 3 })
        check(changed && reason.includes('repeated fragment timing') && connected === 4 &&
          node.querySelector('video') === committed && committed.paused && committed.currentTime === stopped &&
          audio.size === 1 && audio.has(committed) && urls.size === 1 && urls.has(committed.currentSrc || committed.src) &&
          retained.snapshot?.status === 'pause' && retained.snapshot.enabledAudioStream === 1 &&
          retained.snapshot.totalTime === selected.snapshot?.totalTime && !frames.size,
        'A late repeated duration displaced the paused language')
        switchEvidence.push({ phase: 'rollback', reason, stopped, snapshot: retained.snapshot })
      }
      check(durations[0]?.reported === 12.333 && !!durations[1]?.source && durations[0]?.source !== durations[1]?.source &&
        !urls.has(durations[0]!.source), 'The initial doubled URL was not retired')
    } else if (heldEdit) {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.audioStreams !== 2 || Math.abs(timeline.times[0]! - 1000 / 6) > .001)
        throw new Error('Missing the indexed audio lead-in')
      const settings = { ...defaultVideoSettings(), mode: 1 as const, visible: true }
      await send({ op: 'open', id: 7, epoch: 1, name: 'edited.mp4', bytes, timeline, settings })
      await send({ op: 'pause', id: 7, epoch: 1 })
      const first = node.querySelector<HTMLVideoElement>('video')!,
        context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!,
        picture = (video: HTMLVideoElement) => {
          context.clearRect(0, 0, 64, 48)
          context.drawImage(video, 0, 0)
          return context.getImageData(0, 0, 64, 48).data
        }, source = picture(first), baseline = { connected, createdUrls, cancelledFrames },
        candidates: HTMLVideoElement[] = []
      check(first.currentTime === 0 && first.paused && source[3] === 255, 'Expected a paused picture at zero')
      prepareCandidate = video => { candidates.push(video) }
      holdFrames = true
      const start = performance.now()
      let settled = false, restartAt = start
      const switching = send({ op: 'set', id: 7, epoch: 2, settings: { ...settings, enabledAudioStream: 1 } })
      void switching.then(() => { settled = true }, () => { settled = true })
      await Promise.race([until(() => held.size === 1 && opening.reads >= 2), switching])
      const stale = held.values().next().value!, stalled = candidates[0]!, url = stalled.currentSrc
      check(!settled && candidates.length === 1 && stale.metadata.presentedFrames > 0 &&
        stalled.paused && stalled.currentTime === 0 && !opening.writes.length && first.isConnected,
      'A held initial callback moved a decoder')
      if (name === 'held-edit-retry') {
        host.setPagePaused(true)
        await new Promise<void>(resolve => setTimeout(resolve, 1150))
        check(!settled && candidates.length === 1 && audio.has(stalled), 'The hidden page replaced a decoder')
        restartAt = performance.now()
        host.setPagePaused(false)
      }
      await Promise.race([until(() => candidates.length === 2 && held.size === 1), switching])
      const next = candidates[1]!, [id, fresh] = [...held][0]!, rebuilt = performance.now()
      check(!settled && rebuilt - restartAt >= 990 && connected === baseline.connected + 2 &&
        cancelledFrames === baseline.cancelledFrames + 1 && createdUrls === baseline.createdUrls + 1 &&
        urls.has(url) && audio.size === 2 && audio.has(first) && audio.has(next) && !audio.has(stalled) &&
        !stalled.isConnected && !stalled.hasAttribute('src') && next.currentSrc === url &&
        next.paused && next.currentTime === 0 && next.isConnected && gain.volume === 0 &&
        fresh.metadata.presentedFrames > 0 && Math.abs(fresh.metadata.mediaTime - 1 / 6) < .00001 &&
        !opening.writes.length, 'Frozen replacement changed the URL, clock or graph ownership')
      stale.callback(stale.now, stale.metadata)
      await new Promise<void>(resolve => setTimeout(resolve, 30))
      check(!settled && first.isConnected && first.paused && first.currentTime === 0 && held.size === 1 &&
        picture(first).every((value, index) => value === source[index]), 'A late callback changed the committed picture')
      let changed = 0, failure: string | undefined, selected: VideoResult | undefined,
        timing: { elapsed: number; secondWait: number } | undefined
      if (name === 'held-edit-close' || name === 'held-edit-deadline') {
        const stopped = rejected(switching)
        if (name === 'held-edit-close') await send({ op: 'close', id: 7, epoch: 3 })
        failure = await stopped
        if (name === 'held-edit-close') {
          check(failure.includes('cancelled') && !urls.size && !audio.size && !first.isConnected,
            'Closing a frozen language change did not stop both graphs')
        } else {
          const stoppedAt = performance.now()
          timing = { elapsed: stoppedAt - start, secondWait: stoppedAt - rebuilt }
          check(failure.includes('first frame timed out') && failure.includes('replacedAtFrozenClock') &&
            timing.elapsed >= 14500 && timing.secondWait < 14500,
          'Unexpected frozen decoder deadline: ' + JSON.stringify({ ...timing, failure }))
        }
        fresh.callback(fresh.now, fresh.metadata)
      } else {
        const prototype = Object.getPrototypeOf(context) as OffscreenCanvasRenderingContext2D,
          readback = prototype.getImageData
        if (name === 'held-edit-mismatch')
          prototype.getImageData = function (this: OffscreenCanvasRenderingContext2D, ...args: Parameters<typeof readback>) {
            const result = readback.apply(this, args)
            if (!changed && result.width === 64 && result.height === 48) {
              result.data[result.data.length - 2] ^= 1
              changed++
            }
            return result
          }
        try {
          holdFrames = false
          frames.delete(id); held.delete(id)
          fresh.callback(fresh.now, name === 'held-edit-wrong-frame'
            ? { ...fresh.metadata, mediaTime: timeline.times[1]! / 1000 } : fresh.metadata)
          if (name === 'held-edit-retry') selected = await switching
          else {
            failure = await rejected(switching)
            check(name === 'held-edit-mismatch' ? changed === 1 && failure.includes('complete presented image')
              : failure.includes('lost its frozen opening picture'), 'The wrong sample or changed pixel was not rejected')
          }
        } finally { prototype.getImageData = readback }
      }
      let comparedBytes = 0
      if (name !== 'held-edit-close') {
        const active = selected ? next : first, other = selected ? first : next,
          state = await send({ op: 'inspect', id: 7, epoch: 2 }), after = picture(active)
        check(node.querySelector('video') === active && !other.isConnected && active.currentTime === 0 &&
          active.paused && !active.seeking && audio.has(active) && audio.size === 1 && urls.size === 1 &&
          state.snapshot?.enabledAudioStream === (selected ? 1 : 0) && state.snapshot.status === 'pause' &&
          state.snapshot.position === 0 && after.every((byte, index) => byte === source[index]),
        'The selected language, clock, or full picture was not preserved')
        if (selected) {
          const event = selected.events.find(value => value.type === 'frame')
          check(event?.type === 'frame' && event.pixels?.data.length === source.length &&
            event.pixels.data.every((byte, index) => byte === source[index]), 'The Layer received a different picture')
        }
        comparedBytes = after.length
      }
      check(!frames.size && !held.size && !opening.writes.length && candidates.length === 2 &&
        !document.querySelector('.video-parking'), 'A frozen decoder, clock assignment or callback survived')
      switchEvidence.push({ phase: name, failure, timing, selected: selected?.snapshot, changed, comparedBytes,
        writes: opening.writes, elapsed: performance.now() - start, stalled: stale.metadata, fresh: fresh.metadata,
        live: audio.size, retries: candidates.length - 1 })
    } else if (addressedOpening) {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.audioStreams !== 2 || Math.abs(timeline.times[0]! - 1000 / 6) > .001)
        throw new Error('Expected two real audio tracks and an initial one-sixth second edit')
      const settings = { ...defaultVideoSettings(), visible: true }
      await send({ op: 'open', id: 7, epoch: 1, name: 'edited.mp4', bytes, timeline, settings })
      await send({ op: 'pause', id: 7, epoch: 1 })
      const first = node.querySelector<HTMLVideoElement>('video')!,
        picture = (video: HTMLVideoElement) => {
          const context = new OffscreenCanvas(video.videoWidth, video.videoHeight).getContext('2d', { willReadFrequently: true })!
          context.drawImage(video, 0, 0)
          return context.getImageData(0, 0, video.videoWidth, video.videoHeight).data
        }, original = picture(first)
      check(first.currentTime === 0 && first.paused && original.length === 64 * 48 * 4,
        'The original decoder did not retain the zero clock and opening picture')
      holdFrames = true
      let committed = false
      const switching = send({ op: 'set', id: 7, epoch: 2, settings: { ...settings, enabledAudioStream: 1 } })
        .then(value => { committed = true; return value })
      await Promise.race([until(() => held.size === 1 && opening.reads >= 2), switching])
      check(!committed && !opening.writes.length && first.currentTime === 0 && first.isConnected &&
        audio.size === 2 && urls.size === 2, 'A partial index moved or retired the paused graph before presentation')
      const [id, heldFrame] = [...held.entries()][0]!
      check(heldFrame.metadata.presentedFrames > 0 && Math.abs(heldFrame.metadata.mediaTime - 1 / 6) < .00001,
        'The retained replacement callback did not present the opening picture')
      holdFrames = false
      held.delete(id); frames.delete(id)
      heldFrame.callback(heldFrame.now, heldFrame.metadata)
      const selected = await switching, second = node.querySelector<HTMLVideoElement>('video')!,
        replacement = picture(second)
      check(second !== first && second.paused && second.currentTime === 0 && !second.seeking &&
        !opening.writes.length && selected.snapshot?.enabledAudioStream === 1 && selected.snapshot.status === 'pause' &&
        selected.snapshot.position === 0 && replacement.length === original.length &&
        original.every((value, at) => value === replacement[at]) &&
        audio.size === 1 && urls.size === 1 && !frames.size, 'The switched decoder lost the exact clock, pixels or resource ownership')
      switchEvidence.push({ phase: 'initial-empty-edit', ...opening, writes: opening.writes.slice(), selected: selected.snapshot,
        presented: heldFrame.metadata, comparedBytes: original.length })
      // The same stopped clock must resolve differently when the game
      // explicitly chooses frame zero. Preserve both the picture and track.
      const covered: boolean[] = []
      if (name === 'switch-opening-retry') {
        const clock = Object.getOwnPropertyDescriptor(second, 'currentTime')!
        holdFrames = true
        Object.defineProperty(second, 'currentTime', { ...clock, set(value: number) {
          if (opening.writes.length === 1) holdFrames = false
          const cover = second.parentElement?.querySelector<HTMLCanvasElement>('.video-seek-picture'),
            pixels = cover?.getContext('2d')?.getImageData(0, 0, 64, 48).data
          covered.push(second.style.opacity === '0' && !!pixels && original.every((byte, i) => byte === pixels[i]))
          clock.set!.call(second, value)
        } })
      }
      const addressed = await send({ op: 'seek', id: 7, epoch: 3, frame: 0 }),
        frameWrites = opening.writes.slice(), addressedImage = picture(second)
      if (name === 'switch-opening-retry')
        check(frameWrites.length === 3 && frameWrites[1] === timeline.times[1]! / 1000 && frameWrites[2] === frameWrites[0] &&
          covered.length === 3 && covered.every(Boolean) && !held.size && !node.querySelector('.video-seek-picture') &&
          second.style.opacity === '1', 'Retry exposed the neighbouring picture ' + JSON.stringify({ frameWrites, covered }))
      check(frameWrites.length > 0 && Math.abs(frameWrites[0]! - opening.first) <= .000001 &&
        addressed.snapshot?.position === 167 && addressed.snapshot.enabledAudioStream === 1 &&
        addressed.snapshot.status === 'pause' && addressed.events.length === 1 && addressed.events[0]?.type === 'frame' &&
        Math.abs(second.currentTime - opening.first) <= .000001 && second.paused && !second.seeking &&
        original.every((value, at) => value === addressedImage[at]) && !frames.size,
      'Frame zero did not move from the initial edit to the first addressable picture')
      const repeated = await send({ op: 'seek', id: 7, epoch: 4, position: 0 }), repeatedImage = picture(second)
      check(repeated.snapshot?.position === 167 && repeated.snapshot.enabledAudioStream === 1 &&
        repeated.snapshot.status === 'pause' && Math.abs(second.currentTime - opening.first) <= .000001 &&
        second.paused && !second.seeking && original.every((value, at) => value === repeatedImage[at]) &&
        audio.size === 1 && urls.size === 1 && !frames.size,
      'Time zero changed the addressed picture or leaked a callback')
      switchEvidence.push({ phase: 'explicit-zero', ...opening, frameWrites, covered, frame: addressed.snapshot,
        time: repeated.snapshot, comparedBytes: original.length })
    } else if (name.startsWith('selection-')) {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.audioStreams !== 2) throw new Error('Expected two selectable audio tracks')
      const opening = name === 'selection-open-timeout', closing = name === 'selection-switch-close'
      const settings = { ...defaultVideoSettings(), mode: 1 as const, visible: true }
      const borrowed = { blob: new Blob([Uint8Array.from(bytes)], { type: 'video/mp4' }), buffered: false }
      const firstSerial = serial + 1
      const start = () => send({ op: 'open', id: 7, epoch: 1, name: 'held.mp4', bytes: borrowed, timeline, settings }, true)
      if (!opening) {
        await start()
        await send({ op: 'pause', id: 7, epoch: 1 })
      }
      const original = node.querySelector('video'), saved = original?.currentSrc
      const picture = (video: HTMLVideoElement) => {
        const context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
        context.drawImage(video, 0, 0)
        return context.getImageData(0, 0, 64, 48).data
      }
      const before = original && picture(original), read = Blob.prototype.arrayBuffer
      const deadline = controlDeadline()
      let release!: () => void, entered = false, returned = false
      const gate = new Promise<void>(resolve => { release = resolve })
      Blob.prototype.arrayBuffer = async function (this: Blob) {
        const result = await read.call(this)
        if (!entered && this.size === 8) {
          entered = true
          await gate
          returned = true
        }
        return result
      }
      try {
        const pending = rejected(opening ? start() :
          send({ op: 'set', id: 7, epoch: 2, settings: { ...settings, enabledAudioStream: 1 } }))
        await Promise.race([until(() => entered), pending])
        check(entered, 'Candidate did not read the real MP4 box header')
        const late = deadline.cross()
        if (closing) await send({ op: 'close', id: 7, epoch: 3 })
        else late()
        const error = await pending
        check(error.includes(closing ? 'cancelled' : '(selection)') && !returned && !releasedSources.length,
          'Wrong cancellation or an in-use movie file was released early: ' + error)
        if (!opening && !closing) {
          const state = await send({ op: 'inspect', id: 7, epoch: 2 })
          const after = picture(original!)
          check(node.querySelector('video') === original && original!.paused && original!.currentTime === 0 &&
            original!.currentSrc === saved && before!.every((value, at) => value === after[at]) &&
            state.snapshot?.status === 'pause' && state.snapshot.enabledAudioStream === 0 &&
            audio.size === 1 && urls.size === 1, 'Stalled selection displaced the original paused movie')
          await send({ op: 'close', id: 7, epoch: 3 })
        }
        check(!releasedSources.length && !audio.size && !urls.size && !frames.size,
          'An unfinished read must own just its borrowed file')
        release()
        await until(() => releasedSources.length > 0)
        late()
        check(returned && releasedSources.length === 1 && releasedSources[0] === firstSerial &&
          !audio.size && !urls.size && !node.querySelector('video'), 'Late metadata published a closed movie')
        switchEvidence.push({ phase: name, error, returned, released: releasedSources.length,
          comparedBytes: opening || closing ? 0 : before!.length })
      } finally {
        deadline.restore()
        Blob.prototype.arrayBuffer = read
        release()
      }
    } else if (name.startsWith('switch-batch')) {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.audioStreams !== 2 || timeline.videoStreams !== 1)
        throw new Error('Presentation order requires a numbered movie with two languages')
      const settings = { ...defaultVideoSettings(), mode: 1 as const, visible: true }
      await send({ op: 'open', id: 7, epoch: 1, name: 'numbered.mp4', bytes, timeline, settings })
      await send({ op: 'pause', id: 7, epoch: 1 })
      const first = node.querySelector('video')!, picture = (video: HTMLVideoElement) => {
        const context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
        context.drawImage(video, 0, 0)
        return context.getImageData(0, 0, 64, 48).data
      }, before = picture(first), request = HTMLVideoElement.prototype.requestVideoFrameCallback,
        schedule = PausableTimeouts.prototype.start
      const deadline = name === 'switch-batch-deadline' ? controlDeadline() : undefined
      let second: HTMLVideoElement | undefined, sibling: number | undefined, scheduled = false, submitted = false
      const seen: { old: boolean; parked: boolean; graphs: number; urls: number; time: number; frames: number }[] = []
      // Request another real callback for the very same presentation, after
      // the host request. Let the browser decide when the frame is submitted.
      HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
        const handle = request.call(this, (now, metadata) => {
          if (this === second) submitted = true
          callback(now, metadata)
        })
        if (this !== first && !second) {
          second = this
          sibling = originalRequest.call(this, (_now, metadata) => {
            sibling = undefined
            seen.push({ old: first.isConnected && node.querySelector('video') === first && first.paused,
              parked: !!this.closest('.video-parking') && !this.hasAttribute('data-video-id'),
              graphs: audio.size, urls: urls.size, time: metadata.mediaTime, frames: metadata.presentedFrames })
          })
        }
        return handle
      }
      // Freeze only the new task after the host has the real frame, so that
      // cancellation and a superseding clock are deterministic on every engine.
      PausableTimeouts.prototype.start = function (delay, expire) {
        if (delay === 0 && submitted && !scheduled) {
          scheduled = true
          if (deadline) deadline.cross() // deliver the commit task before the overdue timer
          else if (name !== 'switch-batch') host!.setRequestTimeoutsPaused(true)
        }
        return schedule.call(this, delay, expire)
      }
      try {
        const selection = send({ op: 'set', id: 7, epoch: 2, settings: { ...settings, enabledAudioStream: 1 } })
          .then(result => ({ result, error: '' }), error => ({ result: undefined, error: String(error) }))
        await Promise.race([until(() => scheduled && seen.length === 1), selection])
        const candidate = second as HTMLVideoElement | undefined
        if (!candidate || !scheduled || seen.length !== 1)
          throw new Error('Selected movie did not reach the real sibling presentation and commit task')
        const sample = seen[0]!
        check(sample.old && sample.parked && sample.graphs === 2 && sample.urls === 2 &&
          sample.frames > 0 && sample.time === 0, 'A frame callback observed a partially committed selection')
        if (name === 'switch-batch-close') await send({ op: 'close', id: 7, epoch: 3 })
        if (name === 'switch-batch-drift') {
          candidate.currentTime = 1
          await until(() => candidate.currentTime === 1 && !candidate.seeking && candidate.readyState >= 2)
          host.setRequestTimeoutsPaused(false)
        }
        const { result, error } = await selection
        if (name === 'switch-batch-close') {
          check(error.includes('cancelled') && !first.isConnected && !candidate.isConnected &&
            !audio.size && !urls.size && !frames.size, 'Closing waited for or published a queued handoff')
        } else {
          const moved = !!deadline || name === 'switch-batch-drift', current = moved ? first : candidate,
            retired = moved ? candidate : first, after = picture(current)
          check(deadline ? error.includes('(presentation)') : moved ? error.includes('lost the frozen video clock') :
            !error && result?.snapshot?.enabledAudioStream === 1 && result.snapshot.status === 'pause',
          'The stopped selection did not honor a change between presentation and commit')
          const state = await send({ op: 'inspect', id: 7, epoch: 2 })
          check(node.querySelector('video') === current && !retired.isConnected && current.paused &&
            current.currentTime === 0 && state.snapshot?.enabledAudioStream === (moved ? 0 : 1) &&
            before.every((value, at) => value === after[at]) && audio.size === 1 && urls.size === 1 && !frames.size,
          'The active language, clock, image or resource ownership changed after selection')
        }
        switchEvidence.push({ phase: name, sample, error, selected: result?.snapshot, audio: audio.size, urls: urls.size })
      } finally {
        deadline?.restore()
        PausableTimeouts.prototype.start = schedule
        HTMLVideoElement.prototype.requestVideoFrameCallback = request
        if (sibling !== undefined && second) originalCancel.call(second, sibling)
        host.setRequestTimeoutsPaused(false)
      }
    } else if (name === 'switch-audio-duration') {
      const timeline = await readVideoTimeline(bytes)
      if (!timeline || timeline.audioStreams !== 2 || timeline.videoStreams !== 1)
        throw new Error('Audio duration control requires one video and two real audio tracks')
      const settings = { ...defaultVideoSettings(), visible: true },
        opened = await send({ op: 'open', id: 7, epoch: 1, name: 'numbered.mp4', bytes, timeline, settings })
      await send({ op: 'pause', id: 7, epoch: 1 })
      const before = await send({ op: 'seek', id: 7, epoch: 1, position: 1000 }),
        first = node.querySelector<HTMLVideoElement>('video')!, oldDuration = first.duration,
        picture = (video: HTMLVideoElement) => {
          const context = new OffscreenCanvas(video.videoWidth, video.videoHeight).getContext('2d', { willReadFrequently: true })!
          context.drawImage(video, 0, 0)
          return context.getImageData(0, 0, video.videoWidth, video.videoHeight).data
        }, original = picture(first),
        selected = await send({ op: 'set', id: 7, epoch: 2, settings: { ...settings, enabledAudioStream: 1 } }),
        second = node.querySelector<HTMLVideoElement>('video')!, replacement = picture(second)
      check(second !== first && second.paused && selected.snapshot?.enabledAudioStream === 1 &&
        selected.snapshot.status === 'pause', 'A different audio tail prevented the paused language switch')
      check(Math.abs(second.duration - oldDuration - 0.005333) < 1e-9,
        'The controlled media durations did not differ')
      check(before.snapshot?.position === 1000 && selected.snapshot?.position === 1000 && second.currentTime === 1 &&
        before.snapshot.frame === selected.snapshot.frame && original.length === replacement.length &&
        original.every((value, at) => value === replacement[at]),
      'The selected language changed the exact stopped clock or complete real decoded image')
      check(opened.snapshot?.totalTime === Math.trunc(oldDuration * 1000) &&
        selected.snapshot?.totalTime === Math.trunc(second.duration * 1000) &&
        selected.snapshot.numberOfFrame === opened.snapshot.numberOfFrame &&
        selected.snapshot.numberOfFrame === timeline.times.length,
      'The public graph duration or last-frame boundary changed its established meaning')
      switchEvidence.push({ phase: 'different-audio-tail', oldDuration, selectedDuration: second.duration,
        before: before.snapshot, selected: selected.snapshot, comparedBytes: original.length })
      const last = await send({ op: 'seek', id: 7, epoch: 2, frame: timeline.times.length - 1 })
      check(last.snapshot?.frame === timeline.times.length - 1, 'The last real video frame became inaccessible')
      check((await rejected(send({ op: 'seek', id: 7, epoch: 2, frame: timeline.times.length }))).includes('outside'),
        'The audio tail invented an extra addressable video frame')
      const lastImage = picture(second), lastClock = second.currentTime,
        mismatch = await rejected(send({ op: 'set', id: 7, epoch: 3, settings }))
      check(mismatch.includes('Selected audio track changed the video presentation timeline'),
        'A different decoded video size was admitted as an audio-only change')
      const preserved = await send({ op: 'inspect', id: 7, epoch: 3 }), still = picture(second)
      check(node.querySelector('video') === second && second.paused && second.currentTime === lastClock &&
        preserved.snapshot?.enabledAudioStream === 1 && preserved.snapshot.frame === last.snapshot?.frame &&
        lastImage.length === still.length && lastImage.every((value, at) => value === still[at]) &&
        audio.size === 1 && urls.size === 1,
      'A rejected replacement lost the selected language, last image, clock or resource ownership')
      switchEvidence.push({ phase: 'dimension-rejected-at-last-frame', error: mismatch, snapshot: preserved.snapshot,
        comparedBytes: lastImage.length, clock: lastClock })
    } else if (name.startsWith('playback-pause-')) {
      const timeline = await readVideoTimeline(bytes)
      const pageReset = name === 'playback-pause-reset'
      check(timeline?.audioStreams === (pageReset ? 1 : 2), 'Unexpected playback pause soundtrack count')
      await send({ op: 'open', id: 7, epoch: 1, name: pageReset ? 'colors-sound.mp4' : 'numbered.mp4', bytes, timeline,
        settings: { ...defaultVideoSettings(), visible: true, mode: pageReset ? 1 : 0, loop: pageReset } })
      const video = node.querySelector('video')!
      await send({ op: 'play', id: 7, epoch: 1 })
      await until(() => !video.paused && video.currentTime > .05)
      if (name === 'playback-pause-clock') {
        let epoch = 1
        for (const op of ['pause', 'stop'] as const) {
          const gate = holdPause(video), plays = playClocks.length
          let beforeEvent = false
          const observe = (result: VideoResult) => {
            if (gate.frozen === undefined) beforeEvent = true
            return result.snapshot
          }
          const stopped = send({ op, id: 7, epoch: ++epoch }).then(observe)
          await until(() => gate.release !== undefined)
          const read = send({ op: 'inspect', id: 7, epoch }).then(observe)
          await until(() => video.currentTime > gate.requested! + .12)
          const pendingFrames = frames.size
          check(!beforeEvent && !video.paused && !pendingFrames && playClocks.length === plays,
            'Script observed an unsettled ' + op + ' clock or received a frame')
          gate.release!()
          const [snapshot, inspected] = await Promise.all([stopped, read])
          const frozen = gate.frozen ?? -1, position = Math.round(frozen * 1000)
          const evidence = { phase: op, requested: gate.requested, frozen, beforeEvent, pendingFrames, snapshot, inspected,
            actual: video.currentTime, pauseClocks: pauseClocks.slice() }
          check(!beforeEvent && video.paused && frozen > gate.requested! + .12 && video.currentTime === frozen &&
            snapshot?.status === op && inspected?.status === op && snapshot.position === position &&
            inspected.position === position && snapshot.frame === inspected.frame,
          'Script and decoder disagree at ' + JSON.stringify(evidence))
          switchEvidence.push(evidence)
          await send({ op: 'play', id: 7, epoch: ++epoch })
          check(playClocks.length === plays + 1 && playClocks[plays]?.position === frozen,
            'Play did not resume from the public stopped clock ' +
              JSON.stringify({ op, frozen, resumed: playClocks[plays]?.position, plays: playClocks.length - plays, pauseClocks }))
          await until(() => !video.paused && video.currentTime > frozen + .02)
        }
        const moving = video.currentTime, before = playClocks.length
        Object.defineProperty(video, 'pause', { configurable: true, value() {
          Reflect.deleteProperty(video, 'pause')
          throw new Error('explicit-pause-denied')
        } })
        const error = await rejected(send({ op: 'pause', id: 7, epoch: ++epoch }))
        const armed = frames.size, delivered = deliveredFrames
        await until(() => video.currentTime > moving + .12 && deliveredFrames > delivered)
        const current = await send({ op: 'inspect', id: 7, epoch })
        check(error.includes('explicit-pause-denied') && !video.paused && current.snapshot?.status === 'play' &&
          playClocks.length === before && armed === 1 && frames.size === 1,
        'Failed script pause lost frame delivery or restarted the decoder')
        switchEvidence.push({ phase: 'denied', armed, delivered: deliveredFrames - delivered,
          moving, clock: video.currentTime, error })
      } else if (name === 'playback-pause-boundary' || name === 'playback-pause-transfer' || name === 'playback-pause-retire') {
        const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
        const before = .2062616666665948, frozen = .3322980423331048, drift = .33351750066675784
        const pagePause = name !== 'playback-pause-boundary', retiring = name === 'playback-pause-retire'
        const plays = playClocks.length, writes: number[] = []
        if (!timeline || videoFrameAt(timeline, frozen * 1000) !== 3 || videoFrameAt(timeline, drift * 1000) !== 4)
          throw new Error('Expected a sample boundary at one third of a second')
        // Reproduce the three archived clock readings. Pause, the exact
        // corrective seek and playback after the seek are all native.
        let reading = before, pausedAt: number | undefined, replied = false
        Object.defineProperty(video, 'currentTime', { configurable: true,
          get() { return reading },
          set(value: number) {
            writes.push(value)
            Reflect.deleteProperty(video, 'currentTime')
            if (pagePause) Object.defineProperty(video, 'seeking', { configurable: true, get: () => true })
            clock.set!.call(video, value)
          } })
        video.addEventListener('pause', () => {
          pausedAt = clock.get!.call(video)
          reading = frozen
          window.setTimeout(() => { reading = drift }, 0)
        }, { once: true })
        if (pagePause) {
          host.setPagePaused(true)
          await until(() => writes.length > 0)
        }
        const command = pagePause ? 'pause' : 'stop'
        const stopped = send({ op: command, id: 7, epoch: 2 }).then(result => { replied = true; return result })
        const inspecting = send({ op: 'inspect', id: 7, epoch: 2 })
        if (pagePause) {
          // Both requests have reached the host before the seek can finish.
          await send({ op: 'pauseAll', paused: true })
          host.setPagePaused(false)
          await send({ op: 'pauseAll', paused: false })
          check(!replied && video.seeking && video.paused && !frames.size && playClocks.length === plays,
            'Page resume overtook the shared pause correction')
        }
        check(writes.length <= 1, 'Duplicate pause correction')
        if (retiring) {
          const cancelled = Promise.all([rejected(stopped), rejected(inspecting)])
          await send({ op: 'close', id: 7, epoch: 3 })
          Reflect.deleteProperty(video, 'seeking')
          const failures = await cancelled
          check(failures.every(error => error.includes('cancel')) && !video.isConnected &&
            !frames.size && !urls.size && !audio.size && playClocks.length === plays,
          'Close during a pause correction left a live decoder ' + JSON.stringify(failures))
          switchEvidence.push({ phase: name, failures, writes, pausedAt })
        } else {
          if (pagePause) Reflect.deleteProperty(video, 'seeking')
          const [{ snapshot }, { snapshot: read }] = await Promise.all([stopped, inspecting])
          const actual = video.currentTime
          const evidence = { phase: name, before, frozen, drift, pausedAt, writes, snapshot, read, actual, pauseClocks }
          check(writes.length === 1 && writes[0] === frozen && pausedAt !== undefined &&
            video.paused && !video.seeking && Math.abs(actual - frozen) <= 1e-6 &&
            snapshot?.status === command && snapshot.position === 332 && snapshot.frame === 4 &&
            read?.status === command && read.position === 332 && read.frame === 4 && !frames.size,
          'Playback correction lost the pause clock ' + JSON.stringify(evidence))
          await send({ op: 'play', id: 7, epoch: 3 })
          check(playClocks.length === plays + 1 && playClocks[plays]?.position === actual,
            'Resume lost the corrected position ' + JSON.stringify(evidence))
          await until(() => !video.paused && video.currentTime > actual + .02)
          switchEvidence.push(evidence)
        }
      } else if (name === 'playback-pause-reset') {
        // Tests 459, WebKit 1/8. The native pause event was followed by
        // an unrequested zero timeupdate after the 32 ms check had finished.
        const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
        const before = .09460004166666636, frozen = .09597595833332662
        for (const phase of ['timeupdate', 'silent', 'rewind'] as const) {
          await until(() => !video.paused && video.currentTime > .16)
          const plays = playClocks.length, writes: number[] = []
          let reading: number | undefined = before
          Object.defineProperty(video, 'currentTime', { configurable: true,
            get() { return reading ?? clock.get!.call(video) },
            set(value: number) {
              writes.push(value)
              reading = undefined
              clock.set!.call(video, value)
            } })
          video.addEventListener('pause', () => { reading = frozen }, { once: true })
          host.setPagePaused(true)
          const settled = await send({ op: 'inspect', id: 7, epoch: 1 })
          check(video.paused && !video.seeking && !frames.size && !writes.length &&
            settled.snapshot?.position === 96 && settled.snapshot.status === 'play',
          'The suspended movie did not confirm its pause position')
          if (phase === 'rewind') {
            // A genuine script rewind must retire the suspended position
            // before the browser can publish the same zero timeupdate.
            await send({ op: 'rewind', id: 7, epoch: 2, silent: true })
          } else reading = 0
          const expected = phase === 'rewind' ? 0 : frozen
          if (phase !== 'silent') {
            video.dispatchEvent(new Event('timeupdate'))
            video.dispatchEvent(new Event('timeupdate'))
            const read = await send({ op: 'inspect', id: 7, epoch: phase === 'rewind' ? 2 : 1 })
            check(video.paused && !video.seeking && Math.abs(video.currentTime - expected) <= 1e-6 &&
              read.snapshot?.position === Math.round(expected * 1000) && !frames.size && playClocks.length === plays,
            'Suspended movie exposed an unexpected clock ' + JSON.stringify({ phase, read, writes, pauseClocks }))
          }
          host.setPagePaused(false)
          await until(() => playClocks.length > plays && !video.paused && video.currentTime > expected + .02)
          Reflect.deleteProperty(video, 'currentTime')
          const resumed = playClocks[plays]!.position
          const evidence = { phase, writes, resumed, plays: playClocks.length - plays, position: settled.snapshot?.position }
          check(writes.length === 1 && writes[0] === expected && evidence.plays === 1 && Math.abs(resumed - expected) <= 1e-6,
            'Incorrect page resume ' + JSON.stringify({ evidence, pauseClocks }))
          switchEvidence.push(evidence)
        }
      } else if (name === 'playback-pause-page') {
        for (const phase of ['resume', 'explicit-pause'] as const) {
          const gate = holdPause(video), before = playClocks.length
          host.setPagePaused(true)
          await send({ op: 'pauseAll', paused: true })
          const explicit = phase === 'explicit-pause' ? send({ op: 'pause', id: 7, epoch: 2 }) : undefined
          // The second pauseAll also orders the explicit command before the
          // visibility change without waiting for its held clock.
          await send({ op: 'pauseAll', paused: false })
          host.setPagePaused(false)
          host.activate()
          await until(() => gate.release !== undefined && video.currentTime > gate.requested! + .12)
          check(playClocks.length === before && !frames.size && !video.paused,
            'A resume or activation overtook the pending page pause')
          gate.release!()
          if (explicit) await explicit
          else await until(() => playClocks.length > before)
          const state = await send({ op: 'inspect', id: 7, epoch: explicit ? 2 : 1 })
          const plays = playClocks.length - before, frozen = gate.frozen ?? -1
          const evidence = { phase, plays, frozen, requested: gate.requested, snapshot: state.snapshot }
          check(frozen > gate.requested! + .12 && (explicit
            ? plays === 0 && video.paused && state.snapshot?.status === 'pause' &&
              state.snapshot.position === Math.round(frozen * 1000)
            : plays === 1 && playClocks[before]?.position === frozen && state.snapshot?.status === 'play'),
          'Page and script pause disagreed ' + JSON.stringify(evidence))
          if (!explicit) await until(() => !video.paused && video.currentTime > frozen + .02)
          switchEvidence.push(evidence)
        }
      } else if (name.endsWith('-regression')) {
        const inspected = name === 'playback-pause-observed-regression'
        const picture = name === 'playback-pause-video-regression' || inspected, early = name === 'playback-pause-early-regression'
        const frozen = early ? 2.007 : picture ? 1.2656952083334545 : 1.163063666666858
        const fallback = early ? 2 : inspected ? 1.014710959 : picture ? 1.007514124 : 1
        const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
        const outgoing: number[] = [], incoming: number[] = [], plays = playClocks.length
        let nativePause: number | undefined, staleReads = 0, stale = early || inspected
        if (early) await send({ op: 'seek', id: 7, epoch: 1, position: 2000 })
        await until(() => !video.paused && !video.seeking && video.currentTime > (early ? 2 : 1.05))
        // Control the playing and pause readings on either side of a real
        // native pause. The early regression has already happened when
        // the pause listener runs. Let the decoder perform every seek.
        if (inspected) {
          Object.defineProperty(video, 'currentTime', { ...clock, get: () => 1.261 })
          const result = await send({ op: 'inspect', id: 7, epoch: 1 })
          check(result.snapshot?.position === 1261, 'Missing the last position reported to the script')
        }
        Object.defineProperty(video, 'currentTime', { ...clock, get: () => early || inspected ? frozen : fallback })
        video.addEventListener('pause', () => {
          nativePause = clock.get!.call(video)
          Object.defineProperty(video, 'currentTime', { configurable: true,
            get() { if (stale) staleReads++; return stale ? fallback : frozen },
            set(value: number) {
              outgoing.push(value)
              Reflect.deleteProperty(video, 'currentTime')
              clock.set!.call(video, value)
            } })
          if (!early) setTimeout(() => { stale = true }, 0)
        }, { once: true })
        prepareCandidate = element => {
          Object.defineProperty(element, 'currentTime', { ...clock, set(value: number) {
            incoming.push(value)
            clock.set!.call(element, value)
          } })
        }
        const selected = await send({ op: 'set', id: 7, epoch: 2, settings: { ...defaultVideoSettings(), visible: true,
          enabledVideoStream: picture ? 1 : 0, enabledAudioStream: picture ? 0 : 1 } })
        const next = node.querySelector('video')!, resumed = playClocks[plays]
        const evidence = { phase: name, frozen, fallback, staleReads, nativePause, outgoing, incoming,
          resumed: resumed?.position, width: next.videoWidth, status: selected.snapshot?.status }
        check(nativePause !== undefined && staleReads > 0 && outgoing.length === 1 && outgoing[0] === frozen &&
          incoming.at(-1) === frozen && resumed?.element === next && Math.abs(resumed.position - frozen) <= 1e-6 &&
          playClocks.length === plays + 1 && !video.isConnected && next !== video && next.videoWidth === (picture ? 80 : 64) &&
          selected.snapshot?.status === 'play' && selected.snapshot.enabledVideoStream === (picture ? 1 : 0) &&
          selected.snapshot.enabledAudioStream === (picture ? 0 : 1) && audio.size === 1 && urls.size === 1,
        'The playing switch reused a regressed clock ' + JSON.stringify(evidence))
        await until(() => !next.paused && next.currentTime > frozen + .02)
        switchEvidence.push(evidence)
      } else if (name === 'playback-pause-selection-deadline') {
        const gate = holdPause(video), plays = playClocks.length
        const pause = send({ op: 'pause', id: 7, epoch: 2 })
        await Promise.race([until(() => !!gate.release), pause])
        const deadline = controlDeadline()
        try {
          const selection = rejected(send({ op: 'set', id: 7, epoch: 3,
            settings: { ...defaultVideoSettings(), visible: true, enabledAudioStream: 1 } }))
          // Order the set ahead of this reply without joining the pause.
          await send({ op: 'pauseAll', paused: false })
          const expire = deadline.cross()
          expire()
          const error = await selection
          check(error.includes('(pending)') && !video.paused && gate.frozen === undefined &&
            connected === 1 && urls.size === 1 && !frames.size, 'Timed-out selection disturbed an earlier pause: ' + error)
          gate.release!()
          const stopped = await pause, inspected = await send({ op: 'inspect', id: 7, epoch: 2 })
          expire()
          const position = Math.round((gate.frozen ?? -1) * 1000)
          check(stopped.snapshot?.status === 'pause' && stopped.snapshot.position === position &&
            inspected.snapshot?.status === 'pause' && inspected.snapshot.position === position &&
            inspected.snapshot.enabledAudioStream === 0 && node.querySelector('video') === video &&
            video.paused && connected === 1 && audio.has(video) && urls.size === 1 && playClocks.length === plays,
          'A late pause installed or restarted the expired language change')
          switchEvidence.push({ phase: name, error, position, snapshot: inspected.snapshot })
        } finally { deadline.restore() }
      } else if (name === 'playback-pause-handoff') {
        const settings = { ...defaultVideoSettings(), visible: true }, before = playClocks.length
        prepareCandidate = () => { holdFrames = true }
        const switching = rejected(send({ op: 'set', id: 7, epoch: 2,
          settings: { ...settings, enabledAudioStream: 1 } }))
        await until(() => held.size === 1 && connected === 2 && video.paused)
        const late = held.values().next().value!, frozen = video.currentTime
        holdFrames = false
        const moved = await send({ op: 'set', id: 7, epoch: 2, settings: { ...settings, left: 3 } })
        const error = await switching
        late.callback(late.now, late.metadata)
        await until(() => !video.paused && video.currentTime > frozen + .02)
        const plays = playClocks.slice(before)
        check(error.includes('cancelled') && plays.length === 1 && plays[0]!.element === video &&
          plays[0]!.position === frozen && moved.snapshot?.status === 'play' && moved.snapshot.left === 3 &&
          moved.snapshot.enabledAudioStream === 0 && node.querySelector('video') === video &&
          !held.size && audio.size === 1 && urls.size === 1,
        'A withdrawn language change interrupted playback or competed with the newer geometry')
        switchEvidence.push({ phase: 'moved', plays: plays.length, frozen, snapshot: moved.snapshot, error })
      } else {
        const gate = holdPause(video), before = playClocks.length
        const stop = rejected(send({ op: 'stop', id: 7, epoch: 2 }))
        await until(() => gate.release !== undefined)
        const read = rejected(send({ op: 'inspect', id: 7, epoch: 2 }))
        await until(() => video.currentTime > gate.requested! + .12)
        await send({ op: 'close', id: 7, epoch: 3 })
        const errors = await Promise.all([stop, read])
        gate.release!()
        await send({ op: 'pauseAll', paused: false })
        const cancelled = errors.filter(error => error.includes('Video pause cancelled')).length
        const plays = playClocks.length - before
        check(cancelled === 2 && !plays && !audio.size && !urls.size && !frames.size && !video.isConnected,
          'Closing during Stop left a decoder or pending clock ' + JSON.stringify(errors))
        switchEvidence.push({ phase: 'closed', cancelled, plays })
      }
    } else if (name === 'switch-microsecond-clock') {
      const timeline = await readVideoTimeline(bytes), frozen = 4.027626
      // An edit list subtracts the DTS lead-in after converting to double
      // milliseconds. Require the unique four-second picture and verify
      // both actual clocks are in it before substituting the archived clock.
      if (!timeline || timeline.audioStreams !== 2 || videoPresentedFrameAt(timeline, 4000) !== 48 ||
          videoFrameAt(timeline, 4027) !== 48 || videoFrameAt(timeline, frozen * 1000) !== 48)
        throw new Error('Expected the numbered bilingual movie at four seconds ' + JSON.stringify({
          audio: timeline?.audioStreams, times: timeline?.times.slice(47, 50) }))
      const settings = { ...defaultVideoSettings(), mode: 1 as const, visible: true }
      await send({ op: 'open', id: 7, epoch: 1, name: 'numbered.mp4', bytes, timeline, settings })
      await send({ op: 'pause', id: 7, epoch: 1 })
      const before = await send({ op: 'seek', id: 7, epoch: 1, position: 4027 }),
        old = node.querySelector('video')!, event = before.events[0],
        pixels = event?.type === 'frame' && event.pixels?.data, actual = old.currentTime
      if (!pixels || pixels.length !== 12288 || !pixels.some(value => value !== 0) ||
          !old.paused || old.seeking || Math.abs(actual - 4.027) > .000001)
        throw new Error('Missing the original paused picture')
      // Supply only the outgoing clock from the Chromium recording within
      // the same picture. All input bytes, candidate clocks, submissions,
      // decoded pixels and both audio connections are real host operations.
      const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!,
        writes: number[] = [], arrivals: number[] = []
      Object.defineProperty(old, 'currentTime', { configurable: true, get: () => frozen })
      prepareCandidate = video => {
        Object.defineProperty(video, 'currentTime', { configurable: true,
          get: () => clock.get!.call(video),
          set(value: number) { writes.push(value); clock.set!.call(video, value) } })
        video.addEventListener('seeked', () => arrivals.push(video.currentTime))
      }
      const selected = await send({ op: 'set', id: 7, epoch: 2, settings: { ...settings, enabledAudioStream: 1 } }),
        next = node.querySelector('video')!, stopped = next.currentTime, request = writes.at(-1)!,
        frame = selected.events[0], image = frame?.type === 'frame' && frame.pixels?.data
      const result = { phase: name, actual, frozen, writes, arrivals, stopped, comparedBytes: pixels.length,
        samples: timeline.times.slice(47, 50) }
      check(request > frozen && request - frozen <= frozen * Number.EPSILON && Math.trunc(request * 1e6) === 4027626 &&
        writes.filter(value => value > 4).length === 1 && [request, frozen, 4.027625].includes(stopped) &&
        next !== old && !old.isConnected && next.paused && !next.seeking && !frames.size &&
        selected.snapshot?.position === 4028 && selected.snapshot.status === 'pause' &&
        selected.snapshot.enabledAudioStream === 1 && audio.size === 1 && urls.size === 1 &&
        image && image.length === pixels.length && pixels.every((value, index) => value === image[index]),
      'The selected track did not preserve the frozen microsecond and picture ' + JSON.stringify(result))
      switchEvidence.push(result)
    } else if (name === 'switch-pause-clock') {
      const timeline = await readVideoTimeline(bytes)
      check(timeline?.audioStreams === 2, 'Track switch fixture requires two real audio streams')
      const settings = { ...defaultVideoSettings(), visible: true },
        opened = await send({ op: 'open', id: 7, epoch: 1, name: 'numbered.mp4', bytes, timeline, settings })
      check(opened.snapshot?.enabledAudioStream === 0, 'Initial track was not selected')
      await send({ op: 'seek', id: 7, epoch: 1, position: 2000 })
      await send({ op: 'play', id: 7, epoch: 1 })
      const first = node.querySelector('video')!
      await until(() => !first.paused && first.currentTime > 2.02)
      const gate = holdPause(first)
      let completed = false, rejection: string | undefined
      const switching = send({ op: 'set', id: 7, epoch: 2,
        settings: { ...settings, enabledAudioStream: 1 } })
      void switching.then(() => { completed = true }, error => { completed = true; rejection = String(error) })
      await until(() => gate.release !== undefined)
      await until(() => first.currentTime > gate.requested! + .12)
      check(!completed && connected === 1 && !first.paused,
        'Replacement started before the original graph actually paused')
      gate.release!()
      // Hold the replacement's advertised range short of the real stopped
      // clock, then expose the native index without a synthetic media event.
      await until(() => completed || partialIndex.reads >= 4)
      const frozen = gate.frozen ?? -1
      const partial = { completed, rejection, requested: gate.requested, frozen, pauseClocks: pauseClocks.slice(),
        paused: first.paused, time: first.currentTime, old: node.querySelector('video[data-video-id="7"]') === first,
        candidateTime: partialIndex.element?.currentTime, candidatePaused: partialIndex.element?.paused,
        reads: partialIndex.reads, presented: partialIndex.presented, connected, frames: frames.size }
      check(!completed && partial.paused && partial.time === frozen && frozen >= 2 && partial.old,
        'The original graph changed while the candidate index was incomplete ' + JSON.stringify(partial))
      Reflect.deleteProperty(partialIndex.element!, 'seekable')
      const selected = await switching, second = node.querySelector('video')!,
        resumed = playClocks.find((entry) => entry.element === second)
      check(second !== first && selected.snapshot?.enabledAudioStream === 1 && selected.snapshot.status === 'play',
        'Selected track was not committed as playing')
      check(frozen > gate.requested! + .12 && resumed?.position === frozen,
        'The selected graph lost the actual stopped position ' + JSON.stringify({ frozen, resumed: resumed?.position, pauseClocks }))
      await until(() => !second.paused && second.currentTime > frozen + .02)
      switchEvidence.push({ phase: 'actual-pause-before-handoff', requested: gate.requested, frozen,
        resumed: resumed?.position, partialRangeEnd: 1.510667, partialRangeReads: partialIndex.reads,
        selected: selected.snapshot, connected, partial })

      // A later explicit pause owns this same decoder. The cancelled handoff
      // cannot restart it when its older pause completion is finally released.
      const cancelled = holdPause(second)
      const older = rejected(send({ op: 'set', id: 7, epoch: 3, settings }))
      await until(() => cancelled.release !== undefined)
      const playsBefore = playClocks.length
      const paused = await send({ op: 'pause', id: 7, epoch: 4 })
      check(cancelled.frozen !== undefined && paused.snapshot?.position === Math.round(cancelled.frozen * 1000),
        'A superseding pause replied before its stopped position ' +
          JSON.stringify({ frozen: cancelled.frozen, snapshot: paused.snapshot }))
      check((await older).includes('cancelled'), 'A newer pause did not cancel the old handoff')
      cancelled.release!()
      const stopped = await send({ op: 'inspect', id: 7, epoch: 4 })
      check(stopped.snapshot?.status === 'pause' && second.paused && playClocks.length === playsBefore && connected === 2,
        'A stale handoff resumed playback or allocated a replacement after the newer pause')
      switchEvidence.push({ phase: 'newer-pause-wins', snapshot: stopped.snapshot, connected })

      // Failure after the stopped clock was acquired restores the original
      // selected track at that clock, without seeking it to the request time.
      await send({ op: 'play', id: 7, epoch: 5 })
      await until(() => !second.paused && second.currentTime > stopped.snapshot!.position / 1000 + .02)
      let rollbackClock = -1
      second.addEventListener('pause', () => { rollbackClock = second.currentTime }, { once: true })
      const rollbackStart = playClocks.length
      failAudioConnect = true
      check((await rejected(send({ op: 'set', id: 7, epoch: 6, settings }))).includes('selected-audio-connect'),
        'The controlled replacement failure was lost')
      const rollback = playClocks.slice(rollbackStart)
      check(rollback.length === 1 && rollback[0]!.element === second && rollback[0]!.position === rollbackClock,
        'Rollback restarted the old graph from a different clock ' + JSON.stringify({
          rollbackClock, attempts: rollback.map(entry => ({ same: entry.element === second, clock: entry.position })),
          currentTime: second.currentTime, paused: second.paused, connected,
        }))
      await until(() => !second.paused && second.currentTime > rollbackClock + .02)
      const restored = await send({ op: 'inspect', id: 7, epoch: 6 })
      check(restored.snapshot?.enabledAudioStream === 1 && restored.snapshot.status === 'play' && connected === 2,
        'Rollback lost the original selected stream')
      switchEvidence.push({ phase: 'rollback-from-stopped-clock', clock: rollbackClock, snapshot: restored.snapshot })
      const movingClock = second.currentTime, movingPlays = playClocks.length
      Object.defineProperty(second, 'pause', { configurable: true, value() {
        delete (second as unknown as { pause?: unknown }).pause
        throw new Error('selected-pause-not-completed')
      } })
      check((await rejected(send({ op: 'set', id: 7, epoch: 7, settings }))).includes('selected-pause-not-completed'),
        'An unsuccessful pause was treated as a frozen clock')
      const movingRollback = playClocks.slice(movingPlays)
      check(movingRollback.length === 1 && movingRollback[0]!.element === second &&
        movingRollback[0]!.position >= movingClock && !second.paused && connected === 2,
      'Rollback rewound or replaced an old graph that never stopped')
      await until(() => second.currentTime > movingRollback[0]!.position + .02)
      switchEvidence.push({ phase: 'rollback-still-moving', before: movingClock,
        resumed: movingRollback[0]!.position, after: second.currentTime })
      const interrupted = rejected(send({ op: 'set', id: 7, epoch: 8, settings }))
      await until(() => connected === 3 && partialIndex.reads >= 2)
      await send({ op: 'pause', id: 7, epoch: 9 })
      check((await interrupted).includes('cancelled'), 'Pausing did not cancel the pending range wait')
      const kept = await send({ op: 'inspect', id: 7, epoch: 9 })
      check(node.querySelector('video[data-video-id="7"]') === second && second.paused &&
        kept.snapshot?.enabledAudioStream === 1 && kept.snapshot.status === 'pause' &&
        audio.size === 1 && urls.size === 1, 'Cancelled range wait lost the original paused decoder')
      switchEvidence.push({ phase: 'cancel-partial-index', snapshot: kept.snapshot })
    } else if (name === 'prepare-late-layer') {
      const timeline = await readVideoTimeline(bytes), id = 7
      check(timeline?.times.length === 18 && timeline.audioStreams === 0, 'Expected the silent three-colour clip')
      await send({ op: 'open', id, epoch: 1, name: 'colors.mp4', bytes, timeline,
        settings: { ...defaultVideoSettings(), mode: 1 } })
      const video = node.querySelector('video')!
      await send({ op: 'pause', id, epoch: 2 })
      await send({ op: 'rewind', silent: true, id, epoch: 3 })
      await send({ op: 'prepare', token: 8, id, epoch: 3 })
      const ctx = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
      const picture = () => {
        ctx.drawImage(video, 0, 0)
        return ctx.getImageData(0, 0, 64, 48).data
      }
      const red = picture(), writes: number[] = [], delivered: number[] = []
      check(red[0]! > 220 && red[1]! < 30, 'The opening should be red')
      const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
      Object.defineProperty(video, 'currentTime', { configurable: true, get: () => clock.get!.call(video),
        set(value: number) { writes.push(value); clock.set!.call(video, value) } })
      traceOpening = (event, handle, metadata) => {
        if (event === 'delivered' && metadata) delivered.push(metadata.presentedFrames)
        if (openingTrace.length < 128) openingTrace.push({ event, handle, clock: video.currentTime,
          seeking: video.seeking, counter: metadata?.presentedFrames, mediaTime: metadata?.mediaTime })
      }
      // Let playback move to green before handing the host its first
      // genuine callback. Never change the clock, metadata or readback.
      holdFrames = holdReceipt = true
      const play = await send({ op: 'play', id, epoch: 4 })
      await until(() => held.size === 1 && video.currentTime >= .55)
      const delayed = video.currentTime, green = picture()
      check(play.snapshot?.status === 'play' && green[1]! > 220 && green[0]! < 30 && !heldReceipts.length,
        'The decoder did not reach green before the first delivery')
      const [key, first] = held.entries().next().value!
      held.delete(key)
      frames.delete(key)
      holdFrames = false
      first.callback(first.now, first.metadata)
      await until(() => writes.length > 0 || heldReceipts.length > 0)
      check(writes.length === 1 && writes[0] === 0, 'The late Prepare did not request the opening exactly once')
      first.callback(first.now, first.metadata)
      await until(() => heldReceipts.length === 1)
      const { serial: receipt, event } = heldReceipts.shift()!
      check(event.epoch === 4 && event.prepareToken === 8 && event.snapshot.status === 'play' &&
        event.callbackFrame! >= 0 && event.callbackFrame! < 6 && event.deferredPeriod &&
        delivered.some(count => count > first.metadata.presentedFrames) && writes.length === 1 &&
        event.pixels?.data.length === red.length && red.every((value, i) => event.pixels!.data[i] === value),
      'The late or duplicate callback replaced the opening Layer')
      const retry = writes.slice()
      await send({ op: 'pause', id, epoch: 5 })
      const restored = await send({ op: 'rewind', silent: true, id, epoch: 6 })
      await send({ op: 'prepare', token: 0, id, epoch: 6 })
      await send({ op: 'frameDone', id, epoch: 4, token: receipt })
      channel.port2.postMessage({ type: 'ack', serial: receipt } satisfies VideoMessage)
      const final = picture()
      check(!heldReceipts.length && !restored.events.length && restored.snapshot?.position === 0 &&
        restored.snapshot.status === 'pause' && video.paused && red.every((value, i) => final[i] === value),
      'The silent Prepare rewind changed the opening')
      switchEvidence.push({ phase: name, retry, delayed, delivered, first: first.metadata, frame: event.callbackFrame,
        comparedBytes: red.length, restored: restored.snapshot })
    } else if (tailCase) {
      const timeline = await readVideoTimeline(bytes), id = 7, epoch = 1
      check(timeline?.times.length === 18, 'Tail probe requires the real 18-picture timeline')
      await send({ op: 'open', id, epoch, name: 'colors.mp4', bytes, timeline,
        settings: { ...defaultVideoSettings(), mode: 1 } })
      const video = node.querySelector('video')!
      let ended = false
      video.addEventListener('ended', () => { ended = true }, { once: true })
      const ack = (serial: number) => channel.port2.postMessage({ type: 'ack', serial } satisfies VideoMessage)
      await send({ op: 'period', id, epoch, frame: 17 })
      holdReceipt = true
      await send({ op: 'play', id, epoch })
      await until(() => heldReceipts.length === 1)
      const first = heldReceipts.shift()!
      check(first.event.callbackFrame! < 17, 'No earlier Layer frame before the last cue')
      holdReceipt = false
      if (name === 'cue-tail-rearm') holdFrames = true
      await send({ op: 'frameDone', id, epoch, token: first.serial })
      if (name !== 'cue-tail-receipt') ack(first.serial)
      if (name === 'cue-tail-rearm') {
        await until(() => held.size === 1)
        const [key, old] = held.entries().next().value!
        holdFrames = false
        await until(() => !held.has(key))
        check(!video.ended && !video.paused, 'A stalled playback request was not renewed while moving')
        old.callback(old.now, old.metadata)
      }
      await until(() => ended)
      check(video.ended && !cueEvents.some(event => event.type === 'ended' || event.type === 'period'),
        'Natural EOF overtook the terminal callback')
      if (name === 'cue-tail-receipt') ack(first.serial)
      const suppressed = holdTail && name !== 'cue-tail-late'
      let current = epoch
      if (holdTail) {
        await until(() => held.size === 1)
        const [key, real] = held.entries().next().value!
        check(videoPresentedFrameAt(timeline!, real.metadata.mediaTime * 1000) === 17, 'Wrong held presentation')
        if (name === 'cue-tail-absent') await until(() => cueEvents.some(event => event.type === 'ended'))
        else if (name === 'cue-tail-stop') await send({ op: 'stop', id, epoch: ++current })
        else if (name === 'cue-tail-page') {
          host.setPagePaused(true)
          await until(() => cueEvents.some(event => event.type === 'ended'))
          host.setPagePaused(false)
          check(video.paused && video.ended, 'Page resume restarted a finished movie')
        } else if (name === 'cue-tail-seek') {
          await send({ op: 'seek', id, epoch: ++current, frame: 0 })
          await send({ op: 'pause', id, epoch: ++current })
          check(video.paused && !video.ended && video.currentTime < .5, 'A newer seek did not own the decoder')
        }
        if (suppressed) check(!held.has(key), 'Stop or EOF retained a stale callback')
        else { held.delete(key); frames.delete(key) }
        // Forward the genuine callback, including after cancellation.
        real.callback(real.now, real.metadata)
      }
      if (!suppressed) {
        await until(() => heldReceipts.length > 0)
        const last = heldReceipts.shift()!, image = last.event.pixels
        check(last.event.callbackFrame === 17 && last.event.deliveryToken === last.serial &&
          last.event.snapshot.status === 'play' && !cueEvents.some(event => event.type === 'ended'),
        'The real Layer callback did not precede EOF')
        check(image?.width === 64 && image.height === 48 && image.data[(24 * 64 + 32) * 4 + 2]! > 200,
          'The callback did not receive the final blue image')
        const take = () => send({ op: 'periodTake', id, epoch, frame: last.event.callbackFrame! })
        check((await take()).events.filter(event => event.type === 'period' && event.reason === 1).length === 1 &&
          !(await take()).events.length, 'Missing or repeated final scene cue')
        await send({ op: 'frameDone', id, epoch, token: last.serial })
        await until(() => cueEvents.some(event => event.type === 'ended'))
        ack(last.serial)
      }
      const stopped = await send({ op: 'inspect', id, epoch: current })
      const terminal = cueEvents.filter(event => event.type === 'frame' && event.callbackFrame === 17).length
      const expected = name === 'cue-tail-seek' ? 'pause' : 'stop'
      check(terminal === (suppressed ? 0 : 1) && !heldReceipts.length && stopped.snapshot?.status === expected &&
        stopped.snapshot.periodEventFrame === (suppressed ? 17 : -1), 'Stale, missing or repeated terminal frame')
      check(cueEvents.filter(event => event.type === 'ended').length === (current === epoch ? 1 : 0),
        'A retired playback epoch still posted EOF')
      cueEvidence.push({ phase: name, terminal, cancelledFrames, stopped: stopped.snapshot,
        events: cueEvents.map(event => event.type === 'frame' ? event.callbackFrame : event.type) })
    } else if (name === 'cue-callback-barrier') {
      const timeline = await readVideoTimeline(bytes)
      check(timeline?.times.length === 18, 'Cue probe requires the actual 18-frame MP4 timeline')
      const openCue = (epoch: number, mode: 0 | 1 | 2) => send({ op: 'open', id: 7, epoch,
        name: 'colors.mp4', bytes, timeline,
        settings: { ...defaultVideoSettings(), mode, visible: true } })
      await openCue(1, 2)
      await send({ op: 'period', id: 7, epoch: 1, frame: 2 })
      holdReceipt = true
      await send({ op: 'play', id: 7, epoch: 1 })
      await until(() => heldReceipts.length === 1)
      const heldFrame = heldReceipts[0]!
      check(heldFrame.event.deferredPeriod && heldFrame.event.deliveryToken === heldFrame.serial,
        'Real frame did not carry its callback completion token')
      const element = node.querySelector('video')!
      await until(() => element.ended)
      check(!cueEvents.some((event) => event.type === 'period' || event.type === 'ended'),
        'Clock fallback or EOF bypassed an unfinished real frame callback')
      check((await send({ op: 'inspect', id: 7, epoch: 1 })).snapshot?.status === 'play', 'EOF did not wait for the callback')
      await send({ op: 'period', id: 7, epoch: 1, frame: -1 })
      await send({ op: 'frameDone', id: 7, epoch: 1, token: heldFrame.serial })
      await until(() => cueEvents.some((event) => event.type === 'ended'))
      check((await send({ op: 'inspect', id: 7, epoch: 1 })).snapshot?.status === 'stop',
        'EOF incorrectly waited for the distinct presentation receipt')
      check(!cueEvents.some((event) => event.type === 'period'), 'Cancelled cue fired after the frame callback')
      cueEvidence.push({ phase: 'callback-before-EOF', token: heldFrame.serial, actualEnded: element.ended,
        events: cueEvents.map((event) => event.type), screenReceiptHeld: true })
      holdReceipt = false
      channel.port2.postMessage({ type: 'ack', serial: heldFrame.serial } satisfies VideoMessage)
      for (const mode of [0, 1] as const) {
        const epoch = mode + 2
        holdFrames = false
        await openCue(epoch, mode)
        cueEvents.length = 0
        await send({ op: 'period', id: 7, epoch, frame: 6 })
        holdFrames = true // Actual first frame is loaded; withhold only playback callbacks.
        await send({ op: 'play', id: 7, epoch })
        await send({ op: 'frameDone', id: 7, epoch: 1, token: heldFrame.serial })
        check((await send({ op: 'inspect', id: 7, epoch })).snapshot?.status === 'play',
          'A retired graph callback completed the replacement decoder')
        await until(() => cueEvents.some((event) => event.type === 'period' && event.reason === 1))
        const event = cueEvents.find((event) => event.type === 'period')!
        check(event.type === 'period' && event.snapshot.frame >= 6 && event.consumedPeriodFrame === 6,
          'Clock fallback fired before its actual frame time or reported the wrong cue')
        check(!cueEvents.some((event) => event.type === 'frame'), 'Playback rVFC was not actually withheld')
        await send({ op: 'stop', id: 7, epoch })
        holdFrames = false
        // Deliver a gain change created when frame 6 was still pending.
        // The actual decoder has already consumed that cue.
        const delayed = { ...defaultVideoSettings(), mode, visible: true, periodEventFrame: 6, audioVolume: 50000 }
        const after = (await send({ op: 'set', id: 7, epoch, settings: delayed, preservePeriod: true })).snapshot
        check(after?.periodEventFrame === -1 && after.audioVolume === 50000 && delayed.periodEventFrame === 6,
          'An unrelated volume change restored a consumed chapter cue')
        cueEvidence.push({ phase: mode === 0 ? 'default-overlay-clock' : 'unbound-layer-clock', event, after })
        if (mode === 1) {
          await send({ op: 'seek', id: 7, epoch, position: 0 })
          await send({ op: 'period', id: 7, epoch, frame: 6 })
          cueEvents.length = 0
          // VideoService drops unbound Layer frames by acknowledging their
          // receipt without running the native frame continuation/frameDone.
          await send({ op: 'play', id: 7, epoch })
          await until(() => cueEvents.some((event) => event.type === 'period' && event.reason === 1))
          check(cueEvents.some((event) => event.type === 'frame'), 'Unbound Layer control never received a real frame')
          cueEvidence.push({ phase: 'unbound-layer-discarded-frames', events: cueEvents.map((event) => event.type) })
          await send({ op: 'stop', id: 7, epoch })
        }
      }
      for (const mode of [1, 2] as const) {
        const epoch = mode + 3
        holdFrames = false; holdReceipt = true; heldReceipts.length = 0
        await openCue(epoch, mode)
        cueEvents.length = 0
        await send({ op: 'period', id: 7, epoch, frame: 6 })
        await send({ op: 'play', id: 7, epoch })
        await until(() => heldReceipts.length === 1)
        const first = heldReceipts[0]!
        check(first.event.callbackFrame! < 6, 'The first real playback frame must precede this cue')
        // Complete the callback AND receipt, then withhold the next native
        // callback while actual media time continues. This distinguishes the
        // inter-frame race from the existing unfinished-callback barrier.
        holdFrames = true
        await send({ op: 'frameDone', id: 7, epoch, token: first.serial })
        channel.port2.postMessage({ type: 'ack', serial: first.serial } satisfies VideoMessage)
        heldReceipts.length = 0
        const element = node.querySelector('video')!
        await until(() => held.size > 0 && element.currentTime >= 0.8)
        check(!cueEvents.some((event) => event.type === 'period'), 'The clock overtook the last delivered layer/mixer frame')
        const entry = held.entries().next().value!
        held.delete(entry[0]); frames.delete(entry[0]); holdFrames = false
        // Forward the genuine native callback unchanged. Delayed delivery uses
        // the original EC_UPDATE current-clock correction, not fabricated PTS.
        entry[1].callback(entry[1].now, entry[1].metadata)
        await until(() => heldReceipts.length === 1)
        const later = heldReceipts[0]!, frame = later.event.callbackFrame!
        check(frame >= 6, 'A later actual frame did not cross the cue')
        const take = await send({ op: 'periodTake', id: 7, epoch, frame }),
          again = await send({ op: 'periodTake', id: 7, epoch, frame })
        check(take.events.filter((event) => event.type === 'period' && event.reason === 1).length === 1 &&
          !again.events.some((event) => event.type === 'period'), 'The delivered-frame cue did not fire exactly once')
        await send({ op: 'frameDone', id: 7, epoch, token: later.serial })
        await until(() => element.ended)
        await until(() => cueEvents.some((event) => event.type === 'ended'))
        check((await send({ op: 'inspect', id: 7, epoch })).snapshot?.status === 'stop',
          'Natural EOF waited for a screen receipt after the completed frame callback')
        holdReceipt = false
        channel.port2.postMessage({ type: 'ack', serial: later.serial } satisfies VideoMessage)
        // Changing renderer mode clears that delivery history. With no frame
        // from the replacement mode, its established clock fallback is live.
        await send({ op: 'set', id: 7, epoch, settings: { ...defaultVideoSettings(), mode: mode === 1 ? 2 : 1, visible: true } })
        await send({ op: 'seek', id: 7, epoch, position: 0 })
        await send({ op: 'period', id: 7, epoch, frame: 6 })
        cueEvents.length = 0; holdFrames = true
        await send({ op: 'play', id: 7, epoch })
        await until(() => cueEvents.some((event) => event.type === 'period' && event.reason === 1))
        check(!cueEvents.some((event) => event.type === 'frame'), 'Replacement-mode playback callbacks were not withheld')
        cueEvidence.push({ phase: mode === 1 ? 'layer-delivered-cue' : 'mixer-delivered-cue',
          first: first.event.callbackFrame, later: frame, periods: take.events, screenReceiptHeldAtEOF: true,
          replacementModeEvents: cueEvents.map((event) => event.type) })
        await send({ op: 'stop', id: 7, epoch }); holdFrames = false
      }
    } else if (name === 'hidden-first-frames') {
      const results = [await open(7), await open(8, 1, { ...defaultVideoSettings(), mode: 1 })]
      check(results.every((result) => result.snapshot?.status === 'stop' && result.snapshot.position === 0),
        'First-frame loading changed a paused movie clock or status')
      check(firstFrames.length === 2 && firstFrames.every((frame) => frame.paused && frame.clock === 0 &&
        frame.visibility === 'visible' && frame.opacity === '0' && frame.width > 0 && frame.height > 0),
      'A hidden decoder had no connected presentation surface at its real first callback')
      check(!document.querySelector('.video-presentation-surface'), 'First-frame surfaces survived completion')
      const images = [...node.querySelectorAll('video')].map((video) => {
        check(video.paused && video.currentTime === 0 && getComputedStyle(video).visibility === 'hidden',
          'Completed hidden movies were played, seeked or exposed')
        check(video.videoWidth === 64 && video.videoHeight === 48, 'Wrong decoded dimensions')
        const context = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true })!
        context.drawImage(video, 0, 0)
        return context.getImageData(0, 0, 64, 48).data
      })
      check(images.length === 2 && images[0]!.every((value, at) => value === images[1]![at]),
        'Sequential hidden decoders did not retain the same complete first image')
      for (let at = 0; at < images[0]!.length; at += 4)
        check(images[0]![at]! > 240 && images[0]![at + 1]! < 15 && images[0]![at + 2]! < 15 && images[0]![at + 3] === 255,
          'The authored red first frame was not decoded')
    } else if (name === 'close-first-frame') {
      const opening = rejected(open())
      await until(() => held.size === 1)
      const late = held.values().next().value!
      await send({ op: 'close', id: 7, epoch: 2 })
      check((await opening).includes('cancelled'), 'Pending open survived close')
      check(cancelledFrames === 1, 'Held first frame was not cancelled')
      check(!document.querySelector('.video-presentation-surface'), 'Close retained the first-frame surface')
      late.callback(late.now, late.metadata)
      check(!node.querySelector('video') && !document.querySelector('.video-presentation-surface'),
        'A late real callback restored retired video DOM')
    } else if (name === 'supersede-first-frame') {
      const older = rejected(open())
      await until(() => held.size === 1)
      const newer = open(7, 2)
      check((await older).includes('cancelled'), 'Superseded open did not reject')
      await until(() => held.size === 1 && createdUrls === 2)
      holdFrames = false
      for (const [id, frame] of held) {
        held.delete(id)
        frames.delete(id)
        frame.callback(frame.now, frame.metadata)
      }
      const result = await newer
      check(result.snapshot?.epoch === 2, 'Old open replaced the new resource')
      check(
        audio.size === 1 && urls.size === 1 && node.querySelectorAll('video').length === 1,
        'Replacement did not retain exactly one resource',
      )
    } else if (name === 'cancel-failure') {
      await open(7)
      await open(8)
      failAudioClose = true
      const error = await rejected(send({ op: 'cancel' }))
      check(error.includes('video-audio-close'), 'Cancellation lost its first error')
      cancelledResources = {
        audio: audio.size,
        urls: urls.size,
        frames: frames.size,
        videos: node.querySelectorAll('video').length,
        error,
      }
      check(
        !audio.size && !urls.size && !frames.size && !node.querySelector('video'),
        'Cancellation skipped later movies after a close failure',
      )
      check(observerCloses === 0, 'Cancellation prematurely shut down the video host')
      await send({ op: 'cancel' })
    } else {
      await open(7)
      await open(8)
      failAudioClose = true
      const first = host.close(),
        second = host.close()
      check(first === second, 'Shutdown did not share its outcome')
      check((await rejected(first)).includes('video-audio-close'), 'Shutdown lost its first error')
      check(
        (await rejected(second)).includes('video-audio-close'),
        'Repeated shutdown hid its error',
      )
    }
    await host.close().catch((error) => {
      if (name !== 'shutdown-failure') throw error
    })
    check(
      !audio.size && !urls.size && !frames.size && !held.size,
      'Video resources survived cleanup',
    )
    check(
      !node.querySelector('video') && !node.querySelector('.video-plane') &&
        !document.querySelector('.video-presentation-surface,.video-seek-picture,.video-refresh'),
      'Video DOM survived cleanup',
    )
    check(observerCloses === 1, 'Video observer did not disconnect once')
    check(!pending.size && !messages.length, 'Unexpected pending replies or asynchronous errors')
    return {
      name,
      connected,
      audioCloses,
      createdUrls,
      revokedUrls,
      cancelledFrames,
      observerCloses,
      pendingReplies: pending.size,
      liveAudio: audio.size,
      liveUrls: urls.size,
      pendingFrames: frames.size,
      videos: node.querySelectorAll('video').length,
      messages,
      cancelledResources,
      durations,
      firstFrames,
      cueEvidence,
      switchEvidence,
    }
  } finally {
    failContainer = false
    failAudioClose = false
    failAudioConnect = false
    await host?.close().catch(() => {})
    refreshBlock?.restore()
    PausableTimeouts.prototype.deadline = originalDeadline
    document.createElement = originalCreate
    URL.createObjectURL = originalUrl
    URL.revokeObjectURL = originalRevoke
    HTMLVideoElement.prototype.requestVideoFrameCallback = originalRequest
    openingEvents.abort()
    HTMLVideoElement.prototype.cancelVideoFrameCallback = originalCancel
    HTMLMediaElement.prototype.play = originalPlay
    ResizeObserver.prototype.disconnect = originalDisconnect
    channel.port1.close()
    channel.port2.close()
    node.remove()
  }
}
