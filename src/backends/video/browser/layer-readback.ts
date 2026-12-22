import type { VideoTimeline } from '../../../engine/ports/video.ts'
import { videoClockFrameAt, videoClockFrameUpdate, videoFrameAt, videoPresentedFrameAt } from '../../../engine/media/video-time.ts'
import { seekableEndAt } from './clock-seek.ts'

/** Only the actual last Layer picture can keep an end cue open. An audio
 * tail, cadence mismatch or duplicate PTS must not turn EOF into a frame. */
export function finalLayerSample(timeline: VideoTimeline | undefined, duration: number, cue: number): number | undefined {
  if (!timeline || !(cue > 0) || !Number.isFinite(duration) || timeline.times.length < 2) return
  const last = timeline.times.length - 1, time = timeline.times[last]!
  if (!(time >= 0 && time < duration && time < timeline.duration) ||
      videoClockFrameAt(timeline, time) !== cue || videoClockFrameAt(timeline, duration) !== cue + 1 ||
      videoPresentedFrameAt(timeline, time) !== last) return
  return last
}

/** A delayed penultimate submission can arrive after the clock has rounded
 * all the way up to the frame count. EC_UPDATE would then consume a cue
 * for a picture that has not arrived yet. Drop only that stale submission,
 * including when the clock advanced during a deferred Layer readback. */
export function layerPlaybackFrame(timeline: VideoTimeline | undefined, clockFrame: number,
  submitted: number, finalSample: number | undefined): number | undefined {
  const frame = videoClockFrameUpdate(1, clockFrame, videoClockFrameAt(timeline, submitted))
  if (timeline && finalSample !== undefined && frame >= videoClockFrameAt(timeline, timeline.times[finalSample]!) &&
      videoPresentedFrameAt(timeline, submitted) !== finalSample) return
  return frame
}

/** A moving decoder can lose the callback armed at play(). Permit one
 * new registration while there is still another picture to be submitted.
 * The media clock can authorize a request, never complete it. */
export function retryLayerSubmission(timeline: VideoTimeline, last: number, prior: number | undefined, clock: number): boolean {
  if (prior === undefined || !Number.isFinite(clock) || clock < 0) return false
  const seen = videoPresentedFrameAt(timeline, prior), current = videoFrameAt(timeline, clock)
  return seen !== undefined && current >= seen + 3 && current < last && clock - prior >= 250
}

/** A delayed first playback callback can reach drawImage several
 * pictures into the movie. Only a silent, unedited opening can be
 * replayed without repeating sound or crossing an edit. */
export function lateLayerOpening(video: Pick<HTMLVideoElement, 'paused' | 'seeking' | 'ended' | 'readyState' |
  'currentTime' | 'duration' | 'error' | 'seekable'>, timeline: VideoTimeline | undefined): boolean {
  if (!timeline || timeline.audioStreams !== 0 || timeline.times[0] !== 0 ||
      video.paused || video.seeking || video.ended || video.error || video.readyState < 2 ||
      !(video.currentTime < video.duration && Number.isFinite(video.duration))) return false
  const clock = video.currentTime * 1000, end = seekableEndAt(video.seekable, 0)
  return end !== undefined && clock <= end && retryLayerSubmission(timeline, timeline.times.length - 1, 0, clock)
}

/** The compositor can submit sample N while drawImage still reads sample
 * N-1. Only delay an actual, uniquely indexed submission immediately ahead
 * of the media clock. Cadence-rounded frame numbers are not sample IDs. */
export function layerReadbackIsEarly(timeline: VideoTimeline | undefined, clock: number, submitted: number): boolean {
  if (!timeline || !Number.isFinite(clock) || clock < 0) return false
  // Firefox can round both mediaTime and currentTime down to 0.083333 s.
  // The submission identifies the 1/12 s picture, but the playback clock
  // still belongs to its predecessor. Compare against the indexed boundary.
  const frame = videoPresentedFrameAt(timeline, submitted)
  return frame !== undefined && frame > 0 && clock >= timeline.times[frame - 1]! &&
    clock < timeline.times[frame]! && videoFrameAt(timeline, clock) === frame - 1
}

type Refresh = Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>

/** A single copy of an observed rVFC can wait through a paint. This never
 * generates a frame event from a clock, an animation tick or an EOF alone. */
export class LayerReadback {
  private job?: { handle: number; copy(): void }
  constructor(private readonly refresh: Refresh) {}
  get pending(): boolean { return this.job !== undefined }
  cancel(): void {
    const job = this.job
    if (!job) return
    this.job = undefined
    this.refresh.cancelAnimationFrame(job.handle)
  }
  finish(): void {
    const job = this.job
    if (!job) return
    this.cancel()
    job.copy()
  }
  submit(now: number, early: () => boolean, copy: () => void): void {
    // Keep listening for newer real submissions while waiting. If they
    // arrive as fast as display refresh, deliver the newest immediately
    // instead of postponing forever or labelling it with an older PTS.
    if (this.job || !early()) {
      this.cancel()
      copy()
      return
    }
    const job = { handle: 0, copy }
    let first = true, rechecked = false
    const present = (tick: number) => {
      if (this.job !== job) return
      // An rAF registered inside rVFC may run in that very same refresh.
      // Firefox's observed 21 ms lead can also span a whole 60 Hz refresh.
      // Allow only one more paint if the clock is still on the old sample.
      const sameTick = first && tick <= now
      if (!sameTick && (rechecked || !early())) {
        this.job = undefined
        copy()
        return
      }
      rechecked = !sameTick
      first = false
      job.handle = this.refresh.requestAnimationFrame(present)
    }
    job.handle = this.refresh.requestAnimationFrame(present)
    this.job = job
  }
}
