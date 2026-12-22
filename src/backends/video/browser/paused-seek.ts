import type { VideoTimeline } from '../../../engine/ports/video.ts'
import { videoFrameAt, videoPresentedFrameAt } from '../../../engine/media/video-time.ts'
import { observeOpeningRewind, pauseVideoForClock } from './first-frame-recovery.ts'
import { frameRetryTarget, matchesVideoClock, pausedVisibleRetry, privateSampleTarget, seekableEndAt, truncatedFramePair, waitForClockPresentation,
  type ClockPresentationRecovery, type ClockPresentationTarget, type PrivateOpeningVisit, type VideoSampleHistory } from './clock-seek.ts'
import { layerReadbackIsEarly } from './layer-readback.ts'

/** A one-shot retry can become due during a page or game pause. Keep the
 * same retry, without starting playback in the background or extending the
 * public seek deadline. The host and document can resume in either order. */
export class VideoSeekRetries {
  private readonly waiting = new Set<() => void>()
  constructor(private readonly paused: () => boolean) {}

  resume(): void {
    for (const retry of [...this.waiting]) retry()
  }

  schedule(document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>,
    arm: (run: () => void) => () => void, retry: () => void): () => void {
    let live = true, stop = () => {}
    const cancel = () => {
      if (!live) return
      live = false
      stop()
      if (this.waiting.delete(run)) document.removeEventListener('visibilitychange', run)
    }
    const run = () => {
      if (!live) return
      if (this.paused() || document.visibilityState !== 'visible') {
        if (!this.waiting.has(run)) {
          this.waiting.add(run)
          document.addEventListener('visibilitychange', run)
        }
        return
      }
      cancel()
      retry()
    }
    stop = arm(run)
    return cancel
  }
}

/** A ready, visible decoder can send seeked twice without a video frame.
 * After three sample intervals and a page paint, let the existing retry
 * proceed early. Neither that paint nor the timer proves a video picture. */
export function scheduleVisibleSeekRetry(video: HTMLVideoElement, timeline: VideoTimeline, position: number,
  target: ClockPresentationTarget, schedule: (callback: () => void, delay: number) => () => void,
  retry: () => void, allowed: () => boolean): () => void {
  const boundary = target.boundaryClock === position
  if (!boundary && target.interiorClock !== position) return schedule(retry, 1000)
  const view = video.ownerDocument.defaultView, frame = videoFrameAt(timeline, position),
    start = timeline.times[frame], end = timeline.times[frame + 1] ?? timeline.duration,
    delay = Math.max(180, Math.ceil((end - start) * 3))
  // A paused, fully buffered decoder may acknowledge the exact PTS twice
  // with no submission. Use the same early retry as for an interior clock
  // only while that complete sample remains directly addressable.
  const indexed = () => {
    if (!boundary) return true
    if (video.currentTime !== position / 1000 || !Number.isFinite(video.duration) || end > video.duration * 1000) return false
    const until = seekableEndAt(video.seekable, start)
    return until !== undefined && end <= until
  }
  const ready = () => allowed() && video.isConnected && !video.error && !video.ended &&
    video.readyState === 4 && video.ownerDocument.visibilityState === 'visible' &&
    pausedVisibleRetry(video, position, target) === position && indexed()
  if (!view || !(start <= position && position < end && delay < 1000) || !ready()) return schedule(retry, 1000)
  let live = true, paint: number | undefined
  const cancel = () => {
    if (!live) return
    live = false
    cancelEarly()
    cancelFallback()
    if (paint !== undefined) {
      try { view.cancelAnimationFrame(paint) } catch { /* The retired callback also checks live. */ }
      paint = undefined
    }
  }
  const run = () => {
    if (!live) return
    cancel()
    retry()
  }
  const cancelFallback = schedule(run, 1000)
  const cancelEarly = schedule(() => {
    if (!live || !ready()) return
    try {
      paint = view.requestAnimationFrame(() => {
        paint = undefined
        if (live && ready()) run()
      })
    } catch { /* Keep the one-second retry when page animation is unavailable. */ }
  }, delay)
  return cancel
}

/** An audio lead-in has an addressable clock but no picture of its own.
 * Use an interior address to recover from a later sample, or as a fallback
 * when the paused Prepare picture does not survive the return to audio.
 * Public positions and the returned address are in milliseconds. */
