import test from 'node:test'
import assert from 'node:assert/strict'
import { canRetainOpeningPicture, canRetainSelectedOpening, canRetryFirstSampleSeek, canRetryOpeningRewind, firstFrameRecoveryExcursion, firstFrameRecoveryPosition, needsFreshOpening,
  holdInitialVideoClock, observeOpeningRewind, pausedOpeningAddress, pauseVideoForClock, confirmPlaybackClock, recoverVideoFirstFrame, VideoPlaybackPause, watchSilentProgress,
  type SilentProgress } from '../../src/backends/video/browser/first-frame-recovery.ts'
import type { VideoTimeline } from '../../src/engine/ports/video.ts'

test('a frozen opening before the first addressable MP4 picture waits for presentation after loadeddata', () => {
  const first = 1000 / 6, video = {
    currentTime: 0, paused: true, seeking: false,
    seekable: { length: 1, start: () => .166667, end: () => 1.34 },
  }
  assert.equal(holdInitialVideoClock(video, first, 0), true)
  assert.equal(holdInitialVideoClock({ ...video, seekable: { ...video.seekable, end: () => 6.166666 } }, first, 0), true)
  assert.equal(holdInitialVideoClock({ ...video, currentTime: .125 }, first, .125), true)
  for (const target of [undefined, .1, .166667, 1, NaN, -1])
    assert.equal(holdInitialVideoClock(video, first, target), false)
  for (const time of [0, -1, undefined, NaN, Infinity])
    assert.equal(holdInitialVideoClock(video, time, 0), false)
  for (const change of [{ paused: false }, { seeking: true }, { currentTime: .166667 }])
    assert.equal(holdInitialVideoClock({ ...video, ...change }, first, 0), false)
  video.seekable.length = 0
  assert.equal(holdInitialVideoClock(video, first, 0), true)
  video.seekable.length = 1
  video.seekable.start = () => 0
  assert.equal(holdInitialVideoClock(video, first, 0), false)
})

test('a private seek stuck on the first PTS requires a ready decoder and a continuous range from the audio origin', () => {
  // WebKit, Tests 461. The clock already read 43 ms while seeking
  // remained true, with one decoded picture and no delivered callback.
  const timeline: VideoTimeline = { times: [43, 1043, 2043], duration: 5977, frameDuration: 1000,
    audioStreams: 1, videoStreams: 1 }
  const video = { currentTime: .043, duration: 5.977333333333333, paused: true, seeking: true, error: null,
    ended: false, readyState: 4, isConnected: true, seekable: { length: 1, start: () => 0, end: () => 5.977 } }
  assert(canRetryFirstSampleSeek(video, timeline))
  assert(canRetryFirstSampleSeek({ ...video, currentTime: .166666 }, { ...timeline, times: [1000 / 6, 250] }))
  for (const change of [{ seeking: false }, { paused: false }, { ended: true }, { currentTime: 0 },
    { currentTime: .044 }, { currentTime: 1.043 }, { readyState: 3 }, { readyState: 1 },
    { error: {} as MediaError }, { isConnected: false }, { duration: Infinity }, { duration: .043 },
    { seekable: { length: 0, start: () => 0, end: () => 0 } },
    { seekable: { length: 1, start: () => .043, end: () => 5.977 } },
    { seekable: { length: 2, start: (i: number) => i ? .04 : 0, end: (i: number) => i ? 5.977 : .03 } }])
    assert(!canRetryFirstSampleSeek({ ...video, ...change }, timeline))
  for (const times of [[], [0, 43], [43, 43], [NaN, 100], [1043, 2043]])
    assert(!canRetryFirstSampleSeek(video, { ...timeline, times }))
  assert(!canRetryFirstSampleSeek(video, { ...timeline, audioStreams: 0 }))
  assert(!canRetryFirstSampleSeek(video, { ...timeline, duration: 43 }))
})

test('a stuck opening rewind can only reissue zero while the paused first picture remains reachable', () => {
  const timeline: VideoTimeline = { times: [1000 / 6, 250], duration: 12333, frameDuration: 1000 / 12,
    audioStreams: 1, videoStreams: 1 }
  const video = { currentTime: 0, duration: 12.333, paused: true, seeking: true, error: null,
    ended: false, readyState: 4, isConnected: true, seekable: { length: 1, start: () => 0, end: () => 12.333 } }
  assert(canRetryOpeningRewind(video, timeline))
  for (const change of [{ seeking: false }, { paused: false }, { ended: true }, { currentTime: .001 },
    { readyState: 1 }, { isConnected: false }, { error: {} as MediaError }, { duration: Infinity },
    { seekable: { length: 1, start: () => .001, end: () => 12.333 } },
    { seekable: { length: 2, start: (i: number) => i ? .16 : 0, end: (i: number) => i ? 12.333 : .03 } }])
    assert(!canRetryOpeningRewind({ ...video, ...change }, timeline))
  for (const times of [[], [0, 80], [43, 43], [NaN, 100], [13000, 13250]])
    assert(!canRetryOpeningRewind(video, { ...timeline, times }))
})

test('a rewind that reports seeked back at the first PTS still needs a real zero clock', () => {
  // WebKit, Tests 472. The compositor PTS is rounded down to microseconds.
  const timeline: VideoTimeline = { times: [1000 / 6, 250], duration: 6166 + 2 / 3,
    frameDuration: 1000 / 12, audioStreams: 2, videoStreams: 1 }
  const video = { currentTime: 1 / 6, duration: 6 + 1 / 6, paused: true, seeking: false, error: null,
    ended: false, readyState: 4, isConnected: true, seekable: { length: 1, start: () => 0, end: () => 6 + 1 / 6 } }
  const opening = { presentedTime: 166.666, presentedFrames: 1 }
  assert(!canRetryOpeningRewind(video, timeline))
  assert(canRetryOpeningRewind(video, timeline, opening))
  assert(canRetryOpeningRewind({ ...video, currentTime: .166666 }, timeline, opening))
  for (const change of [{ seeking: true }, { currentTime: 0 }, { currentTime: .166665 }, { currentTime: .25 },
    { ended: true }, { readyState: 1 }, { paused: false }, { isConnected: false }, { error: {} as MediaError },
    { seekable: { ...video.seekable, start: () => 1 / 6 } },
    { seekable: { length: 2, start: (i: number) => i ? .1 : 0, end: (i: number) => i ? 6 : .08 } }])
    assert(!canRetryOpeningRewind({ ...video, ...change }, timeline, opening))
  for (const change of [{ presentedFrames: 0 }, { presentedFrames: NaN }, { presentedTime: 0 },
    { presentedTime: 166.67 }, { presentedTime: 250 }, { presentedTime: NaN }])
    assert(!canRetryOpeningRewind(video, timeline, { ...opening, ...change }))
  assert(!canRetryOpeningRewind(video, { ...timeline, audioStreams: 0 }, opening))
  assert(!canRetryOpeningRewind(video, { ...timeline, times: [1000 / 6, 1000 / 6] }, opening))
})

test('a paused first-picture seek checks only the contiguous addressable part of the audio lead-in', () => {
  const timeline: VideoTimeline = { times: [43, 83, 123], frameDuration: 40, duration: 163, audioStreams: 1, videoStreams: 1 }
  const seekable = { length: 1, start: () => 0, end: () => .163 }
  const video = { paused: true, seeking: false, ended: false, error: null, readyState: 4,
    currentTime: .043, duration: .163, seekable }
  assert.equal(pausedOpeningAddress(video, timeline, 0), 0)
  assert.equal(pausedOpeningAddress(video, timeline, .01), .01)
  assert.equal(pausedOpeningAddress({ ...video, seekable: { ...seekable, start: () => .012 } }, timeline, 0), .012)
  assert.equal(pausedOpeningAddress({ ...video, currentTime: .0430005 }, timeline, 0), 0)
  assert.equal(pausedOpeningAddress(video, { ...timeline, times: [43] }, 0), 0)
  for (const time of [-1, NaN, .0429999, .043, .083])
    assert.equal(pausedOpeningAddress(video, timeline, time), undefined)
  for (const change of [
    { paused: false }, { seeking: true }, { ended: true }, { error: {} as MediaError }, { readyState: 1 },
    { duration: Infinity }, { duration: .043 }, { currentTime: 0 }, { currentTime: .044 }, { currentTime: .083 },
    { seekable: { ...seekable, length: 0 } }, { seekable: { ...seekable, start: () => .043 } },
    { seekable: { ...seekable, end: () => .04 } },
    { seekable: { length: 2, start: (i: number) => i ? .04 : 0, end: (i: number) => i ? .163 : .02 } },
  ]) assert.equal(pausedOpeningAddress({ ...video, ...change }, timeline, 0), undefined)
  for (const times of [[], [0, 43], [43, 43], [43, 43.0001], [43, NaN], [43, 164]])
    assert.equal(pausedOpeningAddress(video, { ...timeline, times }, 0), undefined)
})

