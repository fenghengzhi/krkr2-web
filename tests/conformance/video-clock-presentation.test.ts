import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readVideoTimeline } from '../../src/formats/video/mp4.ts'
import { hasClockAlignedPresentation, VideoSampleHistory, videoSeekTime, videoSeekIndexPending, seekVideoClock,
  matchesVideoClock, frozenSeekTime, truncatedFramePair, waitForClockPresentation, pausedSeekExcursion, positionPresentationTarget,
  pausedVisibleRetry, frameRetryTarget, preparedOpeningTarget, departedFrame, initialFrameSample,
  type ClockPresentationRecovery, type ClockPresentationSource, type ClockPresentationTarget } from '../../src/backends/video/browser/clock-seek.ts'
import type { VideoTimeline } from '../../src/engine/ports/video.ts'
import { videoFrameAt, videoPresentedFrameAt, videoReportedFrameAt } from '../../src/engine/media/video-time.ts'

function seekable(ranges: readonly (readonly [number, number])[], currentTime = 0, duration = 6.5) {
  return { currentTime, duration, seekable: { length: ranges.length,
    start: (index: number) => ranges[index]![0], end: (index: number) => ranges[index]![1] } }
}

test('finite video seeks use the nearest addressable clock and preserve the media origin', () => {
  // 170 Firefox fragmented/interleaved: first PTS 1/6 s; seek(0) produced
  // another real presentation at that same clock, never a zero-clock seeked.
  const offset = seekable([[1 / 6, 37 / 6]]), ordinary = seekable([[0, 6]])
  for (const time of [0, 0.05, 1 / 6]) assert.equal(videoSeekTime(offset, time), 1 / 6)
  for (const time of [0.25, 2, 6]) assert.equal(videoSeekTime(offset, time), time)
  assert.equal(videoSeekTime(ordinary, 0), 0, 'A browser which can address the initial edit keeps zero')
  assert.equal(videoSeekTime(seekable([]), 0), 0, 'No guessed origin without an available range')
  const ranges = [[0, 1], [3, 4], [5, 6]] as const
  assert.equal(videoSeekTime(seekable(ranges, 0), 2), 1)
  assert.equal(videoSeekTime(seekable(ranges, 5), 2), 3)
  assert.equal(videoSeekTime(seekable(ranges, 0), 2.25), 3)
  assert.equal(videoSeekTime(seekable(ranges, 5), 4.25), 4)
  assert.equal(videoSeekTime(seekable(ranges), 5.25), 5.25)
  assert.equal(videoSeekTime(seekable(ranges), 6.4), 6)
  assert.equal(videoSeekTime(offset, -1), -1, 'Invalid public requests still reach normal validation')
  assert.equal(videoSeekTime(offset, 7), 7, 'No permissive end-of-stream fallback')
  assert.equal(videoSeekTime(seekable([[Number.NaN, 6]]), 0), 0)
})

test('a complete movie waits for an incomplete seekable prefix without changing real gaps or empty-edit origins', () => {
  const timeline: VideoTimeline = { times: [0, 1000, 2000, 3000, 4000, 5000], duration: 6000,
    frameDuration: 1000, videoStreams: 1, audioStreams: 1 }
  assert.equal(videoSeekIndexPending(seekable([[0, 1]], 0, 6), timeline, 3), true)
  assert.equal(videoSeekIndexPending(seekable([], 0, 6), timeline, 3), true)
  assert.equal(videoSeekIndexPending(seekable([[0, 6]], 0, 6), timeline, 3), false)
  assert.equal(videoSeekIndexPending(seekable([[0, 1], [3, 6]], 0, 6), timeline, 2), false)
  assert.equal(videoSeekTime(seekable([[0, 1], [3, 6]], 0, 6), 2), 1)
  assert.equal(videoSeekIndexPending(seekable([[2, 4]], 3, 6), timeline, 5), false, 'A moving range is not an initial index prefix')
  assert.equal(videoSeekIndexPending(seekable([[0, 1]], 0, 6), undefined, 3), false)
  assert.equal(videoSeekIndexPending(seekable([[0, 1]], 0, 6), timeline, 6), false, 'No new sample at video EOF')
  assert.equal(videoSeekIndexPending(seekable([[0, 1]], 0, 8), timeline, 7), false, 'An audio-only tail is not an indexed video interval')
  const edited = { ...timeline, times: [1000 / 6, 1000, 2000, 3000, 4000, 5000] }
  assert.equal(videoSeekIndexPending(seekable([[0.166667, 1]], 0, 6), edited, 3), true)
  assert.equal(videoSeekIndexPending(seekable([[0.166667, 6]], 0, 6), edited, 0), false)
  assert.equal(videoSeekTime(seekable([[0.166667, 6]], 0, 6), 0), 0.166667)
})

test('a frozen 4.027626 s clock survives both Chromium microsecond conversions without crossing an edit', async () => {
  const time = 4.027626, position = time * 1000, truncate = (value: number) => Math.trunc(value * 1e6) / 1e6
  const media = seekable([[0, 6]], 0, 6), corrected = frozenSeekTime(media, time)
  assert.equal(truncate(time), 4.027625)
  assert.equal(truncate(truncate(time)), 4.027624)
  assert.equal(truncate(corrected), time)
  assert(corrected > time && corrected - time <= Number.EPSILON * time)
  for (const value of [0, 1.25, .8333333, time - .0000001, time + .0000001, Infinity, NaN])
    assert.equal(frozenSeekTime(media, value), value)
  for (const edge of [seekable([]), seekable([[0, time], [5, 6]]), seekable([[0, 6]], 0, time),
    seekable([[0, 3], [corrected, 6]]), seekable([[0, 6]], 0, NaN)])
    assert.equal(frozenSeekTime(edge, time), time)
  assert(matchesVideoClock(time, position))
  assert(matchesVideoClock(4.027625, position))
  for (const other of [4.027624, 4.0276249999, 4.0276270001, NaN, Infinity])
    assert(!matchesVideoClock(other, position))
  for (const settled of [time, 4.027625]) {
    const writes: number[] = []
    let clock = 0
    const video = { paused: true, seeking: false, readyState: 4,
      get currentTime() { return clock },
      set currentTime(value: number) { writes.push(value); clock = truncate(value); video.seeking = true } }
    await seekVideoClock(video, time, async (ready, start) => {
      start!()
      assert.equal(clock, time)
      assert(!ready())
      video.seeking = false
      clock = 4.027624
      assert(!ready())
      clock = settled
      assert(ready())
    }, false, corrected)
    assert.deepEqual(writes, [corrected])
  }
})

