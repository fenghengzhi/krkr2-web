import type { VideoTimeline } from '../../../engine/ports/video.ts'
import { videoClockFrameAt, videoClockMilliseconds, videoFrameAt, videoPresentedFrameAt } from '../../../engine/media/video-time.ts'
import { pauseVideoForClock } from './first-frame-recovery.ts'
import { privateSampleTarget, waitForClockPresentation } from './clock-seek.ts'
import { layerReadbackIsEarly } from './layer-readback.ts'

/** An audio lead-in has an addressable clock but no picture of its own.
 * When returning from a later sample, first obtain the opening picture
 * inside its interval. Never cross an unseekable gap to bridge the two.
 * Public positions and the returned address are in milliseconds. */
export function pausedOpeningPosition(
  video: Pick<HTMLVideoElement, 'currentTime' | 'duration' | 'paused' | 'seeking' | 'readyState' | 'seekable'>,
  timeline: VideoTimeline, position: number,
): number | undefined {
  const [first, next] = timeline.times
  if (!video.paused || video.seeking || video.readyState < 2 ||
      !Number.isFinite(video.currentTime) || !Number.isFinite(video.duration) ||
      !Number.isFinite(timeline.duration) || !(position >= 0 && position < first - .001) ||
      !(next > first && next <= timeline.duration && next <= video.currentTime * 1000) ||
      videoPresentedFrameAt(timeline, first) !== 0) return
  // Both DOM microsecond rounding directions must stay inside frame 0.
  const middle = (first + next) / 2
  if (middle <= first + .001 || middle >= next - .001 || middle >= video.duration * 1000) return
  const ranges = video.seekable
  for (let i = 0; i < ranges.length; i++) {
    const from = ranges.start(i) * 1000, to = ranges.end(i) * 1000
    if (from >= 0 && from <= position && Number.isFinite(to) && to >= middle) return middle
  }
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
  watchRefresh?(): () => void
}

/** The owner holds one deadline and a private clock across all seeks.
 * A seeked at zero can leave the last image from several seconds into
 * the movie. Demand a real opening submission and compare both readbacks
 * before returning that observation to the player's history. */
export async function seekPausedOpening(video: HTMLVideoElement, options: OpeningSeek) {
  const { timeline, signal, position, middle, previousFrames, current, seek, capture } = options
  const frame: { submitted?: VideoFrameCallbackMetadata } = {}
  const stopped = (time: number) => {
    current()
    if (signal.aborted || !video.paused || video.error || video.seeking || video.readyState < 2 ||
        !(Math.abs(video.currentTime * 1000 - time) <= .001))
      throw new Error('Paused video lost the requested opening clock')
  }
  let sampleClock = middle
  await waitForClockPresentation(video, middle, previousFrames, signal, current, time => {
    sampleClock = time
    return seek(time)
  }, undefined, metadata => { frame.submitted = metadata }, undefined,
    privateSampleTarget(video, timeline, 0, options.scheduleRetry), undefined, options.watchRefresh)
  stopped(sampleClock)
  if (!frame.submitted) throw new Error('Paused video did not submit the opening picture')
  const before = capture()
  if (!before.some(value => value !== 0)) throw new Error('Paused video submitted no readable opening picture')
  await seek(position)
  stopped(position)
  const after = capture()
  if (before.length !== after.length || before.some((value, at) => value !== after[at]))
    throw new Error('Paused video changed the opening picture while restoring its clock')
  return { metadata: frame.submitted, pixels: after }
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
    if (retainedTime === undefined || exact !== frame + 1 || next <= position ||
        position - first <= .001 || next >= timeline.duration ||
        videoPresentedFrameAt(timeline, next) !== exact) return
    const nominal = videoClockFrameAt(timeline, position)
    if (nominal <= 0) return
    const requested = videoClockMilliseconds(timeline, nominal)
    // The media clock can publish the same 100 ns request at whole
    // microsecond precision. Do not extend this to arbitrary nearby times.
    const micros = Math.floor(requested * 1000 + .000001) / 1000
    if (!(next >= requested && next - requested <= .000101) ||
        Math.min(Math.abs(requested - position), Math.abs(micros - position)) > .000001) return
    const old = videoPresentedFrameAt(timeline, retainedTime)
    return old === frame || old === exact ? old : undefined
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

/** Retain the current visible image in the same plane, below any mixing
 * bitmap. The real video stays connected and continues to receive callbacks.
 * The owner's layout keeps the decoder transparent during resizes. */
export function coverPausedVideo(video: HTMLVideoElement): () => void {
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
    return release
  } catch (error) { release(); throw error }
}