test('WebKit WMV and VC-1 warmups may return directly only while stopped within the first confirmed picture', () => {
  const ranges = { length: 1, start: () => 0, end: () => 4.043 }
  for (const [first, currentTime] of [[43, .05300935799975521], [43, .05279431699976123],
    [43, .0671822330001082], [43, .04917331666654102], [40, .056528416666460544]] as const) {
    const timeline: VideoTimeline = { times: [first, first + 40, first + 80], duration: first + 120,
      frameDuration: 40, videoStreams: 1, audioStreams: 1 },
      video = { paused: true, seeking: false, readyState: 4, currentTime, seekable: ranges }
    assert(canRetainOpeningPicture(video, timeline, first, 0))
    assert(canRetainOpeningPicture(video, timeline, first, .02))
    for (const restore of [NaN, -1, first / 1000, currentTime])
      assert(!canRetainOpeningPicture(video, timeline, first, restore))
    for (const previous of [undefined, NaN, 0, first + 1, first + 40])
      assert(!canRetainOpeningPicture(video, timeline, previous, 0))
    for (const changed of [{ paused: false }, { seeking: true }, { readyState: 1 },
      { seekable: { ...ranges, length: 0 } }, { seekable: { ...ranges, start: () => first / 1000 } },
      { seekable: { length: 2, start: (i: number) => i ? .04 : 0, end: (i: number) => i ? 4 : .02 } },
      ...[0, first / 1000, (first + 39.9999) / 1000, (first + 40) / 1000, NaN].map(currentTime => ({ currentTime }))])
      assert(!canRetainOpeningPicture({ ...video, ...changed }, timeline, first, 0))
    for (const times of [[], [0, 40], [first, first], [first, Infinity], [first, first + 125]])
      assert(!canRetainOpeningPicture(video, { ...timeline, times }, first, 0))
  }
})

function openingRewind(times = [43, 83, 123]) {
  const timeline: VideoTimeline = { times, duration: 4043, frameDuration: 40, videoStreams: 1, audioStreams: 1 }
  const control = new AbortController(), pending = new Map<number, VideoFrameRequestCallback>()
  let next = 0, scheduled = 0, timeout: (() => void) | undefined
  const video = {
    requestVideoFrameCallback(callback: VideoFrameRequestCallback) { pending.set(++next, callback); return next },
    cancelVideoFrameCallback(handle: number) { pending.delete(handle) },
  }
  const start = (rewind: () => Promise<boolean>, previous = 1) => observeOpeningRewind(video, timeline, previous, control.signal,
    rewind, (finish, delay) => {
      assert.equal(delay, 100)
      scheduled++
      timeout = finish
      return () => { timeout = undefined }
    })
  const deliver = (time: number, count: number, presentationTime = 9770) => {
    const callback = pending.get(next)
    assert(callback)
    pending.delete(next)
    const repeat = () => callback(9770, { mediaTime: time, presentedFrames: count, presentationTime } as VideoFrameCallbackMetadata)
    repeat()
    return repeat
  }
  return { start, control, deliver, pending, video, expire() { assert(timeout); timeout() },
    released(expected: number) {
      assert.equal(scheduled, expected)
      assert.equal(timeout, undefined)
      assert.equal(pending.size, 0)
    } }
}

test('a WMV rewind from 44.495 ms to audio zero can already present the 83 ms picture', async () => {
  for (const timing of ['before-seeked', 'after-seeked', 'identical-pixels']) {
    const state = openingRewind()
    const waiting = state.start(async () => {
      assert.equal(state.pending.size, 1, 'the observer must precede the seek')
      if (timing !== 'after-seeked') state.deliver(.083, 2)
      return timing === 'identical-pixels'
    })
    await Promise.resolve()
    if (timing === 'after-seeked') state.deliver(.083, 2)
    assert.deepEqual(await waiting, { retained: false, count: 2, displaced: 83 })
    state.released(timing === 'after-seeked' ? 1 : 0)
  }
  const unchanged = openingRewind()
  assert.deepEqual(await unchanged.start(async () => true), { retained: true, count: 1, displaced: undefined })
  unchanged.released(0)
})

test('a second presentation of the 43 ms picture at audio zero never substitutes for a byte comparison', async () => {
  for (const retained of [true, false]) {
    const state = openingRewind([43, 1043, 2043])
    const result = state.start(async () => {
      state.deliver(.043, 8)
      return retained
    }, 7)
    await Promise.resolve()
    if (!retained) state.expire()
    assert.deepEqual(await result, { retained, count: 8, displaced: undefined })
    state.released(retained ? 0 : 1)
  }
})

test('only a newer, indexed and timestamped presentation can replace a private excursion', async () => {
  const state = openingRewind([43, 83, 123, 123])
  const waiting = state.start(async () => false)
  await Promise.resolve()
  const late = state.deliver(.083, 1)
  state.deliver(.043, 2)
  state.deliver(.123, 3)
  state.deliver(.093, 4)
  state.deliver(.083, 5, NaN)
  state.deliver(.083, 5)
  state.deliver(.083, Infinity)
  late()
  state.expire()
  assert.deepEqual(await waiting, { retained: false, count: 5, displaced: undefined })
  late()
  state.released(1)
})

test('closing, a failed seek or a failed registration retire the private rewind observer', async () => {
  for (const reason of ['close', 'seek', 'registration']) {
    const state = openingRewind()
    const waiting = state.start(async () => {
      if (reason === 'seek') throw new Error('decoder seek rejected')
      if (reason === 'registration') {
        state.video.requestVideoFrameCallback = () => { throw new Error('registration rejected') }
        state.deliver(.043, 2)
      }
      return false
    })
    await Promise.resolve()
    const late = [...state.pending.values()][0]
    if (reason === 'close') state.control.abort()
    await assert.rejects(waiting, reason === 'close' ? /cancelled/ : reason === 'seek' ? /decoder seek rejected/ : /registration rejected/)
    late?.(0, { mediaTime: .083, presentedFrames: 2, presentationTime: 0 } as VideoFrameCallbackMetadata)
    state.released(reason === 'close' ? 1 : 0)
  }
})

test('the saved XP3 opening can return from WebKit’s 26.659 ms pause without seeking to picture 1', () => {
  const timeline: VideoTimeline = { times: [0, 1000 / 12, 2000 / 12], duration: 250,
    frameDuration: 1000 / 12, videoStreams: 2, audioStreams: 2 }
  const video = { currentTime: .026659374999780994, paused: true, seeking: false, readyState: 4,
    seekable: { length: 1, start: () => 0, end: () => 6 } }
  assert(canRetainOpeningPicture(video, timeline, 0, 0))
  assert(!canRetainOpeningPicture(video, timeline, 0, .01))
  assert(!canRetainOpeningPicture(video, timeline, 1000 / 12, 0))
  assert(!canRetainOpeningPicture(video, { ...timeline, times: [0, 0, 1000 / 12] }, 0, 0))
  for (const currentTime of [0, .0000005, 1 / 12, .125, NaN])
    assert(!canRetainOpeningPicture({ ...video, currentTime }, timeline, 0, 0))
  assert(!canRetainOpeningPicture({ ...video, seekable: { ...video.seekable, start: () => .01 } }, timeline, 0, 0))
})

test('a paused track switch can keep the selected first picture at the saved WebKit 14.537 ms clock', () => {
  const seconds = .014537291666783858, selected = { id: 2, width: 80, height: 60,
    times: [0, 100, 200], duration: 300, frameDuration: 100 }
  const timeline: VideoTimeline = { ...selected, videoStreams: 2, audioStreams: 2, selectedVideoStream: 1,
    videoTracks: [{ ...selected, id: 1, width: 64, height: 48, times: [0, 1000 / 12], frameDuration: 1000 / 12 }, selected] }
  const video = { videoWidth: 80, videoHeight: 60, paused: true, ended: false, seeking: false,
    error: null, readyState: 4, currentTime: 0, duration: 6, seekable: { length: 1, start: () => 0, end: () => 6 } }
  assert(canRetainSelectedOpening(video, timeline, 0, seconds))
  assert(canRetainSelectedOpening(video, timeline, 0, .099998))
  for (const position of [0, -.01, 5e-7, .0999995, .1, .3, 3, NaN, Infinity])
    assert(!canRetainSelectedOpening(video, timeline, 0, position))
  for (const pts of [undefined, NaN, 1, 100, 200])
    assert(!canRetainSelectedOpening(video, timeline, pts, seconds))
  for (const change of [{ currentTime: .001 }, { videoWidth: 64 }, { videoHeight: 48 }, { paused: false },
    { seeking: true }, { readyState: 1 }, { ended: true }, { duration: .01 },
    { seekable: { ...video.seekable, length: 0 } }, { seekable: { ...video.seekable, start: () => .001 } },
    { seekable: { length: 2, start: (i: number) => i ? .01 : 0, end: (i: number) => i ? 6 : .005 } }])
    assert(!canRetainSelectedOpening({ ...video, ...change }, timeline, 0, seconds))
  for (const change of [{ times: [0, 0, 100] }, { times: [1, 100] }, { times: [0, Infinity] },
    { selectedVideoStream: 0 }, { videoTracks: undefined }, { duration: 90 }])
    assert(!canRetainSelectedOpening(video, { ...timeline, ...change }, 0, seconds))
})