test('a matching media clock joins a pending seek or decoded-data wait without reissuing its setter', async () => {
  for (const mode of ['seeking', 'decoding', 'changed', 'playing', 'complete'] as const) {
    let clock = mode === 'changed' || mode === 'playing' ? 0 : 2, writes = 0, settled = false
    const state = { paused: mode !== 'playing', seeking: mode === 'seeking', readyState: mode === 'decoding' ? 1 : 4,
      get currentTime() { return clock }, set currentTime(value: number) { writes++; clock = value; state.seeking = true } },
      waiting: { ready?: () => boolean; finish?: () => void } = {},
      work = seekVideoClock(state, 2, (ready, start) => {
        waiting.ready = ready; start?.()
        return new Promise<void>((resolve) => { waiting.finish = resolve })
      }).then(() => { settled = true })
    await Promise.resolve()
    assert.equal(writes, mode === 'changed' || mode === 'playing' ? 1 : 0, mode)
    if (mode !== 'complete') {
      assert.equal(settled, false, mode); assert(waiting.ready)
      assert.equal(waiting.ready(), false)
      state.seeking = false; state.readyState = 4
      if (mode === 'playing') clock = 2.011
      assert.equal(waiting.ready(), true, mode)
      waiting.finish!()
    } else assert.equal(waiting.ready, undefined)
    await work
    assert.equal(settled, true)
  }
})

/** Controlled media/callback boundaries; real decoding and complete RGBA
 * handoffs remain in the three-browser video-audio-tracks/handoff suites. */
function fixture(aborted = false, source?: ClockPresentationSource,
  target?: ClockPresentationTarget, position = 500, recovery?: ClockPresentationRecovery) {
  const abort = new AbortController(), callbacks = new Map<number, VideoFrameRequestCallback>(),
    cancelled: number[] = [], observed: number[] = [], order: string[] = []
  let id = 0, resolveSeek!: () => void, expire!: () => void, timerCleared = false,
    current = true, outcome = 'pending'
  const pendingSeek = new Promise<void>((resolve) => { resolveSeek = resolve }),
    state = {
      currentTime: 0, readyState: 1, seeking: true, paused: true,
      requestVideoFrameCallback(callback: VideoFrameRequestCallback) {
        order.push('request'); callbacks.set(++id, callback); return id
      },
      cancelVideoFrameCallback(handle: number) { cancelled.push(handle); callbacks.delete(handle) },
    }
  if (aborted) abort.abort()
  const pending = waitForClockPresentation(state, position, 7, abort.signal,
    () => { if (!current) throw new Error('Graph or operation was superseded') },
    () => { order.push('seek'); state.currentTime = position / 1000; return pendingSeek },
    (expired) => { expire = expired; return () => { timerCleared = true } },
    (metadata) => observed.push(metadata.mediaTime), source, target, recovery)
  void pending.then(() => { outcome = 'resolved' }, () => { outcome = 'rejected' })
  const metadata = (change: Partial<VideoFrameCallbackMetadata> = {}): VideoFrameCallbackMetadata => ({
    presentationTime: performance.now(), expectedDisplayTime: performance.now(),
    mediaTime: 0.666667, presentedFrames: 8, width: 64, height: 48, ...change,
  }), take = () => {
    const entry = callbacks.entries().next().value
    assert(entry, 'A pending callback must exist')
    callbacks.delete(entry[0])
    return entry[1]
  }
  return { state, pending, abort, observed, order, cancelled, callbacks, metadata, take,
    fire(change?: Partial<VideoFrameCallbackMetadata>) { take()(performance.now(), metadata(change)) },
    seeked() { state.seeking = false; state.readyState = 4; resolveSeek() },
    resolveSeek() { resolveSeek() }, retire() { current = false }, expire() { expire() },
    get outcome() { return outcome }, get timerCleared() { return timerCleared },
  }
}

test('Prepare keeps a real opening and refuses the later buffer delivered around the zero-clock seek', async () => {
  const timeline: VideoTimeline = { times: Array.from({ length: 100 }, (_, i) => i * 40),
    frameDuration: 40, duration: 4000, videoStreams: 1, audioStreams: 1 }
  const stopped = (seconds: number) => seekable([[0, 4]], seconds, 4)
  for (const [time, picture, after] of [
    // WebKit MPEG-2, MPEG-1 and RPZA. The clock stops far beyond the
    // submitted 40 ms picture. An 80 ms picture reached a zero clock.
    [.35318916666665245, 40, true], [.3528337083334918, 40, false], [.3349604999998519, 40, true],
    [0, 80, true], [.12, 0, false],
  ] as const) {
    const target = preparedOpeningTarget(stopped(time), timeline, picture)
    assert(target?.refreshPaused)
    const f = fixture(false, undefined, target, 0)
    try {
      if (after) f.seeked()
      f.fire({ mediaTime: .08, presentedFrames: 8 })
      if (!after) f.seeked()
      await Promise.resolve()
      assert.equal(f.state.currentTime, 0)
      assert.equal(f.outcome, 'pending')
      assert.deepEqual(f.observed, [])
      f.fire({ mediaTime: 0, presentedFrames: 7 })
      assert.deepEqual(f.observed, [])
      f.fire({ mediaTime: 0, presentedFrames: 9 })
      await f.pending
      assert.deepEqual(f.observed, [0])
      assert.equal(f.callbacks.size, 0)
      assert(f.timerCleared)
    } finally { f.abort.abort(); await f.pending.catch(() => {}) }
  }
  for (const time of [0, .001, .039999]) assert.equal(preparedOpeningTarget(stopped(time), timeline, 0), undefined)
  for (const times of [[], [0], [0, 0, 40], [43, 83, 123], [-40, 0, 40]])
    assert.equal(preparedOpeningTarget(stopped(.35), { ...timeline, times }, 40), undefined)
  assert.equal(preparedOpeningTarget(stopped(.35), undefined, 40), undefined)
  assert.equal(preparedOpeningTarget(seekable([[.04, 4]], .35), timeline, 40), undefined)
  const edited = { ...timeline, videoTracks: [{ ...timeline, id: 1, width: 96, height: 64,
    fragmentStarts: [{ decodeTime: 0, presentationTime: 80 }] }] }
  assert.equal(positionPresentationTarget(edited, 0).contains(80), true)
  assert.equal(preparedOpeningTarget(stopped(.35), edited, 40)?.contains(80), false)
})

