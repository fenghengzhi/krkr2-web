import type { VideoTimeline } from '../../../engine/ports/video.ts'
import { videoClockFrameAt, videoClockMilliseconds, videoFrameAt, videoPresentedFrameAt,
  videoReportedFrameAt, videoSampleStarted } from '../../../engine/media/video-time.ts'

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

/** A frozen DOM clock can be an integral number of microseconds whose
 * nearest double in seconds converts back to just below that integer.
 * On an exact handoff avoid losing a microsecond in the setter, before
 * the decoder quantizes the stopped clock a second time. */
export function frozenSeekTime(video: Pick<HTMLMediaElement, 'seekable' | 'duration'>, time: number): number {
  const ticks = time * 1e6, micros = Math.round(ticks)
  if (time <= 0 || !Number.isSafeInteger(micros) || micros / 1e6 !== time || Math.trunc(ticks) !== micros - 1)
    return time
  const seconds = new Float64Array([time]), bits = new BigUint64Array(seconds.buffer)
  bits[0] = bits[0]! + 1n
  const next = seconds[0]!
  if (!Number.isFinite(video.duration) || next > video.duration || next - time > 1e-9 ||
      Math.trunc(next * 1e6) !== micros) return time
  const ranges = video.seekable
  for (let index = 0; index < ranges.length; index++)
    if (ranges.start(index) <= time && next <= ranges.end(index)) return next
  return time
}

/** Compare canonical integer-microsecond clocks without subtracting two
 * inexact doubles at the one-microsecond limit. Only the known downward
 * conversion can account for the additional floating point residue. */
export function matchesVideoClock(seconds: number, milliseconds: number): boolean {
  if (Math.abs(seconds * 1000 - milliseconds) <= .001) return true
  const micros = Math.round(milliseconds * 1000), original = micros / 1e6
  return Number.isSafeInteger(micros) && original * 1000 === milliseconds &&
    Math.trunc(original * 1e6) === micros - 1 && seconds === (micros - 1) / 1e6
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
  time: number, wait: (ready: () => boolean, start?: () => void) => Promise<void>, refreshPaused = false,
  setterTime = time): Promise<void> {
  const playing = !video.paused, changed = Math.abs(video.currentTime - time) > 1e-8,
    ready = () => !video.seeking && video.readyState >= 2 &&
      (playing ? video.currentTime >= time - 1e-6 : setterTime !== time
        ? matchesVideoClock(video.currentTime, time * 1000) : Math.abs(video.currentTime - time) < 1e-6)
  // A stopped decoder can still hold a picture ahead of its published
  // clock after Prepare. Only refresh an already settled, paused clock.
  const assign = changed || refreshPaused && !playing && ready()
  if (assign || !ready()) await wait(ready, assign ? () => { video.currentTime = setterTime } : undefined)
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

/** One live submission rejected by the private opening waiter. Times are
 * milliseconds. Keep this separate from the last accepted movie frame. */
export interface PrivateSeekRejection {
  attempt: number
  position: number
  sought: boolean
  inTarget: boolean
  mediaTime: number
  presentedFrames: number
  counterBefore: number
  presentationTime: number
  startedAt: number
}

/** A public frame seek sets a media clock. A fresh compositor submission is a
 * separate condition: its mediaTime need not equal that requested clock.
 * Keep this gate distinct from exact-PTS lookup and retained-image comparison. */
export interface ClockPresentationTarget {
  contains(mediaTime: number): boolean
  exact(mediaTime: number): boolean
  /** An interior clock that can be retried in place, in milliseconds.
   * Never use this value as the sample's presentation timestamp. */
  interiorClock?: number
  /** A unique sample start addressable at whole-microsecond precision. */
  boundaryClock?: number
  /** A public SetFrame truncated just before a uniquely indexed PTS. */
  truncatedFrame?: boolean
  /** A completed Prepare may still show a later picture at clock zero. */
  refreshPaused?: boolean
  /** An exact frame request cannot reuse the counter of a rejected neighbour. */
  requireNewCounter?: boolean
  /** Only for an unpublished intermediate seek. The caller restores the
   * game's clock separately, after this particular picture is proven. */
  privateRetry?: {
    schedule(retry: () => void): () => void
    address(position: number): number | undefined
    onRejected?(detail: PrivateSeekRejection): void
    /** Initial preroll only. The original seek is still outstanding,
     * even if the decoder has fallen back to a previous clock. */
    canReissue?(position: number, repeated: boolean, submittedClock?: number): boolean
    /** The intermediate seek finished, but a late private warmup end
     * displaced its clock before the exact requested picture arrived. */
    canRestoreAfterEnd?(position: number): boolean
    watchSettlement?(check: () => void): () => void
    neighbours?: {
      timeline: VideoTimeline
      history: VideoSampleHistory
      schedule: ClockPresentationRecovery['schedule']
      previous(position: number, interior: number): number | undefined
      /** After a rejected submission at the interior clock, a private
       * decoder may move to the next sample once and then return. */
      active?(): boolean
      next?(interior: number, visited?: number): { frame: number; via: number } | undefined
    }
    opening?: PrivateOpeningVisit & {
      timeline: VideoTimeline
      plan(position: number, rejected?: number): OpeningExcursion | undefined
    }
  }
}

export interface PrivateOpeningVisit {
  history: VideoSampleHistory
  schedule: ClockPresentationRecovery['schedule']
  canVisit(): boolean
  /** Only a covered return to an earlier audio clock can restore the
   * public time after a final submission inside the opening sample. */
  leadIn?: {
    clock: number
    middle: number
    canRestore(): boolean
    replay?: ClockPresentationRecovery['replay']
  }
}
interface OpeningExcursion {
  frame: number
  via: number
  back: number
}

/** Enter a sample away from a fractional-microsecond edge. Both rounding
 * directions must remain in the selected sample for an interior address. */
export function privateSamplePosition(video: Pick<HTMLMediaElement, 'seekable'>,
  timeline: VideoTimeline, frame: number): number | undefined {
  const start = timeline.times[frame], end = timeline.times[frame + 1] ?? timeline.duration
  if (start === undefined || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 ||
      start >= end || end > timeline.duration || videoPresentedFrameAt(timeline, start) !== frame) return
  const position = Number.isInteger(start * 1000) ? start : start + (end - start) / 2
  for (let index = 0; index < video.seekable.length; index++) {
    const from = video.seekable.start(index) * 1000, to = video.seekable.end(index) * 1000
    if (!Number.isFinite(from) || !Number.isFinite(to) || from > start || to < start) continue
    const address = Math.min(position, to)
    if (Math.floor(address * 1000) / 1000 >= start && Math.ceil(address * 1000) / 1000 < end &&
        videoFrameAt(timeline, address) === frame) return address
  }
}

/** Some decoders settle at the start of a frame without submitting it.
 * During private preroll only, seek once inside the same sample. The clock
 * and new address must share a seekable range, including after rounding. */
export function privateSampleAddress(
  video: Pick<HTMLVideoElement, 'currentTime' | 'duration' | 'paused' | 'seeking' | 'readyState' | 'seekable' | 'error'>,
  timeline: VideoTimeline, frame: number, position: number,
): number | undefined {
  const first = timeline.times[frame], next = timeline.times[frame + 1] ?? timeline.duration
  if (!video.paused || video.seeking || video.error || video.readyState < 2 ||
      !Number.isFinite(video.duration) || !Number.isFinite(video.currentTime) || !Number.isFinite(position) ||
      !matchesVideoClock(video.currentTime, position) ||
      first === undefined || first < 0 || !Number.isFinite(timeline.duration) ||
      !(first <= position && position < next && next <= timeline.duration) ||
      videoPresentedFrameAt(timeline, first) !== frame || videoReportedFrameAt(timeline, position) !== frame) return
  for (let i = 0; i < video.seekable.length; i++) {
    const start = video.seekable.start(i) * 1000, end = video.seekable.end(i) * 1000
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || position < start || position > end) continue
    const left = Math.max(start, first), right = Math.min(end, next, video.duration * 1000)
    if (position >= right) return
    const middle = (left + right) / 2
    // A VCD with a leading edit may already be at the midpoint.
    const address = Math.abs(position - middle) > (right - left) / 8 ? middle : (left + middle) / 2
    if (address > left + .001 && address < right - .001 && Math.abs(address - position) > .002 &&
        videoReportedFrameAt(timeline, address) === frame) return address
  }
}