test('a second language with just one picture track can return to WebKit’s paused 25.614 ms opening', () => {
  const seconds = .025613874999862674, track = { id: 1, width: 64, height: 48,
    times: [0, 1000 / 12, 2000 / 12], duration: 250, frameDuration: 1000 / 12 }
  const timeline: VideoTimeline = { ...track, videoStreams: 1, audioStreams: 2, videoTracks: [track] }
  const video = { videoWidth: 64, videoHeight: 48, paused: true, ended: false, seeking: false,
    error: null, readyState: 4, currentTime: 0, duration: 6, seekable: { length: 1, start: () => 0, end: () => 6 } }
  assert(canRetainSelectedOpening(video, timeline, 0, seconds))
  assert(!canRetainSelectedOpening(video, { ...timeline, audioStreams: 1 }, 0, seconds))
  assert(!canRetainSelectedOpening(video, timeline, 0, 1 / 12))
  assert(!canRetainSelectedOpening(video, timeline, 1000 / 12, seconds))
  assert(!canRetainSelectedOpening({ ...video, currentTime: .1 }, timeline, 0, seconds))
})

test('first-frame restoration leaves the already-presented sample only when its stopped clock needs to return', () => {
  const timeline: VideoTimeline = { times: [43, 83, 123, 163], duration: 203, frameDuration: 40,
    audioStreams: 1, videoStreams: 1 },
    video = { currentTime: .1821176503332668,
      seekable: { length: 1, start: () => 0, end: () => 4.043 } }
  for (const [currentTime, position, frame] of [[.1821176503332668, 83, 1], [.05706669166647987, 83, 1],
    [.10371227533302627, 123, 2], [.06328327466701023, 83, 1], [.083, 123, 2], [.083 + Number.EPSILON, 123, 2]] as const)
    assert.deepEqual(firstFrameRecoveryExcursion({ ...video, currentTime }, timeline, 43), { position, frame })
  for (const time of [undefined, 0, 44, 83, 123])
    assert.equal(firstFrameRecoveryExcursion(video, timeline, time), undefined)
  for (const currentTime of [.043, .043 + Number.EPSILON, .043 + 1e-9, NaN])
    assert.equal(firstFrameRecoveryExcursion({ ...video, currentTime }, timeline, 43), undefined)
  for (const seekable of [{ length: 0, start: () => 0, end: () => 4.043 },
    { length: 1, start: () => 0, end: () => .05 },
    { length: 1, start: () => .14, end: () => 4.043 }])
    assert.equal(firstFrameRecoveryExcursion({ ...video, seekable }, timeline, 43), undefined)
  assert.equal(firstFrameRecoveryExcursion(video, { ...timeline, times: [43] }, 43), undefined)
  assert.equal(firstFrameRecoveryExcursion(video, { ...timeline, times: [43, 43, 123] }, 43), undefined)
  assert.equal(firstFrameRecoveryExcursion(video, { ...timeline, times: [43, 203] }, 43), undefined)
  assert.equal(firstFrameRecoveryExcursion({ ...video, currentTime: .103 }, { ...timeline, times: [43, 83] }, 43), undefined)
  assert.deepEqual(firstFrameRecoveryExcursion({ ...video, seekable: { length: 1, start: () => .1, end: () => 4.043 } },
    timeline, 43), { position: 123, frame: 2 })
})

test('a WebKit warmup paused at a stale zero must leave the first picture before accepting it again', () => {
  const times = Array.from({ length: 18 }, (_, frame) => frame * 1000 / 12)
  const timeline: VideoTimeline = { times, duration: 1500, frameDuration: 1000 / 12, videoStreams: 1, audioStreams: 0 }
  const video = { paused: true, playbackRate: 1, currentTime: 0, seekable: { length: 1, start: () => 0, end: () => 1.5 } }
  // Tests 333, WebKit 7. Playing at 2497 ms, pause at 8546 ms with
  // currentTime 0 and PTS 0. The native clock later read 1 without a seek.
  assert(needsFreshOpening(video, timeline, 8546 - 2497))
  assert.equal(firstFrameRecoveryExcursion(video, timeline, 0), undefined)
  assert.deepEqual(firstFrameRecoveryExcursion(video, timeline, 0, true), { frame: 1, position: 125 })
  for (const delivered of [undefined, NaN, times[1], 1000])
    assert.equal(firstFrameRecoveryExcursion(video, timeline, delivered, true), undefined)
  for (const seekable of [{ length: 0, start: () => { throw Error('empty range') }, end: () => 1 },
    { ...video.seekable, start: () => .01 }, { ...video.seekable, end: () => .05 },
    { length: 2, start: (i: number) => i ? .08 : 0, end: (i: number) => i ? 1.5 : .05 }])
    assert.equal(firstFrameRecoveryExcursion({ ...video, seekable }, timeline, 0, true), undefined)
  for (const milliseconds of [0, 83.32, NaN, Infinity, -1])
    assert(!needsFreshOpening(video, timeline, milliseconds))
  for (const changed of [{ paused: false }, { currentTime: .026659 }, { currentTime: 1 }, { playbackRate: NaN }])
    assert(!needsFreshOpening({ ...video, ...changed }, timeline, 6049))
  for (const times of [[], [0], [0, 0, 80], [43, 83], [0, 1500], [0, Infinity]])
    assert(!needsFreshOpening(video, { ...timeline, times }, 6049))
  const slow = { ...timeline, times: [0, 400, 440] }
  assert(!needsFreshOpening({ ...video, playbackRate: .5 }, slow, 799))
  assert(needsFreshOpening({ ...video, playbackRate: .5 }, slow, 800))
  assert(needsFreshOpening({ ...video, playbackRate: 2 }, slow, 200))
})

test('a pause which regresses into the opening interval must reacquire the picture from a different sample', () => {
  const timeline: VideoTimeline = { times: [0, 1000, 2000], duration: 3000, frameDuration: 1000,
    videoStreams: 1, audioStreams: 0 }
  const video = { currentTime: .25, playbackRate: 1, paused: true,
    seekable: { length: 1, start: () => 0, end: () => 3 } }
  for (const before of [1000, 1100, 1999, 2000, 2100.647]) {
    assert(needsFreshOpening(video, timeline, 0, before))
    const frame = before < 2000 ? 2 : 1
    assert.deepEqual(firstFrameRecoveryExcursion(video, timeline, 0, true, before), { frame, position: frame * 1000 })
  }
  for (const before of [undefined, NaN, -1, 0, 250, 999.999, 3000, Infinity])
    assert(!needsFreshOpening(video, timeline, 6049, before))
  for (const change of [{ paused: false }, { currentTime: 1 }, { currentTime: NaN }, { currentTime: -1 }])
    assert(!needsFreshOpening({ ...video, ...change }, timeline, 0, 2100))
  const leading = { ...timeline, times: [43, 1043, 2043], duration: 3043 }
  assert(needsFreshOpening(video, leading, 0, 1100))
  assert.deepEqual(firstFrameRecoveryExcursion(video, leading, 43, true, 1100), { frame: 2, position: 2043 })
  assert.equal(firstFrameRecoveryExcursion({ ...video,
    seekable: { length: 2, start: (i: number) => i ? 1.9 : 0, end: (i: number) => i ? 3 : 1.3 } },
    timeline, 0, true, 1100), undefined)
  assert.equal(firstFrameRecoveryExcursion(video, { ...timeline, times: [0, 1000] }, 0, true, 1100), undefined)
})

test('a bilingual opening can privately enter a 25 fps picture with a fractional microsecond timestamp', () => {
  const first = 16 / 3, times = [first, first + 40, first + 80, first + 120],
    timeline: VideoTimeline = { times, duration: first + 160, frameDuration: 40, audioStreams: 2, videoStreams: 1 },
    video = { currentTime: .00985734133327365, seekable: { length: 1, start: () => 0, end: () => 4 } }
  const step = firstFrameRecoveryExcursion(video, timeline, first)
  assert(step)
  assert.equal(step.frame, 1)
  assert(Math.abs(step.position - (times[1]! + 20)) < 1e-9)
  assert(Math.floor(step.position * 1000) / 1000 > times[1]!)
  assert(Math.ceil(step.position * 1000) / 1000 < times[2]!)
  const partial = { ...video, seekable: { ...video.seekable, end: () => .05 } }
  assert.deepEqual(firstFrameRecoveryExcursion(partial, timeline, first), { position: 50, frame: 1 })
  assert.equal(firstFrameRecoveryExcursion(video, timeline, times[1]), undefined)
  assert.equal(video.currentTime, .00985734133327365)
})

test('the VCD opening returns through the first actual picture before restoring the empty edit at zero', () => {
  const first = 982 / 90, timeline: VideoTimeline = { times: [first, first + 40, first + 80],
    duration: first + 120, frameDuration: 40, audioStreams: 1, videoStreams: 1 },
    video = { currentTime: .05091111111111111, seekable: { length: 1, start: () => 0, end: () => 4 } }
  const opening = firstFrameRecoveryPosition(video, timeline, 0)
  assert(Math.abs(opening - first - 20) < 1e-9)
  assert(Math.floor(opening * 1000) / 1000 > first)
  assert(Math.ceil(opening * 1000) / 1000 < timeline.times[1]!)
  assert.equal(firstFrameRecoveryPosition({ ...video, currentTime: .0109111 }, timeline, 0), first)
  for (const restore of [undefined, .03, -.1, NaN])
    assert.equal(firstFrameRecoveryPosition(video, timeline, restore), first)
  assert.equal(firstFrameRecoveryPosition(video, { ...timeline, times: [0, 40, 80] }, 0), 0)
  assert.equal(firstFrameRecoveryPosition(video, { ...timeline, times: [10, 50, 90] }, 0), 10)
  assert.equal(firstFrameRecoveryPosition(video, { ...timeline, times: [first, first, first + 80] }, 0), first)
  assert.equal(firstFrameRecoveryPosition(video, { ...timeline, times: [first, first + .0001] }, 0), first)
  assert.equal(firstFrameRecoveryPosition({ ...video, seekable: { ...video.seekable, end: () => .02 } }, timeline, 0), 20)
  assert.equal(firstFrameRecoveryPosition({ ...video, seekable: { ...video.seekable, length: 0 } }, timeline, 0), first)
  assert.equal(video.currentTime, .05091111111111111)
})

