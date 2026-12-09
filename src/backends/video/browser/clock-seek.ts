import type { VideoTimeline } from '../../../engine/ports/video.ts'
import { videoPresentedFrameAt } from '../../../engine/media/video-time.ts'

/** Use the media element's addressable clock when waiting for a paused frame.
 * At a gap's midpoint HTML uses the current playback position to choose
 * between the two equally near endpoints. */
export function videoSeekTime(video: Pick<HTMLMediaElement, 'seekable' | 'currentTime' | 'duration'>, time: number): number {
  const ranges = video.seekable
  if (!Number.isFinite(time) || time < 0 || time > video.duration || !ranges.length) return time
  let previousEnd: number | undefined
  for (let index = 0; index < ranges.length; index++) {
    const start = ranges.start(index), end = ranges.end(index)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return time
    if (time < start) {
      if (previousEnd === undefined) return start
      const before = time - previousEnd, after = start - time
      if (before === after) return video.currentTime <= time ? previousEnd : start
      return before < after ? previousEnd : start
    }
    if (time <= end) return time
    previousEnd = end
  }
  return previousEnd ?? time
}

/** A validated complete MP4 timeline can extend past the first fragment that
 * the browser has indexed at loadeddata. Do not mistake that growing prefix
 * for the end of the movie. Genuine gaps, an unavailable timeline and targets
 * before the first video sample retain the ordinary nearest-endpoint rule. */
export function videoSeekIndexPending(video: Pick<HTMLMediaElement, 'seekable' | 'duration'>,
  timeline: VideoTimeline | undefined, time: number): boolean {
  const first = timeline?.times[0], milliseconds = time * 1000
  if (first === undefined || !Number.isFinite(time) || time < 0 || time > video.duration ||
      milliseconds < first || milliseconds >= timeline!.duration) return false
  const ranges = video.seekable
  if (!ranges.length) return true
  if (ranges.length !== 1) return false
  const start = ranges.start(0), end = ranges.end(0)
  return Number.isFinite(start) && Number.isFinite(end) && start <= end &&
    start <= first / 1000 + 0.000001 && time > end
}

/** currentTime changes at seek initiation, before the decoder finishes.
 * Join an existing same-target seek without restarting it; a clock match is
 * complete only once seeking is false and decoded data is available. */
export async function seekVideoClock(video: Pick<HTMLMediaElement, 'currentTime' | 'paused' | 'seeking' | 'readyState'>,
  time: number, wait: (ready: () => boolean, start?: () => void) => Promise<void>): Promise<void> {
  const playing = !video.paused, changed = Math.abs(video.currentTime - time) > 1e-8,
    ready = () => !video.seeking && video.readyState >= 2 &&
      (playing ? video.currentTime >= time - 1e-6 : Math.abs(video.currentTime - time) < 1e-6)
  if (changed || !ready()) await wait(ready, changed ? () => { video.currentTime = time } : undefined)
}

export interface ClockPresentationSource {
  timeline: VideoTimeline
  previousTime: number
  seenSamples: Pick<ReadonlySet<number>, 'has'>
}

/** One bit per validated MP4 sample, allocated only after the first observed
 * PTS. The format reader admits at most one million samples per active track.
 * Keep all history, including long playback; never evict an old sample and
 * make it eligible for the additional proof again. */
export class VideoSampleHistory {
  private bits?: Uint8Array
  private complete: boolean
  constructor(private readonly sampleCount: number) {
    this.complete = Number.isSafeInteger(sampleCount) && sampleCount > 0 && sampleCount <= 1000000
  }
  get available(): boolean { return this.complete }
  get allocatedBytes(): number { return this.bits?.byteLength ?? 0 }
  record(frame: number | undefined): void {
    if (!this.complete) return
    if (frame === undefined || !Number.isSafeInteger(frame) || frame < 0 || frame >= this.sampleCount) {
      this.dispose()
      return
    }
    this.bits ??= new Uint8Array(Math.ceil(this.sampleCount / 8))
    const at = frame >>> 3
    this.bits[at] = this.bits[at]! | (1 << (frame & 7))
  }
  has(frame: number): boolean {
    // Incomplete/retired history conservatively refuses every extra proof,
    // including references captured by an operation before its retirement.
    if (!this.complete || !Number.isSafeInteger(frame) || frame < 0 || frame >= this.sampleCount) return true
    return !!(this.bits && (this.bits[frame >>> 3]! & (1 << (frame & 7))))
  }
  dispose(): void { this.complete = false; this.bits = undefined }
}