/** End of the continuous seekable interval containing the given clock.
 * The input and result are milliseconds, unlike the DOM ranges. */
export function seekableEndAt(ranges: TimeRanges, first: number): number | undefined {
  for (let index = 0; index < ranges.length; index++) {
    const start = ranges.start(index) * 1000, end = ranges.end(index) * 1000
    if (start >= 0 && start <= first && Number.isFinite(end) && first < end) return end
  }
}

/** A decoder can keep showing sample 1 even at two different addresses in
 * sample 0. For a final private attempt prefer a different picture, then
 * return to the first addressable sample. Do not bridge edits or gaps. */
export function privateOpeningExcursion(
  video: Parameters<typeof privateSampleAddress>[0], timeline: VideoTimeline, position: number, rejected?: number,
  originalEnd = Infinity,
): OpeningExcursion | undefined {
  if (privateSampleAddress(video, timeline, 0, position) === undefined) return
  const back = privateSamplePosition(video, timeline, 0)
  const end = seekableEndAt(video.seekable, timeline.times[0]!)
  if (back === undefined || end === undefined || videoReportedFrameAt(timeline, back) !== 0) return
  for (const frame of [2, 1]) {
    if (frame === rejected) continue
    const via = privateSamplePosition(video, timeline, frame)
    if (via === undefined || via <= Math.max(back, position) || via >= video.duration * 1000 ||
        videoReportedFrameAt(timeline, via) !== frame) continue
    if (via <= end && via <= originalEnd) return { frame, via, back }
  }
}

/** A late opening callback can still describe picture zero when the paused
 * decoder has advanced by several seconds. A repeated seek can land back
 * at that stopped clock. Remember its unique sample before moving away.
 * A small advance within it is possible while the pause settles. This can
 * authorize a retry, never a clock match or an accepted presentation. */
function stoppedPrerollSample(video: HTMLVideoElement, timeline: VideoTimeline, frame: number, end: number,
  clock = video.currentTime * 1000) {
  if (!video.paused || video.seeking || video.ended || video.error || video.readyState < 2) return
  const sample = videoReportedFrameAt(timeline, clock)
  if (sample === undefined || sample <= frame || !(clock <= end && clock < video.duration * 1000)) return
  const start = timeline.times[sample]!, next = timeline.times[sample + 1] ?? timeline.duration
  if (!(clock > start + .001 && clock < next - .001 && next <= timeline.duration &&
      videoPresentedFrameAt(timeline, start) === sample)) return
  return { clock, start, next, sample }
}