test('clock frame seek accepts a fresh 0.666667 PTS at the exact 0.5 media clock only after seek completion', async () => {
  const f = fixture()
  assert.deepEqual(f.order, ['request', 'seek'])
  f.fire()
  await Promise.resolve()
  assert.equal(f.outcome, 'pending', 'Presentation alone cannot stand in for seeked')
  f.seeked()
  await f.pending
  assert.deepEqual(f.observed, [0.666667])
  assert.equal(f.state.currentTime, 0.5)
  assert.equal(f.timerCleared, true)
  assert.equal(f.callbacks.size, 0)
})

test('a decode-boundary seek accepts only its fresh fragment sync picture or the normal sample', async () => {
  const times = Array.from({ length: 72 }, (_, frame) => (frame + 2) * 1000 / 12),
    base = { times, duration: 74000 / 12, frameDuration: 1000 / 12 },
    track = { ...base, id: 1, width: 64, height: 48 },
    timeline: VideoTimeline = { ...base, videoStreams: 2, audioStreams: 2, selectedVideoStream: 1,
      videoTracks: [track, { ...track, id: 2, fragmentStarts: [
        { decodeTime: 2000, presentationTime: times[24]! }, { decodeTime: 2500, presentationTime: times[30]! },
      ] }] },
    target = positionPresentationTarget(timeline, 2500), f = fixture(false, undefined, target, 2500)
  try {
    assert(target.exact(2500))
    assert(!target.exact(2666.667))
    assert(!positionPresentationTarget({ ...timeline, selectedVideoStream: 0 }, 2500).contains(2666.667))
    assert(!positionPresentationTarget(timeline, 2500.001).contains(2666.667))
    assert(!positionPresentationTarget(timeline, 2000).contains(2666.667))
    assert(positionPresentationTarget(timeline, 2000).contains(2166.667))
    f.seeked()
    for (const mediaTime of [2.416667, 2.583333, 2.67, 2.75]) f.fire({ mediaTime })
    f.fire({ mediaTime: 2.666667, presentedFrames: 7 })
    f.fire({ mediaTime: 2.666667, presentationTime: -1 })
    await Promise.resolve()
    assert.equal(f.outcome, 'pending')
    f.fire({ mediaTime: 2.666667 })
    await f.pending
    assert.deepEqual(f.observed, [2.666667])
    assert.equal(f.state.currentTime, 2.5)
  } finally { f.abort.abort(); await f.pending.catch(() => {}) }
})

test('an earliest-position seek still requires a newly submitted first sample and the actual clamped clock', async () => {
  const timeline: VideoTimeline = { times: [1000 / 6, 250, 1000 / 3], duration: 1000,
    frameDuration: 1000 / 12, videoStreams: 1, audioStreams: 2 },
    position = videoSeekTime(seekable([[1 / 6, 1]]), 0) * 1000,
    target = frameRetryTarget(timeline, position), f = fixture(false, undefined, target, position)
  try {
    f.seeked()
    f.fire({ mediaTime: 0.166667, presentedFrames: 7 })
    f.fire({ mediaTime: 0.25, presentedFrames: 8 })
    f.fire({ mediaTime: 0.166667, presentedFrames: 8 })
    f.fire({ mediaTime: 0.166667, presentedFrames: 9, presentationTime: NaN })
    f.fire({ mediaTime: 0.166667, presentedFrames: 10, presentationTime: -1 })
    await Promise.resolve()
    assert.equal(f.outcome, 'pending', 'Neither an old counter nor the next sample proves the requested first frame')
    f.fire({ mediaTime: 0.166667, presentedFrames: 11, presentationTime: 0 })
    await f.pending
    assert.deepEqual(f.observed, [0.166667])
    assert.equal(f.state.currentTime, 1 / 6)
    assert.equal(f.callbacks.size, 0); assert.equal(f.timerCleared, true)
  } finally { f.abort.abort(); await f.pending.catch(() => {}) }
})

test('a paused seek into a gap waits for the frame and clock at the selected endpoint', async () => {
  const media = seekable([[0, 1], [3, 6]], 5), position = videoSeekTime(media, 2) * 1000,
    timeline: VideoTimeline = { times: [0, 500, 3000, 3500], duration: 6000,
      frameDuration: 500, videoStreams: 1, audioStreams: 1 },
    target: ClockPresentationTarget = {
      contains: (time) => videoReportedFrameAt(timeline, time) === 2,
      exact: (time) => videoPresentedFrameAt(timeline, time) === 2,
    }, f = fixture(false, undefined, target, position)
  try {
    f.seeked()
    f.fire({ mediaTime: 0.5 })
    await Promise.resolve()
    assert.equal(f.outcome, 'pending')
    f.fire({ mediaTime: 3 })
    await f.pending
    assert.equal(f.state.currentTime, 3)
    assert.deepEqual(f.observed, [3])
  } finally { f.abort.abort(); await f.pending.catch(() => {}) }
})

test('a normal time seek accepts Firefox\'s fresh clock inside the selected sample, never an adjacent sample', async () => {
  // Frozen ffprobe packet integers from video-interleaved.mp4, time_base 1/12288.
  // The real Firefox callback reports 1.0, between PTS 11527 and 12551.
  const timeline: VideoTimeline = { times: [0, 10503, 11527, 12551, 13575].map((pts) => pts * 1000 / 12288),
    duration: 73991 * 1000 / 12288, frameDuration: 1000 / 12, videoStreams: 1, audioStreams: 1 },
    index = videoFrameAt(timeline, 1000),
    target: ClockPresentationTarget = {
      contains: (time) => videoReportedFrameAt(timeline, time) === index,
      exact: (time) => videoPresentedFrameAt(timeline, time) === index,
    },
    f = fixture(false, undefined, target, 1000)
  try {
    f.seeked()
    f.fire({ mediaTime: 1.021403 })
    f.fire({ mediaTime: 0.854736 })
    await Promise.resolve()
    assert.equal(f.outcome, 'pending', 'A fresh adjacent sample must not satisfy the selected interval')
    assert.deepEqual(f.observed, [])
    f.fire({ mediaTime: 1, presentedFrames: 7 })
    f.fire({ mediaTime: 1, presentationTime: -1 })
    await Promise.resolve()
    assert.equal(f.outcome, 'pending', 'A matching interval must still be a new presentation')
    f.fire({ mediaTime: 1, presentedFrames: 8 })
    await f.pending
    assert.deepEqual(f.observed, [1])
    assert.equal(f.state.currentTime, 1)
    assert.equal(f.callbacks.size, 0)
    assert.equal(f.timerCleared, true)
  } finally { f.abort.abort(); await f.pending.catch(() => {}) }
  const repeat = fixture(false, { timeline, previousTime: timeline.times[index]!, seenSamples: new Set([index]) }, target, 1000)
  try {
    repeat.seeked()
    repeat.fire({ mediaTime: 1, presentationTime: -1 })
    await Promise.resolve()
    assert.equal(repeat.outcome, 'pending', 'A repeated interval-only clock still needs a new timestamp')
    repeat.fire({ mediaTime: 11527 / 12288, presentationTime: -1 })
    await repeat.pending
    assert.deepEqual(repeat.observed, [11527 / 12288], 'An exact target sample preserves the original normal-seek contract')
    assert.equal(repeat.state.currentTime, 1)
  } finally { repeat.abort.abort(); await repeat.pending.catch(() => {}) }
})