function silentDecoder(action: 'replace' | 'rearm' = 'replace', timeline?: VideoTimeline) {
  let allowed = true, throwing = false, reads = 0
  const progress: SilentProgress[] = []
  const video = Object.assign(new EventTarget(), {
    currentTime: 0, muted: true, paused: false, ended: false, seeking: false, readyState: 4,
    error: null, isConnected: true, total: 0, dropped: 0,
    ownerDocument: Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState }),
    getVideoPlaybackQuality() {
      reads++
      if (throwing) throw new Error('Quality unavailable')
      return { totalVideoFrames: this.total, droppedVideoFrames: this.dropped } as VideoPlaybackQuality
    },
  })
  const close = watchSilentProgress(video, () => allowed, (event) => progress.push(event), action, timeline)
  return {
    video, close, progress, reads: () => reads, allow(value: boolean) { allowed = value },
    denyQuality(value: boolean) { throwing = value },
    advance(clock: number, total: number, dropped = 0) {
      Object.assign(video, { currentTime: clock, total, dropped })
      video.dispatchEvent(new Event('timeupdate'))
    },
  }
}

test('a slow title retains its original decoder until three distinct new pictures can have played', () => {
  const sparse: VideoTimeline = {
    times: [0, 1000, 2000], duration: 3000, frameDuration: 1000, audioStreams: 0, videoStreams: 1,
  }
  for (const first of [0, .3163928746669775]) {
    const f = silentDecoder('replace', sparse)
    f.advance(first, 0)
    f.advance(1.1, 9)
    f.advance(2.1, 17)
    f.advance(2.998, 28)
    assert.deepEqual(f.progress, [])
    f.close()
  }
  const repeated = silentDecoder('replace', { ...sparse, times: [0, 500, 500, 500, 1000, 1000, 2100] })
  repeated.advance(.25, 1)
  repeated.advance(1.25, 6)
  repeated.advance(2.099, 9)
  assert.deepEqual(repeated.progress, [])
  repeated.advance(2.1, 10)
  assert.deepEqual(repeated.progress, [{ from: .25, to: 2.1, frames: 9 }])
  repeated.close()
})

test('lead-ins, stalls and dropped submissions retain the original silent recovery gates', () => {
  const indexed: VideoTimeline = {
    times: [1000, 1250, 1500, 1750, 2000, 2250], duration: 2500, frameDuration: 250, audioStreams: 1, videoStreams: 1,
  }
  const leading = silentDecoder('replace', indexed)
  leading.advance(0, 0)
  leading.advance(1.49, 8)
  assert.deepEqual(leading.progress, [])
  leading.advance(1.5, 9)
  assert.deepEqual(leading.progress, [{ from: 0, to: 1.5, frames: 9 }])
  leading.close()
  const f = silentDecoder('replace', indexed)
  f.advance(.5, 1)
  f.video.dispatchEvent(new Event('waiting'))
  f.advance(1.25, 4)
  f.advance(1.999, 7)
  f.advance(2, 9, 3)
  assert.deepEqual(f.progress, [])
  f.advance(2.25, 10, 3)
  assert.deepEqual(f.progress, [{ from: 1.25, to: 2.25, frames: 3 }])
  f.close()
  const dense = silentDecoder('replace', { ...indexed, times: Array.from({ length: 30 }, (_, i) => i * 1000 / 12),
    frameDuration: 1000 / 12 })
  dense.advance(.125, 1)
  dense.advance(.875, 10)
  assert.deepEqual(dense.progress, [{ from: .125, to: .875, frames: 9 }])
  dense.close()
})

test('an advancing clock with empty WebKit frame counters can only rearm the original warmup', () => {
  const clocks = [.11764270833332663, .36965083333330145, .6202553333333101, .8724265833332567]
  for (const action of ['replace', 'rearm'] as const) {
    const f = silentDecoder(action)
    for (const clock of clocks.slice(0, 3)) f.advance(clock, 0)
    assert.deepEqual(f.progress, [])
    f.advance(clocks[3]!, 0)
    f.advance(4.896619083333283, 0)
    assert.deepEqual(f.progress, action === 'replace' ? [] : [{ from: clocks[0], to: clocks[3], frames: 0 }])
    f.close()
  }
  for (const interrupted of ['waiting', 'pause', 'seeking', 'hidden', 'regressed', 'dropped', 'duplicate']) {
    const f = silentDecoder('rearm')
    f.advance(0, 0)
    f.advance(.25, 0)
    if (interrupted === 'hidden') f.video.ownerDocument.dispatchEvent(new Event('visibilitychange'))
    else if (interrupted === 'regressed') f.advance(.1, 0)
    else if (interrupted === 'dropped') f.advance(.4, 1, 1)
    else if (interrupted === 'duplicate') f.advance(.25, 0)
    else f.video.dispatchEvent(new Event(interrupted))
    f.advance(1, 0)
    if (interrupted !== 'duplicate') f.advance(1.25, 0)
    f.close()
    f.advance(2, 0)
    assert.deepEqual(f.progress, [], interrupted)
  }
})

test('only sustained muted playback without presentation can retire a warmup decoder once', () => {
  const f = silentDecoder()
  f.advance(1, 10)
  f.advance(1.749, 15, 2)
  f.advance(1.75, 16, 4)
  assert.equal(f.progress.length, 0)
  f.advance(1.75, 17, 4)
  assert.deepEqual(f.progress, [{ from: 1, to: 1.75, frames: 3 }])
  const reads = f.reads()
  f.close(); f.close()
  f.advance(3, 45)
  assert.equal(f.reads(), reads)
  assert.equal(f.progress.length, 1)
})

test('interrupted, dropped and unobservable playback cannot accumulate evidence across the gap', () => {
  for (const event of ['pause', 'seeking', 'waiting', 'ended', 'emptied', 'visibilitychange', 'permission', 'quality']) {
    const f = silentDecoder()
    f.advance(0, 0)
    if (event === 'visibilitychange') f.video.ownerDocument.dispatchEvent(new Event(event))
    else if (event === 'permission') { f.allow(false); f.advance(1, 12); f.allow(true) }
    else if (event === 'quality') { f.denyQuality(true); f.advance(1, 12); f.denyQuality(false) }
    else f.video.dispatchEvent(new Event(event))
    f.advance(2, 24)
    f.advance(2.5, 30)
    assert.equal(f.progress.length, 0, event)
    f.advance(3, 36)
    assert.deepEqual(f.progress, [{ from: 2, to: 3, frames: 12 }], event)
    f.close()
  }
  for (const changed of [{ paused: true }, { seeking: true }, { ended: true }, { muted: false },
    { isConnected: false }, { readyState: 1 }, { error: { code: 3 } }]) {
    const f = silentDecoder()
    f.advance(0, 0)
    Object.assign(f.video, changed)
    f.advance(1, 12)
    assert.equal(f.progress.length, 0)
    f.close()
  }
  const f = silentDecoder()
  f.advance(0, 0)
  f.video.ownerDocument.visibilityState = 'hidden'; f.advance(1, 12)
  f.video.ownerDocument.visibilityState = 'visible'; f.advance(2, 24)
  f.advance(3, 36, 12)
  f.advance(4, 5, 6)
  f.advance(5, NaN)
  f.advance(6, 12.5)
  f.advance(NaN, 24)
  f.advance(8, 25)
  f.advance(7, 26)
  f.advance(8, 2)
  f.close(); f.advance(9, 12)
  assert.deepEqual(f.progress, [])
})

function pendingPaint() {
  let token = 0, denied = false
  const callbacks = new Map<number, FrameRequestCallback>(), tasks = new Map<() => void, number>()
  return {
    view: {
      requestAnimationFrame(callback: FrameRequestCallback) {
        if (denied) throw new Error('No rendering queue')
        callbacks.set(++token, callback)
        return token
      },
      cancelAnimationFrame(handle: number) { callbacks.delete(handle) },
    },
    deny() { denied = true },
    schedule(callback: () => void, delay: number) {
      tasks.set(callback, delay)
      return () => { tasks.delete(callback) }
    },
    get pending() { return [callbacks.size, ...tasks.values()] },
    paint() {
      const [id, callback] = [...callbacks][0]!
      callbacks.delete(id)
      callback(0)
    },
    tick() {
      const [callback] = [...tasks.keys()]
      tasks.delete(callback)
      callback()
    },
    stale() {
      const frames = [...callbacks.values()], timers = [...tasks.keys()]
      return () => { for (const draw of frames) draw(0); for (const run of timers) run() }
    },
  }
}