export function privateSampleTarget(video: HTMLVideoElement, timeline: VideoTimeline, frame: number,
  schedule?: (retry: () => void) => () => void,
  visit?: Omit<PrivateOpeningVisit, 'canVisit'> & {
    canVisit?: () => boolean
    afterSeekActive?: () => boolean
    onRejected?(detail: PrivateSeekRejection): void
    warmup?: { beforePause: number; elapsed: number }
  }): ClockPresentationTarget {
  const canVisit = visit?.canVisit, afterSeekActive = visit?.afterSeekActive
  const active = afterSeekActive && (() => afterSeekActive() && video.ownerDocument.visibilityState === 'visible')
  const originalEnd = schedule && canVisit
    ? seekableEndAt(video.seekable, timeline.times[0]!) : undefined
  // The pause event can publish zero even after the decoder has advanced.
  // Keep the last moving clock only for the initial covered excursion.
  const warmup = visit?.warmup && frame > 0 && timeline.times[0] === 0 && video.currentTime === 0 &&
    video.paused && !video.seeking && !video.ended && !video.error && video.readyState >= 2 ? visit.warmup : undefined
  const stopped = frame > 0 && originalEnd !== undefined
    ? stoppedPrerollSample(video, timeline, frame, originalEnd, warmup?.beforePause) : undefined
  return {
    contains: time => videoReportedFrameAt(timeline, time) === frame,
    exact: time => videoPresentedFrameAt(timeline, time) === frame,
    privateRetry: schedule && {
      schedule, onRejected: visit?.onRejected,
      address: position => video.isConnected && video.ownerDocument.visibilityState === 'visible'
        ? privateSampleAddress(video, timeline, frame, position) : undefined,
      // WebKit can finish a short muted movie while still reporting zero
      // through pause. Its delayed EOF can even land after seeked. Bound
      // this repair to a fully indexed movie the warmup could have finished.
      canRestoreAfterEnd: warmup?.beforePause === 0 && Number.isFinite(warmup.elapsed) &&
        warmup.elapsed >= timeline.duration && originalEnd !== undefined && originalEnd >= timeline.duration &&
        matchesVideoClock(video.duration, timeline.duration) && afterSeekActive ? position => {
          if (!afterSeekActive() || !video.isConnected || video.ownerDocument.visibilityState !== 'visible' ||
              !video.paused || !video.ended || video.seeking || video.readyState < 2 || video.error ||
              !matchesVideoClock(video.duration, timeline.duration) ||
              !matchesVideoClock(video.currentTime, timeline.duration)) return false
          const end = seekableEndAt(video.seekable, 0), address = privateSamplePosition(video, timeline, frame)
          return end !== undefined && end >= timeline.duration && address !== undefined &&
            Math.abs(address - position) < 1e-6 && videoReportedFrameAt(timeline, position) === frame
        } : undefined,
      watchSettlement: frame > 0 && canVisit && originalEnd !== undefined ? check => {
        const events = ['seeked', 'timeupdate', 'loadeddata']
        for (const event of events) video.addEventListener(event, check)
        return () => { for (const event of events) video.removeEventListener(event, check) }
      } : undefined,
      canReissue: frame > 0 && canVisit && originalEnd !== undefined ? (position, repeated, submittedClock) => {
        if (!canVisit() || !video.isConnected || video.ownerDocument.visibilityState !== 'visible' ||
            !video.paused || video.ended || video.error || video.readyState < 2 || !Number.isFinite(video.duration) ||
            !(position < video.duration * 1000 && position <= originalEnd)) return false
        // WebKit may end a repeated private seek at the warmup picture,
        // e.g. 0 or 1.192 microseconds instead of 125 milliseconds. Identify
        // that sample without relaxing the destination's clock tolerance.
        const end = seekableEndAt(video.seekable, timeline.times[0]!)
        if (end === undefined || position > end) return false
        const seconds = video.currentTime, clock = seconds * 1000
        if (video.seeking) {
          if (!matchesVideoClock(seconds, position)) return false
        } else {
          const initial = clock >= timeline.times[0]! && clock < position && videoReportedFrameAt(timeline, clock) === 0
          const reverted = stopped && clock >= stopped.clock - .001 &&
            clock > stopped.start + .001 && clock < stopped.next - .001 &&
            clock <= originalEnd && clock <= end && clock < video.duration * 1000
          // A paused decoder can settle one picture past the observed
          // stop while submitting the exact requested PTS. Only that fresh
          // submission at the same wrong clock permits a final write.
          const adjacent = repeated && !warmup && stopped && submittedClock !== undefined &&
            matchesVideoClock(seconds, submittedClock) && clock > stopped.next &&
            stoppedPrerollSample(video, timeline, frame, Math.min(originalEnd, end), clock)?.sample === stopped.sample + 1
          // Both sampled clocks can be zero. After a stuck seek and a
          // repeated write, the first real settlement may expose the later
          // clock. Elapsed playback only bounds one last write. Neither
          // that estimate nor this wrong landing can satisfy the waiter.
          const late = repeated && warmup?.beforePause === 0 && clock <= warmup.elapsed &&
            warmup.elapsed < timeline.duration && stoppedPrerollSample(video, timeline, frame, Math.min(originalEnd, end), clock)
          if (!initial && !reverted && !adjacent && !late) return false
        }
        const address = privateSamplePosition(video, timeline, frame)
        return address !== undefined &&
          Math.abs(address - position) < 1e-6 && videoReportedFrameAt(timeline, position) === frame
      } : undefined,
      opening: frame === 0 && visit?.canVisit && originalEnd !== undefined ? {
        timeline, history: visit.history, schedule: visit.schedule, canVisit: visit.canVisit, leadIn: visit.leadIn,
        plan: (position, rejected) => !video.ended && video.isConnected && video.ownerDocument.visibilityState === 'visible'
          ? privateOpeningExcursion(video, timeline, position, rejected, originalEnd) : undefined,
      } : undefined,
      // Some paused decoders do not resubmit when moving within one
      // picture. Never bridge two independently addressable ranges.
      neighbours: visit && frame > 0 ? { history: visit.history, schedule: visit.schedule, timeline,
        previous: (position, interior) => {
          const previous = timeline.times[frame - 1], ranges = video.seekable
          if (!(previous >= 0 && previous + .001 < timeline.times[frame]!) ||
              videoPresentedFrameAt(timeline, previous) !== frame - 1) return
          for (let i = 0; i < ranges.length; i++) {
            const from = ranges.start(i) * 1000, to = ranges.end(i) * 1000
            if (from >= 0 && from <= previous && Number.isFinite(to) && Math.max(position, interior) <= to)
              return previous
          }
        },
        active,
        next: originalEnd !== undefined && active ? (interior, visited) => {
          if (!active() || !video.isConnected ||
              !video.paused || video.seeking || video.ended || video.error || video.readyState < 2 ||
              !Number.isFinite(video.duration) || !matchesVideoClock(video.currentTime, visited ?? interior)) return
          const start = timeline.times[frame]!, index = frame + 1, next = timeline.times[index]
          if (!(interior > start + .001 && next > interior + .001) ||
              videoReportedFrameAt(timeline, interior) !== frame) return
          const via = privateSamplePosition(video, timeline, index)
          const end = seekableEndAt(video.seekable, timeline.times[0]!)
          if (via === undefined || end === undefined || via > Math.min(end, originalEnd) ||
              via >= video.duration * 1000 || visited !== undefined && visited !== via ||
              videoReportedFrameAt(timeline, via) !== index) return
          return { frame: index, via }
        } : undefined,
      } : undefined,
    },
  }
}