function sourceClock(times = [0, 250, 1000], duration = 1250): ClockPresentationSource {
  const timeline: VideoTimeline = { times, duration, frameDuration: 250, videoStreams: 1, audioStreams: 2 }
  return { timeline, previousTime: 0, seenSamples: new Set([0]) }
}
function sample(mediaTime: number, presentationTime: number): VideoFrameCallbackMetadata {
  return { mediaTime, presentationTime, expectedDisplayTime: presentationTime,
    presentedFrames: 8, width: 64, height: 48 }
}

test('Prepare refreshes a settled zero clock once without replacing a pending seek or a playing clock', async () => {
  for (const mode of ['settled', 'seeking', 'playing', 'decoding']) {
    const writes: number[] = [], video = {
      paused: mode !== 'playing', seeking: mode === 'seeking', readyState: mode === 'decoding' ? 1 : 4,
      get currentTime() { return 0 }, set currentTime(value: number) { writes.push(value); video.seeking = true },
    }
    await seekVideoClock(video, 0, async (ready, start) => {
      start?.()
      assert.equal(ready(), false)
      video.seeking = false
      video.readyState = 4
      assert.equal(ready(), true)
    }, true)
    assert.deepEqual(writes, mode === 'settled' ? [0] : [], mode)
  }
})

test('mixer and overlay refreshes keep the exact stopped clock including a truncated 12 fps frame', () => {
  const timeline = sourceClock(Array.from({ length: 72 }, (_, i) => i * 1000 / 12), 6000).timeline
  for (const position of [833.3333, 3000]) {
    const video = { currentTime: position / 1000, paused: true, readyState: 4, seeking: false }
    const target = frameRetryTarget(timeline, position)
    assert.equal(pausedVisibleRetry(video, position, target), position)
    assert(target.contains(position === 3000 ? 3000 : 833.333))
    assert(!target.contains(position === 3000 ? 0 : 750))
    for (const change of [{ paused: false }, { readyState: 1 }, { seeking: true }, { currentTime: 0 }])
      assert.equal(pausedVisibleRetry({ ...video, ...change }, position, target), undefined)
  }
  const before = positionPresentationTarget(timeline, 833.3333)
  assert(before.contains(750))
  assert(!before.exact(833.3333))
  assert(!frameRetryTarget(timeline, 834).exact(834))
})

test('Layer SetFrame retries identify both sides of the truncated clock but never a third picture', () => {
  const times = Array.from({ length: 72 }, (_, i) => (i + 2) * 1000 / 12)
  const timeline = { ...sourceClock(times, 74000 / 12).timeline, frameDuration: 1000 / 12 }
  for (const position of [833.3333, 833.333]) {
    const target = frameRetryTarget(timeline, position, true)
    assert.deepEqual(truncatedFramePair(timeline, position), { before: 7, after: 8 })
    assert(target.truncatedFrame)
    assert(target.contains(750))
    assert(target.contains(833.333))
    assert(target.contains(833.3333333333334))
    assert(!target.contains(666.667))
    assert(!target.contains(900))
    assert(!target.contains(916.667))
    assert(!positionPresentationTarget(timeline, position).contains(833.333))
    assert(!frameRetryTarget(timeline, position).contains(750))
  }
  for (const value of [0, 750, 833.3329, 833.3331, 833.3332, times[8]!, 834, NaN, Infinity])
    assert.equal(truncatedFramePair(timeline, value), undefined)
  for (const i of [7, 8]) {
    const duplicate = times.slice()
    duplicate.splice(i, 0, times[i]!)
    assert.equal(truncatedFramePair({ ...timeline, times: duplicate }, 833.3333), undefined)
  }
})

test('a paused Layer must not publish either neighbour of an exact frame boundary', async () => {
  const timeline = await readVideoTimeline(new Uint8Array(readFileSync(new URL('../fixtures/video/colors.mp4', import.meta.url))))
  assert(timeline)
  for (const position of [500, 1000]) for (const order of ['seek-first', 'frame-first', 'cancel', 'expired']) {
    const target = frameRetryTarget(timeline, position, true)
    const recovery = { contains: target.contains, boundaryClock: target.boundaryClock,
      schedule: () => () => {}, alternate: () => undefined }
    assert.equal(initialFrameSample(recovery, position), recovery)
    const f = fixture(false, undefined, undefined, position, recovery)
    try {
      if (order === 'seek-first') { f.seeked(); await Promise.resolve() }
      const seconds = position / 1000
      f.fire({ mediaTime: seconds - 1 / 12, presentedFrames: 8 })
      f.fire({ mediaTime: seconds + 1 / 12, presentedFrames: 9 })
      f.fire({ mediaTime: seconds, presentedFrames: 9 })
      f.fire({ mediaTime: seconds, presentedFrames: 10, presentationTime: -1 })
      assert.deepEqual(f.observed, [])
      assert.equal(f.outcome, 'pending')
      assert.equal(f.callbacks.size, 1)
      if (order === 'cancel' || order === 'expired') {
        if (order === 'cancel') f.abort.abort()
        else f.expire()
        await assert.rejects(f.pending, order === 'cancel' ? /cancelled/ : /timed out/)
        assert.deepEqual(f.observed, [])
      } else {
        f.fire({ mediaTime: seconds, presentedFrames: 11 })
        if (order === 'frame-first') {
          await Promise.resolve()
          assert.equal(f.outcome, 'pending')
          f.seeked()
        }
        await f.pending
        assert.equal(f.state.currentTime, seconds)
        assert.deepEqual(f.observed, [seconds])
      }
      assert.equal(f.timerCleared, true)
      assert.equal(f.callbacks.size, 0)
    } finally { f.abort.abort(); await f.pending.catch(() => {}) }
  }
})