function fixture(initialSeek = false, replayOnEnded: boolean | (() => boolean) = false,
  armError?: Error, paint?: ReturnType<typeof pendingPaint>, rearmPaused?: () => void) {
  let expire!: () => void, cancelled = false, allowed = true, starts = 0, plays = 0, rearms = 0,
    resolve!: () => void, reject!: (error: unknown) => void
  const errors: unknown[] = [], state = Object.assign(new EventTarget(), {
    ownerDocument: { defaultView: paint?.view ?? null },
    paused: true, ended: false, muted: false, readyState: 4, frames: 0,
    getVideoPlaybackQuality() { return { totalVideoFrames: this.frames } as VideoPlaybackQuality },
    play() {
      plays++; this.paused = false; this.ended = false
      return new Promise<void>((yes, no) => { resolve = yes; reject = no })
    },
    pause() { this.paused = true },
  }), recovery = recoverVideoFirstFrame(state, {
    replayOnEnded: replayOnEnded ? {
      allowed: typeof replayOnEnded === 'function' ? replayOnEnded : () => true,
      rearm() {
        assert(state.ended && state.paused && state.muted)
        assert.equal(plays, 1)
        rearms++
        if (armError) throw armError
      },
    } : undefined,
    schedule(callback, delay) {
      if (paint && delay !== 1000) return paint.schedule(callback, delay)
      assert.equal(delay, 1000)
      expire = callback
      return () => { cancelled = true }
    },
    allowed: () => allowed,
    initialSampleSeek: () => initialSeek,
    rearmPaused,
    started() { starts++ }, failed(error) { errors.push(error) },
  })
  return { state, recovery, errors, expire: () => expire(), allow: (value: boolean) => { allowed = value },
    end() {
      Object.assign(state, { paused: true, ended: true, readyState: 2, frames: 72 })
      state.dispatchEvent(new Event('ended'))
    },
    initialSeek: (value: boolean) => { initialSeek = value },
    resolve: () => resolve(), reject: (error: unknown) => reject(error),
    get starts() { return starts }, get plays() { return plays }, get rearms() { return rearms }, get cancelled() { return cancelled } }
}

test('a queued paused submission before or after the paint callback prevents all private playback', () => {
  for (const initialSeek of [false, true]) for (const afterPaint of [false, true]) {
    const paint = pendingPaint(), f = fixture(initialSeek, false, undefined, paint)
    if (initialSeek) f.state.frames = 2
    f.expire()
    f.recovery.resume()
    assert.deepEqual(paint.pending, [1, 350])
    const stale = paint.stale()
    if (afterPaint) {
      paint.paint()
      f.recovery.resume()
      assert.deepEqual(paint.pending, [0, 0])
    }
    const late = paint.stale()
    f.recovery.close() // the actual submission finishes loadFirstFrame
    stale(); late()
    f.recovery.resume()
    assert.deepEqual([paint.pending, f.starts, f.plays, f.state.paused, f.state.muted], [[0], 0, 0, true, false])
  }
})

test('a paused edit can renew the pre-load callback once before muted playback under the original deadline', async () => {
  for (const mode of ['submitted', 'missing', 'hidden', 'suspended', 'cancel', 'moved', 'error', 'lost-position']) {
    const paint = pendingPaint(), error = new Error('Could not renew paused submission')
    let requests = 0
    const f = fixture(true, false, undefined, paint, () => {
      requests++
      if (mode === 'error') throw error
    })
    f.state.frames = 2
    f.expire()
    paint.paint()
    assert.equal(requests, 0)
    if (mode === 'moved') f.initialSeek(false)
    if (mode === 'hidden') f.allow(false)
    paint.tick()
    if (mode === 'hidden') {
      assert.equal(requests, 0)
      f.allow(true)
      f.recovery.resume()
    }
    assert.equal(requests, mode === 'moved' ? 0 : 1)
    assert.deepEqual([f.starts, f.plays, f.state.paused, f.state.muted], [0, 0, true, false])
    if (mode !== 'error' && mode !== 'moved') {
      // A 17 ms page refresh cannot prove the renewed request has missed
      // the paused picture. Only a delivery or the bounded timer can finish.
      assert.deepEqual(paint.pending, [0, 350])
      const stale = paint.stale()
      if (mode === 'suspended') {
        f.recovery.suspend()
        stale()
        assert.deepEqual(paint.pending, [0])
        f.recovery.resume()
        stale()
        assert.deepEqual(paint.pending, [0, 350])
      }
      const stopped = mode === 'submitted' || mode === 'cancel' || mode === 'lost-position'
      if (mode === 'lost-position') {
        f.state.frames = 0
        f.initialSeek(false)
        paint.tick()
      }
      if (stopped) f.recovery.close()
      else {
        paint.tick()
        assert.equal(f.plays, 1)
        f.resolve()
        await Promise.resolve()
        f.recovery.resume()
        assert.deepEqual([f.starts, f.plays, f.state.muted], [1, 1, true])
      }
      stale()
      assert.equal(requests, 1)
      assert.equal(f.plays, stopped ? 0 : 1)
    }
    f.recovery.close()
    assert.deepEqual([paint.pending, f.state.paused, f.state.muted, f.errors], [[0], true, false, mode === 'error' ? [error] : []])
  }
})

test('a missing submission still gets one muted warmup if painting is prompt, stalled or denied', async () => {
  for (const mode of ['paint', 'stall', 'denied']) {
    const paint = pendingPaint(), f = fixture(false, false, undefined, paint)
    if (mode === 'denied') paint.deny()
    f.expire()
    assert.deepEqual(paint.pending, [mode === 'denied' ? 0 : 1, 350])
    const stale = paint.stale()
    if (mode === 'paint') paint.paint()
    assert.deepEqual([f.starts, f.plays], [0, 0])
    paint.tick()
    stale()
    f.resolve(); await Promise.resolve()
    f.recovery.resume()
    assert.deepEqual([paint.pending, f.starts, f.plays, f.state.muted, f.cancelled], [[0], 1, 1, true, false])
    f.recovery.close()
    assert.deepEqual([f.state.paused, f.state.muted, f.errors], [true, false, []])
  }
})

test('suspension retires both kinds of pending paint work and resume rechecks the decoder', () => {
  for (const afterPaint of [false, true]) for (const reason of ['inactive', 'loading', 'moving', 'count', 'lead-in', 'ended']) {
    const paint = pendingPaint(), f = fixture(reason === 'lead-in', false, undefined, paint)
    if (reason === 'lead-in') f.state.frames = 2
    f.expire()
    if (afterPaint) paint.paint()
    const late = paint.stale()
    f.recovery.suspend()
    assert.deepEqual(paint.pending, [0])
    f.recovery.resume()
    late()
    assert.deepEqual(paint.pending, [1, 350])
    paint.paint()
    if (reason === 'inactive') f.allow(false)
    if (reason === 'loading') f.state.readyState = 2
    if (reason === 'moving') f.state.paused = false
    if (reason === 'count') f.state.frames = 1
    if (reason === 'lead-in') f.initialSeek(false)
    if (reason === 'ended') f.state.ended = true
    paint.tick()
    assert.deepEqual([paint.pending, f.starts, f.plays, f.state.muted], [[0], 0, 0, false])
    f.recovery.close()
  }
})

test('only uninterrupted muted playback can invalidate the initial clock and late events cannot rearm it', async () => {
  const f = fixture()
  const play = () => f.state.dispatchEvent(new Event('playing'))
  play()
  assert.equal(f.recovery.playingSince, undefined)
  f.expire()
  assert.equal(f.recovery.playingSince, undefined)
  for (const event of ['pause', 'waiting', 'seeking', 'ratechange', 'ended']) {
    play()
    const since: number | undefined = f.recovery.playingSince
    assert(Number.isFinite(since))
    play()
    assert.equal(f.recovery.playingSince, since)
    f.state.dispatchEvent(new Event(event))
    assert.equal(f.recovery.playingSince, undefined)
  }
  f.resolve(); await Promise.resolve()
  play()
  f.recovery.suspend()
  play()
  assert.equal(f.recovery.playingSince, undefined)
  f.recovery.resume()
  play()
  assert(Number.isFinite(f.recovery.playingSince))
  f.recovery.close()
  f.state.paused = false; f.state.muted = true
  play()
  assert.equal(f.recovery.playingSince, undefined)
  f.resolve(); await Promise.resolve()
  assert.deepEqual(f.errors, [])
})

test('an exhausted replacement may replay once under the original pending presentation deadline', async () => {
  for (const initialSeek of [false, true]) for (const pending of [false, true]) {
    const f = fixture(initialSeek, true)
    if (initialSeek) f.state.frames = 2
    f.expire()
    assert.equal(f.recovery.replayed, false)
    if (!pending) { f.resolve(); await Promise.resolve() }
    f.state.dispatchEvent(new Event('ended'))
    assert.equal(f.plays, 1, 'a stale event while the video is playing cannot spend the replay')
    assert.equal(f.rearms, 0)
    f.end()
    if (pending) {
      assert.equal(f.plays, 1)
      f.resolve(); await Promise.resolve()
    }
    assert.deepEqual([f.plays, f.starts, f.state.muted, f.cancelled, f.recovery.replayed], [2, 1, true, false, true])
    assert.equal(f.rearms, 1)
    f.resolve(); await Promise.resolve()
    f.end(); f.end()
    f.recovery.suspend(); f.recovery.resume(); f.recovery.resume()
    assert.deepEqual([f.plays, f.state.paused, f.cancelled], [2, true, false])
    f.recovery.close()
    f.end()
    assert.equal(f.rearms, 1)
    assert.deepEqual([f.plays, f.state.muted, f.cancelled, f.errors.length], [2, false, true, 0])
  }
})