/** Prepare rewinds without redrawing the game Layer. A new submission is
 * needed if the decoder has left a uniquely indexed opening at zero. If
 * playback never left that picture, a second callback may never arrive. */
export function preparedOpeningTarget(
  video: Pick<HTMLVideoElement, 'currentTime' | 'duration' | 'seekable'>,
  timeline: VideoTimeline | undefined, presentedTime: number | undefined,
): ClockPresentationTarget | undefined {
  if (!timeline || timeline.times[0] !== 0 || videoPresentedFrameAt(timeline, 0) !== 0 ||
      videoSeekTime(video, 0) !== 0) return
  const next = timeline.times[1]
  if (next === undefined || !Number.isFinite(next) || next <= 0 || next >= timeline.duration ||
      !(videoSampleStarted(next, video.currentTime * 1000) ||
        presentedTime !== undefined && videoSampleStarted(next, presentedTime))) return
  // A later sync sample with decode time zero is not the first picture.
  // In particular, never substitute a stale frame reported after seeked.
  return {
    refreshPaused: true,
    contains: time => videoReportedFrameAt(timeline, time) === 0,
    exact: time => videoPresentedFrameAt(timeline, time) === 0,
  }
}

/** Chromium can submit a fragment's sync picture at the exact decode
 * boundary. The later CTS must match that one indexed picture. It never
 * substitutes for a fresh timestamp or shifts other positions in the GOP. */
export function positionPresentationTarget(timeline: VideoTimeline, position: number): ClockPresentationTarget {
  const target = videoFrameAt(timeline, position),
    starts = timeline.videoTracks?.[timeline.selectedVideoStream ?? 0]?.fragmentStarts
  let sync: number | undefined, fragmentBoundary = false
  if (starts?.length) {
    let low = 0, high = starts.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (starts[middle]!.decodeTime < position) low = middle + 1
      else high = middle
    }
    const start = starts[low]
    if (start?.decodeTime === position) {
      fragmentBoundary = true
      sync = videoPresentedFrameAt(timeline, start.presentationTime)
    }
  }
  // A public VFR frame number can land well inside a different numbered
  // sample. Both directions of DOM clock rounding must stay inside that
  // unique sample. A fragment with a distinct sync picture is ambiguous.
  const first = timeline.times[target], next = timeline.times[target + 1] ?? timeline.duration
  const unique = target > 0 && (!fragmentBoundary || sync === target) &&
    Number.isFinite(timeline.duration) && Number.isFinite(first) && first >= 0 &&
    next <= timeline.duration && position < next - .001 &&
    videoPresentedFrameAt(timeline, first) === target
  return {
    ...(unique && first + .001 < position ? { interiorClock: position } : {}),
    // Removing an edit origin can leave an integral clock a few ulps off
    // its sample. Use the same nanosecond limit as videoSampleStarted,
    // well below a real 100 ns truncation of the requested frame.
    ...(unique && Math.abs(first - position) <= .000001 && Number.isSafeInteger(position * 1000)
      ? { boundaryClock: position } : {}),
    contains: (time) => videoReportedFrameAt(timeline, time) === target ||
      (sync !== undefined && videoPresentedFrameAt(timeline, time) === sync),
    exact: (time) => videoPresentedFrameAt(timeline, time) === target,
  }
}

/** A same-time assignment can be discarded by a paused decoder. For a
 * stalled Layer readback, choose a different, currently addressable sample
 * so returning to the requested clock causes a real decode. */