test('a nominal Layer frame must not turn an ambiguous, edited or rounded timestamp into an exact boundary', () => {
  const timeline = { ...sourceClock([0, 250, 500, 750, 1000]).timeline, frameDuration: 250 }
  const at = (source: VideoTimeline, position: number) => {
    const target = frameRetryTarget(source, position, true)
    return initialFrameSample({ contains: target.contains, boundaryClock: target.boundaryClock,
      alternate: () => undefined, schedule: () => () => {} }, position)
  }
  assert(at(timeline, 500))
  for (const start of [500.0000000000001, 499.99999999999994])
    assert(at({ ...timeline, times: [0, start, 750] }, 500))
  assert.equal(at({ ...timeline, times: [0, 499.9999, 750] }, 500), undefined)
  for (const time of [0, 499.9999, 500.0001, 625, 1250, NaN]) assert.equal(at(timeline, time), undefined)
  assert.equal(at({ ...timeline, times: [0, 500, 500, 750] }, 500), undefined)
  assert.equal(at({ ...timeline, times: [0, 500.0001, 750] }, 500.0001), undefined)
  const fragment = { ...timeline, videoTracks: [{ ...timeline, id: 1, width: 64, height: 48,
    fragmentStarts: [{ decodeTime: 500, presentationTime: 750 }] }] }
  assert.equal(at(fragment, 500), undefined)
  assert(frameRetryTarget(fragment, 500, true).contains(750))
})

test('a late playback callback from 2.583 s cannot release a paused SetFrame at 500 ms', async () => {
  const times = Array.from({ length: 72 }, (_, frame) => (frame + 2) * 1000 / 12)
  const timeline = sourceClock(times, 74000 / 12).timeline
  const old = 2588.640483000071, departed = departedFrame(timeline, old, 500)
  assert(departed)
  assert(departed(2583.3333333333335))
  assert(departed(old))
  assert(!departed(500))
  assert(!departed(666.667))
  assert.equal(departedFrame(timeline, old, 2500), undefined)
  assert.equal(departedFrame(timeline, 500, 500), undefined)
  assert.equal(departedFrame(timeline, NaN, 500), undefined)
  const edited = { ...timeline, videoTracks: [{ ...timeline, id: 1, width: 64, height: 48,
    fragmentStarts: [{ decodeTime: 500, presentationTime: times[6]! }] }] }
  assert.equal(departedFrame(edited, 680, 500)?.(666.667), false, 'A real fragment sync image is eligible')
  let callback!: VideoFrameRequestCallback, serial = 0
  const observed: number[] = [], controller = new AbortController()
  const video = { currentTime: old / 1000, seeking: false, readyState: 4, paused: true,
    requestVideoFrameCallback(fn: VideoFrameRequestCallback) { callback = fn; return ++serial },
    cancelVideoFrameCallback() {} }
  const result = waitForClockPresentation(video, 500, 7, controller.signal, () => {},
    async time => { video.currentTime = time / 1000 }, () => () => {}, frame => observed.push(frame.mediaTime),
    undefined, undefined, { schedule: () => () => {}, alternate: () => undefined, contains: () => true, departed })
  try {
    callback(performance.now(), sample(2.5833333333333335, performance.now()))
    await Promise.resolve()
    assert.deepEqual(observed, [])
    assert.equal(serial, 2)
    callback(performance.now(), { ...sample(.5, performance.now()), presentedFrames: 9 })
    await result
    assert.deepEqual(observed, [.5])
  } finally { controller.abort(); await result.catch(() => {}) }
})

test('a stalled visible frame seek repeats in place and requires a new submission at the requested sample', async () => {
  const callbacks = new Map<number, VideoFrameRequestCallback>(), writes: number[] = [], observed: number[] = []
  const controller = new AbortController()
  let handle = 0, clock = 3.84, cancelled = 0, retry!: () => void
  const video = {
    paused: true, seeking: false, readyState: 4,
    get currentTime() { return clock },
    set currentTime(time: number) { assert.equal(callbacks.size, 1); writes.push(time); clock = time },
    requestVideoFrameCallback(fn: VideoFrameRequestCallback) { callbacks.set(++handle, fn); return handle },
    cancelVideoFrameCallback(id: number) { callbacks.delete(id) },
  }
  const send = (number: number, seconds: number, at = performance.now()) => {
    const fn = callbacks.get(handle)!
    callbacks.delete(handle)
    fn(performance.now(), { ...sample(seconds, at), presentedFrames: number })
  }
  const work = waitForClockPresentation(video, 2000, 2, controller.signal, () => {},
    (position, refresh) => seekVideoClock(video, position / 1000, async (ready, start) => {
      start?.(); assert(ready())
    }, refresh), () => () => { cancelled++ }, metadata => observed.push(metadata.presentedFrames),
    undefined, undefined, { alternate: () => 2000, contains: time => time === 2000,
      schedule(fn) { retry = fn; return () => { cancelled++ } } })
  try {
    await new Promise<void>(resolve => setImmediate(resolve))
    send(3, 2, -1)
    const retired = callbacks.get(handle)!
    retry(); retry()
    assert.deepEqual(writes, [2, 2])
    retired(performance.now(), sample(2, performance.now()))
    send(3, 2); send(4, 1.96)
    assert.deepEqual(observed, [])
    send(5, 2)
    await work
    assert.deepEqual(observed, [5])
    assert.equal(callbacks.size, 0); assert.equal(cancelled, 2)
  } finally { controller.abort(); await work.catch(() => {}) }
})