export function pausedOpeningPosition(
  video: Pick<HTMLVideoElement, 'currentTime' | 'duration' | 'paused' | 'seeking' | 'readyState' | 'seekable'>,
  timeline: VideoTimeline, position: number, preparedTime?: number,
): number | undefined {
  return openingInterior(video, timeline, position, preparedTime)
}

function openingInterior(
  video: Parameters<typeof pausedOpeningPosition>[0], timeline: VideoTimeline, position: number,
  preparedTime?: number, displacedTime?: number,
): number | undefined {
  const [first, next] = timeline.times
  const stopped = video.currentTime * 1000
  const prepared = preparedTime !== undefined && videoPresentedFrameAt(timeline, preparedTime) === 0 &&
    stopped >= first - .001 && stopped < next - .001 && stopped < video.duration * 1000
  // A rewind can land on the audio clock yet submit a later picture.
  // Only the new callback observed during that rewind can authorize this
  // fallback. A zero clock, missing pixels or an old PTS alone cannot.
  const displaced = displacedTime !== undefined && matchesVideoClock(video.currentTime, position) &&
    (videoPresentedFrameAt(timeline, displacedTime) ?? 0) > 0 &&
    displacedTime < Math.min(timeline.duration, video.duration * 1000)
  if (!video.paused || video.seeking || video.readyState < 2 ||
      !Number.isFinite(video.currentTime) || !Number.isFinite(video.duration) ||
      !Number.isFinite(timeline.duration) || !(position >= 0 && position < first - .001) ||
      !(next > first && next <= timeline.duration && (next <= stopped || prepared || displaced)) ||
      videoPresentedFrameAt(timeline, first) !== 0) return
  // Both DOM microsecond rounding directions must stay inside frame 0.
  const middle = (first + next) / 2
  if (middle <= first + .001 || middle >= next - .001 || middle >= video.duration * 1000) return
  const end = seekableEndAt(video.seekable, position)
  if (end !== undefined && end >= middle && (!prepared || end >= stopped) &&
      (displacedTime === undefined || end >= displacedTime)) return middle
}

/** During Open the first request is at the first PTS, not its midpoint.
 * A decoder can visit a later picture and still never submit that boundary.
 * Keep the original audio clock so this private visit can use the same
 * final interior attempt and verified return as a stopped Layer seek. */
export function startupOpeningLeadIn(
  video: Parameters<typeof editedOpeningReplayStart>[0], timeline: VideoTimeline,
  clock: number, opening: number, displacedTime?: number,
): PrivateOpeningVisit['leadIn'] {
  const [first, next] = timeline.times
  if (!timeline.audioStreams || opening !== first || video.ended || video.error ||
      videoPresentedFrameAt(timeline, next) !== 1 || !(next < timeline.duration)) return
  const middle = openingInterior(video, timeline, clock, undefined, displacedTime)
  if (middle === undefined) return
  const canRestore = () => !video.ended && !video.error && video.paused && !video.seeking &&
    video.readyState >= 2 && Number.isFinite(video.duration) && next < video.duration * 1000 &&
    (seekableEndAt(video.seekable, clock) ?? -1) >= next
  if (canRestore()) return { clock, middle, canRestore }
}

interface OpeningSeek {
  position: number
  middle: number
  timeline: VideoTimeline
  previousFrames: number
  signal: AbortSignal
  current(): void
  seek(milliseconds: number): Promise<void>
  capture(): Uint8Array
  scheduleRetry?(retry: () => void): () => void
  openingVisit?: PrivateOpeningVisit
  replay?: ClockPresentationRecovery['replay']
  watchRefresh?(): () => void
}

/** A language switch can retain picture zero at a clock earlier than the
 * first seekable address. An explicit SetFrame(0) must then move the clock
 * and submit that same picture. There is no playable lead-in before it. */