export function pausedSeekExcursion(
  video: Pick<HTMLVideoElement, 'paused' | 'seeking' | 'readyState' | 'currentTime' | 'seekable' | 'duration'>,
  timeline: VideoTimeline, position: number,
): number | undefined {
  const ranges = video.seekable
  if (!video.paused || video.seeking || video.readyState < 2 || !ranges.length ||
      !Number.isFinite(position) || !Number.isFinite(video.currentTime) || !Number.isFinite(video.duration) ||
      position < 0 || position >= video.duration * 1000 ||
      Math.abs(video.currentTime * 1000 - position) > 0.001) return
  // A requested clock is not a rounded compositor timestamp. Use the same
  // interval as the public seek even just before a fractional PTS boundary.
  const frame = videoFrameAt(timeline, position), start = timeline.times[frame]
  if (start === undefined || !videoSampleStarted(start, position) || position >= timeline.duration ||
      videoPresentedFrameAt(timeline, start) !== frame) return
  for (const index of [frame - 1, frame + 1]) {
    const time = timeline.times[index]
    if (time === undefined || time < 0 || time >= timeline.duration || time >= video.duration * 1000 ||
        videoPresentedFrameAt(timeline, time) !== index || Math.abs(time - position) <= 0.001) continue
    for (let range = 0; range < ranges.length; range++)
      if (ranges.start(range) <= time / 1000 && time / 1000 <= ranges.end(range)) return time
  }
}

export interface ClockPresentationRecovery extends Pick<ClockPresentationTarget, 'contains' | 'interiorClock' | 'boundaryClock'> {
  schedule(retry: () => void, delay?: number): () => void
  /** Only a hidden decoder may submit a neighbouring picture privately. */
  excursion?: { timeline: VideoTimeline; history: VideoSampleHistory }
  /** A delayed playback frame can arrive on the first paused request. */
  departed?(mediaTime: number): boolean
  /** Returning the target itself requests a fresh submission in place. */
  alternate(): number | undefined
  /** Only for a private playback result with its own full-picture proof.
   * Never admit this alternative on an ordinary paused registration. */
  replayContains?(mediaTime: number): boolean
  /** Only after the second seek also settled without a picture. The
   * decoder must actually submit the requested sample and return paused. */
  replay?(previousFrames: number, signal: AbortSignal): Promise<VideoFrameCallbackMetadata> | undefined
}

/** A nominal frame request can identify a single sample before any
 * retries. Keep this independent of the timestamp exceptions for time
 * seeks, including when the decoder has already submitted the same PTS. */
export function initialFrameSample(recovery: ClockPresentationRecovery | undefined, position: number) {
  if (recovery && (recovery.interiorClock === position || recovery.boundaryClock === position)) return recovery
}

/** Overlay and mixer pictures are visible while paused. Repeat the original
 * clock even inside a VFR sample. Only a covered player may leave that clock. */
export function pausedVisibleRetry(video: Pick<HTMLVideoElement, 'paused' | 'seeking' | 'readyState' | 'currentTime'>,
  position: number, target: ClockPresentationTarget): number | undefined {
  if (video.paused && !video.seeking && video.readyState >= 2 &&
      Math.abs(video.currentTime * 1000 - position) <= 0.001 &&
      (target.exact(position) || target.interiorClock === position)) return position
}

/** The two possible samples when SetFrame truncates the nominal clock to
 * 100 ns immediately before a unique PTS. A stopped DOM clock can also
 * expose the same request truncated to whole microseconds. */
export function truncatedFramePair(timeline: VideoTimeline, position: number) {
  const before = videoFrameAt(timeline, position), after = before + 1,
    first = timeline.times[before], next = timeline.times[after]
  if (!(first >= 0 && position - first > .001 && position < next && next < timeline.duration) ||
      videoPresentedFrameAt(timeline, first) !== before || videoPresentedFrameAt(timeline, position) !== after ||
      videoPresentedFrameAt(timeline, next) !== after) return
  const nominal = videoClockFrameAt(timeline, position)
  if (nominal <= 0) return
  const requested = videoClockMilliseconds(timeline, nominal)
  const micros = Math.floor(requested * 1000 + .000001) / 1000
  if (next >= requested && next - requested <= .000101 &&
      Math.min(Math.abs(requested - position), Math.abs(micros - position)) <= .000001)
    return { before, after }
}

/** A Layer retry after a private excursion may report the old interval's
 * PTS or the rounded start of the next sample. This does not change time
 * seeks, the original clock, or the fresh counter and timestamp gates. */
export function frameRetryTarget(timeline: VideoTimeline, position: number, layer = false): ClockPresentationTarget {
  if (layer) {
    const interval = positionPresentationTarget(timeline, position), pair = truncatedFramePair(timeline, position)
    if (!pair) return interval
    const rounded = (time: number) => videoPresentedFrameAt(timeline, time) === pair.after
    return { truncatedFrame: true, contains: time => interval.contains(time) || rounded(time),
      exact: time => interval.exact(time) || rounded(time) }
  }
  const sample = videoPresentedFrameAt(timeline, position)
  if (sample === undefined) return positionPresentationTarget(timeline, position)
  const exact = (time: number) => videoPresentedFrameAt(timeline, time) === sample
  return { exact, contains: exact, requireNewCounter: true,
    ...(truncatedFramePair(timeline, position) ? { truncatedFrame: true } : {}) }
}

/** SetFrame addresses the average frame clock, so the browser can submit a
 * different PTS, particularly a fragment's sync picture. A late submission
 * of the sample we just left is distinct from either target on a long jump.
 * Do not apply this to adjacent frames or a seek within one sample. */
export function departedFrame(timeline: VideoTimeline, from: number, position: number) {
  if (!timeline.times.length || !Number.isFinite(from) || from < 0 || from >= timeline.duration ||
      !Number.isFinite(position) || position < 0 || position >= timeline.duration) return
  const old = videoFrameAt(timeline, from), next = videoFrameAt(timeline, position)
  if (Math.abs(old - next) < 2 || videoPresentedFrameAt(timeline, timeline.times[old]!) !== old) return
  const target = positionPresentationTarget(timeline, position)
  return (time: number) => videoReportedFrameAt(timeline, time) === old && !target.contains(time)
}

