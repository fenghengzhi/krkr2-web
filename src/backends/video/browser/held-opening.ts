import { videoPresentedFrameAt } from '../../../engine/media/video-time.ts'
import type { VideoTimeline } from '../../../engine/ports/video.ts'

type Opening = Pick<HTMLVideoElement, 'currentTime' | 'paused' | 'seeking' | 'ended' | 'error' |
  'readyState' | 'videoWidth' | 'videoHeight' | 'isConnected'>
type Candidate = Opening & Pick<HTMLVideoElement, 'seekable'> & EventTarget & {
  ownerDocument: Pick<Document, 'visibilityState'> & EventTarget
}

export interface HeldOpening {
  seconds: number
  sample: number
  rangeStart: number
  width: number
  height: number
  waitedMs: number
}

function stoppedAt(video: Opening, seconds: number, width: number, height: number): boolean {
  return video.isConnected && video.paused && !video.seeking && !video.ended && !video.error &&
    video.readyState >= 2 && video.currentTime === seconds && video.videoWidth === width &&
    video.videoHeight === height && width > 0 && height > 0
}

/** An audio switch in an empty initial edit can have exactly one way
 * to keep time zero: leave a freshly loaded decoder at its starting clock.
 * Use the existing index checks to observe the stall. This never seeks,
 * plays, supplies a frame, or creates a second deadline. */
export function watchHeldOpening(video: Candidate, previous: Opening, timeline: VideoTimeline,
  seconds: number, oldTime: number | undefined, oldCount: number | undefined) {
  const sample = timeline.times[0], next = timeline.times[1] ?? timeline.duration
  if (sample === undefined || !Number.isFinite(sample) || !(seconds >= 0 && seconds * 1000 < sample) ||
      !Number.isFinite(timeline.duration) || !(sample < next && next <= timeline.duration) || oldTime === undefined ||
      videoPresentedFrameAt(timeline, oldTime) !== 0 || oldCount === undefined ||
      !Number.isSafeInteger(oldCount) || oldCount <= 0) return
  const width = previous.videoWidth, height = previous.videoHeight
  let start: number | undefined, closed = false
  const reset = () => { start = undefined }
  const interrupts = ['waiting', 'seeking', 'emptied', 'play', 'error']
  for (const event of interrupts) video.addEventListener(event, reset)
  video.ownerDocument.addEventListener('visibilitychange', reset)
  return {
    reset,
    check(now: number): HeldOpening | undefined {
      if (closed) return
      if (!Number.isFinite(now) || video.ownerDocument.visibilityState !== 'visible' ||
          !stoppedAt(video, seconds, width, height) || !stoppedAt(previous, seconds, width, height)) {
        reset()
        return
      }
      const ranges = video.seekable, rangeStart = ranges.length ? ranges.start(0) : NaN,
        end = ranges.length ? ranges.end(0) : NaN
      // The browser can round 1/6 second to 0.166667. An empty index,
      // a seekable frozen clock or a missing first picture need other paths.
      if (!(rangeStart > seconds && rangeStart * 1000 <= sample + .001 &&
          Number.isFinite(end) && end * 1000 > sample && end > rangeStart)) {
        reset()
        return
      }
      if (start === undefined || now < start) start = now
      const waitedMs = now - start
      if (waitedMs < 1000) return
      this.close()
      return { seconds, sample, rangeStart, width, height, waitedMs }
    },
    close() {
      if (closed) return
      closed = true
      for (const event of interrupts) video.removeEventListener(event, reset)
      video.ownerDocument.removeEventListener('visibilitychange', reset)
    },
  }
}

/** A new decoder has its own submission counter. Only its first indexed
 * picture at the unchanged clock can proceed to the full pixel comparison. */
export function confirmedHeldOpening(video: Opening, timeline: VideoTimeline, expected: HeldOpening,
  time: number | undefined, count: number | undefined): boolean {
  return stoppedAt(video, expected.seconds, expected.width, expected.height) &&
    timeline.times[0] === expected.sample && time !== undefined && videoPresentedFrameAt(timeline, time) === 0 &&
    count !== undefined && Number.isSafeInteger(count) && count > 0
}