test('a stalled paused layer can leave only for a distinct, addressable source sample', () => {
  const timeline = sourceClock([40, 80, 960, 1000, 1040], 1080).timeline
  const video = { ...seekable([[0, 1.08]], 1, 1.08), paused: true, seeking: false, readyState: 4 }
  assert.equal(pausedSeekExcursion(video, timeline, 1000), 960)
  assert.equal(pausedSeekExcursion({ ...video, currentTime: 1.01 }, timeline, 1010), 960)
  assert.equal(pausedSeekExcursion({ ...video, ...seekable([[1, 1.08]], 1) }, timeline, 1000), 1040)
  for (const changed of [{ currentTime: 0 }, { seeking: true }, { paused: false }, { readyState: 1 },
    { duration: NaN }, { duration: 1 },
    seekable([], 1), seekable([[.99, 1.01]], 1)])
    assert.equal(pausedSeekExcursion({ ...video, ...changed }, timeline, 1000), undefined)
  assert.equal(pausedSeekExcursion(video, sourceClock([1000]).timeline, 1000), undefined)
  assert.equal(pausedSeekExcursion(video, sourceClock([960, 1000, 1000, 1040]).timeline, 1000), undefined)
  assert.equal(pausedSeekExcursion({ ...video, currentTime: 0 }, timeline, 0), undefined)
  assert.equal(pausedSeekExcursion({ ...video, currentTime: .8333333 },
    sourceClock([0, 500, 750, 2500 / 3, 1000]).timeline, 833.3333), 500)
})

test('paused recovery agrees with public seeks at edited MP4 frame boundaries', async () => {
  const timeline = await readVideoTimeline(readFileSync(new URL('../fixtures/video/colors.mp4', import.meta.url)))
  assert(timeline)
  assert.equal(timeline.videoTracks?.[0]?.fragmentStarts, undefined)
  for (const position of [500, 1000]) {
    const video = { ...seekable([[0, 2]], position / 1000, 2), paused: true, seeking: false, readyState: 4 }
    const frame = position === 500 ? 6 : 12
    assert.equal(videoFrameAt(timeline, position), frame)
    assert.equal(pausedSeekExcursion(video, timeline, position), timeline.times[frame - 1])
  }
})

test('a paused layer retries once inside its original deadline and publishes only the fresh return frame', { timeout: 10000 }, async () => {
  for (const ending of ['success', 'abort', 'retire', 'deadline', 'normal'] as const) {
    const controller = new AbortController(), observed: number[] = [], writes: number[] = [],
      callbacks = new Map<number, VideoFrameRequestCallback>()
    let cancelled = 0, id = 0, retired = false, deadlineCleared = false, settled = false
    let retry!: () => void, expire!: () => void, resume!: () => void
    const held = new Promise<void>((resolve) => { resume = resolve })
    const video = { currentTime: 0, seeking: false, readyState: 4, paused: true,
      requestVideoFrameCallback(callback: VideoFrameRequestCallback) { callbacks.set(++id, callback); return id },
      cancelVideoFrameCallback(handle: number) { callbacks.delete(handle) },
    }
    const pending = waitForClockPresentation(video, 1000, 7, controller.signal,
      () => { if (retired) throw new Error('superseded') },
      async (position) => {
        writes.push(position)
        video.currentTime = position / 1000
        if (position === 960) await held
      }, (timeout) => { expire = timeout; return () => { deadlineCleared = true } },
      (metadata) => observed.push(metadata.mediaTime), undefined, undefined, {
        alternate: () => 960, contains: (time) => time === 1000,
        schedule(work) { retry = work; return () => { cancelled++ } },
      })
    void pending.then(() => { settled = true }, () => { settled = true })
    const send = (handle: number, seconds: number, presentedFrames: number) => {
      const callback = callbacks.get(handle)
      assert(callback, 'No pending frame request ' + handle + ' in ' + ending)
      callbacks.delete(handle)
      callback(performance.now(), { ...sample(seconds, performance.now()), presentedFrames })
    }
    try {
      const original = callbacks.get(1)!
      await Promise.resolve()
      if (ending === 'normal') {
        send(1, 1, 8)
        assert.deepEqual(observed, [1])
        await pending
        retry()
        assert.deepEqual(writes, [1000])
      } else {
        retry()
        assert.deepEqual(writes, [1000, 960])
        assert.equal(callbacks.size, 0)
        if (ending === 'abort') controller.abort()
        if (ending === 'retire') retired = true
        if (ending === 'deadline') expire()
        resume()
        if (ending === 'success') {
          await held
          await Promise.resolve()
          assert.deepEqual(writes, [1000, 960, 1000])
          original(performance.now(), sample(1, performance.now()))
          send(2, .96, 8)
          // The previous sample consumed counter 8. Even a callback at the
          // requested PTS cannot reuse that counter for a different picture.
          send(3, 1, 8)
          await Promise.resolve()
          assert.equal(settled, false)
          assert.deepEqual(observed, [])
          retry()
          send(4, 1, 9)
          assert.deepEqual(observed, [1])
          await pending
          assert.deepEqual(writes, [1000, 960, 1000])
          assert.equal(video.currentTime, 1)
        } else {
          await assert.rejects(pending, /cancelled|superseded|timed out/)
          assert.deepEqual(writes, [1000, 960])
        }
      }
      assert.deepEqual(observed, ending === 'success' || ending === 'normal' ? [1] : [])
      assert.equal(callbacks.size, 0)
      assert.equal(cancelled, 1)
      assert(deadlineCleared)
    } finally { resume(); controller.abort(); await pending.catch(() => {}) }
  }
})

test('per-decoder sample history retains every bit beyond 4096 and releases independently at graph retirement', () => {
  const oldGraph = new VideoSampleHistory(8195), nextGraph = new VideoSampleHistory(17),
    largestGraph = new VideoSampleHistory(1000000)
  assert.equal(oldGraph.allocatedBytes, 0, 'History allocates only for an observed PTS')
  for (let frame = 0; frame <= 8192; frame++) oldGraph.record(frame)
  oldGraph.record(8194)
  assert.equal(oldGraph.allocatedBytes, 1025)
  assert.equal(oldGraph.available, true)
  for (const frame of [0, 7, 8, 4095, 4096, 4097, 8192, 8194]) assert.equal(oldGraph.has(frame), true)
  assert.equal(oldGraph.has(8193), false)
  const source = { ...sourceClock(Array.from({ length: 8195 }, (_, frame) => frame * 1000), 8195000),
    previousTime: 8192000, seenSamples: oldGraph }
  assert.equal(hasClockAlignedPresentation(source, 8193500, 8193.5, sample(8193, 600), 1000, 1200), true,
    'A new sample after long playback still has the extra proof')
  assert.equal(hasClockAlignedPresentation(source, 4096500, 4096.5, sample(4096, 600), 1000, 1200), false,
    'Long playback does not forget a previously observed sample')
  largestGraph.record(0); largestGraph.record(999999)
  assert.equal(largestGraph.allocatedBytes, 125000)
  assert.equal(largestGraph.has(0), true); assert.equal(largestGraph.has(999999), true)
  assert.equal(largestGraph.has(999998), false)
  largestGraph.dispose()
  assert.equal(largestGraph.allocatedBytes, 0)
  assert.equal(nextGraph.has(0), false, 'A replacement decoder does not inherit an old graph\'s proof')
  nextGraph.record(0); nextGraph.record(16)
  assert.equal(nextGraph.allocatedBytes, 3, 'The final partial byte belongs to this track only')
  oldGraph.dispose(); oldGraph.dispose(); oldGraph.record(8193)
  assert.equal(oldGraph.allocatedBytes, 0)
  assert.equal(oldGraph.available, false)
  assert.equal(oldGraph.has(8193), true, 'A retained reference to retired history cannot admit a new sample')
  assert.equal(nextGraph.available, true); assert.equal(nextGraph.has(16), true)
  nextGraph.record(undefined)
  assert.equal(nextGraph.allocatedBytes, 0); assert.equal(nextGraph.available, false)
  nextGraph.record(1)
  assert.equal(nextGraph.has(1), true, 'An unknown PTS cannot be erased by a later known report')
  for (const size of [0, -1, 1000001, Number.NaN]) {
    const unavailable = new VideoSampleHistory(size)
    unavailable.record(0)
    assert.equal(unavailable.available, false); assert.equal(unavailable.allocatedBytes, 0)
  }
})