export async function seekAddressedOpening(video: HTMLVideoElement, options: Omit<OpeningSeek, 'middle' | 'scheduleRetry' | 'replay'> & {
  history: VideoSampleHistory
  schedule: ClockPresentationRecovery['schedule']
  canVisit(): boolean
}) {
  const { position, timeline, history, previousFrames, signal, current, seek, schedule, capture } = options
  const before = capture(), target = frameRetryTarget(timeline, position)
  if (!before.some(value => value !== 0)) throw new Error('Video has no readable retained opening picture')
  let submitted: VideoFrameCallbackMetadata | undefined
  await waitForClockPresentation(video, position, previousFrames, signal, current, seek, undefined,
    metadata => { submitted = metadata }, undefined, target, {
      schedule, contains: target.contains, excursion: { timeline, history },
      alternate() {
        const next = timeline.times[1], ranges = video.seekable
        if (!options.canVisit() || !video.paused || video.seeking || video.error || video.readyState < 2 ||
            !matchesVideoClock(video.currentTime, position) || !(next > position + .001 && next < timeline.duration &&
              next < video.duration * 1000) || videoPresentedFrameAt(timeline, next) !== 1) return
        for (let i = 0; i < ranges.length; i++) {
          const start = ranges.start(i), end = ranges.end(i)
          if (start >= 0 && start <= position / 1000 && Number.isFinite(end) && next / 1000 <= end) return next
        }
      },
    }, options.watchRefresh)
  current()
  if (!submitted || !video.paused || video.seeking || video.readyState < 2 || video.error ||
      !matchesVideoClock(video.currentTime, position)) throw new Error('Video did not present the addressed opening')
  const pixels = capture()
  if (pixels.length !== before.length || before.some((value, at) => value !== pixels[at]))
    throw new Error('Video changed the retained opening picture at the first address')
  return { metadata: submitted, pixels }
}

/** Silent Layer Prepare has already delivered its one frame. The decoder
 * may still be inside that sample. A same-sample seek can stall, so first
 * check whether the existing picture survives going straight to the
 * audio clock. Never publish these private readbacks as Layer updates. */
export async function rewindPreparedOpening(video: HTMLVideoElement, options: OpeningSeek,
  schedule: (finish: () => void, delay: number) => () => void,
): Promise<{ retainedFrames: number; submitted?: VideoFrameCallbackMetadata }> {
  const { timeline, signal, position, previousFrames, current } = options
  const rewind = (count: number, final: boolean) => observeOpeningRewind(video, timeline, count, signal,
    async () => (await returnOpeningPixels(video, options, final)) !== undefined, schedule)
  const result = await rewind(previousFrames, false)
  current()
  if (result.retained) return { retainedFrames: result.count }
  if (result.displaced !== undefined)
    options.openingVisit?.history.record(videoPresentedFrameAt(timeline, result.displaced))
  const end = seekableEndAt(video.seekable, position)
  if (end === undefined || end < options.middle) throw new Error('Prepared video lost the seekable audio lead-in')
  const submitted = await submitPausedOpening(video, { ...options, previousFrames: result.count })
  const restored = await rewind(submitted.presentedFrames, true)
  current()
  if (!restored.retained) throw new Error('Prepared video displaced the recovered opening picture')
  return { retainedFrames: restored.count, submitted }
}

function stoppedOpening(video: HTMLVideoElement, options: OpeningSeek, time: number) {
  options.current()
  if (options.signal.aborted || !video.paused || video.error || video.seeking || video.readyState < 2 ||
      !matchesVideoClock(video.currentTime, time))
    throw new Error('Paused video lost the requested opening clock')
}

async function submitPausedOpening(video: HTMLVideoElement, options: OpeningSeek) {
  const { timeline, signal, position, middle, previousFrames, current, seek } = options
  const frame: { submitted?: VideoFrameCallbackMetadata } = {}
  let sampleClock = middle
  await waitForClockPresentation(video, middle, previousFrames, signal, current, time => {
    sampleClock = time
    return seek(time)
  }, undefined, metadata => { frame.submitted = metadata }, undefined,
    privateSampleTarget(video, timeline, 0, options.scheduleRetry, options.openingVisit && {
      ...options.openingVisit, leadIn: {
        clock: position, middle, replay: options.replay,
        canRestore() {
          const end = seekableEndAt(video.seekable, position)
          return !video.ended && end !== undefined && end >= middle
        },
      },
    }), undefined, options.watchRefresh)
  stoppedOpening(video, options, sampleClock)
  if (!frame.submitted) throw new Error('Paused video did not submit the opening picture')
  const end = seekableEndAt(video.seekable, position)
  if (end === undefined || end < sampleClock)
    throw new Error('Paused video lost the seekable audio lead-in')
  return frame.submitted
}