/** AVFoundation's WebKit metadata uses now-(currentTime-framePTS) for its
 * presentation timestamp. A paused seek inside a sample can therefore report
 * a new buffer with a timestamp before this request. Recover that acquisition
 * time only for a new, uniquely indexed sample containing both frozen clocks.
 * Same-sample, previously observed or unindexed frames keep the original gate.
 * Timeline/position/previousTime are milliseconds; DOM mediaTime is seconds. */
export function hasClockAlignedPresentation(source: ClockPresentationSource, position: number,
  currentSeconds: number, metadata: VideoFrameCallbackMetadata, startedAt: number, receivedAt: number): boolean {
  const { timeline, previousTime, seenSamples } = source,
    frame = videoPresentedFrameAt(timeline, metadata.mediaTime * 1000),
    previous = videoPresentedFrameAt(timeline, previousTime)
  if (frame === undefined || previous === undefined || frame === previous || seenSamples.has(frame) ||
      !Number.isFinite(metadata.presentationTime) || metadata.presentationTime < 0 ||
      !Number.isFinite(currentSeconds) || !Number.isFinite(position) ||
      !Number.isFinite(startedAt) || !Number.isFinite(receivedAt)) return false
  const start = timeline.times[frame]!, end = timeline.times[frame + 1] ?? timeline.duration,
    current = currentSeconds * 1000
  if (!Number.isFinite(end) || end <= start || position < start || position >= end ||
      current < start || current >= end || Math.abs(current - position) > 0.001) return false
  const acquiredAt = metadata.presentationTime + (currentSeconds - metadata.mediaTime) * 1000
  return acquiredAt >= startedAt && acquiredAt <= receivedAt
}

/** A public frame seek sets a media clock. A fresh compositor submission is a
 * separate condition: its mediaTime need not equal that requested clock.
 * Keep this gate distinct from exact-PTS lookup and retained-image comparison. */
export interface ClockPresentationTarget {
  contains(mediaTime: number): boolean
  exact(mediaTime: number): boolean
}

export function waitForClockPresentation(
  video: HTMLVideoElement,
  position: number,
  previousFrames: number,
  signal: AbortSignal,
  current: () => void,
  seek: () => Promise<void>,
  deadline: (expired: () => void) => () => void,
  observe: (metadata: VideoFrameCallbackMetadata) => void,
  source?: ClockPresentationSource,
  target?: ClockPresentationTarget,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const startedAt = performance.now()
    let settled = false, sought = false, presented = false, callback: number | undefined
    let cancelTimeout = () => {}
    const done = (error?: unknown) => {
      if (settled) return
      settled = true
      cancelTimeout()
      if (callback !== undefined) video.cancelVideoFrameCallback(callback)
      signal.removeEventListener('abort', cancel)
      error ? reject(error) : resolve()
    }, complete = () => {
      if (settled || !sought || !presented) return
      try {
        current()
        if (video.seeking || video.readyState < 2 ||
            Math.abs(video.currentTime * 1000 - position) > 0.001)
          throw new Error('Video frame seek changed the requested media clock')
        done()
      } catch (error) { done(error) }
    }, cancel = () => done(new Error('Video operation cancelled')),
      request = () => {
        callback = video.requestVideoFrameCallback((_now, metadata) => {
          callback = undefined
          if (settled) return
          try {
            current()
            // A counter increase remains mandatory for either timestamp
            // proof. No readyState, pixel similarity or seeked-only fallback.
            const mediaTime = metadata.mediaTime * 1000
            // Ordinary position seeks already accepted the selected sample's
            // exact PTS before this shared gate. Preserve that domain when a
            // browser backdates compositor timestamps, including revisiting a
            // seen sample. Interval-only reports still require timestamp proof.
            if ((target && !target.contains(mediaTime)) ||
                !Number.isSafeInteger(metadata.presentedFrames) || metadata.presentedFrames <= previousFrames ||
                ((!Number.isFinite(metadata.presentationTime) || metadata.presentationTime < startedAt) &&
                 !target?.exact(mediaTime) &&
                 !(source && hasClockAlignedPresentation(source, position, video.currentTime,
                   metadata, startedAt, performance.now())))) {
              request()
              return
            }
            observe(metadata)
            presented = true
            complete()
          } catch (error) { done(error) }
        })
      }
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) { cancel(); return }
    cancelTimeout = deadline(() => done(new Error('Video frame seek presentation timed out')))
    try {
      current()
      // Arm before assigning currentTime. The media/compositor thread can
      // publish a paused seek's sole frame during that assignment; rVFC is a
      // next-frame notification and does not replay a submission missed before
      // registration. Timestamp/counter checks above still reject old frames.
      request()
      const pending = seek()
      void pending.then(() => { sought = true; complete() }, done)
    } catch (error) { done(error) }
  })
}