export function waitForClockPresentation(
  video: Pick<HTMLVideoElement, 'currentTime' | 'paused' | 'seeking' | 'readyState' |
    'requestVideoFrameCallback' | 'cancelVideoFrameCallback'>,
  position: number,
  previousFrames: number,
  signal: AbortSignal,
  current: () => void,
  seek: (milliseconds: number, refreshPaused?: boolean) => Promise<void>,
  // A caller spanning more than one seek may provide its deadline via signal.
  deadline: ((expired: () => void) => () => void) | undefined,
  observe: (metadata: VideoFrameCallbackMetadata) => void,
  source?: ClockPresentationSource,
  target?: ClockPresentationTarget,
  recovery?: ClockPresentationRecovery,
  watchRefresh?: () => () => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let startedAt = performance.now(), attemptNumber = 0, highestCounter = previousFrames
    let rejectedPicture: number | undefined
    let settled = false, sought = false, presented = false, callback: number | undefined
    let registration = 0, reissued = false, repeatedStall = false, cancelPending = () => {}
    let submittedClock: number | undefined
    let visitedPrevious = false, rejectedInterior = false, scheduledNext = false
    let lateSettlement: (() => void) | undefined
    let cancelTimeout = () => {}, cancelRecovery = () => {}, cancelVisit = () => {}, cancelRefresh = () => {}
    let replay: AbortController | undefined
    const stopRefresh = () => {
      const stop = cancelRefresh
      cancelRefresh = () => {}
      stop()
    }
    const done = (error?: unknown) => {
      if (settled) return
      settled = true
      cancelTimeout()
      cancelPending()
      stopRefresh()
      cancelRecovery()
      cancelVisit()
      replay?.abort()
      if (callback !== undefined) video.cancelVideoFrameCallback(callback)
      signal.removeEventListener('abort', cancel)
      error ? reject(error) : resolve()
    }, complete = () => {
      if (settled || !sought || !presented) return
      try {
        current()
        if (video.seeking || video.readyState < 2 || !matchesVideoClock(video.currentTime, position))
          throw new Error('Video frame seek changed the requested media clock')
        done()
      } catch (error) { done(error) }
    }, cancel = () => done(new Error('Video operation cancelled')),
      request = () => {
        const attempt = attemptNumber, serial = ++registration
        callback = video.requestVideoFrameCallback((_now, metadata) => {
          if (settled || replay || attempt !== attemptNumber || serial !== registration) return
          callback = undefined
          try {
            current()
            // A counter increase remains mandatory for either timestamp
            // proof. No readyState, pixel similarity or seeked-only fallback.
            const mediaTime = metadata.mediaTime * 1000
            // Ordinary position seeks already accepted the selected sample's
            // exact PTS before this shared gate. Preserve that domain when a
            // browser backdates compositor timestamps, including revisiting a
            // seen sample. Interval-only reports still require timestamp proof.
            // An adjacent submission can belong to the previous playback
            // even with a fresh delivery time and a higher counter.
            const firstSample = initialFrameSample(recovery, position)
            const constrained = attempt !== 0 || !!firstSample
            const expected = target ?? (attempt !== 0 ? recovery : firstSample)
            // An adjacent picture or a private excursion can arrive late.
            // Its counter cannot also prove the requested sample.
            const counterBefore = constrained || target?.privateRetry || target?.requireNewCounter
              ? highestCounter : previousFrames
            if (Number.isSafeInteger(metadata.presentedFrames) && metadata.presentedFrames > highestCounter) {
              highestCounter = metadata.presentedFrames
              lateSettlement?.()
              const opening = target?.privateRetry?.opening
              if (opening) rejectedPicture = videoReportedFrameAt(opening.timeline, mediaTime)
            }
            const inTarget = !expected || expected.contains(mediaTime)
            if (!inTarget || (!attempt && recovery?.departed?.(mediaTime)) ||
                !Number.isSafeInteger(metadata.presentedFrames) || metadata.presentedFrames <= counterBefore ||
                ((target?.requireNewCounter || reissued || attempt >= 2) &&
                 (!Number.isFinite(metadata.presentationTime) || metadata.presentationTime < 0)) ||
                ((!Number.isFinite(metadata.presentationTime) || metadata.presentationTime < startedAt) &&
                 !target?.exact(mediaTime) &&
                 !(source && hasClockAlignedPresentation(source, position, video.currentTime,
                   metadata, startedAt, performance.now())))) {
              target?.privateRetry?.onRejected?.({ attempt, position, sought, inTarget, mediaTime, counterBefore,
                presentedFrames: metadata.presentedFrames, presentationTime: metadata.presentationTime, startedAt })
              // A real callback for the new position can repeat a counter
              // observed during the preceding visit or backdate an interval
              // report. Keep waiting for proof. Silence alone never grants
              // another excursion, nor does a callback we already retired.
              if (attempt === 1 && visitedPrevious && target?.privateRetry?.neighbours?.next &&
                  inTarget && Number.isSafeInteger(metadata.presentedFrames) &&
                  metadata.presentedFrames > 0 && Number.isFinite(metadata.presentationTime) &&
                  metadata.presentationTime >= 0 && metadata.presentationTime <= performance.now()) rejectedInterior = true
              request()
              if (sought && rejectedInterior) scheduleNext()
              return
            }
            if (sought && repeatedStall && attemptNumber === 0 && target?.privateRetry?.canRestoreAfterEnd &&
                metadata.presentationTime >= startedAt && metadata.presentationTime <= performance.now() &&
                target.exact(mediaTime) &&
                target.privateRetry.canRestoreAfterEnd(position)) {
              // Neither the old seeked nor this submission belongs to the
              // corrected clock. Keep its counter as a floor and arm before
              // writing the same address. Do not start a new deadline.
              startRetry()
              void seekAgain(true).catch(done)
              return
            }
            if (reissued && !sought && target?.privateRetry?.canReissue && target.exact(mediaTime) &&
                video.paused && !video.seeking && video.readyState >= 2)
              submittedClock = video.currentTime * 1000
            observe(metadata)
            presented = true
            complete()
          } catch (error) { done(error) }
        })
      }
    // The page can stall after the first check, including during the
    // return from an excursion. Each settled seek owns its own watch.
    const watchSettled = () => {
      if (watchRefresh && !presented) {
        current()
        cancelRefresh = watchRefresh()
      }
    }
    const replaySample = async (opening?: PrivateOpeningVisit['leadIn']) => {
      const run = opening ? opening.replay : recovery?.replay
      if (settled || presented || replay || !run) return
      current()
      if (opening && (!target?.privateRetry?.opening?.canVisit() || !opening.canRestore())) return
      const controller = new AbortController(), pending = run(highestCounter, controller.signal)
      if (!pending) return
      replay = controller
      stopRefresh()
      if (callback !== undefined) video.cancelVideoFrameCallback(callback)
      callback = undefined
      const metadata = await pending
      if (settled) return
      current()
      const contains = opening ? target?.exact : target?.contains ?? recovery?.replayContains ?? recovery?.contains
      if (!video.paused || !Number.isSafeInteger(metadata.presentedFrames) || metadata.presentedFrames <= highestCounter ||
          (opening && (!Number.isFinite(metadata.presentationTime) || metadata.presentationTime < 0)) ||
          !contains?.(metadata.mediaTime * 1000))
        throw new Error('Paused video did not resubmit the requested sample')
      observe(metadata)
      presented = true
      complete()
    }
    // A paused seeked can precede the neighbouring sample by a refresh.
    // Reversing the clock immediately can then leave only that sample on
    // screen. Drain its callback before returning, without delivering it to
    // the game. A missing callback may delay the retry, never satisfy it.
    const visit = async (time: number, { timeline, history }: NonNullable<ClockPresentationRecovery['excursion']>,
      schedule: ClockPresentationRecovery['schedule'], selected?: number) => {
      const index = selected ?? videoPresentedFrameAt(timeline, time)
      if (index === undefined) return seek(time)
      let closed = false, handle: number | undefined, release!: () => void, clear = () => {}
      const submitted = new Promise<void>(resolve => { release = resolve })
      const finish = cancelVisit = () => {
        if (closed) return
        closed = true
        clear()
        if (handle !== undefined) video.cancelVideoFrameCallback(handle)
        release()
      }
      const arm = () => {
        handle = video.requestVideoFrameCallback((_now, metadata) => {
          if (closed || settled) return
          handle = undefined
          try {
            current()
            if (Number.isSafeInteger(metadata.presentedFrames) && metadata.presentedFrames > highestCounter) {
              highestCounter = metadata.presentedFrames
              const frame = videoPresentedFrameAt(timeline, metadata.mediaTime * 1000)
              history.record(frame)
              if (frame === index) { finish(); return }
            }
            arm()
          } catch (error) { done(error) }
        })
      }
      try {
        arm()
        await seek(time)
        if (closed || settled) return
        current()
        // The public deadline covers the seek, this pause and any replay.
        clear = schedule(finish, 100)
        await submitted
      } finally { finish() }
    }
    const seekAgain = async (repeat: boolean) => {
      if (settled) return
      current()
      startedAt = performance.now()
      request()
      await seek(position, repeat)
      if (settled) return
      sought = true
      watchSettled()
      complete()
    }
    const startRetry = () => {
      attemptNumber++
      sought = false
      stopRefresh()
      cancelRecovery()
      cancelRecovery = () => {}
      if (callback !== undefined) video.cancelVideoFrameCallback(callback)
      callback = undefined
    }
    const visitNext = async () => {
      const retry = target?.privateRetry, neighbours = retry?.neighbours
      if (!retry || !neighbours?.next || settled || presented || !sought || attemptNumber !== 1) return
      current()
      const next = neighbours.next(position)
      if (!next) return
      startRetry()
      await visit(next.via, neighbours, neighbours.schedule, next.frame)
      if (settled) return
      current()
      // The neighbour can arrive while the page or game is suspended.
      // The host scheduler waits for both to resume on the same deadline.
      let returning = false
      const restore = async () => {
        if (settled || returning) return
        returning = true
        current()
        if (!neighbours.next?.(position, next.via))
          throw new Error('Private video preroll lost the return to its intermediate picture')
        await seekAgain(false)
      }
      if (neighbours.active?.()) await restore()
      else cancelRecovery = retry.schedule(() => { void restore().catch(done) })
    }
    const scheduleNext = () => {
      const retry = target?.privateRetry
      if (scheduledNext || !retry?.neighbours?.next || attemptNumber !== 1 || settled || presented) return
      scheduledNext = true
      cancelRecovery = retry.schedule(() => { void visitNext().catch(done) })
    }
    const revisitOpening = async () => {
      const retry = target?.privateRetry, opening = retry?.opening
      if (settled || presented || attemptNumber !== 1 || !opening || !retry) return
      current()
      if (!opening.canVisit()) return
      const route = opening.plan(position, rejectedPicture)
      if (!route) return
      startRetry()
      await visit(route.via, opening, opening.schedule, route.frame)
      // Never make the intermediate callback public. Keep the original
      // deadline and the largest counter, including the visit's submissions.
      position = route.back
      await seekAgain(false)
      const origin = opening.leadIn, first = opening.timeline.times[0]!
      if (settled || presented || !origin || !(origin.clock >= 0 && origin.clock < first - .001) ||
          route.back !== first || !(origin.middle > first + .001)) return
      // A paused WebKit decoder can visit a later picture and return to
      // the exact edit boundary without submitting the opening. Re-enter
      // the original midpoint once, under the same clock and deadline.
      // The caller still compares every pixel across the audio rewind.
      const inside = async () => {
        if (settled || presented || attemptNumber !== 2) return
        current()
        if (!origin.canRestore() || !opening.canVisit() || retry.address(position) !== origin.middle ||
            !target?.contains(origin.middle)) return
        startRetry()
        position = origin.middle
        await seekAgain(false)
        // Give the last paused seek its full chance before allowing a
        // hidden or covered decoder to play from the audio lead-in.
        if (!settled && !presented && origin.replay)
          cancelRecovery = retry.schedule(() => { void replaySample(origin).catch(done) })
      }
      cancelRecovery = retry.schedule(() => { void inside().catch(done) })
    }
    const retry = async () => {
      if (settled || attemptNumber !== 0 || presented) return
      current()
      const interior = target?.privateRetry?.address(position)
      const alternate = interior ?? recovery?.alternate()
      if (alternate === undefined) return
      startRetry()
      // A Layer decoder or parked track may leave the target temporarily.
      // An uncovered, visible overlay must stay at the requested time.
      const repeat = alternate === position
      if (interior !== undefined) {
        // The intermediate clock may move, but the sample identity, highest
        // observed counter and original deadline remain unchanged.
        if (!target?.contains(interior)) throw new Error('Private seek left its sample')
        const neighbours = target.privateRetry?.neighbours
        const neighbour = neighbours?.previous(position, interior)
        if (neighbours && neighbour !== undefined) {
          await visit(neighbour, neighbours, neighbours.schedule)
          if (settled) return
          visitedPrevious = true
        }
        position = interior
      } else if (!repeat) {
        if (recovery?.excursion) await visit(alternate, recovery.excursion, recovery.schedule)
        else await seek(alternate)
      }
      await seekAgain(repeat)
      if (settled || presented) return
      if (rejectedInterior) scheduleNext()
      else if (target?.privateRetry?.opening)
        cancelRecovery = target.privateRetry.schedule(() => { void revisitOpening().catch(done) })
      else if (recovery?.replay)
        cancelRecovery = recovery.schedule(() => { void replaySample().catch(done) })
    }
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) { cancel(); return }
    if (deadline) cancelTimeout = deadline(() => done(new Error('Video frame seek presentation timed out')))
    try {
      current()
      // Arm before assigning currentTime. The media/compositor thread can
      // publish a paused seek's sole frame during that assignment; rVFC is a
      // next-frame notification and does not replay a submission missed before
      // registration. Timestamp/counter checks above still reject old frames.
      request()
      const pending = seek(position)
      void pending.then(() => {
        if (settled) return
        sought = true
        cancelPending()
        cancelPending = () => {}
        // Exclude indexing and decoding latency. Only a finished seek
        // without its accepted picture needs a page refresh check.
        watchSettled()
        if (!presented) {
          const retryOnce = () => { void retry().catch(done) }
          if (target?.privateRetry) cancelRecovery = target.privateRetry.schedule(retryOnce)
          else if (recovery) cancelRecovery = recovery.schedule(retryOnce)
        }
        complete()
      }).catch(done)
      const privateRetry = target?.privateRetry
      if (!settled && privateRetry?.canReissue) {
        const checkPending = (afterSettlement = false) => {
          let fired = false
          cancelPending = privateRetry.schedule(() => {
            if (fired || settled || sought) return
            fired = true
            try {
              current()
              const stalled = video.seeking
              // The second check can run before the decoder finishes the
              // repeated seek. Wait for real media activity, not another
              // time interval spent seeking. Keep the original deadline.
              if ((stalled && (reissued || presented)) || video.readyState < 2) {
                if (afterSettlement || !privateRetry.watchSettlement) return
                cancelPending()
                const arrived = () => {
                  if (settled || sought || lateSettlement !== arrived) return
                  try {
                    if (video.seeking || video.readyState < 2) return
                    cancelPending()
                    if (!matchesVideoClock(video.currentTime, position)) checkPending(true)
                  } catch (error) { done(error) }
                }
                lateSettlement = arrived
                const remove = privateRetry.watchSettlement(arrived)
                cancelPending = () => {
                  if (lateSettlement !== arrived) return
                  lateSettlement = undefined
                  remove()
                }
                return
              }
              if ((stalled && afterSettlement) || !privateRetry.canReissue?.(position, reissued, submittedClock)) return
              // At most one repeated write for a stalled seek. Only a
              // verified wrong landing can justify a final correction.
              // A valid intermediate PTS can arrive at the reverted clock.
              // Retain its counter, but require a fresh submission after
              // restoring the clock under the same waiter and deadline.
              repeatedStall = stalled && !reissued
              reissued = true
              presented = false
              submittedClock = undefined
              if (callback !== undefined) video.cancelVideoFrameCallback(callback)
              startedAt = performance.now()
              request()
              video.currentTime = position / 1000
              if (stalled && !settled) checkPending()
            } catch (error) { done(error) }
          })
        }
        checkPending()
      }
    } catch (error) { done(error) }
  })
}