async function returnOpeningPixels(video: HTMLVideoElement, options: OpeningSeek, final: boolean) {
  options.current()
  const before = options.capture()
  if (!before.some(value => value !== 0)) {
    if (!final) return
    throw new Error('Paused video submitted no readable opening picture')
  }
  await options.seek(options.position)
  stoppedOpening(video, options, options.position)
  const after = options.capture()
  if (before.length !== after.length || before.some((value, at) => value !== after[at])) {
    if (!final) return
    throw new Error('Paused video changed the opening picture while restoring its clock')
  }
  return after
}

/** The owner holds one deadline and a private clock across all seeks.
 * A seeked at zero can leave the last image from several seconds into
 * the movie. Demand a real opening submission and compare both readbacks
 * before returning that observation to the player's history. */
export async function seekPausedOpening(video: HTMLVideoElement, options: OpeningSeek) {
  const metadata = await submitPausedOpening(video, options)
  const pixels = await returnOpeningPixels(video, options, true)
  return { metadata, pixels: pixels! }
}

/** A hidden decoder or a covered interior seek can approach the containing
 * sample. Only a retained picture can disambiguate an interval boundary. */
function replayFrame(timeline: VideoTimeline, position: number, useInterval: boolean,
  retainedTime?: number): number | undefined {
  const exact = videoPresentedFrameAt(timeline, position)
  if (!useInterval) return exact
  const frame = videoFrameAt(timeline, position), first = timeline.times[frame],
    next = timeline.times[frame + 1] ?? timeline.duration
  if (first === undefined || !Number.isFinite(first) || !Number.isFinite(next) ||
      first < 0 || first > position + .000001 || next > timeline.duration ||
      videoPresentedFrameAt(timeline, first) !== frame) return
  if (next - position <= .001 || (exact !== undefined && exact !== frame)) {
    // A 100 ns SetFrame truncation can land just before the next PTS.
    // Only an audio replacement owns the outgoing picture and can compare
    // its bytes after the new decoder returns to precisely the old clock.
    if (retainedTime === undefined) return
    const pair = truncatedFramePair(timeline, position)
    if (!pair) return
    const old = videoPresentedFrameAt(timeline, retainedTime)
    return old === pair.before || old === pair.after ? old : undefined
  }
  return frame
}

/** A paused graph may deliver seeked twice without submitting a picture.
 * Both the source sample and the requested clock must be in the same
 * addressable range as the lead-in. Never cross an edit gap or play into EOF. */
export function pausedSeekLeadIn(
  video: Pick<HTMLVideoElement, 'currentTime' | 'duration' | 'paused' | 'seeking' | 'readyState' | 'seekable'>,
  timeline: VideoTimeline, position: number, useInterval = false, retainedTime?: number,
): number | undefined {
  const frame = replayFrame(timeline, position, useInterval, retainedTime)
  if (frame === undefined || frame === 0 || !video.paused || video.seeking || video.readyState < 2 ||
      !Number.isFinite(video.currentTime) || Math.abs(video.currentTime * 1000 - position) > .001 ||
      !(position >= 0 && position < timeline.duration && position < video.duration * 1000)) return
  const target = timeline.times[frame]!, first = Math.max(0, timeline.times[0]!)
  for (let i = 0; i < video.seekable.length; i++) {
    const from = video.seekable.start(i) * 1000, to = video.seekable.end(i) * 1000
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || from > to) continue
    const start = Math.ceil(Math.max(from, first, (useInterval ? target : position) - 200) * 1000) / 1000
    if (start + 1 < target && Math.max(target, position) <= to && start <= position && videoFrameAt(timeline, start) < frame)
      return start
  }
}

/** After the final paused seek, approach the opening PTS from the earlier
 * audio clock. Require the whole first sample and the clock to remain in
 * one seekable range. Cap the muted lead-in as for other private replays. */