interface SampleReplay {
  start: number
  position: number
  timeline: VideoTimeline
  useInterval?: boolean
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

/** The owner hides and silences the decoder before handing it to us. A
 * moving callback must identify the requested PTS. After the pause event,
 * restore the exact clock and verify every channel of the submitted image.
 * Neither a matching static picture nor the media clock alone can succeed. */
export function replayPausedSample(video: HTMLVideoElement, options: SampleReplay) {
  const { signal, position, current, schedule, timeline } = options
  const target = replayFrame(timeline, position, !!options.useInterval, options.retainedTime)
  let settled = false, suspended = false, stopping = false, generation = 0
  let highest = options.previousFrames, handle: number | undefined, cancelLimit = () => {}, cancelRead = () => {}
  let cancelRefresh = () => {}
  const pause = new AbortController()
  let resolve!: (value: VideoFrameCallbackMetadata) => void, reject!: (error: unknown) => void
  const result = new Promise<VideoFrameCallbackMetadata>((yes, no) => { resolve = yes; reject = no })
  const disarm = () => {
    generation++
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
  const freeze = async (metadata: VideoFrameCallbackMetadata) => {
    stopping = true
    disarm()
    const before = options.capture()
    if (!before.some(value => value !== 0)) throw new Error('Paused video submitted no readable image')
    await pauseVideoForClock(video, pause.signal, { schedule, stop: () => video.pause() })
    if (settled) return
    current()
    await options.seek(position, pause.signal)
    if (settled) return
    current()
    if (!video.paused || video.seeking || video.readyState < 2 ||
        !(Math.abs(video.currentTime * 1000 - position) <= .001))
      throw new Error('Paused video did not restore the requested clock')
    const after = options.capture()
    if (before.length !== after.length || before.some((value, i) => value !== after[i]))
      throw new Error('Paused video changed the submitted picture while restoring its clock')
    done(undefined, metadata)
  }
  const run = async (attempt: number) => {
    if (attempt !== generation) return
    current()
    await options.seek(options.start, pause.signal)
    if (attempt !== generation) return
    current()
    const startedAt = performance.now()
    const copy = (metadata: VideoFrameCallbackMetadata) => {
      if (attempt !== generation) return
      try {
        current()
        // A real compositor callback can precede drawImage's switch to
        // the submitted picture. Delay only the read of that submission.
        const clock = video.currentTime * 1000
        if (layerReadbackIsEarly(timeline, clock, metadata.mediaTime * 1000)) {
          cancelRead = schedule(() => copy(metadata), 8)
          return
        }
        if (!Number.isFinite(clock) || video.paused || video.seeking || video.readyState < 2 ||
            videoFrameAt(timeline, clock) !== target)
          throw new Error('Muted playback left the submitted sample before readback')
        void freeze(metadata).catch(done)
      } catch (error) { done(error) }
    }
    const request = () => {
      handle = video.requestVideoFrameCallback((_now, metadata) => {
        if (attempt !== generation) return
        handle = undefined
        try {
          current()
          const fresh = Number.isSafeInteger(metadata.presentedFrames) && metadata.presentedFrames > highest
          if (fresh) highest = metadata.presentedFrames
          if (fresh && Number.isFinite(metadata.presentationTime) && metadata.presentationTime >= startedAt &&
              !video.paused && !video.seeking && video.readyState >= 2 && target !== undefined &&
              videoPresentedFrameAt(timeline, metadata.mediaTime * 1000) === target) {
            copy(metadata)
          } else request()
        } catch (error) { done(error) }
      })
    }
    request()
    // Bound actual playback even if a browser stops sending notifications.
    // The caller also retains the original public presentation deadline.
    cancelLimit = schedule(() => {
      if (attempt === generation) done(new Error('Muted video did not present the requested frame'))
    }, 2000)
    await video.play()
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