test('a pending private opening rechecks its mute, surface and EOF after both pause owners release it', async () => {
  for (const changed of ['none', 'surface', 'muted', 'clock', 'retired'] as const) {
    let privateSurface = true
    const f = fixture(false, () => privateSurface)
    f.expire()
    f.recovery.suspend()
    f.allow(false)
    f.end()
    f.resolve(); await Promise.resolve()
    assert.deepEqual([f.rearms, f.plays], [0, 1])
    f.recovery.resume()
    assert.deepEqual([f.rearms, f.plays], [0, 1])
    if (changed === 'surface') privateSurface = false
    if (changed === 'muted') f.state.muted = false
    if (changed === 'clock') f.state.ended = false
    if (changed === 'retired') f.recovery.close()
    f.allow(true)
    f.recovery.resume()
    if (changed === 'none') {
      assert.deepEqual([f.rearms, f.plays, f.recovery.replayed], [1, 2, true])
      f.resolve(); await Promise.resolve()
      f.end()
      assert.equal(f.plays, 2)
    } else assert.deepEqual([f.rearms, f.plays, f.recovery.replayed], [0, 1, false], changed)
    f.recovery.close()
    assert.deepEqual([f.state.muted, f.state.paused, f.cancelled, f.errors.length], [false, true, true, 0])
  }
})

test('a replacement cannot replay unobserved if the loaded decoder rejects frame registration', async () => {
  const failure = new Error('Registration failed'), f = fixture(false, true, failure)
  f.expire(); f.resolve(); await Promise.resolve()
  f.end(); f.end(); f.recovery.resume()
  assert.equal(f.plays, 1)
  assert.equal(f.rearms, 1)
  assert.deepEqual(f.errors, [failure])
  f.recovery.close()
  assert.equal(f.state.muted, false)
})

test('exhaustion respects activity, cancellation, policy denial and ordinary open boundaries', async () => {
  for (const mode of ['open', 'suspended', 'inactive', 'retired', 'denied'] as const) {
    const f = fixture(false, mode !== 'open')
    f.expire(); f.resolve(); await Promise.resolve()
    if (mode === 'suspended' || mode === 'retired') f.recovery.suspend()
    if (mode === 'inactive') f.allow(false)
    f.end()
    if (mode !== 'denied') assert.equal(f.plays, 1)
    assert.equal(f.recovery.replayed, mode === 'denied')
    if (mode === 'retired') f.recovery.close()
    if (mode === 'denied') {
      f.reject(new DOMException('Replay denied', 'NotAllowedError')); await Promise.resolve()
      assert.equal(f.recovery.denied, 'Replay denied')
      assert.equal(f.state.muted, false)
    }
    f.allow(true)
    f.recovery.resume()
    assert.equal(f.plays, mode === 'open' || mode === 'retired' ? 1 : 2)
    assert.equal(f.recovery.replayed, f.plays === 2)
    const plays = f.plays
    f.recovery.close()
    f.resolve(); await Promise.resolve()
    f.end(); f.recovery.resume()
    assert.deepEqual([f.plays, f.state.paused, f.state.muted, f.errors.length], [plays, true, false, 0])
  }
})

test('first-frame recovery leaves ordinary preloading, submitted images and inactive candidates alone', () => {
  for (const initialSeek of [false, true]) for (const reason of ['ordinary', 'loading', 'submitted', 'inactive', 'no-quality', 'playing'] as const) {
    const f = fixture(initialSeek)
    try {
      if (initialSeek) f.state.frames = 2
      if (reason === 'loading') f.state.readyState = 2
      if (reason === 'submitted') { f.state.frames = 1; f.initialSeek(false) }
      if (reason === 'inactive') f.allow(false)
      if (reason === 'no-quality') Reflect.set(f.state, 'getVideoPlaybackQuality', undefined)
      if (reason === 'playing') f.state.paused = false
      if (reason !== 'ordinary') f.expire()
      f.recovery.resume()
      assert.equal(f.plays, 0, reason)
      assert.equal(f.state.muted, false)
    } finally { f.recovery.close() }
    f.expire()
    assert.equal(f.plays, 0, 'Retired timers cannot restart a decoder')
    assert.equal(f.cancelled, true)
  }
})

test('a stalled private decoder starts muted once and is paused before its owner restores the real frame and clock', async () => {
  for (const frames of [0, 2]) {
    const f = fixture(frames > 0)
    f.state.frames = frames
    f.expire()
    assert.deepEqual([f.starts, f.plays, f.state.paused, f.state.muted], [1, 1, false, true])
    f.resolve(); await Promise.resolve()
    f.recovery.resume()
    assert.equal(f.plays, 1)
    // play() resolving is deliberately not a frame-completion signal.
    assert.equal(f.cancelled, false)
    f.recovery.close(); f.recovery.close()
    assert.deepEqual([f.state.paused, f.state.muted, f.cancelled, f.errors.length], [true, false, true, 0])
  }
})

test('autoplay denial preserves the original real-frame wait without repeated play or invented completion', async () => {
  for (const frames of [0, 2]) {
    const f = fixture(frames > 0)
    f.state.frames = frames
    f.expire(); f.reject(new DOMException('Playback denied', 'NotAllowedError')); await Promise.resolve()
    assert.equal(f.recovery.denied, 'Playback denied')
    f.recovery.resume(); f.recovery.resume()
    assert.deepEqual([f.plays, f.state.paused, f.state.muted, f.cancelled, f.errors.length], [1, true, false, false, 0])
    f.recovery.close()
  }
})

test('suspended and retired recovery cannot start background playback or resume a replaced decoder', async () => {
  for (const frames of [0, 2]) {
    const f = fixture(frames > 0)
    f.state.frames = frames
    f.recovery.suspend(); f.expire()
    assert.equal(f.plays, 0)
    f.recovery.resume()
    assert.equal(f.plays, 1)
    f.recovery.suspend(); f.recovery.resume()
    f.reject(new DOMException('Paused', 'AbortError')); await Promise.resolve()
    assert.equal(f.plays, 2, 'A resumed private open can finish its interrupted warmup')
    f.recovery.close()
    f.resolve(); await Promise.resolve()
    f.recovery.resume()
    assert.deepEqual([f.plays, f.state.paused, f.state.muted, f.errors.length], [2, true, false, 0])
  }
})

test('warmup restoration waits for the stopped clock event, including synchronous pause and already-paused media', async () => {
  class Video extends EventTarget { paused = false; clock = 0 }
  for (const mode of ['queued', 'synchronous', 'already-paused'] as const) {
    const video = new Video(), controller = new AbortController()
    let scheduled = 0, cancelled = 0, stops = 0, complete = false
    video.paused = mode === 'already-paused'
    const work = pauseVideoForClock(video, controller.signal, {
      schedule(_callback, delay) { assert.equal(delay, 15000); scheduled++; return () => { cancelled++ } },
      stop() {
        stops++; video.paused = true
        if (mode === 'synchronous') {
          video.clock = .47592458333315335
          video.dispatchEvent(new Event('pause'))
        }
      },
    }).then(() => { complete = true })
    await Promise.resolve()
    if (mode === 'queued') {
      assert.equal(complete, false, 'paused=true with cached zero is not a stopped clock observation')
      assert.equal(video.clock, 0)
      video.clock = .47592458333315335
      video.dispatchEvent(new Event('pause'))
    }
    await work
    assert.equal(complete, true); assert.equal(stops, 1)
    assert.equal(scheduled, mode === 'already-paused' ? 0 : 1)
    assert.equal(cancelled, scheduled)
    assert.equal(video.clock, mode === 'already-paused' ? 0 : .47592458333315335)
  }
})

test('warmup pause cancellation, missing events and synchronous cleanup errors remain bounded failures', async () => {
  class Video extends EventTarget { paused = false }
  for (const mode of ['cancelled-before', 'cancelled-after', 'no-event', 'stop-error'] as const) {
    const video = new Video(), controller = new AbortController(), original = new Error('Pause cleanup failed')
    let expire!: () => void, cancelled = 0, stops = 0
    if (mode === 'cancelled-before') controller.abort()
    const work = pauseVideoForClock(video, controller.signal, {
      schedule(callback, delay) { assert.equal(delay, 15000); expire = callback; return () => { cancelled++ } },
      stop() {
        stops++; video.paused = true
        if (mode === 'stop-error') { video.dispatchEvent(new Event('pause')); throw original }
      },
    })
    if (mode === 'cancelled-after') controller.abort()
    if (mode === 'no-event') expire()
    await assert.rejects(work, (error) => mode === 'stop-error' ? error === original
      : error instanceof Error && error.message === (mode === 'no-event' ? 'Video pause timed out' : 'Video pause cancelled'))
    assert.equal(stops, 1)
    assert.equal(cancelled, mode === 'cancelled-before' ? 0 : 1)
    video.dispatchEvent(new Event('pause'))
  }
})