test('clock-aligned proof preserves the archived WebKit seek clock and earlier raw presentation timestamp', () => {
  // 127 WebKit journal: seek starts at 8233 ms; a new counter reports picture
  // PTS .75 s with presentationTime 8166 ms at callback receipt 8274 ms.
  // DirectShow-style integral 100 ns frame 10 is 833.3333 ms, just before the
  // next exact 12 fps sample 2500/3 ms. Do not round it onto that next sample.
  const source = sourceClock([0, 750, 2500 / 3, 1000]), metadata = sample(0.75, 8166)
  assert.equal(hasClockAlignedPresentation(source, 833.3333, 0.8333333, metadata, 8233, 8274), true)
  assert.equal(metadata.presentationTime, 8166, 'Raw browser evidence is never rewritten')
  assert.equal(metadata.mediaTime, 0.75)
  assert.equal(hasClockAlignedPresentation(source, 2500 / 3, 5 / 6, metadata, 8233, 8274), false,
    'The old sample cannot prove the exact next-sample boundary')
})

test('clock-aligned proof uses half-open actual sample intervals including the final sample', () => {
  const source = sourceClock(), first = sample(0.25, 8000), final = sample(1, 8000)
  assert.equal(hasClockAlignedPresentation(source, 250, 0.25, first, 8000, 9000), true)
  assert.equal(hasClockAlignedPresentation(source, 249.999, 0.249999, first, 8000, 9000), false)
  assert.equal(hasClockAlignedPresentation(source, 999.999, 0.999999, first, 8000, 9000), true)
  assert.equal(hasClockAlignedPresentation(source, 1000, 1, first, 8000, 9000), false)
  assert.equal(hasClockAlignedPresentation(source, 1000, 1, final, 8000, 9000), true)
  assert.equal(hasClockAlignedPresentation(source, 1249.999, 1.249999, final, 8000, 9000), true)
  assert.equal(hasClockAlignedPresentation(source, 1250, 1.25, final, 8000, 9000), false)
  assert.equal(hasClockAlignedPresentation(sourceClock([0, 250, 1000], 1000), 1000, 1,
    final, 8000, 9000), false, 'An empty final interval is not an image proof')
})

test('clock-aligned proof requires a new unique source PTS and a known previous presentation', () => {
  const source = sourceClock(), metadata = sample(0.25, 8000)
  const proves = (candidate: ClockPresentationSource, frame = metadata) =>
    hasClockAlignedPresentation(candidate, 500, 0.5, frame, 8200, 8300)
  assert.equal(proves(source), true)
  assert.equal(proves({ ...source, previousTime: 250 }), false)
  assert.equal(proves({ ...source, previousTime: 125 }), false)
  assert.equal(proves({ ...source, seenSamples: new Set([0, 1]) }), false)
  assert.equal(proves(sourceClock([0, 250, 250, 1000])), false, 'Duplicate PTS is ambiguous')
  assert.equal(proves(source, sample(0.5, 8000)), false, 'A requested clock is not an exact source PTS')
  assert.equal(proves(source, sample(Number.NaN, 8000)), false)
})

test('clock-aligned proof retains the one-microsecond clock gate and both acquisition-time bounds', () => {
  const source = sourceClock(), metadata = sample(0.25, 8000)
  assert.equal(hasClockAlignedPresentation(source, 500, 0.5000009, metadata, 8200, 8300), true)
  assert.equal(hasClockAlignedPresentation(source, 500, 0.5000011, metadata, 8200, 8300), false)
  assert.equal(hasClockAlignedPresentation(source, 500, 0.5, metadata, 8250, 8250), true)
  assert.equal(hasClockAlignedPresentation(source, 500, 0.5, metadata, 8250.001, 8300), false)
  assert.equal(hasClockAlignedPresentation(source, 500, 0.5, metadata, 8200, 8249.999), false)
  for (const presentationTime of [-1, Number.NaN, Number.POSITIVE_INFINITY])
    assert.equal(hasClockAlignedPresentation(source, 500, 0.5, sample(0.25, presentationTime), 0, 9000), false)
  assert.equal(hasClockAlignedPresentation(source, Number.NaN, 0.5, metadata, 8200, 8300), false)
  assert.equal(hasClockAlignedPresentation(source, 500, Number.NaN, metadata, 8200, 8300), false)
  assert.equal(hasClockAlignedPresentation(source, 500, 0.5, metadata, Number.NaN, 8300), false)
  assert.equal(hasClockAlignedPresentation(source, 500, 0.5, metadata, 8200, Number.NaN), false)
})

test('the asynchronous clock gate accepts a new clock-aligned frame only after the real seek completes', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const f = fixture(false, sourceClock())
  try {
    now = 1100
    f.fire({ mediaTime: 0.25, presentationTime: 850 })
    await Promise.resolve()
    assert.equal(f.outcome, 'pending')
    assert.deepEqual(f.observed, [0.25])
    f.seeked(); await f.pending
    assert.equal(f.state.currentTime, 0.5)
    assert.equal(f.timerCleared, true)
    assert.equal(f.callbacks.size, 0)
  } finally { f.abort.abort(); await f.pending.catch(() => {}) }
})

