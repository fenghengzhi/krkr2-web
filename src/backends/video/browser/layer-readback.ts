import type { VideoTimeline } from '../../../engine/ports/video.ts'
import { videoFrameAt, videoPresentedFrameAt } from '../../../engine/media/video-time.ts'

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