test('pause, Stop and language handoff share one settled WebKit clock without seeking across a picture or a gap',
  { timeout: 10000 }, async () => {
    const timeline: VideoTimeline = { times: Array.from({ length: 72 }, (_, i) => i * 1000 / 12),
      frameDuration: 1000 / 12, duration: 6000, videoStreams: 1, audioStreams: 2 }
    const frozen = 2.1477752503333414, later = 2.1539101666666642
    for (const mode of ['stable', 'rounding', 'forward', 'backward', 'next', 'gap', 'ended', 'drift',
      'close', 'deadline', 'withdraw', 'close-during-seek', 'resume'] as const) {
      const lifetime = new AbortController(), handoff = new AbortController(), owner = new VideoPlaybackPause()
      const tasks = new Map<number, () => void>(), writes: number[] = []
      let calls = 0, confirmed = 0, finished = false, complete!: () => void
      const schedule = (fn: () => void, delay: number) => {
        assert(!tasks.has(delay))
        tasks.set(delay, fn)
        return () => { tasks.delete(delay) }
      }
      const video = Object.assign(new EventTarget(), {
        paused: false, seeking: false, currentTime: 2.0265743753333636, duration: 6, readyState: 4,
        ended: false, error: null, pause() { calls++; this.paused = true },
        seekable: { length: mode === 'gap' ? 2 : 1, start: (i: number) => i === 0 ? 0 : 2.153,
          end: (i: number) => mode === 'gap' && i === 0 ? 2.15 : 6 },
      })
      const pause = () => owner.start(video, lifetime.signal, schedule, handoff.signal, signal => {
        confirmed++
        return confirmPlaybackClock(video, timeline, signal, schedule, async seconds => {
          writes.push(seconds)
          await new Promise<void>(resolve => { complete = resolve })
          if (!signal.aborted && mode !== 'drift') video.currentTime = seconds
        })
      })
      const work = pause()
      const observed = work.finally(() => { finished = true })
      const failure = mode === 'close' || mode === 'close-during-seek' ? /cancelled/ :
        mode === 'deadline' ? /timed out/ : mode === 'resume' ? /did not stop/ :
        mode === 'drift' ? /did not restore/ : undefined
      const outcome = failure ? assert.rejects(observed, failure) : observed
      assert.equal(confirmed, 0)
      video.currentTime = frozen
      video.dispatchEvent(new Event('pause'))
      assert.deepEqual([...tasks.keys()], [15000, 32])
      if (mode === 'withdraw') handoff.abort()
      assert.equal(pause(), work)
      video.dispatchEvent(new Event('pause'))
      assert.equal(confirmed, 1)
      const late = tasks.get(32)!
      video.currentTime = mode === 'stable' ? frozen : mode === 'rounding' ? frozen + .0000005 :
        mode === 'backward' ? 2.138 : mode === 'next' ? 2.17 : later
      if (mode === 'ended') video.ended = true
      if (mode === 'resume') video.paused = false
      if (mode === 'deadline') tasks.get(15000)!()
      else if (mode === 'close') lifetime.abort()
      else { tasks.delete(32); late() }
      await Promise.resolve()
      const corrected = ['forward', 'withdraw', 'close-during-seek', 'drift'].includes(mode)
      if (corrected) {
        assert.equal(finished, false)
        assert.equal(owner.pending, work)
        assert.equal(writes.length, 1)
        if (mode === 'close-during-seek') lifetime.abort()
        complete()
      }
      await outcome
      late()
      await Promise.resolve()
      assert.deepEqual(writes, corrected ? [frozen] : [], mode)
      if (corrected) assert.equal(video.currentTime, failure ? later : frozen)
      assert.equal(calls, 1)
      assert.equal(tasks.size, 0)
      assert.equal(owner.pending, undefined)
    }
  })

test('a committed playback clock can drift just past a sample boundary without changing the game frame', async () => {
  // Tests 459, WebKit 6/8. At 12 fps both readings give native frame 4.
  const frozen = .3322980423331048, advanced = .33351750066675784
  for (const mode of ['drift', 'same', 'gap', 'unknown', 'ambiguous', 'next-frame', 'two-samples',
    'too-far', 'backwards', 'at-boundary', 'closed', 'seeking', 'ended', 'failed-seek', 'withdrawn']) {
    const times = Array.from({ length: 72 }, (_, i) => i * 1000 / 12)
    if (mode === 'ambiguous') times.splice(4, 0, times[4]!)
    if (mode === 'two-samples') times.splice(5, 0, 333.45)
    const timeline: VideoTimeline = { times, frameDuration: 1000 / 12, duration: 6000, videoStreams: 1, audioStreams: 2 }
    const controller = new AbortController(), handoff = new AbortController()
    const video = { paused: true, seeking: false, currentTime: frozen, duration: 6, readyState: 4,
      ended: false, error: null, seekable: { length: mode === 'gap' ? 2 : 1,
        start: (i: number) => i ? .333 : 0, end: (i: number) => mode === 'gap' && !i ? .3325 : 6 } }
    const writes: number[] = []
    let settle!: () => void
    const result = confirmPlaybackClock(video, timeline, controller.signal, (finish, delay) => {
      assert.equal(delay, 32)
      settle = finish
      return () => {}
    }, async seconds => {
      writes.push(seconds)
      if (mode !== 'failed-seek') video.currentTime = .332298
    }, mode === 'withdrawn' ? { signal: handoff.signal, confirmed() { assert.fail('withdrawn track') } } : {
      beforePause: mode === 'backwards' ? .34 : .2062616666665948,
      frameAt: ms => mode === 'unknown' ? -1 : mode === 'next-frame' ? Math.floor(ms * .012) : Math.round(ms * .012),
    })
    video.currentTime = mode === 'same' ? frozen : mode === 'at-boundary' ? 1 / 3 : mode === 'too-far' ? .37 : advanced
    if (mode === 'seeking') video.seeking = true
    if (mode === 'ended') video.ended = true
    if (mode === 'closed') controller.abort()
    if (mode === 'withdrawn') handoff.abort()
    settle()
    if (mode === 'closed') await assert.rejects(result, /cancelled/)
    else if (mode === 'failed-seek') await assert.rejects(result, /did not restore/)
    else await result
    assert.deepEqual(writes, mode === 'drift' || mode === 'failed-seek' ? [frozen] : [], mode)
  }
})

test('suspension repairs a zero reset once, including a late timeupdate after the pause barrier', async () => {
  const timeline: VideoTimeline = { times: [0, 1000 / 12, 2000 / 12], frameDuration: 1000 / 12,
    duration: 250, videoStreams: 1, audioStreams: 1 }
  const before = .09460004166666636, frozen = .09597595833332662
  for (const mode of ['early', 'late', 'script', 'new-seek', 'zero-before', 'backwards', 'nonzero', 'gap',
    'seeking', 'ended', 'playing', 'unready', 'error', 'failed-seek', 'wrong-clock']) {
    const owner = new VideoPlaybackPause(), writes: number[] = []
    const video = { paused: true, seeking: false, currentTime: frozen, duration: .25, readyState: 4, ended: false,
      error: null as MediaError | null, seekable: { length: 1, start: () => mode === 'gap' ? .02 : 0, end: () => .25 } }
    const restore = async (seconds: number) => {
      writes.push(seconds)
      if (mode === 'failed-seek') throw new Error('seek failed')
      if (mode !== 'wrong-clock') video.currentTime = .095976
    }
    let settle!: () => void
    const pause = confirmPlaybackClock(video, timeline, new AbortController().signal, finish => {
      settle = finish
      return () => {}
    }, restore, {
      beforePause: mode === 'zero-before' ? 0 : mode === 'backwards' ? .12 : before,
      frameAt: ms => Math.round(ms * .012),
      suspended: mode === 'script' ? undefined : seconds => { owner.suspendedClock = seconds },
    })
    if (mode === 'early' || mode === 'script') video.currentTime = 0
    settle()
    await pause
    assert.equal(owner.suspendedClock, ['early', 'script', 'zero-before', 'backwards'].includes(mode)
      ? undefined : frozen, mode)
    assert.equal(owner.restoreIfReset(video, restore), undefined)
    video.currentTime = mode === 'nonzero' ? .02 : 0
    if (mode === 'new-seek') owner.suspendedClock = undefined
    if (mode === 'seeking') video.seeking = true
    if (mode === 'ended') video.ended = true
    if (mode === 'playing') video.paused = false
    if (mode === 'unready') video.readyState = 1
    if (mode === 'error') video.error = {} as MediaError
    const result = owner.restoreIfReset(video, restore)
    assert.equal(owner.pending, result)
    assert.equal(owner.restoreIfReset(video, restore), undefined)
    if (mode === 'failed-seek') await assert.rejects(result!, /seek failed/)
    else if (mode === 'wrong-clock') await assert.rejects(result!, /did not restore/)
    else await result
    assert.equal(owner.pending, undefined)
    video.currentTime = 0
    assert.equal(owner.suspendedClock, undefined)
    assert.equal(owner.restoreIfReset(video, restore), undefined)
    assert.deepEqual(writes, ['early', 'late', 'failed-seek', 'wrong-clock'].includes(mode) ? [frozen] : [], mode)
  }
})