export function editedOpeningReplayStart(
  video: Pick<HTMLVideoElement, 'currentTime' | 'duration' | 'paused' | 'seeking' | 'readyState' | 'seekable' | 'ended' | 'error'>,
  timeline: VideoTimeline, position: number, middle: number,
): number | undefined {
  const [first, next] = timeline.times
  if (!video.paused || video.seeking || video.ended || video.error || video.readyState < 2 ||
      !Number.isFinite(video.duration) || !matchesVideoClock(video.currentTime, middle) ||
      !(position >= 0 && position + 1 < first && first + .002 < next && next < timeline.duration &&
        next < video.duration * 1000 && middle === (first + next) / 2) ||
      replayFrame(timeline, middle, true) !== 0 || videoPresentedFrameAt(timeline, next) !== 1) return
  const end = seekableEndAt(video.seekable, position)
  if (end !== undefined && end >= next) return Math.ceil(Math.max(position, first - 200) * 1000) / 1000
}

/** Picture zero has no earlier sample. Only a stopped Layer whose first
 * complete interval is addressable may start a muted replay at zero. */
export function canReplayLayerZero(
  video: Pick<HTMLVideoElement, 'currentTime' | 'duration' | 'paused' | 'seeking' | 'readyState' | 'seekable'>,
  timeline: VideoTimeline,
): boolean {
  const next = timeline.times[1]
  if (timeline.times[0] !== 0 || videoPresentedFrameAt(timeline, 0) !== 0 ||
      !(next > .001 && next < timeline.duration && next < video.duration * 1000) ||
      videoPresentedFrameAt(timeline, next) !== 1 || !video.paused || video.seeking ||
      video.readyState < 2 || video.currentTime !== 0 || !Number.isFinite(video.duration)) return false
  const ranges = video.seekable
  return ranges.length > 0 && ranges.start(0) === 0 && Number.isFinite(ranges.end(0)) && next / 1000 <= ranges.end(0)
}

/** Retain the current visible image in the same plane, below any mixing
 * bitmap. The real video stays connected and continues to receive callbacks.
 * The owner's layout keeps the decoder transparent during resizes. */
export function coverPausedVideo(video: HTMLVideoElement) {
  const canvas = video.ownerDocument.createElement('canvas')
  const previous = video.style.opacity
  const release = () => {
    video.style.opacity = previous
    canvas.remove()
    canvas.width = canvas.height = 0
  }
  try {
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.className = 'video-seek-picture'
    canvas.setAttribute('aria-hidden', 'true')
    Object.assign(canvas.style, { display: 'block', position: 'absolute', left: '0', top: '0',
      width: '100%', height: '100%', maxWidth: 'none', maxHeight: 'none', pointerEvents: 'none',
      filter: video.style.filter, opacity: previous, objectFit: 'fill' })
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('Could not retain paused video')
    context.drawImage(video, 0, 0)
    video.after(canvas)
    video.style.opacity = '0'
    return { canvas, release }
  } catch (error) { release(); throw error }
}

interface SampleReplay {
  start: number
  position: number
  timeline: VideoTimeline
  useInterval?: boolean
  /** Reserved space for the moving picture just before a SetFrame boundary. */
  verifyPrevious?: boolean
  /** Outgoing PTS in milliseconds, only with a retained full-frame comparison. */
  retainedTime?: number
  watchRefresh?(): () => void
  previousFrames: number
  signal: AbortSignal
  schedule(callback: () => void, delay: number): () => void
  current(): void
  seek(milliseconds: number, signal: AbortSignal): Promise<void>
  capture(): Uint8Array
}

/** The final paused assignment can select the preceding picture by a few
 * nanoseconds. Listen before the write, including synchronous delivery.
 * An absent callback can only fall back to the original moving image. */
