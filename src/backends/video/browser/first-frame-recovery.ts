import type { VideoTimeline } from '../../../engine/ports/video.ts'
import { videoFrameAt, videoPresentedFrameAt, videoSampleStarted } from '../../../engine/media/video-time.ts'
import { matchesVideoClock, privateSamplePosition, seekableEndAt, videoSeekTime } from './clock-seek.ts'
import { deferVideoWarmup } from './presentation-refresh.ts'

type StartupVideo = Pick<HTMLVideoElement, 'paused' | 'ended' | 'muted' | 'readyState' | 'play' | 'pause' |
  'getVideoPlaybackQuality'> & Pick<EventTarget, 'addEventListener' | 'removeEventListener'> & {
    ownerDocument: { defaultView: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'> | null }
  }

type WarmupVideo = Pick<HTMLVideoElement, 'currentTime' | 'paused' | 'muted' | 'seeking' | 'ended' |
  'readyState' | 'error' | 'isConnected' | 'getVideoPlaybackQuality'> &
  Pick<EventTarget, 'addEventListener' | 'removeEventListener'> & {
    ownerDocument: Pick<Document, 'visibilityState'> & Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
  }

export interface SilentProgress {
  from: number
  to: number
  frames: number
}

/** Playback-quality counters do not identify the submitted samples. On a
 * still or slow opening even a rising counter may span just one picture.
 * Require three distinct new presentation instants before abandoning the
 * decoder. A binary search skips a whole run of coincident timestamps. */
function crossedThreePictures(timeline: VideoTimeline, from: number, to: number): boolean {
  let cursor = from * 1000
  const first = timeline.times[0]
  if (first === undefined || !Number.isFinite(first)) return false
  for (let step = 0; step < 3; step++) {
    const index = videoSampleStarted(first, cursor) ? videoFrameAt(timeline, cursor) + 1 : 0
    const time = timeline.times[index]
    if (time === undefined || !Number.isFinite(time) || time >= timeline.duration ||
        time <= cursor || !videoSampleStarted(time, to * 1000)) return false
    cursor = time
  }
  return true
}

/** A muted decoder may run the entire movie without delivering its armed
 * first-frame callback. Only a measured increase in non-dropped frames can
 * justify replacing it. A clock alone can at most rearm the same decoder. */
export function watchSilentProgress(video: WarmupVideo, allowed: () => boolean,
  stalled: (progress: SilentProgress) => void, action: 'replace' | 'rearm' = 'replace',
  timeline?: VideoTimeline): () => void {
  let start: { clock: number; count: number; last: number; uncounted: number } | undefined, closed = false
  const reset = () => { start = undefined }
  const sample = () => {
    if (closed) return
    if (!allowed() || video.ownerDocument.visibilityState !== 'visible' ||
        !video.isConnected || !video.muted || video.paused || video.seeking || video.ended ||
        video.readyState < 2 || video.error || typeof video.getVideoPlaybackQuality !== 'function') return reset()
    const clock = video.currentTime
    let quality: VideoPlaybackQuality
    try { quality = video.getVideoPlaybackQuality() } catch { return reset() }
    const { totalVideoFrames: total, droppedVideoFrames: dropped } = quality
    if (!Number.isFinite(clock) || clock < 0 || !Number.isSafeInteger(total) ||
        !Number.isSafeInteger(dropped) || dropped < 0 || total < dropped) return reset()
    const count = total - dropped
    if (!start || start.last > clock || start.count > count) {
      start = { clock, count, last: clock, uncounted: total === 0 ? 1 : 0 }
      return
    }
    // WebKit can report zero total frames across many timeupdates while
    // both the document paint and the initial registration are outstanding.
    // Ignore duplicate clocks and never treat dropped frames as zero totals.
    if (total !== 0) start.uncounted = 0
    else if (start.uncounted && clock > start.last) start.uncounted++
    start.last = clock
    const uncounted = action === 'rearm' && start.uncounted >= 4
    if (clock - start.clock < .75 || (!uncounted && count - start.count < 3)) return
    if (action === 'replace' && timeline && !crossedThreePictures(timeline, start.clock, clock)) return
    const progress = { from: start.clock, to: clock, frames: count - start.count }
    close()
    stalled(progress)
  }
  const resetEvents = ['pause', 'seeking', 'waiting', 'emptied', 'ended']
  const close = () => {
    if (closed) return
    closed = true
    video.removeEventListener('timeupdate', sample)
    video.ownerDocument.removeEventListener('visibilitychange', reset)
    for (const name of resetEvents) video.removeEventListener(name, reset)
    reset()
  }
  video.addEventListener('timeupdate', sample)
  video.ownerDocument.addEventListener('visibilitychange', reset)
  for (const name of resetEvents) video.addEventListener(name, reset)
  return close
}

/** An MP4 with an initial empty edit can expose a paused zero clock even
 * though the earliest settable time is the first picture (e.g. 1/6 s).
 * Moving that replacement decoder would lose the only exact handoff clock.
 * The frame callback must still prove presentation at the retained clock. */
export function holdInitialVideoClock(video: Pick<HTMLMediaElement, 'currentTime' | 'paused' | 'seeking' | 'seekable'>,
  firstMilliseconds: number | undefined, replacementSeconds: number | undefined): boolean {
  if (replacementSeconds === undefined || firstMilliseconds === undefined ||
      !Number.isFinite(firstMilliseconds) || !(replacementSeconds >= 0 && replacementSeconds * 1000 < firstMilliseconds) ||
      !video.paused || video.seeking || video.currentTime !== replacementSeconds) return false
  const ranges = video.seekable
  return !ranges.length || ranges.start(0) > replacementSeconds
}

/** A decoder which never played can still move to the next picture on
 * the seek from the first PTS back to an audio lead-in. Only take this
 * path for a real, stopped seek to the first indexed address. A browser
 * whose first seekable address is that PTS has no lead-in to restore. */
export function pausedOpeningAddress(
  video: Pick<HTMLVideoElement, 'paused' | 'seeking' | 'ended' | 'error' | 'readyState' |
    'currentTime' | 'duration' | 'seekable'>,
  timeline: VideoTimeline, restoreSeconds: number,
): number | undefined {
  const first = timeline.times[0], end = timeline.times[1] ?? timeline.duration
  if (!video.paused || video.seeking || video.ended || video.error || video.readyState < 2 ||
      !Number.isFinite(video.duration) || !Number.isFinite(timeline.duration) ||
      !(restoreSeconds >= 0 && restoreSeconds * 1000 < first - .001 && first + .001 < end &&
        end <= timeline.duration && first < video.duration * 1000) ||
      !matchesVideoClock(video.currentTime, first) || videoPresentedFrameAt(timeline, first) !== 0) return
  const address = videoSeekTime(video, restoreSeconds)
  if (!(address >= 0 && address * 1000 < first - .001)) return
  const until = seekableEndAt(video.seekable, address * 1000)
  if (until !== undefined && until >= first) return address
}

/** Returning to an opening audio lead-in or the first sample at zero
 * need not decode picture 1 when warmup stopped within picture 0.
 * The caller must still check every pixel across the return to the old clock.
 * Do not infer picture 0 from a clock within the empty edit itself. */
export function canRetainOpeningPicture(
  video: Pick<HTMLMediaElement, 'currentTime' | 'paused' | 'seeking' | 'readyState' | 'seekable'>,
  timeline: VideoTimeline, presentedTime: number | undefined, restoreSeconds: number,
): boolean {
  const first = timeline.times[0], next = timeline.times[1] ?? timeline.duration,
    stopped = video.currentTime * 1000
  if (!video.paused || video.seeking || video.readyState < 2 ||
      first === undefined || !Number.isFinite(first) || !Number.isFinite(next) ||
      !Number.isFinite(timeline.duration) || next > timeline.duration ||
      !(restoreSeconds >= 0 && restoreSeconds * 1000 < first || first === 0 && restoreSeconds === 0) ||
      presentedTime === undefined || videoPresentedFrameAt(timeline, presentedTime) !== 0 ||
      // Allow for DOM timestamp rounding at either edge. An unchanged first
      // clock already takes the normal no-op path.
      !(stopped > first + .001 && stopped < next - .001)) return false
  const ranges = video.seekable
  for (let i = 0; i < ranges.length; i++)
    if (ranges.start(i) <= restoreSeconds && ranges.end(i) >= video.currentTime) return true
  return false
}

type OpeningSeekVideo = Pick<HTMLVideoElement, 'paused' | 'seeking' | 'ended' | 'error' | 'readyState' |
  'currentTime' | 'duration' | 'seekable' | 'isConnected'>

function canReachOpening(video: OpeningSeekVideo, timeline: VideoTimeline): boolean {
  const first = timeline.times[0]
  if (!video.isConnected || !video.paused || video.ended || video.error ||
      video.readyState < 2 || !Number.isFinite(video.duration) ||
      !(first > 0 && first < video.duration * 1000 && first < timeline.duration) ||
      videoPresentedFrameAt(timeline, first) !== 0) return false
  const end = seekableEndAt(video.seekable, 0)
  return end !== undefined && end >= first
}

/** A paused decoder can expose the first PTS and a fully buffered frame
 * but never finish the seek from the preceding audio. Only retry that
 * address, while both clocks are still on the same continuous range. */
export function canRetryFirstSampleSeek(video: OpeningSeekVideo, timeline: VideoTimeline): boolean {
  const first = timeline.times[0]
  return video.seeking && video.readyState === 4 && timeline.audioStreams > 0 && first > .001 &&
    matchesVideoClock(video.currentTime, first) && canReachOpening(video, timeline)
}

/** A rewind can stick at zero with seeking still set, or report seeked
 * back at the first picture. Neither state completes a return to zero.
 * The latter requires a new seeked event and a confirmed opening PTS. */
export function canRetryOpeningRewind(video: OpeningSeekVideo, timeline: VideoTimeline,
  reverted?: { presentedTime: number; presentedFrames: number },
): boolean {
  const first = timeline.times[0]
  if (reverted) {
    if (video.seeking || first <= .001 || !(timeline.audioStreams > 0) ||
        !Number.isSafeInteger(reverted.presentedFrames) || reverted.presentedFrames <= 0 ||
        videoPresentedFrameAt(timeline, reverted.presentedTime) !== 0 ||
        !matchesVideoClock(video.currentTime, first)) return false
  } else if (!video.seeking || video.currentTime !== 0) return false
  return canReachOpening(video, timeline)
}

/** A private rewind into an audio lead-in can itself submit the next picture.
 * Watch before assigning the clock. Only a new, unambiguous presentation can
 * replace the planned excursion. It never proves that the opening is ready. */
export async function observeOpeningRewind(
  video: Pick<HTMLVideoElement, 'requestVideoFrameCallback' | 'cancelVideoFrameCallback'>,
  timeline: VideoTimeline, previous: number, signal: AbortSignal,
  rewind: () => Promise<boolean>, schedule: (finish: () => void, delay: number) => () => void,
): Promise<{ retained: boolean; count: number; displaced?: number }> {
  let live = true, handle: number | undefined, count = previous, displaced: number | undefined
  let failed: { error: unknown } | undefined
  let finish!: () => void, cancelWait = () => {}
  const submitted = new Promise<void>(resolve => { finish = resolve })
  const check = () => {
    if (signal.aborted) throw new Error('Video operation cancelled')
    if (failed) throw failed.error
  }
  const arm = () => {
    const pending = video.requestVideoFrameCallback((_now, metadata) => {
      if (!live || signal.aborted || handle !== pending) return
      handle = undefined
      if (Number.isSafeInteger(metadata.presentedFrames) && metadata.presentedFrames > count) {
        count = metadata.presentedFrames
        const time = metadata.mediaTime * 1000, frame = videoPresentedFrameAt(timeline, time)
        if (frame !== undefined && frame > 0 && Number.isFinite(metadata.presentationTime) &&
            metadata.presentationTime >= 0) {
          displaced = time
          finish()
          return
        }
      }
      try { arm() }
      catch (error) { failed = { error }; finish() }
    })
    handle = pending
  }
  check()
  signal.addEventListener('abort', finish, { once: true })
  try {
    arm()
    const retained = await rewind()
    check()
    // A seeked event and the pixel change can precede the compositor
    // notification. Never add a wait to a successful byte-for-byte return.
    if (!retained && displaced === undefined) {
      cancelWait = schedule(finish, 100)
      await submitted
      check()
    }
    return { retained: retained && displaced === undefined, count, displaced }
  } finally {
    live = false
    signal.removeEventListener('abort', finish)
    cancelWait()
    if (handle !== undefined) video.cancelVideoFrameCallback(handle)
  }
}

/** A newly selected decoder may already have submitted its first sample
 * at zero. Restoring the outgoing track's interior clock does not always
 * submit it a second time. Require a real opening PTS and an uninterrupted
 * addressable interval. For a language change it must also keep the
 * outgoing graph's complete image, even with a single video track. */
export function canRetainSelectedOpening(
  video: Pick<HTMLVideoElement, 'currentTime' | 'paused' | 'seeking' | 'ended' | 'error' |
    'videoWidth' | 'videoHeight' | 'readyState' | 'duration' | 'seekable'>,
  timeline: VideoTimeline, presentedTime: number | undefined, seconds: number,
): boolean {
  const track = timeline.videoTracks?.[timeline.selectedVideoStream ?? 0],
    end = timeline.times[1] ?? timeline.duration, position = seconds * 1000
  if (!track || (timeline.videoStreams < 2 && timeline.audioStreams < 2) ||
      video.videoWidth !== track.width || video.videoHeight !== track.height ||
      !video.paused || video.ended || video.seeking || video.error || video.readyState < 2 || video.currentTime !== 0 ||
      timeline.times[0] !== 0 || presentedTime === undefined || videoPresentedFrameAt(timeline, presentedTime) !== 0 ||
      !Number.isFinite(end) || !Number.isFinite(timeline.duration) || end > timeline.duration ||
      !Number.isFinite(video.duration) || !(seconds < video.duration && position > .001 && position < end - .001))
    return false
  const ranges = video.seekable
  return ranges.length > 0 && ranges.start(0) === 0 && ranges.end(0) >= seconds
}

/** VCD and MPEG openings can start after their audio. A private return
 * from a later picture must submit the opening sample before the original
 * empty edit's clock is restored. Never change a public seek or handoff. */
export function firstFrameRecoveryPosition(video: Pick<HTMLMediaElement, 'currentTime' | 'seekable'>,
  timeline: VideoTimeline, restoreSeconds: number | undefined): number {
  const first = Math.max(0, timeline.times[0]!), next = timeline.times[1]
  if (!first || Number.isInteger(first * 1000) || restoreSeconds === undefined ||
      !(restoreSeconds >= 0 && restoreSeconds * 1000 < first) ||
      next === undefined || !videoSampleStarted(next, video.currentTime * 1000)) return first
  return privateSamplePosition(video, timeline, 0) ?? first
}

/** A decoder can regress to a cached clock at pause. Evidence of playback
 * past the first picture invalidates the shortcut, never proves an image.
 * Use elapsed time only for the known zero-at-both-ends case. */
export function needsFreshOpening(video: Pick<HTMLMediaElement, 'currentTime' | 'paused' | 'playbackRate'>,
  timeline: VideoTimeline, playingMilliseconds: number, beforePause?: number): boolean {
  const first = timeline.times[0], next = timeline.times[1], stopped = video.currentTime * 1000
  if (!video.paused || !(first >= 0 && next > first && next < timeline.duration) ||
      !(stopped >= 0 && stopped < next) || videoPresentedFrameAt(timeline, first) !== 0) return false
  if (beforePause !== undefined && beforePause >= next && beforePause < timeline.duration) return true
  const elapsed = playingMilliseconds * video.playbackRate
  return first === 0 && stopped === 0 && Number.isFinite(elapsed) && playingMilliseconds > 0 && elapsed >= next
}

/** Some paused decoders do not submit a frame again when a startup warmup
 * returns to the very sample it just presented. Only that observed sample
 * qualifies for a private excursion: a different addressable sample must be
 * really presented before returning through the ordinary first-frame gate.
 * Values from the indexed timeline and presentedTime are milliseconds. */
export function firstFrameRecoveryExcursion(video: Pick<HTMLMediaElement, 'currentTime' | 'seekable'>,
  timeline: VideoTimeline, presentedTime: number | undefined, refresh = false,
  beforePause?: number): { position: number; frame: number } | undefined {
  const first = timeline.times[0]
  if (first === undefined || first < 0 || presentedTime === undefined ||
      videoPresentedFrameAt(timeline, presentedTime) !== 0 ||
      !Number.isFinite(video.currentTime) || (!refresh && Math.abs(video.currentTime - first / 1000) <= 1e-8))
    return undefined
  const current = videoFrameAt(timeline, video.currentTime * 1000), seekable = video.seekable
  const previous = refresh && beforePause !== undefined && beforePause >= 0 && beforePause < timeline.duration
    ? videoFrameAt(timeline, beforePause) : undefined
  if (refresh && (!seekable.length || !(seekable.start(0) * 1000 <= first))) return
  // A delayed callback can still report the first sample while the stopped
  // decoder already holds the second. Avoid both identities without scanning
  // a long movie. For a boundary between DOM microseconds, enter the sample
  // from its interior: rounding the public clock down can resubmit frame 0.
  for (const frame of [1, 2]) {
    const start = timeline.times[frame]
    if (frame === current || frame === previous || start === undefined || start <= first) continue
    const position = privateSamplePosition({ seekable }, timeline, frame)
    if (position === undefined) continue
    // Never leave the initial seekable range to check a suspect clock.
    if (refresh && !(seekable.end(0) * 1000 >= position)) continue
    return { position, frame }
  }
  return undefined
}

/** A pause can report paused=true before the platform has published its
 * stopped clock. Subscribe before stopping it and wait for the actual pause
 * event, so recovery and track handoff never reuse an earlier cached clock. */
export function pauseVideoForClock(video: EventTarget & { readonly paused: boolean },
  signal: AbortSignal, options: { stop(): void; schedule(callback: () => void, delay: number): () => void;
    confirm?(): Promise<void> }): Promise<void> {
  return new Promise((resolve, reject) => {
    const alreadyPaused = video.paused
    let settled = false, stopped = false, observed = false, confirming = false, cancelTimeout = () => {}
    const done = (error?: unknown) => {
      if (settled) return
      settled = true
      cancelTimeout()
      video.removeEventListener('pause', paused)
      signal.removeEventListener('abort', cancel)
      error === undefined ? resolve() : reject(error)
    }, complete = () => {
      if (!stopped || settled || confirming) return
      if (signal.aborted) cancel()
      else if (alreadyPaused || observed) {
        if (!video.paused) return done(new Error('Video pause did not stop playback'))
        if (alreadyPaused || !options.confirm) return done()
        confirming = true
        try { void options.confirm().then(() => done(), done) }
        catch (error) { done(error) }
      }
    }, paused = () => { observed = true; complete() },
      cancel = () => done(new Error('Video pause cancelled'))
    try {
      if (!alreadyPaused && !signal.aborted) {
        video.addEventListener('pause', paused)
        signal.addEventListener('abort', cancel, { once: true })
        cancelTimeout = options.schedule(() => done(new Error('Video pause timed out')), 15000)
        if (settled) cancelTimeout()
      }
      // Cleanup is still required for an already cancelled or paused warmup.
      // A synchronous test/event cannot publish success until stop returns.
      options.stop()
      stopped = true
      complete()
    } catch (error) { done(error) }
  })
}

type PauseSchedule = (callback: () => void, delay: number) => () => void
type PauseClock = Pick<HTMLVideoElement, 'paused' | 'currentTime' | 'readyState' | 'seeking' | 'duration' |
  'ended' | 'seekable' | 'error'>
type PauseOrigin = {
  signal: AbortSignal
  beforePause?: number
  inspected?: number
  confirmed(seconds: number): void
} | {
  beforePause: number
  frameAt(milliseconds: number): number
  suspended?(seconds: number): void
}
const pauseClockDelay = 32

function seekableTogether(ranges: TimeRanges, low: number, high: number): boolean {
  for (let i = 0; i < ranges.length; i++)
    if (ranges.start(i) <= low && high <= ranges.end(i)) return true
  return false
}

function verifyPausedClock(video: PauseClock, seconds: number): void {
  if (!video.paused || video.error || video.ended || video.seeking || video.readyState < 2 ||
      !matchesVideoClock(video.currentTime, seconds * 1000))
    throw new Error('Video decoder did not restore the pause event clock')
}

/** WebKit can publish a second media clock after dispatching pause.
 * An active track change must also prevent a jump back to the last seek
 * when the replacement starts. Both clocks must be in one seekable range. */
export async function confirmPlaybackClock(
  video: PauseClock,
  timeline: VideoTimeline | undefined, signal: AbortSignal, schedule: PauseSchedule,
  restore: (seconds: number) => Promise<void>,
  origin?: PauseOrigin,
): Promise<void> {
  const handoff = origin && 'confirmed' in origin ? origin : undefined
  const playback = origin && 'frameAt' in origin ? origin : undefined
  const stopped = video.currentTime, before = handoff?.beforePause
  if (!timeline?.times.length || video.ended || video.seeking || video.readyState < 2 || video.error ||
      !(stopped > 0 && stopped < video.duration && stopped * 1000 < timeline.duration)) return
  const frame = videoFrameAt(timeline, stopped * 1000), start = timeline.times[frame],
    end = timeline.times[frame + 1] ?? timeline.duration
  if (!(start >= 0 && videoSampleStarted(start, stopped * 1000)) || videoPresentedFrameAt(timeline, start) !== frame) return
  // A just-completed playing seek can fall back to its target by the
  // pause event itself. For a rollback across pictures require two
  // independent moving readings inside the same later sample: one already
  // reported to the game, then one just before stopping this decoder.
  let frozen = stopped, crossFrame = false
  if (handoff && !handoff.signal.aborted && before !== undefined && before > stopped &&
      !matchesVideoClock(stopped, before * 1000) && before < video.duration) {
    if (before * 1000 < end - .001) frozen = before
    else if (handoff.inspected !== undefined && handoff.inspected <= before) {
      const moving = videoFrameAt(timeline, before * 1000), left = timeline.times[moving],
        right = timeline.times[moving + 1] ?? timeline.duration
      if (moving > frame && left >= end && left + .001 < handoff.inspected * 1000 &&
          before * 1000 < right - .001 && right <= timeline.duration &&
          videoPresentedFrameAt(timeline, left) === moving) {
        frozen = before
        crossFrame = true
      }
    }
  }
  const position = frozen * 1000
  if (!crossFrame && !(start + .001 < position && position < end - .001)) return
  const check = () => {
    if (signal.aborted) throw new Error('Video pause cancelled')
    if (!video.paused || video.error) throw new Error('Video pause did not stop playback')
  }
  check()
  // Keep the shared pause and its deadline active across the platform's
  // queued clock update. No animation callback is required on a hidden page.
  await new Promise<void>(resolve => {
    const finish = () => { signal.removeEventListener('abort', cancel); resolve() }
    const cancel = () => { clear(); finish() }
    const clear = schedule(finish, pauseClockDelay)
    signal.addEventListener('abort', cancel, { once: true })
  })
  check()
  const later = video.currentTime
  if (video.ended || video.seeking || video.readyState < 2 || !(later >= 0 && later < video.duration)) return
  if (frozen !== stopped && (handoff?.signal.aborted || later > frozen || !videoSampleStarted(start, later * 1000))) return
  const moving = playback && playback.beforePause > 0 && playback.beforePause <= stopped ? playback : undefined
  const publish = () => {
    // Keep the original double, even if seeking the old element rounded it
    // to a whole microsecond. A withdrawn stage cannot supply a new clock.
    if (handoff && !handoff.signal.aborted) handoff.confirmed(frozen)
    // A suspended movie can receive a much later timeupdate. Remember
    // only a settled clock, and never retry a reset already corrected here.
    if (later > 0) moving?.suspended?.(frozen)
  }
  if (matchesVideoClock(later, position)) return publish()
  // An advancing clock after pause is not a stable rollback.
  if (crossFrame && !matchesVideoClock(later, stopped * 1000)) return
  if (later < frozen) {
    if (handoff) {
      if (handoff.signal.aborted || later * 1000 < timeline.times[0]!) return
    } else if (!moving?.suspended || later !== 0) return
  } else if (later * 1000 >= end - .001) {
    // The presentation boundary can pass between pause and the platform's
    // last clock publication, even though GetFrame still names the same
    // frame. Only the running decoder may correct that single boundary.
    const time = later * 1000, nextEnd = timeline.times[frame + 2] ?? timeline.duration
    if (!moving ||
        time - position > pauseClockDelay || !(end + .001 < time && time < nextEnd - .001) ||
        videoPresentedFrameAt(timeline, end) !== frame + 1) return
    const publicFrame = moving.frameAt(position)
    if (!Number.isSafeInteger(publicFrame) || publicFrame < 0 || publicFrame !== moving.frameAt(time)) return
  }
  if (!seekableTogether(video.seekable, Math.min(stopped, frozen, later), Math.max(frozen, later))) return
  await restore(frozen)
  check()
  verifyPausedClock(video, frozen)
  publish()
}

/** The committed decoder owns its pause event, even if the track change
 * that requested it is withdrawn before the browser dispatches it. */
export class VideoPlaybackPause {
  private wait?: Promise<void>
  suspendedClock?: number
  get pending(): Promise<void> | undefined { return this.wait }

  /** A paused WebKit decoder can return to zero without a seek, long
   * after pause settled. Share the correction with commands and resume
   * exactly as for the initial pause, without polling the hidden page. */
  restoreIfReset(video: PauseClock, restore: (seconds: number) => Promise<void>): Promise<void> | undefined {
    const seconds = this.suspendedClock
    if (seconds === undefined || this.wait) return
    const current = video.currentTime
    const stable = video.paused && !video.seeking && !video.ended && !video.error && video.readyState >= 2
    if (stable && matchesVideoClock(current, seconds * 1000)) return
    this.suspendedClock = undefined
    if (!stable || current !== 0 || !(seconds > 0 && seconds < video.duration) ||
        !seekableTogether(video.seekable, 0, seconds)) return
    const wait = Promise.resolve().then(() => restore(seconds))
      .then(() => verifyPausedClock(video, seconds))
      .finally(() => { if (this.wait === wait) this.wait = undefined })
    this.wait = wait
    return wait
  }

  start(video: EventTarget & { readonly paused: boolean; pause(): void }, lifetime: AbortSignal,
    schedule: PauseSchedule, handoff?: AbortSignal, confirm?: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (this.wait) return this.wait
    const controller = new AbortController()
    const close = () => controller.abort()
    const withdraw = () => {
      // Once paused becomes true, a queued native event still belongs to
      // this decoder. A new command must wait for it before reusing the clock.
      // If pause has not taken effect, let the new owner stop it directly.
      if (video.paused) return
      this.wait = undefined
      close()
    }
    if (lifetime.aborted) close()
    else lifetime.addEventListener('abort', close, { once: true })
    const wait = pauseVideoForClock(video, controller.signal, { stop: () => video.pause(), schedule,
      confirm: confirm && (() => confirm(controller.signal)) })
      .finally(() => {
        close()
        lifetime.removeEventListener('abort', close)
        handoff?.removeEventListener('abort', withdraw)
        if (this.wait === wait) this.wait = undefined
      })
    this.wait = wait
    if (handoff?.aborted) withdraw()
    else handoff?.addEventListener('abort', withdraw, { once: true })
    return wait
  }
}

/** A stalled private decoder may need to run before it submits its first image.
 * This never substitutes loadeddata, a timer or a decoded-frame count for rVFC.
 * The caller still owns that gate and must restore the starting media clock. */
export function recoverVideoFirstFrame(video: StartupVideo, options: {
  schedule(callback: () => void, delay: number): () => void
  allowed(): boolean
  /** The private open has completed a real forward seek across its initial
   * empty edit and is still paused at its first sample, without any rVFC. */
  initialSampleSeek?(): boolean
  /** Refresh the pre-load registration once on a private decoder which
   * must be kept. The caller still validates the picture and the rewind. */
  rearmPaused?(): void
  /** Recheck the private presentation owner when the decoder can actually
   * restart. Page or game suspension can outlive the original ended event. */
  replayOnEnded?: { allowed(): boolean; rearm(): void }
  started(): void
  failed(error: unknown): void
}) {
  const muted = video.muted
  let elapsed = false, started = false, closed = false, suspended = false,
    pending = false, retry = false, denied: string | undefined
  let cancelPaint: (() => void) | undefined, waitedForPaint = false, rearmedPaused = false
  const retirePaint = () => { cancelPaint?.(); cancelPaint = undefined }
  let playingSince: number | undefined
  const playing = () => {
    if (!suspended && !video.paused && video.muted) playingSince ??= performance.now()
  }
  const interrupted = () => { playingSince = undefined }
  const interruptions = ['pause', 'waiting', 'seeking', 'ended', 'ratechange']
  let replay: 'disabled' | 'waiting' | 'requested' | 'spent' = options.replayOnEnded ? 'waiting' : 'disabled'
  const ended = () => {
    if (!started || closed || replay !== 'waiting' || !video.ended || !video.paused) return
    replay = 'requested'
    resume()
  }
  const resume = (): void => {
    if (!elapsed || closed || suspended || denied || cancelPaint || !options.allowed()) return
    // The exhausted decoder has no more frames to submit. Only an actual
    // ended event grants one restart, even across page or game suspension.
    if (video.ended && replay !== 'requested') return
    if (pending) { retry = true; return }
    if (!started) {
      // Ordinary preloading still requires zero decoded frames. A completed
      // startup seek across an empty edit can count decoded frames without
      // delivering the armed rVFC (the archived WebKit bilingual opening).
      if (!video.paused || video.readyState !== 4 || typeof video.getVideoPlaybackQuality !== 'function' ||
          ((rearmedPaused || video.getVideoPlaybackQuality().totalVideoFrames !== 0) && !options.initialSampleSeek?.())) return
      // WebKit submitted the paused opening at 3436 ms but delivered it at
      // 4621 ms, after a timer had already started the decoder. Recheck all
      // eligibility conditions before moving, muting or playing the element.
      const view = video.ownerDocument.defaultView
      if (view && waitedForPaint && !rearmedPaused && options.rearmPaused && options.initialSampleSeek?.()) {
        // The original request predates src/load. Let its pending rendering
        // update finish first. Give the loaded, paused decoder one fresh
        // registration at the same clock before resorting to muted playback.
        rearmedPaused = true
        waitedForPaint = false
        try { options.rearmPaused() } catch (error) { options.failed(error); return }
        return resume()
      }
      if (view && !waitedForPaint) {
        const proceed = () => {
          cancelPaint = undefined
          waitedForPaint = true
          resume()
        }
        // On a fresh registration the next page paint came just 17 ms
        // later, before native metadata delivery. Give only this paused
        // request the full existing refresh window. A real frame cancels
        // the wait immediately, including during page suspension.
        cancelPaint = deferVideoWarmup(view, options.schedule, proceed, rearmedPaused)
        return
      }
      try { options.started() } catch (error) { options.failed(error); return }
      started = true
      video.muted = true
      video.addEventListener('playing', playing)
      for (const event of interruptions) video.addEventListener(event, interrupted)
      if (replay === 'waiting') video.addEventListener('ended', ended)
    }
    if (!video.paused) return
    // play() on ended media seeks back to its earliest position. A request
    // made before src/load has already missed every decoded sample. Arm a
    // fresh one on this same muted decoder under the existing deadline.
    if (replay === 'requested') {
      const owner = options.replayOnEnded
      if (!video.ended || !video.muted || !owner?.allowed()) return
      replay = 'spent'
      try { owner.rearm() } catch (error) { options.failed(error); return }
      if (closed || suspended || !options.allowed()) return
    }
    pending = true
    retry = false
    try {
      void video.play().then(() => {
        pending = false
        if (closed) return
        if (suspended || !options.allowed()) video.pause()
        else if (replay === 'requested' && retry) resume()
      }, (error: unknown) => {
        pending = false
        if (closed) return
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          // Retain the ordinary rVFC wait and its original deadline. A policy
          // rejection must not turn an unpresented frame into a successful open.
          denied = error.message || error.name
          video.pause()
          video.muted = muted
        } else if (error instanceof DOMException && error.name === 'AbortError') {
          if (retry) { retry = false; resume() }
        } else options.failed(error)
      })
    } catch (error) { pending = false; options.failed(error) }
  }
  // This is a recovery opportunity inside the existing 15 s first-frame
  // deadline, not an extension of that deadline or a source of frame proof.
  const cancel = options.schedule(() => { elapsed = true; resume() }, 1000)
  return {
    get started() { return started },
    get rearmedPaused() { return rearmedPaused },
    get playingSince() { return playingSince },
    get replayed() { return replay === 'spent' },
    get denied() { return denied },
    resume() { suspended = false; resume() },
    suspend() { suspended = true; retirePaint(); interrupted(); if (started && !closed) video.pause() },
    close() {
      if (closed) return
      closed = true
      cancel()
      retirePaint()
      interrupted()
      video.removeEventListener('playing', playing)
      for (const event of interruptions) video.removeEventListener(event, interrupted)
      if (replay !== 'disabled') video.removeEventListener('ended', ended)
      if (started) { try { video.pause() } finally { video.muted = muted } }
    },
  }
}