test('a playing handoff restores WebKit’s pause time when the clock falls back to the previous seek', async () => {
  for (const [frozen, regressed] of [[1.2656952083334545, 1.007514124], [1.163063666666858, 1]] as const)
    for (const mode of ['restore', 'rounded', 'withdrawn', 'withdraw-on-seek', 'gap', 'ordinary', 'lost', 'ended'] as const) {
      const times = Array.from({ length: 72 }, (_, i) => (i + (frozen < 1.2 ? 2 : 0)) * 1000 / 12)
      const timeline: VideoTimeline = { times, frameDuration: 1000 / 12, duration: 6000, videoStreams: 2, audioStreams: 2 }
      const lifetime = new AbortController(), stage = new AbortController()
      const video = { paused: true, seeking: false, currentTime: Number(frozen), duration: 6, readyState: 4, ended: false, error: null,
        seekable: { length: mode === 'gap' ? 2 : 1, start: (i: number) => i ? 1.10 : 0,
          end: (i: number) => mode === 'gap' && !i ? 1.05 : 6 } }
      const writes: number[] = [], published: number[] = []
      let settle!: () => void
      const work = confirmPlaybackClock(video, timeline, lifetime.signal, (callback, delay) => {
        assert.equal(delay, 32)
        settle = callback
        return () => {}
      }, async seconds => {
        writes.push(seconds)
        if (mode === 'withdraw-on-seek') stage.abort()
        if (mode !== 'lost') video.currentTime = Math.trunc(seconds * 1e6) / 1e6
      }, mode === 'ordinary' ? undefined : {
        signal: stage.signal, confirmed(seconds) { published.push(seconds) },
      })
      video.currentTime = mode === 'rounded' ? Math.round(frozen * 1e6) / 1e6 : regressed
      if (mode === 'withdrawn') stage.abort()
      if (mode === 'ended') video.ended = true
      settle()
      if (mode === 'lost') await assert.rejects(work, /did not restore/)
      else await work
      const success = mode === 'restore'
      assert.deepEqual(writes, success || mode === 'withdraw-on-seek' || mode === 'lost' ? [frozen] : [], mode)
      assert.deepEqual(published, success || mode === 'rounded' ? [frozen] : [], mode)
    }
})

test('the pause event can itself roll a playing language switch back to the previous seek target', async () => {
  for (const mode of ['restore', 'withdraw', 'advance', 'recovered', 'gap', 'previous-frame', 'next-frame',
    'before-start', 'duplicate', 'quantized', 'seeking', 'ordinary', 'lost', 'cancel-during-seek']) {
    const timeline: VideoTimeline = { times: [1000, 1500, 2000, ...(mode === 'duplicate' ? [2000] : []), 2500],
      duration: 3000, frameDuration: 500, videoStreams: 1, audioStreams: 2 }
    const video = { paused: true, seeking: mode === 'seeking', currentTime: mode === 'before-start' ? .5 : 2,
      duration: 3, readyState: 4, ended: false, error: null,
      seekable: { length: mode === 'gap' ? 2 : 1, start: (i: number) => i ? 2.006 : 0,
        end: (i: number) => mode === 'gap' && !i ? 2.001 : 3 } }
    const before = mode === 'next-frame' ? 2.5 : mode === 'quantized' ? 2.0000009 : 2.0070004583333
    const stage = new AbortController(), writes: number[] = [], confirmed: number[] = []
    let settle: (() => void) | undefined
    const work = confirmPlaybackClock(video, timeline, new AbortController().signal, (callback, delay) => {
      assert.equal(delay, 32)
      settle = callback
      return () => {}
    }, async seconds => {
      writes.push(seconds)
      if (mode === 'cancel-during-seek') stage.abort()
      if (mode !== 'lost') video.currentTime = 2.007
    }, mode === 'ordinary' ? undefined : {
      signal: stage.signal, beforePause: before, confirmed(seconds) { confirmed.push(seconds) },
    })
    if (mode === 'withdraw') stage.abort()
    if (mode === 'advance') video.currentTime = 2.025
    if (mode === 'recovered') video.currentTime = before
    if (mode === 'previous-frame') video.currentTime = 1.99
    settle?.()
    if (mode === 'lost') await assert.rejects(work, /did not restore/)
    else await work
    assert.deepEqual(writes, ['restore', 'lost', 'cancel-during-seek'].includes(mode) ? [before] : [], mode)
    assert.deepEqual(confirmed, ['restore', 'recovered'].includes(mode) ? [before] : [], mode)
  }
})

test('a playing handoff needs the game clock and pre-pause clock in one later sample to restore across pictures', async () => {
  for (const mode of ['restore', 'already-restored', 'absent', 'older-sample', 'ahead', 'boundary',
    'interrupted', 'gap', 'duplicate', 'unstable', 'failed-seek', 'retired']) {
    const lifetime = new AbortController(), stage = new AbortController()
    const timeline: VideoTimeline = {
      times: [0, 1000, 1100, 1200, ...(mode === 'duplicate' ? [1200] : []), 1300, 1400],
      duration: 1500, frameDuration: 100, videoStreams: 2, audioStreams: 2,
    }
    const stopped = 1.014710959, moving = 1.2656952083334545
    const video = { paused: true, seeking: false, currentTime: stopped, duration: 1.5, readyState: 4,
      ended: false, error: null, seekable: { length: mode === 'gap' ? 2 : 1,
        start: (i: number) => i ? 1.2 : 0, end: (i: number) => mode === 'gap' && !i ? 1.1 : 1.5 } }
    const inspected = mode === 'absent' ? undefined : mode === 'older-sample' ? 1.19 :
      mode === 'ahead' ? 1.28 : mode === 'boundary' ? 1.2 : 1.261
    const writes: number[] = [], confirmed: number[] = []
    let finish: (() => void) | undefined
    const result = confirmPlaybackClock(video, timeline, lifetime.signal, (resume, delay) => {
      assert.equal(delay, 32)
      finish = resume
      return () => {}
    }, async time => {
      writes.push(time)
      if (mode === 'retired') stage.abort()
      if (mode !== 'failed-seek') video.currentTime = 1.265695
    }, { signal: stage.signal, inspected, beforePause: moving, confirmed(time) { confirmed.push(time) } })
    if (mode === 'interrupted') stage.abort()
    if (mode === 'unstable') video.currentTime = 1.018
    if (mode === 'already-restored') video.currentTime = moving
    finish?.()
    if (mode === 'failed-seek') await assert.rejects(result, /did not restore/)
    else await result
    assert.deepEqual(writes, ['restore', 'failed-seek', 'retired'].includes(mode) ? [moving] : [], mode)
    const keepStopped = ['absent', 'older-sample', 'ahead', 'boundary', 'duplicate'].includes(mode)
    assert.deepEqual(confirmed, ['restore', 'already-restored'].includes(mode) ? [moving] : keepStopped ? [stopped] : [], mode)
  }
})

function playbackPauseFixture() {
  class Video extends EventTarget {
    paused = false
    calls = 0
    deferred = false
    clock = 0
    pause() {
      this.calls++
      if (!this.deferred) this.paused = true
    }
    publish() {
      this.clock = .47592458333315335
      this.dispatchEvent(new Event('pause'))
    }
  }
  const video = new Video(), playback = new VideoPlaybackPause(), lifetime = new AbortController(),
    handoff = new AbortController(), deadlines = new Set<() => void>()
  const stop = (owner?: AbortSignal) => playback.start(video, lifetime.signal, (callback, delay) => {
    assert.equal(delay, 15000)
    deadlines.add(callback)
    return () => { deadlines.delete(callback) }
  }, owner)
  return { video, playback, lifetime, handoff, stop, deadlines }
}

test('a queued pause event still owns the decoder clock after the language change is cancelled', async () => {
  const { video, playback, handoff, stop, deadlines } = playbackPauseFixture()
  const first = stop(handoff.signal)
  assert.equal(video.paused, true)
  handoff.abort()
  assert.equal(playback.pending, first)
  assert.equal(stop(), first)
  const clocks: number[] = []
  const inspect = first.then(() => clocks.push(video.clock))
  await Promise.resolve()
  assert.deepEqual([video.calls, deadlines.size, clocks], [1, 1, []])
  video.publish()
  await inspect
  assert.deepEqual([clocks, deadlines.size, playback.pending], [[.47592458333315335], 0, undefined])
  video.paused = false
  const next = stop()
  assert.notEqual(next, first)
  assert.equal(video.calls, 2)
  video.publish()
  await next
  assert.equal(playback.pending, undefined)
})

test('a handoff which never paused cannot hold or clear a later explicit Stop', async () => {
  const { video, playback, handoff, stop, deadlines } = playbackPauseFixture()
  video.deferred = true
  const stale = stop(handoff.signal)
  handoff.abort()
  video.deferred = false
  const current = stop()
  await assert.rejects(stale, /Video pause cancelled/)
  assert.equal(playback.pending, current)
  assert.equal(stop(), current)
  assert.deepEqual([video.calls, deadlines.size], [2, 1])
  video.publish()
  await current
  assert.deepEqual([playback.pending, deadlines.size], [undefined, 0])
})

test('closing or timing out a paused decoder rejects every waiter and drops the deadline', async () => {
  for (const close of [true, false]) {
    const { video, playback, lifetime, handoff, stop, deadlines } = playbackPauseFixture()
    const read = () => stop().then(() => video.clock)
    const first = stop(handoff.signal)
    handoff.abort()
    const waiters = [first, read(), read()].map(work =>
      assert.rejects(work, close ? /Video pause cancelled/ : /Video pause timed out/))
    if (close) lifetime.abort()
    else for (const expire of deadlines) expire()
    await Promise.all(waiters)
    video.publish()
    assert.deepEqual([video.calls, deadlines.size, playback.pending], [1, 0, undefined])
  }
})