test('same-sample and previously seen PTS still need the original fresh-presentation proof', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  for (const source of [{ ...sourceClock(), previousTime: 250 },
    { ...sourceClock(), seenSamples: new Set([0, 1]) }]) {
    now = 1000
    const f = fixture(false, source)
    try {
      now = 1100
      f.seeked(); f.fire({ mediaTime: 0.25, presentationTime: 850 })
      await Promise.resolve()
      assert.equal(f.outcome, 'pending'); assert.deepEqual(f.observed, [])
      f.fire({ mediaTime: 0.25, presentationTime: 1100 })
      await f.pending
      assert.deepEqual(f.observed, [0.25])
    } finally { f.abort.abort(); await f.pending.catch(() => {}) }
  }
})

test('clock alignment cannot substitute for a strictly increasing integral compositor counter', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const f = fixture(false, sourceClock())
  try {
    now = 1100
    f.seeked()
    for (const presentedFrames of [7, 6, 8.5, Number.NaN])
      f.fire({ mediaTime: 0.25, presentationTime: 850, presentedFrames })
    await Promise.resolve()
    assert.equal(f.outcome, 'pending'); assert.deepEqual(f.observed, [])
    f.fire({ mediaTime: 0.25, presentationTime: 850, presentedFrames: 8 })
    await f.pending
    assert.deepEqual(f.observed, [0.25])
  } finally { f.abort.abort(); await f.pending.catch(() => {}) }
})

test('a clock-aligned frame cannot outlive cancellation or retirement while seek completion is pending', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  for (const ending of ['abort', 'retire'] as const) {
    now = 1000
    const f = fixture(false, sourceClock())
    try {
      now = 1100
      f.fire({ mediaTime: 0.25, presentationTime: 850 })
      assert.deepEqual(f.observed, [0.25])
      const rejected = assert.rejects(f.pending, ending === 'abort' ? /cancelled/ : /superseded/)
      if (ending === 'abort') f.abort.abort(); else f.retire()
      f.seeked(); await rejected
      assert.equal(f.timerCleared, true); assert.equal(f.callbacks.size, 0)
    } finally { f.abort.abort(); await f.pending.catch(() => {}) }
  }
})

test('a pre-seek submission and a replayed compositor counter cannot release the clock seek gate', async () => {
  const f = fixture()
  f.seeked(); await Promise.resolve()
  f.fire({ presentationTime: -1, presentedFrames: 8 })
  f.fire({ presentedFrames: 7 })
  await Promise.resolve()
  assert.equal(f.outcome, 'pending')
  assert.equal(f.observed.length, 0)
  f.fire()
  await f.pending
  assert.deepEqual(f.observed, [0.666667])
  assert.deepEqual(f.order, ['request', 'seek', 'request', 'request'])
})

for (const invalid of ['still-seeking', 'not-decoded', 'clock-moved'] as const)
  test(`fresh presentation cannot commit a clock seek when ${invalid}`, async () => {
    const f = fixture(), rejected = assert.rejects(f.pending, /requested media clock/)
    f.state.seeking = invalid === 'still-seeking'
    f.state.readyState = invalid === 'not-decoded' ? 1 : 4
    f.state.currentTime = invalid === 'clock-moved' ? 0.500002 : 0.5
    f.resolveSeek(); f.fire()
    await rejected
    assert.equal(f.timerCleared, true)
  })

test('a callback from a superseded graph or operation cannot publish its presentation', async () => {
  const f = fixture(), rejected = assert.rejects(f.pending, /superseded/)
  f.seeked(); f.retire(); f.fire()
  await rejected
  assert.equal(f.observed.length, 0)
  assert.equal(f.timerCleared, true)
})

test('cancelling a clock seek ignores an already queued late callback and removes its deadline', async () => {
  const f = fixture(), late = f.take(), rejected = assert.rejects(f.pending, /cancelled/)
  f.abort.abort()
  late(performance.now(), f.metadata())
  f.seeked()
  await rejected
  assert.equal(f.observed.length, 0)
  assert.equal(f.callbacks.size, 0)
  assert.deepEqual(f.cancelled, [1])
  assert.equal(f.timerCleared, true)
})

test('an already cancelled clock seek starts no decoder or callback work', async () => {
  const f = fixture(true)
  await assert.rejects(f.pending, /cancelled/)
  assert.equal(f.order.length, 0)
  assert.equal(f.callbacks.size, 0)
})

test('the clock seek deadline rejects absent presentation and cancels its pending callback', async () => {
  const f = fixture(), rejected = assert.rejects(f.pending, /presentation timed out/)
  f.seeked(); f.expire()
  await rejected
  assert.deepEqual(f.cancelled, [1])
  assert.equal(f.callbacks.size, 0)
  assert.equal(f.timerCleared, true)
})

test('a paused seek which submits its only fresh frame during the setter cannot lose its callback registration', async () => {
  const abort = new AbortController(), callbacks = new Map<number, VideoFrameRequestCallback>(), observed: number[] = []
  let serial = 0, cleared = false, requestedBeforeSeek = false, sought = false
  const video = { currentTime: 0, readyState: 4, seeking: false, paused: true,
    requestVideoFrameCallback(callback: VideoFrameRequestCallback) { callbacks.set(++serial, callback); return serial },
    cancelVideoFrameCallback(handle: number) { callbacks.delete(handle) },
  }
  const pending = waitForClockPresentation(video, 1000, 1, abort.signal, () => {}, () => {
    // Model the compositor thread completing before the JS setter returns.
    // Missing this one notification cannot be repaired by paused playback.
    requestedBeforeSeek = callbacks.size === 1
    video.currentTime = 1
    for (const [handle, callback] of [...callbacks]) {
      callbacks.delete(handle)
      callback(performance.now(), { mediaTime: 1, presentationTime: performance.now(),
        expectedDisplayTime: performance.now(), presentedFrames: 2, width: 80, height: 60 })
    }
    return Promise.resolve().then(() => { sought = true })
  }, () => () => { cleared = true }, (metadata) => observed.push(metadata.mediaTime))
  void pending.catch(() => {})
  try {
    assert.equal(requestedBeforeSeek, true)
    assert.deepEqual(observed, [1])
    assert.equal(sought, false, 'fresh pixels alone still do not complete the seek')
    await pending
    assert.equal(sought, true); assert.equal(cleared, true); assert.equal(callbacks.size, 0)
  } finally { abort.abort(); await pending.catch(() => {}) }
})