async function restoreFrameBoundary(video: HTMLVideoElement, options: SampleReplay, signal: AbortSignal,
  highest: number): Promise<VideoFrameCallbackMetadata | undefined> {
  let frame: VideoFrameCallbackMetadata | undefined, handle: number | undefined, finish!: () => void
  let clear = () => {}
  const submitted = new Promise<void>(resolve => { finish = resolve })
  const stop = () => {
    clear()
    if (handle !== undefined) video.cancelVideoFrameCallback(handle)
    handle = undefined
    finish()
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    const started = performance.now()
    handle = video.requestVideoFrameCallback((_now, metadata) => {
      handle = undefined
      if (signal.aborted) return
      // The compositor can backdate a paused picture by the distance from
      // its PTS to the settled clock. Keep the receipt inside this seek.
      const time = video.currentTime, stamp = metadata.presentationTime, now = performance.now()
      const acquired = stamp + (time - metadata.mediaTime) * 1000
      if (video.paused && matchesVideoClock(time, options.position) &&
          Number.isSafeInteger(metadata.presentedFrames) && metadata.presentedFrames > highest &&
          Number.isFinite(stamp) && stamp >= 0 && stamp <= now &&
          (stamp >= started || (acquired >= started && acquired <= now)))
        frame = metadata
      finish()
    })
    await options.seek(options.position, signal)
    if (!signal.aborted && !frame) {
      clear = options.schedule(finish, 120)
      await submitted
    }
    return frame
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}

const replayLimit = 2000

function movingOpening(video: HTMLVideoElement): boolean {
  return video.isConnected && video.ownerDocument.visibilityState === 'visible' && video.muted &&
    !video.paused && !video.seeking && !video.ended && !video.error && video.readyState >= 2 &&
    Number.isFinite(video.duration) && video.playbackRate > 0
}

/** On a long opening the next PTS can be beyond the entire muted playback
 * budget. After a stale opening submission, enter the second sample away
 * from its rounding edge. Both seeks must stay in the same seekable range. */
function openingReplayNeighbour(video: HTMLVideoElement, timeline: VideoTimeline, start: number) {
  const clock = video.currentTime * 1000, next = timeline.times[1]!
  if (!movingOpening(video) || !(start <= clock && clock < timeline.times[0]!) ||
      !(next - start >= replayLimit * video.playbackRate) || videoPresentedFrameAt(timeline, next) !== 1) return
  const end = Math.min(timeline.times[2] ?? timeline.duration, timeline.duration, video.duration * 1000,
    seekableEndAt(video.seekable, start) ?? 0)
  if (!(end > next + .002)) return
  const via = next + Math.min(10, (end - next) / 2)
  if (videoFrameAt(timeline, via) === 1) return via
}

/** The owner hides and silences the decoder before handing it to us. A
 * moving callback must identify the requested PTS. After the pause event,
 * restore the exact clock and verify every channel of the submitted image.
 * Neither a matching static picture nor the media clock alone can succeed. */
export function replayPausedSample(video: HTMLVideoElement, options: SampleReplay) {
  const { signal, position, current, schedule, timeline } = options
  const target = replayFrame(timeline, position, !!options.useInterval, options.retainedTime)
  const fromAudio = target === 0 && options.start < timeline.times[0]!
  const boundary = options.verifyPrevious && !options.useInterval && options.retainedTime === undefined
    ? truncatedFramePair(timeline, position) : undefined
  let settled = false, suspended = false, stopping = false, generation = 0, rewound = false
  let highest = options.previousFrames, handle: number | undefined, cancelLimit = () => {}, cancelRead = () => {}
  let cancelRefresh = () => {}, playback: AbortController | undefined
  const pause = new AbortController()
  let resolve!: (value: VideoFrameCallbackMetadata) => void, reject!: (error: unknown) => void
  const result = new Promise<VideoFrameCallbackMetadata>((yes, no) => { resolve = yes; reject = no })
  const disarm = () => {
    generation++
    playback?.abort()
    playback = undefined
    cancelLimit()
    cancelRead()
    cancelRefresh()
    cancelRefresh = () => {}
    if (handle !== undefined) video.cancelVideoFrameCallback(handle)
    handle = undefined
  }
  const done = (error?: unknown, metadata?: VideoFrameCallbackMetadata) => {
    if (settled) return
    settled = true
    signal.removeEventListener('abort', cancel)
    pause.abort()
    try {
      disarm()
      video.pause()
      if (metadata) resolve(metadata)
      else reject(error)
    } catch (failure) { reject(failure) }
  }
  const cancel = () => done(new Error('Paused video replay cancelled'))
  const freeze = async (metadata: VideoFrameCallbackMetadata, previous?: Uint8Array) => {
    stopping = true
    disarm()
    const before = options.capture()
    if (!before.some(value => value !== 0)) throw new Error('Paused video submitted no readable image')
    await pauseVideoForClock(video, pause.signal, { schedule, stop: () => video.pause() })
    if (settled) return
    current()
    let restored: VideoFrameCallbackMetadata | undefined
    if (previous && boundary) restored = await restoreFrameBoundary(video, options, pause.signal, highest)
    else await options.seek(position, pause.signal)
    if (settled) return
    current()
    if (!video.paused || video.seeking || video.readyState < 2 ||
        !(Math.abs(video.currentTime * 1000 - position) <= .001))
      throw new Error('Paused video did not restore the requested clock')
    const after = options.capture()
    const reported = restored && videoPresentedFrameAt(timeline, restored.mediaTime * 1000)
    if (restored && (!boundary || (reported !== boundary.before && reported !== boundary.after)))
      throw new Error('Paused video returned an unrelated picture at the frame boundary')
    let expected = before
    if (restored && previous && boundary && reported === boundary.before) {
      if (videoFrameAt(timeline, video.currentTime * 1000) !== boundary.before)
        throw new Error('Paused video crossed the preceding sample boundary')
      expected = previous
    }
    if (expected.length !== after.length || expected.some((value, i) => value !== after[i]))
      throw new Error('Paused video changed the submitted picture while restoring its clock')
    done(undefined, restored ?? metadata)
  }
  const run = async (attempt: number) => {
    if (attempt !== generation) return
    current()
    playback = new AbortController()
    const operation = playback.signal
    if (!fromAudio) await options.seek(options.start, operation)
    if (attempt !== generation) return
    current()
    let startedAt = performance.now(), previous: Uint8Array | undefined
    const copy = (metadata: VideoFrameCallbackMetadata) => {
      if (attempt !== generation) return
      try {
        current()
        // A real compositor callback can precede drawImage's switch to
        // the submitted picture. Delay only the read of that submission.
        const clock = video.currentTime * 1000
        // videoFrameAt maps the audio lead-in to zero as well. Do not
        // read a stale picture there, even with a genuine early callback.
        if (layerReadbackIsEarly(timeline, clock, metadata.mediaTime * 1000) ||
            (fromAudio && clock >= options.start && clock < timeline.times[0]! && !video.paused && !video.seeking)) {
          cancelRead = schedule(() => copy(metadata), 8)
          return
        }
        if (!Number.isFinite(clock) || video.paused || video.seeking || video.readyState < 2 ||
            (fromAudio && clock < timeline.times[0]!) ||
            videoFrameAt(timeline, clock) !== target)
          throw new Error('Muted playback left the submitted sample before readback')
        void freeze(metadata, previous).catch(done)
      } catch (error) { done(error) }
    }
    let moving: Promise<unknown>
    const afterSeek = async (metadata: VideoFrameCallbackMetadata) => {
      // Only the current, timestamped opening submission may wait for the
      // outstanding seek. A seeked event alone is never a frame receipt.
      await moving
      if (attempt !== generation) return
      current()
      if (!video.paused && !video.seeking && video.readyState >= 2 &&
          video.currentTime * 1000 >= options.start && highest === metadata.presentedFrames)
        copy(metadata)
      else request()
    }
    const rewind = async (missedOpening: boolean) => {
      let via: number | undefined
      if (missedOpening) {
        // A notification from the previous play can consume the new
        // registration while play() and the lead-in seek are still pending.
        await moving
        if (attempt !== generation) return
        current()
        via = openingReplayNeighbour(video, timeline, options.start)
        if (via === undefined) { request(); return }
      }
      rewound = true
      if (via !== undefined) {
        // seeked may beat the compositor. Drain a possible neighbour
        // notification and carry its counter into the return request.
        const address = via
        const visit = await observeOpeningRewind(video, timeline, highest, operation, async () => {
          await options.seek(address, operation)
          return false
        }, schedule)
        if (attempt !== generation) return
        current()
        highest = visit.count
        const clock = video.currentTime * 1000, end = seekableEndAt(video.seekable, options.start)
        if (!movingOpening(video) || end === undefined || end < via ||
            !(clock >= via - .001 && clock <= end && clock < Math.min(timeline.duration, video.duration * 1000)) ||
            videoFrameAt(timeline, clock) !== 1)
          throw new Error('Muted opening replay lost its addressable neighbour')
      }
      startedAt = performance.now()
      request()
      moving = options.seek(options.start, operation)
      await moving
    }
    const failCurrent = (error: unknown) => { if (attempt === generation) done(error) }
    const request = () => {
      handle = video.requestVideoFrameCallback((_now, metadata) => {
        if (attempt !== generation) return
        handle = undefined
        try {
          current()
          const fresh = Number.isSafeInteger(metadata.presentedFrames) && metadata.presentedFrames > highest
          if (fresh) highest = metadata.presentedFrames
          const timely = fresh && Number.isFinite(metadata.presentationTime) && metadata.presentationTime >= startedAt
          const live = timely && !video.paused && !video.seeking && video.readyState >= 2
          const frame = videoPresentedFrameAt(timeline, metadata.mediaTime * 1000)
          if (fresh && boundary) {
            cancelRead()
            cancelRead = () => {}
            if (frame !== target) previous = undefined
          }
          if (live && target !== undefined && frame === target) {
            copy(metadata)
          } else if (live && boundary && frame === boundary.before && target === boundary.after) {
            // Keep listening for the actual nominal frame. A callback can
            // lead drawImage; only keep this candidate while the playhead
            // is in its interval and the replay attempt is still current.
            request()
            const capturePrevious = () => {
              if (attempt !== generation || highest !== metadata.presentedFrames) return
              try {
                current()
                const clock = video.currentTime * 1000
                if (video.paused || video.seeking || video.readyState < 2 || !Number.isFinite(clock)) return
                if (layerReadbackIsEarly(timeline, clock, metadata.mediaTime * 1000)) {
                  cancelRead = schedule(capturePrevious, 8)
                  return
                }
                if (videoFrameAt(timeline, clock) !== boundary.before) return
                const image = options.capture()
                if (image.some(value => value !== 0)) previous = image
              } catch (error) { done(error) }
            }
            capturePrevious()
          } else if (fromAudio && timely && frame === 0 && !video.paused && video.seeking &&
              matchesVideoClock(video.currentTime, options.start)) {
            void afterSeek(metadata).catch(failCurrent)
          } else if (fromAudio && !rewound && fresh && frame === 0 && !video.paused &&
              metadata.presentationTime >= 0 && metadata.presentationTime < startedAt) {
            // A higher counter alone cannot prove this attempt presented
            // the picture. Keep it as a lower bound for the return.
            void rewind(true).catch(failCurrent)
          } else if (live && !rewound && target === 0 && (fromAudio || (position === 0 && options.start === 0)) &&
              frame === 1 && video.currentTime * 1000 >= timeline.times[1]!) {
            // Starting playback may skip the buffer already at clock zero.
            // Re-arm before rewinding the moving decoder once. This neither
            // renews the playback limit nor accepts the neighbouring frame.
            void rewind(false).catch(failCurrent)
          } else request()
        } catch (error) { done(error) }
      })
    }
    request()
    // Bound actual playback even if a browser stops sending notifications.
    // The caller also retains the original public presentation deadline.
    cancelLimit = schedule(() => {
      if (attempt === generation) done(new Error('Muted video did not present the requested frame'))
    }, replayLimit)
    // An edit has no earlier picture. Seeking paused can submit picture
    // zero before play() and leave only picture one for our registration.
    // Arm first and move the already muted decoder into the audio lead-in
    // in the same turn, before a playback callback can run.
    moving = fromAudio ? Promise.all([video.play(), options.seek(options.start, operation)]) : video.play()
    await moving
    // A real frame, a cancellation or a suspension can precede play()
    // resolving. Never install a watch for that retired attempt.
    if (attempt === generation && !video.paused && video.readyState >= 2 && options.watchRefresh)
      cancelRefresh = options.watchRefresh()
  }
  const start = () => {
    const attempt = ++generation
    // Let the owner retire the previous paused registration first.
    void Promise.resolve().then(() => run(attempt)).catch(error => { if (attempt === generation) done(error) })
  }
  if (signal.aborted) cancel()
  else {
    signal.addEventListener('abort', cancel, { once: true })
    start()
  }
  return { result, cancel,
    suspend() {
      if (settled || suspended || stopping) return
      suspended = true
      disarm()
      video.pause()
    },
    resume() {
      if (settled || !suspended || stopping) return
      suspended = false
      start()
    } }
}
