import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import test from 'node:test'
import { privateOpeningExcursion, privateSampleAddress, privateSampleTarget, VideoSampleHistory, waitForClockPresentation,
  type PrivateOpeningVisit, type PrivateSeekRejection } from '../../src/backends/video/browser/clock-seek.ts'
import { editedOpeningReplayStart, pausedSeekLeadIn, replayPausedSample, seekAddressedOpening, seekPausedOpening, startupOpeningLeadIn,
  VideoSeekRetries } from '../../src/backends/video/browser/paused-seek.ts'
import { observeOpeningRewind } from '../../src/backends/video/browser/first-frame-recovery.ts'
import type { VideoTimeline } from '../../src/engine/ports/video.ts'

// WebKit VC-1 in Tests 331. The audio begins at zero, picture 0 at 40 ms.
// After muted startup the private request for picture 1 settled at 80 ms.
const timeline: VideoTimeline = { times: Array.from({ length: 100 }, (_, index) => 40 + 40 * index),
  duration: 4020, frameDuration: 40, audioStreams: 1, videoStreams: 1 }
const stopped = { currentTime: .08, duration: 4.02, paused: true, seeking: false, readyState: 4,
  error: null, seekable: { length: 1, start: () => 0, end: () => 4.02 } }
const tick = () => new Promise<void>(resolve => setImmediate(resolve))

test('only a paused private address with a unique frame and continuous seekable media can move inside it', () => {
  assert.equal(privateSampleAddress(stopped, timeline, 1, 80), 100)
  assert.equal(privateSampleAddress({ ...stopped, currentTime: .04 }, timeline, 0, 40), 60)
  assert.equal(privateSampleAddress({ ...stopped, currentTime: .06 }, timeline, 0, 60), 50)
  assert.equal(privateSampleAddress({ ...stopped, currentTime: 4 }, timeline, 99, 4000), 4010)
  assert.equal(privateSampleAddress({ ...stopped, seekable: {
    length: 2, start: i => i ? .104 : 0, end: i => i ? 4.02 : .088,
  } }, timeline, 1, 80), 84)
  for (const changes of [
    { paused: false }, { seeking: true }, { readyState: 1 }, { currentTime: .080002 },
    { error: {} as MediaError }, { duration: Infinity }, { duration: .08 }, { currentTime: NaN },
    { seekable: { ...stopped.seekable, length: 0 } }, { seekable: { ...stopped.seekable, start: () => .081 } },
    { seekable: { ...stopped.seekable, end: () => .080001 } },
  ]) assert.equal(privateSampleAddress({ ...stopped, ...changes }, timeline, 1, 80), undefined)
  for (const times of [[40, 80, 80, 120], [80, 80, 120], [40, 80, 80.001],
    [40, 81, 120], [40, 80, NaN], [40, 80, 4030], []])
    assert.equal(privateSampleAddress(stopped, { ...timeline, times }, 1, 80), undefined)
  assert.equal(privateSampleAddress(stopped, timeline, 0, 80), undefined)
})

function decoder(visit = false, opening?: { active: boolean; beforeSeeked?(time: number): void }) {
  const abort = new AbortController(), pending = new Map<number, VideoFrameRequestCallback>()
  const rejections: PrivateSeekRejection[] = []
  const writes: number[] = [], observed: number[] = []
  let handle = 0, watching = 0, schedules = 0
  const alarms: { retry?: () => void; expire?: () => void; neighbour?: () => void } = {}
  const history = new VideoSampleHistory(timeline.times.length)
  const state = Object.assign(new EventTarget(), { ...stopped, isConnected: true, ownerDocument: { visibilityState: 'visible' },
    requestVideoFrameCallback(callback: VideoFrameRequestCallback) { pending.set(++handle, callback); return handle },
    cancelVideoFrameCallback(id: number) { pending.delete(id) },
  })
  const video = state as unknown as HTMLVideoElement
  const watch = () => { watching++; return () => { watching-- } }
  const schedule = (callback: () => void) => {
    schedules++
    alarms.retry = callback
    return () => { delete alarms.retry }
  }
  const take = () => {
    const callback = pending.get(handle)!
    assert(callback)
    pending.delete(handle)
    return (seconds: number, count: number, presentationTime = performance.now()) => callback(performance.now(), {
      mediaTime: seconds, presentedFrames: count, presentationTime,
    } as VideoFrameCallbackMetadata)
  }
  const seek = async (time: number) => {
    assert.equal(pending.size, time === 0 ? 0 : 1, 'register before assigning the private clock')
    writes.push(time)
    state.currentTime = time / 1000
    opening?.beforeSeeked?.(time)
  }
  const wait = () => waitForClockPresentation(video, 80, 1, abort.signal, () => {}, seek, (expired) => {
    alarms.expire = expired
    return () => { delete alarms.expire }
  }, sample => observed.push(sample.mediaTime), undefined, privateSampleTarget(video, timeline, 1, schedule, visit ? {
    history,
    canVisit: opening && (() => opening.active),
    afterSeekActive: opening && (() => opening.active),
    onRejected: detail => rejections.push(detail),
    schedule(callback, delay) {
      assert.equal(delay, 100)
      alarms.neighbour = callback
      return () => { delete alarms.neighbour }
    },
  } : undefined), undefined, watch)
  const released = (expectedSchedules = 1) => {
    assert.equal(pending.size, 0)
    for (const name of ['seeked', 'timeupdate', 'loadeddata'])
      assert.equal(getEventListeners(state, name).length, 0, name)
    assert.equal(watching, 0)
    assert.equal(schedules, expectedSchedules)
    assert.equal(alarms.retry, undefined)
    assert.equal(alarms.expire, undefined)
    assert.equal(alarms.neighbour, undefined)
  }
  return { abort, alarms, history, observed, pending, rejections, schedule, seek, state, take, video, wait, watch, writes, released }
}

// WebKit Tests 418. Playback had advanced to 2.18473 s, while the only
// callback was for picture 0. A private seek to frame 1 stalled at .125 s.
function stalledPreroll(stoppedClock = 2.1847299583333335, indexedUntil = 6,
  warmup?: { beforePause: number; elapsed: number }) {
  const f = decoder(), track: VideoTimeline = {
    times: Array.from({ length: 72 }, (_, i) => i * 1000 / 12),
    duration: 6000, frameDuration: 1000 / 12, videoStreams: 1, audioStreams: 2,
  }
  let clock = stoppedClock, current = true, finish!: () => void
  f.state.duration = 6
  f.state.seekable = { length: 1, start: () => 0, end: () => indexedUntil }
  Object.defineProperty(f.video, 'currentTime', { get: () => clock, set(value: number) {
    assert.equal(f.pending.size, 1)
    f.writes.push(value)
    clock = value
    f.state.seeking = true
  } })
  const target = privateSampleTarget(f.video, track, 1, f.schedule, {
    history: f.history, schedule: f.schedule, canVisit: () => current, warmup,
  })
  const result = waitForClockPresentation(f.video, 125, 1, f.abort.signal, () => {}, position => {
    assert.equal(f.writes.length, 0, 'join the existing seeked wait')
    f.video.currentTime = position / 1000
    return new Promise(resolve => { finish = () => { f.state.seeking = false; resolve() } })
  }, expire => {
    f.alarms.expire = expire
    return () => { delete f.alarms.expire }
  }, frame => f.observed.push(frame.mediaTime), undefined, target, undefined, f.watch)
  return { ...f, result, retry: f.alarms.retry!, finish, retired: () => { current = false },
    stoppedAt(seconds: number) { clock = seconds; f.state.seeking = false } }
}

test('an unfinished private preroll can repeat the identical seek once and still needs both proofs', async () => {
  const f = stalledPreroll(), deadline = f.alarms.expire
  f.take()(0, 6)
  const old = f.pending.values().next().value!
  f.retry()
  f.retry()
  assert.deepEqual(f.writes, [.125, .125])
  assert.equal(f.alarms.expire, deadline)
  old(performance.now(), { mediaTime: 1 / 12, presentedFrames: 88, presentationTime: performance.now() } as VideoFrameCallbackMetadata)
  f.take()(1 / 12, 6)
  assert.deepEqual(f.observed, [])
  f.take()(1 / 12, 7)
  assert.deepEqual(f.observed, [1 / 12])
  assert.equal(f.alarms.expire, deadline, 'a frame cannot complete a pending seek')
  f.finish()
  await f.result
  f.released(2)
})

// Tests 458, WebKit. Both decoders finished a repeated 125 ms private
// request back in the first picture, while the original clock wait was live.
test('a private preroll that falls back to picture zero must still submit its neighbour at the requested clock', async () => {
  for (const clock of [0, .0000011920928955078125]) for (const stalled of [false, true]) {
    const f = stalledPreroll(), deadline = f.alarms.expire
    if (stalled) f.retry()
    const retry = f.alarms.retry!
    f.stoppedAt(clock)
    f.take()(0, 7)
    const late = f.pending.values().next().value!
    retry()
    retry()
    f.retry()
    assert.deepEqual(f.writes, stalled ? [.125, .125, .125] : [.125, .125])
    assert.equal(f.alarms.expire, deadline)
    late(performance.now(), { mediaTime: 1 / 12, presentedFrames: 88, presentationTime: performance.now() } as VideoFrameCallbackMetadata)
    f.take()(1 / 12, 7)
    f.take()(0, 8)
    f.take()(1 / 12, 8)
    assert.deepEqual(f.observed, [])
    f.take()(1 / 12, 9)
    assert.equal(f.alarms.expire, deadline)
    f.finish()
    await f.result
    assert.deepEqual(f.observed, [1 / 12])
    assert.equal(f.video.currentTime, .125)
    f.released(stalled ? 2 : 1)
  }
})

// Tests 458 WebKit, first-frame-recovery / Asyncify bytecode. The held
// first callback still reported zero. pause and the second seeked event
// reported two clocks inside picture 28, long after the requested picture.
test('a startup seek reverting to the later stopped picture needs a new clock and a new submission', async () => {
  for (const reverted of [2.377987625000071, 2.383945125]) {
    const f = stalledPreroll(2.377987625000071), deadline = f.alarms.expire
    f.retry()
    f.stoppedAt(reverted)
    f.take()(28 / 12, 29)
    const old = f.pending.values().next().value!
    const retry = f.alarms.retry!
    retry()
    retry()
    assert.deepEqual(f.writes, [.125, .125, .125])
    assert.equal(f.alarms.expire, deadline)
    old(performance.now(), { mediaTime: 1 / 12, presentedFrames: 31, presentationTime: performance.now() } as VideoFrameCallbackMetadata)
    f.take()(1 / 12, 29)
    assert.deepEqual(f.observed, [])
    f.take()(1 / 12, 30)
    assert.deepEqual(f.observed, [1 / 12])
    assert.equal(f.alarms.expire, deadline)
    f.finish()
    await f.result
    assert.equal(f.video.currentTime, .125)
    f.released(2)
  }
})

test('a cached zero pause can reveal the earlier warmup position only after retrying the intermediate picture', async () => {
  // Tests 461 paused at zero after 4318 ms of private playback. Both
  // requests for 125 ms were followed by a settlement at 3.446166333 s.
  for (const beforePause of [3442, 0]) {
    const f = stalledPreroll(0, 6, { beforePause, elapsed: 4318 }), deadline = f.alarms.expire
    f.retry()
    f.stoppedAt(3.446166333)
    f.take()(41 / 12, 42)
    const stale = f.pending.values().next().value!
    const retry = f.alarms.retry!
    retry()
    retry()
    assert.deepEqual(f.writes, [.125, .125, .125])
    assert.equal(f.alarms.expire, deadline)
    stale(performance.now(), { mediaTime: 1 / 12, presentedFrames: 44, presentationTime: performance.now() } as VideoFrameCallbackMetadata)
    f.take()(1 / 12, 42)
    assert.deepEqual(f.observed, [])
    f.take()(1 / 12, 43)
    assert.deepEqual(f.observed, [1 / 12])
    f.finish()
    await f.result
    assert.equal(f.video.currentTime, .125)
    f.released(2)
  }
})

test('a zero pause cannot authorize an unrelated, unindexed or out-of-time clock', async () => {
  for (const reason of ['first', 'known', 'earlier', 'later', 'boundary', 'gap', 'shrank', 'elapsed', 'ended', 'retired']) {
    const f = stalledPreroll(0, reason === 'gap' ? 2 : 6, {
      beforePause: reason === 'known' ? 2185 : reason === 'earlier' ? 3450 : 0,
      elapsed: reason === 'ended' ? 6000 : reason === 'elapsed' ? 0 : 4318,
    })
    if (reason !== 'first') f.retry()
    f.stoppedAt(reason === 'boundary' ? 41 / 12 : reason === 'later' ? 4.4 : 3.446166333)
    if (reason === 'shrank') f.state.seekable.end = () => 2
    if (reason === 'retired') f.retired()
    f.alarms.retry!()
    assert.deepEqual(f.writes, reason === 'first' ? [.125] : [.125, .125], reason)
    f.abort.abort()
    f.finish()
    await assert.rejects(f.result, /cancelled/)
    f.released(reason === 'first' ? 1 : 2)
  }
})

// Tests 475 WebKit 7/8: pause exposed zero after 4150 ms of muted
// playback. The second write settled at .125 before EOF arrived at 1.5,
// and the real frame at 1/12 followed 157 ms later.
async function endedPreroll(options: { beforePause?: number; elapsed?: number; end?: number; repeat?: boolean } = {}) {
  const f = decoder(), track: VideoTimeline = {
    times: Array.from({ length: 18 }, (_, i) => i * 1000 / 12),
    duration: 1500, frameDuration: 1000 / 12, videoStreams: 1, audioStreams: 0,
  }
  const state = Object.assign(f.state, { ended: false })
  state.duration = 1.5
  state.seekable = { length: 1, start: () => 0, end: () => options.end ?? 1.5 }
  let clock = 0, current = true, finish!: () => void
  Object.defineProperty(f.video, 'currentTime', { get: () => clock, set(value: number) {
    assert.equal(f.pending.size, 1, 'arm before each clock write')
    f.writes.push(value)
    clock = value
    state.ended = false
    state.seeking = true
  } })
  const target = privateSampleTarget(f.video, track, 1, f.schedule, {
    history: f.history, schedule: f.schedule, canVisit: () => current && state.seeking,
    warmup: { beforePause: options.beforePause ?? 0, elapsed: options.elapsed ?? 4150 },
    afterSeekActive: () => current && !state.seeking,
  })
  const result = waitForClockPresentation(f.video, 125, 1, f.abort.signal, () => {}, (position, refresh) => {
    if (f.writes.length) assert.equal(refresh, true)
    f.video.currentTime = position / 1000
    return new Promise(resolve => { finish = () => { state.seeking = false; resolve() } })
  }, expire => {
    f.alarms.expire = expire
    return () => { delete f.alarms.expire }
  }, frame => f.observed.push(frame.mediaTime), undefined, target, undefined, f.watch)
  const deadline = f.alarms.expire!
  if (options.repeat !== false) f.alarms.retry!()
  finish()
  await tick()
  assert.equal(clock, .125)
  const retry = f.alarms.retry!
  const end = (at = 1.5) => {
    clock = at
    state.ended = true
    f.video.dispatchEvent(new Event('ended'))
  }
  end()
  return { ...f, state, result, retry, deadline, finish: () => finish(), end, retire: () => { current = false } }
}

test('a late private EOF needs a new intermediate clock and a higher counter under the original deadline', async () => {
  for (const frameFirst of [false, true]) {
    const f = await endedPreroll()
    const old = f.pending.values().next().value!
    f.take()(1 / 12, 2)
    assert.deepEqual(f.observed, [])
    assert.deepEqual(f.writes, [.125, .125, .125])
    assert.equal(f.alarms.expire, f.deadline)
    assert.equal(f.alarms.retry, undefined)
    f.retry()
    old(performance.now(), { mediaTime: 1 / 12, presentedFrames: 99, presentationTime: performance.now() } as VideoFrameCallbackMetadata)
    if (!frameFirst) { f.finish(); await tick() }
    f.take()(1 / 12, 2)
    f.take()(0, 3)
    f.take()(1 / 12, 3)
    assert.deepEqual(f.observed, [])
    f.take()(1 / 12, 4)
    if (frameFirst) {
      assert.equal(f.alarms.expire, f.deadline, 'the compositor alone cannot establish the corrected clock')
      f.finish()
    }
    await f.result
    assert.deepEqual(f.observed, [1 / 12])
    assert.deepEqual(f.writes, [.125, .125, .125])
    assert.equal(f.video.currentTime, .125)
    f.released(3)
  }
})

test('ordinary seeks and incomplete or unrelated end clocks cannot use the private EOF correction', async () => {
  for (const reason of ['short', 'unknown', 'moving', 'first', 'partial', 'gap', 'retired', 'hidden', 'unloaded',
    'not-ended', 'wrong-time', 'duration', 'interval', 'old', 'future']) {
    const f = await endedPreroll({ repeat: reason !== 'first', beforePause: reason === 'moving' ? 420 : 0,
      elapsed: reason === 'short' ? 1499 : reason === 'unknown' ? Infinity : 4150, end: reason === 'partial' ? 1.4 : 1.5 })
    if (reason === 'gap') f.state.seekable.end = () => .9
    if (reason === 'retired') f.retire()
    if (reason === 'hidden') f.state.ownerDocument.visibilityState = 'hidden'
    if (reason === 'unloaded') f.state.isConnected = false
    if (reason === 'not-ended') f.state.ended = false
    if (reason === 'wrong-time') f.end(1.45)
    if (reason === 'duration') f.state.duration = 1.6
    const rejected = assert.rejects(f.result, /changed the requested media clock/)
    if (reason === 'old' || reason === 'future') {
      const [id, callback] = f.pending.entries().next().value!
      f.pending.delete(id)
      callback(performance.now(), { mediaTime: 1 / 12, presentedFrames: 2,
        presentationTime: reason === 'old' ? 0 : performance.now() + 60000 } as VideoFrameCallbackMetadata)
    } else f.take()(reason === 'interval' ? .125 : 1 / 12, 2)
    await rejected
    assert.deepEqual(f.writes, reason === 'first' ? [.125] : [.125, .125], reason)
    f.released(reason === 'first' ? 2 : 3)
  }
})

test('a repeated EOF, Stop or expiry retires the correction and cannot issue another seek', async () => {
  for (const action of ['end', 'abort', 'expire']) {
    const f = await endedPreroll()
    f.take()(1 / 12, 2)
    const rejected = assert.rejects(f.result, action === 'end' ? /changed the requested media clock/ :
      action === 'abort' ? /cancelled/ : /timed out/)
    const late = f.pending.values().next().value!
    if (action === 'abort') f.abort.abort()
    if (action === 'expire') f.deadline()
    f.finish()
    await tick()
    if (action === 'end') { f.end(); f.take()(1 / 12, 3) }
    await rejected
    late(performance.now(), { mediaTime: 1 / 12, presentedFrames: 4, presentationTime: performance.now() } as VideoFrameCallbackMetadata)
    f.retry()
    assert.deepEqual(f.writes, [.125, .125, .125])
    f.released(3)
  }
})

// Tests 474 WebKit 7/8: after the second write, picture 1 arrived at
// 611.528375 ms. The last observed pause at 502.113 ms was in picture 6.
test('an exact preroll submission at the next stopped picture authorizes one correction but cannot satisfy it', async () => {
  for (const late of [false, true]) {
    const f = stalledPreroll(.5021134583333782), deadline = f.alarms.expire
    f.retry()
    if (late) f.alarms.retry!()
    f.stoppedAt(.611528375)
    f.video.dispatchEvent(new Event('seeked'))
    f.take()(1 / 12, 2)
    const correct = f.alarms.retry!
    correct(); correct()
    assert.deepEqual(f.writes, [.125, .125, .125])
    assert.equal(f.alarms.expire, deadline)
    f.finish()
    await tick()
    f.take()(1 / 12, 2)
    assert.equal(f.pending.size, 1, 'the previous counter belongs to the wrong clock')
    f.take()(1 / 12, 3)
    await f.result
    assert.equal(f.video.currentTime, .125)
    assert.deepEqual(f.observed, [1 / 12, 1 / 12])
    f.released(late ? 4 : 3)
  }
})

test('a changing, ambiguous or unrelated stopped clock cannot borrow a preroll submission', async () => {
  for (const reason of ['moving', 'prior', 'two-later', 'edge', 'gap', 'cached', 'other-pts', 'inexact', 'old', 'retired']) {
    const f = reason === 'cached' ? stalledPreroll(0, 6, { beforePause: 502, elapsed: 920 }) : stalledPreroll(.502)
    f.retry()
    f.stoppedAt(reason === 'prior' ? .45 : reason === 'two-later' ? .7 : reason === 'edge' ? 7 / 12 : .611528375)
    if (reason === 'gap') f.state.seekable.end = () => .58
    f.take()(reason === 'other-pts' ? 7 / 12 : reason === 'inexact' ? .125 : 1 / 12, reason === 'old' ? 1 : 2)
    if (reason === 'moving') f.stoppedAt(.612)
    if (reason === 'retired') f.retired()
    f.alarms.retry!()
    assert.deepEqual(f.writes, [.125, .125], reason)
    f.abort.abort()
    f.finish()
    await assert.rejects(f.result, /cancelled/)
    f.released(2)
  }
})

test('a different stopped sample, ambiguous edge or broken interval cannot justify another startup seek', async () => {
  for (const mode of ['before', 'after', 'edge', 'original-edge', 'target', 'gap', 'new-gap', 'expired', 'cancelled']) {
    const f = stalledPreroll(mode === 'original-edge' ? 28 / 12 : mode === 'target' ? .132 : 2.377987625000071,
      mode === 'gap' ? 2 : 6)
    f.retry()
    const retry = f.alarms.retry!
    f.stoppedAt(mode === 'before' ? 2.37 : mode === 'after' ? 2.42 : mode === 'edge' ? 29 / 12 - .0000005 :
      mode === 'target' ? .14 : 2.383945125)
    f.state.seekable.end = () => mode === 'new-gap' ? 2.38 : 6
    if (mode === 'expired') f.alarms.expire!()
    if (mode === 'cancelled') f.abort.abort()
    retry()
    assert.deepEqual(f.writes, [.125, .125], mode)
    f.abort.abort()
    f.finish()
    await assert.rejects(f.result, mode === 'expired' ? /presentation timed out/ : /cancelled/)
    f.released(2)
  }
})

test('a neighbour received at a regressed clock cannot also prove the corrected request', async () => {
  const f = stalledPreroll()
  f.retry()
  f.stoppedAt(0)
  f.take()(1 / 12, 7)
  assert.equal(f.pending.size, 0)
  f.alarms.retry!()
  assert.deepEqual(f.writes, [.125, .125, .125])
  f.finish()
  await tick()
  f.take()(1 / 12, 7)
  assert.equal(f.pending.size, 1)
  f.take()(1 / 12, 8)
  await f.result
  assert.deepEqual(f.observed, [1 / 12, 1 / 12])
  f.released(3)
})

// Tests 459, WebKit 7/8. The XP3 cutscene submitted PTS 1/12 at clock
// zero 1367 ms after the repeated 125 ms request, past both checks.
test('a late preroll completion can report its rollback through the media event or the fresh frame', async () => {
  for (const event of ['seeked', 'timeupdate', 'loadeddata', 'frame']) {
    const f = stalledPreroll(0), deadline = f.alarms.expire
    f.retry()
    f.alarms.retry!()
    f.video.dispatchEvent(new Event('seeked'))
    assert.deepEqual(Object.keys(f.alarms), ['expire'], 'a notification during the seek cannot restart it')
    assert.equal(getEventListeners(f.state, 'seeked').length, 1)
    f.stoppedAt(0)
    f.state.readyState = 1
    f.video.dispatchEvent(new Event('timeupdate'))
    assert.deepEqual(Object.keys(f.alarms), ['expire'], 'wait for decoded data')
    f.state.readyState = 4
    if (event !== 'frame') f.video.dispatchEvent(new Event(event))
    f.take()(1 / 12, 2)
    const check = f.alarms.retry
    assert(check)
    assert.equal(getEventListeners(f.state, 'seeked').length, 0)
    f.video.dispatchEvent(new Event('timeupdate'))
    assert.equal(f.alarms.retry, check)
    assert.deepEqual(f.writes, [.125, .125])
    check()
    assert.deepEqual(f.writes, [.125, .125, .125])
    assert.equal(f.alarms.expire, deadline)
    f.finish()
    await tick()
    f.take()(1 / 12, 2)
    assert.equal(f.pending.size, 1, 'the frame submitted at zero cannot prove the repaired clock')
    f.take()(1 / 12, 3)
    await f.result
    assert.equal(f.video.currentTime, .125)
    assert.deepEqual(f.observed, [1 / 12, 1 / 12])
    f.video.dispatchEvent(new Event('seeked'))
    f.released(4)
  }
})

test('late settlement never grants a second stalled write, extends the deadline or survives retirement', async () => {
  for (const mode of ['finished', 'again', 'changed', 'retired', 'gap', 'failed', 'expired', 'cancelled']) {
    const f = stalledPreroll(0)
    f.retry()
    f.alarms.retry!()
    if (mode === 'expired') f.alarms.expire!()
    if (mode === 'cancelled') f.abort.abort()
    f.stoppedAt(mode === 'finished' ? .125 : 0)
    f.video.dispatchEvent(new Event('seeked'))
    if (mode === 'finished') {
      f.take()(1 / 12, 2)
      f.finish()
      await f.result
    } else {
      if (mode === 'again') f.state.seeking = true
      if (mode === 'changed') f.stoppedAt(.25)
      if (mode === 'retired') f.retired()
      if (mode === 'gap') f.state.seekable.end = () => .08
      if (mode === 'failed') Object.assign(f.state, { error: { code: 3 } })
      f.alarms.retry?.()
      f.abort.abort()
      f.finish()
      await assert.rejects(f.result, mode === 'expired' ? /timed out/ : /cancelled/)
    }
    f.stoppedAt(0)
    f.video.dispatchEvent(new Event('timeupdate'))
    assert.deepEqual(f.writes, [.125, .125], mode)
    f.released(['expired', 'cancelled', 'finished'].includes(mode) ? 2 : 3)
  }
})

test('the second pending check cannot repeat a stuck seek, cross a gap, or act after a new owner', async () => {
  for (const mode of ['still-seeking', 'near-target', 'hidden', 'gap', 'replaced', 'playing', 'ended', 'cancelled', 'expired']) {
    const f = stalledPreroll()
    f.retry()
    const second = f.alarms.retry!
    if (mode !== 'still-seeking') f.stoppedAt(mode === 'near-target' ? .124 : 0)
    if (mode === 'hidden') f.state.ownerDocument.visibilityState = 'hidden'
    if (mode === 'gap') f.state.seekable = { length: 2, start: (i = 0) => i ? .11 : 0, end: (i = 0) => i ? 6 : .05 }
    if (mode === 'replaced') f.retired()
    if (mode === 'playing') f.state.paused = false
    if (mode === 'ended') Object.assign(f.state, { ended: true })
    if (mode === 'cancelled') f.abort.abort()
    if (mode === 'expired') f.alarms.expire!()
    second()
    f.stoppedAt(0)
    second()
    assert.deepEqual(f.writes, [.125, .125], mode)
    assert.deepEqual(f.observed, [])
    f.abort.abort()
    f.finish()
    await assert.rejects(f.result, mode === 'expired' ? /presentation timed out/ : /cancelled/)
    f.released(2)
  }
})

test('a completed, cancelled, hidden, replaced or no longer addressable preroll cannot restart', async () => {
  for (const reason of ['settled', 'cancelled', 'presented', 'hidden', 'detached', 'superseded', 'gap', 'loading', 'playing']) {
    const f = stalledPreroll()
    if (reason === 'settled') { f.finish(); await tick() }
    if (reason === 'cancelled') f.abort.abort()
    if (reason === 'presented') f.take()(1 / 12, 2)
    if (reason === 'hidden') f.state.ownerDocument.visibilityState = 'hidden'
    if (reason === 'detached') f.state.isConnected = false
    if (reason === 'superseded') f.retired()
    if (reason === 'gap') f.state.seekable.start = () => .08
    if (reason === 'loading') f.state.readyState = 1
    if (reason === 'playing') f.state.paused = false
    f.retry()
    assert.deepEqual(f.writes, [.125], reason)
    f.abort.abort()
    f.finish()
    await assert.rejects(f.result, /cancelled/)
    f.released(reason === 'settled' ? 2 : 1)
  }
})

test('private preroll can visit the previous picture once and still needs a new submission of its target', async () => {
  for (const mode of ['submitted', 'missing', 'gap'] as const) {
    const f = decoder(true)
    if (mode === 'gap') f.state.seekable = { length: 2, start: (i = 0) => i ? .075 : 0, end: (i = 0) => i ? 4.02 : .06 }
    const done = f.wait()
    await tick()
    const expire = f.alarms.expire
    f.alarms.retry!()
    await tick()
    if (mode !== 'gap') {
      assert.deepEqual(f.writes, [80, 40])
      if (mode === 'submitted') f.take()(.04, 5)
      else f.alarms.neighbour!()
      await tick()
    }
    assert.equal(f.history.has(0), mode === 'submitted')
    assert.deepEqual(f.writes, mode === 'gap' ? [80, 100] : [80, 40, 100])
    assert.equal(f.alarms.expire, expire)
    if (mode === 'submitted') f.take()(.08, 5)
    f.take()(.04, 6)
    f.take()(.08, 6)
    assert.deepEqual(f.observed, [])
    f.take()(.08, 7)
    await done
    assert.deepEqual(f.observed, [.08])
    f.released()
  }
})

async function intermediatePreroll(mode = '') {
  const opening = { active: true, beforeSeeked(time: number) {
    if (mode === 'early' && time === 100 && f.writes.length === 3) f.take()(.08, 4)
  } }
  const f = decoder(true, opening)
  if (mode === 'short') f.state.seekable = { ...stopped.seekable, end: () => .119 }
  const result = f.wait(), deadline = f.alarms.expire
  await tick()
  // A growing index can expose picture 2 before the first retry. Keep
  // the original limit, with the usual midpoint now available.
  if (mode === 'short') f.state.seekable = stopped.seekable
  f.alarms.retry!()
  await tick()
  f.take()(.04, 4)
  await tick()
  assert.deepEqual(f.writes, [80, 40, 100])
  assert.equal(f.alarms.expire, deadline)
  return { ...f, opening, result, deadline }
}

test('a rejected private submission can use the next picture once and requires a newer target after returning', async () => {
  for (const mode of ['duplicate', 'early', 'stale interval', 'missing neighbour']) {
    const f = await intermediatePreroll(mode)
    if (mode === 'stale interval') f.take()(.1, 5, 0)
    else if (mode !== 'early') f.take()(.08, 4)
    const [report] = f.rejections
    assert.equal(report.sought, mode !== 'early')
    assert.equal(report.inTarget, true)
    assert.equal(report.position, 100)
    assert.equal(report.mediaTime, mode === 'stale interval' ? 100 : 80)
    assert.equal(report.counterBefore, 4)
    assert.equal(report.presentedFrames, mode === 'stale interval' ? 5 : 4)
    const late = f.pending.values().next().value!, retry = f.alarms.retry!
    retry()
    retry()
    await tick()
    assert.deepEqual(f.writes, [80, 40, 100, 120])
    if (mode === 'missing neighbour') f.alarms.neighbour!()
    else f.take()(.12, 6)
    await tick()
    assert.equal(f.history.has(2), mode !== 'missing neighbour')
    late(performance.now(), { mediaTime: .08, presentedFrames: 99, presentationTime: performance.now() } as VideoFrameCallbackMetadata)
    assert.equal(f.rejections.length, 1)
    f.take()(.08, mode === 'missing neighbour' ? 4 : 6)
    f.take()(.12, 7)
    f.take()(.08, 7)
    retry()
    assert.deepEqual(f.observed, [])
    assert.deepEqual(f.writes, [80, 40, 100, 120, 100])
    assert.equal(f.alarms.expire, f.deadline)
    f.take()(.08, 8)
    await f.result
    assert.deepEqual(f.observed, [.08])
    f.released(3)
  }
})

test('a missing, unrelated or invalid submission cannot move the private clock again', async () => {
  const f = await intermediatePreroll()
  assert.equal(f.alarms.retry, undefined)
  f.take()(.12, 5)
  assert.equal(f.rejections[0].inTarget, false)
  f.take()(.08, NaN)
  f.take()(.08, 0)
  f.take()(.08, 5, NaN)
  f.take()(.08, 5, performance.now() + 10000)
  assert.equal(f.alarms.retry, undefined)
  f.take()(.08, 5)
  const retired = f.alarms.retry as (() => void) | undefined
  assert(retired)
  f.take()(.08, 6)
  await f.result
  retired()
  assert.deepEqual(f.observed, [.08])
  assert.deepEqual(f.writes, [80, 40, 100])
  f.released(3)
})

test('moving within the target without a previous visit cannot unlock a later picture', async () => {
  const f = decoder(true, { active: true })
  const result = f.wait()
  await tick()
  f.state.seekable = { length: 2, start: (i = 0) => i ? .075 : 0, end: (i = 0) => i ? 4.02 : .06 }
  f.alarms.retry!()
  await tick()
  f.state.seekable = stopped.seekable
  f.take()(.08, 1)
  assert.equal(f.alarms.retry, undefined)
  assert.deepEqual(f.writes, [80, 100])
  f.take()(.08, 2)
  await result
  f.released(2)
})

test('the next private picture must still be uniquely addressable under the original owner and ranges', async () => {
  for (const mode of ['short', 'gap', 'moved', 'retired', 'hidden', 'playing', 'detached', 'seeking', 'duration']) {
    const f = await intermediatePreroll(mode)
    f.take()(.08, 4)
    if (mode === 'gap') f.state.seekable = { length: 2, start: (i = 0) => i ? .12 : 0, end: (i = 0) => i ? 4.02 : .11 }
    if (mode === 'moved') f.state.currentTime = .101
    if (mode === 'retired') f.opening.active = false
    if (mode === 'hidden') f.state.ownerDocument.visibilityState = 'hidden'
    if (mode === 'playing') f.state.paused = false
    if (mode === 'detached') f.state.isConnected = false
    if (mode === 'seeking') f.state.seeking = true
    if (mode === 'duration') f.state.duration = .12
    f.alarms.retry!()
    await tick()
    assert.deepEqual(f.writes, [80, 40, 100], mode)
    f.abort.abort()
    await assert.rejects(f.result, /cancelled/)
    f.released(3)
  }
  for (const times of [[40, 80], [40, 80, 120, 120], [40, 80, 120, 110]]) {
    const f = decoder()
    f.state.currentTime = .1
    const target = privateSampleTarget(f.video, { ...timeline, times }, 1, f.schedule, {
      history: f.history, schedule: f.schedule, canVisit: () => true, afterSeekActive: () => true,
    })
    assert.equal(target.privateRetry!.neighbours!.next!(100), undefined)
  }
})

test('the return from the next private picture respects suspension, closure, deadline and range changes', async () => {
  for (const mode of ['paused', 'hidden', 'closed', 'expired', 'changed']) {
    const f = await intermediatePreroll()
    f.take()(.08, 4)
    f.alarms.retry!()
    await tick()
    const late = f.alarms.neighbour!
    const changed = mode === 'changed' ? assert.rejects(f.result, /lost the return/) : undefined
    if (mode === 'hidden') f.state.ownerDocument.visibilityState = 'hidden'
    else if (mode === 'changed') f.state.seekable = { ...stopped.seekable, end: () => .11 }
    else f.opening.active = false
    if (mode === 'expired') {
      f.deadline!()
      await assert.rejects(f.result, /timed out/)
    } else f.take()(.12, 5)
    await tick()
    late()
    assert.deepEqual(f.writes, [80, 40, 100, 120], mode)
    assert.deepEqual(f.observed, [])
    if (changed || mode === 'expired') {
      await changed
      f.released(3)
      continue
    }
    const resume = f.alarms.retry!
    assert.equal(f.alarms.expire, f.deadline)
    if (mode === 'closed') {
      f.abort.abort()
      await assert.rejects(f.result, /cancelled/)
      resume()
      assert.equal(f.writes.length, 4)
    } else {
      f.opening.active = true
      f.state.ownerDocument.visibilityState = 'visible'
      resume()
      resume()
      assert.deepEqual(f.writes, [80, 40, 100, 120, 100])
      f.take()(.08, 6)
      await f.result
      assert.deepEqual(f.observed, [.08])
    }
    f.released(4)
  }
})

test('cancelling or timing out on the previous picture retires its timer and prevents a return seek', async () => {
  for (const cancel of [false, true]) {
    const f = decoder(true), done = f.wait()
    await tick()
    f.alarms.retry!()
    await tick()
    const late = f.alarms.neighbour!, callback = f.pending.values().next().value!
    const result = assert.rejects(done, cancel ? /cancelled/ : /timed out/)
    if (cancel) f.abort.abort()
    else f.alarms.expire!()
    await result
    late()
    callback(performance.now(), { mediaTime: .04, presentedFrames: 9 } as VideoFrameCallbackMetadata)
    await tick()
    assert.deepEqual(f.observed, [])
    assert.deepEqual(f.writes, [80, 40])
    f.released()
  }
})

test('stalled VC-1 preroll re-arms before the intermediate seek, ignores old pictures and keeps one deadline', async () => {
  const f = decoder(), done = f.wait()
  await tick()
  assert.deepEqual(f.writes, [80])
  const deadline = f.alarms.expire
  f.take()(1.4, 14)
  const old = f.pending.values().next().value!
  f.alarms.retry!()
  await tick()
  assert.deepEqual(f.writes, [80, 100])
  assert.equal(f.alarms.expire, deadline)
  old(performance.now(), { mediaTime: .08, presentedFrames: 19 } as VideoFrameCallbackMetadata)
  f.take()(.08, 14)
  f.take()(.12, 15)
  f.take()(.08, 15)
  assert.deepEqual(f.observed, [])
  f.take()(.08, 16)
  await done
  assert.deepEqual(f.observed, [.08])
  f.released()
})

test('private opening retry never outlives the owner, moves a hidden decoder or manufactures a submission', async () => {
  for (const mode of ['cancel', 'deadline', 'hide', 'detach', 'finished'] as const) {
    const f = decoder(), done = f.wait()
    await tick()
    const retry = f.alarms.retry!
    if (mode === 'hide') f.state.ownerDocument.visibilityState = 'hidden'
    if (mode === 'detach') f.state.isConnected = false
    if (mode === 'finished') {
      f.take()(.08, 2)
      await done
      retry()
      assert.deepEqual(f.observed, [.08])
      assert.deepEqual(f.writes, [80])
    } else {
      retry()
      await tick()
      const expected = mode === 'cancel' ? /cancelled/ : /timed out/
      const rejected = assert.rejects(done, expected)
      if (mode === 'cancel') f.abort.abort()
      else f.alarms.expire!()
      await rejected
      retry()
      assert.deepEqual(f.observed, [])
      assert.deepEqual(f.writes, mode === 'hide' || mode === 'detach' ? [80] : [80, 100])
    }
    f.released()
  }
})

test('explicit frame zero after a language switch must restore the retained picture at its first address', async () => {
  for (const mode of ['first', 'visit', 'gap', 'hidden', 'cancel', 'changed'] as const) {
    const f = decoder()
    f.state.currentTime = 0
    f.state.seekable = { length: mode === 'gap' ? 2 : 1, start: (i = 0) => i ? .08 : .04,
      end: (i = 0) => !i && mode === 'gap' ? .06 : 4.02 }
    let reads = 0
    const done = seekAddressedOpening(f.video, {
      timeline, history: f.history, previousFrames: 7, position: 40, signal: f.abort.signal,
      current() {}, seek: f.seek, watchRefresh: f.watch, canVisit: () => mode !== 'hidden',
      capture() { return Uint8Array.of(9, 4, 3, ++reads === 2 && mode === 'changed' ? 254 : 255) },
      schedule(callback, delay) {
        if (delay === undefined) return f.schedule(callback)
        assert.equal(delay, 100)
        f.alarms.neighbour = callback
        return () => { delete f.alarms.neighbour }
      },
    })
    await tick()
    assert.deepEqual(f.writes, [40])
    if (mode !== 'first') {
      f.alarms.retry!()
      await tick()
      if (mode === 'gap' || mode === 'hidden' || mode === 'cancel') {
        const result = assert.rejects(done, /cancelled/)
        f.abort.abort()
        await result
        assert.deepEqual(f.writes, mode === 'cancel' ? [40, 80] : [40])
        assert.equal(reads, 1)
        f.released()
        continue
      }
      assert.deepEqual(f.writes, [40, 80])
      f.take()(.08, 9)
      await tick()
      assert.deepEqual(f.writes, [40, 80, 40])
      f.take()(.04, 9)
    }
    f.take()(.08, 10)
    f.take()(.04, 10)
    assert.equal(reads, 1)
    f.take()(.04, 11)
    if (mode === 'changed') await assert.rejects(done, /changed the retained opening/)
    else assert.equal((await done).metadata.presentedFrames, 11)
    assert.equal(f.state.currentTime, .04)
    assert.equal(reads, 2)
    f.released()
  }
})

test('a retried audio lead-in still needs every byte of the picture at the original clock', async () => {
  for (const change of [false, true]) {
    const f = decoder()
    let copies = 0
    const result = seekPausedOpening(f.video, {
      timeline, middle: 60, position: 0, previousFrames: 7, signal: f.abort.signal,
      current() {}, seek: f.seek, scheduleRetry: f.schedule, watchRefresh: f.watch,
      capture() { return Uint8Array.of(4, 5, 6, 255, 7, 8, 9, ++copies === 2 && change ? 254 : 255) },
    })
    await tick()
    f.alarms.retry!()
    await tick()
    assert.deepEqual(f.writes, [60, 50])
    f.take()(.08, 8)
    assert.equal(copies, 0)
    f.take()(.04, 9)
    if (change) await assert.rejects(result, /changed the opening picture/)
    else assert.deepEqual((await result).pixels, Uint8Array.of(4, 5, 6, 255, 7, 8, 9, 255))
    assert.equal(copies, 2)
    assert.deepEqual(f.writes, [60, 50, 0])
    assert.equal(f.state.currentTime, 0)
    f.released()
  }
})

const bilingual: VideoTimeline = { times: Array.from({ length: 72 }, (_, i) => i * 1000 / 12),
  duration: 6000, frameDuration: 1000 / 12, audioStreams: 2, videoStreams: 1 }

test('only a retained language switch can disambiguate a truncated clock with the real outgoing PTS', () => {
  for (const position of [833.3333, 833.333]) {
    const decoder = { ...stopped, currentTime: position / 1000, duration: 6 }
    assert.equal(pausedSeekLeadIn(decoder, bilingual, position, true), undefined)
    assert.equal(pausedSeekLeadIn(decoder, bilingual, position, true, 750), 550)
    assert.equal(pausedSeekLeadIn(decoder, bilingual, position, true, 833.333333), 633.334)
    for (const old of [0, 666.666667, 752, 800, 916.666667, NaN])
      assert.equal(pausedSeekLeadIn(decoder, bilingual, position, true, old), undefined)
    for (const index of [9, 10]) {
      const times = bilingual.times.slice()
      times.splice(index, 0, times[index]!)
      assert.equal(pausedSeekLeadIn(decoder, { ...bilingual, times }, position, true, 750), undefined)
    }
    assert.equal(pausedSeekLeadIn(decoder, { ...bilingual, frameDuration: 40 }, position, true, 750), undefined)
    assert.equal(pausedSeekLeadIn({ ...decoder, seekable: { length: 2,
      start: (i) => i ? .8 : 0, end: (i) => i ? 6 : .76 } }, bilingual, position, true, 750), undefined)
  }
  for (const position of [833.3329, 833.3331, 833.3332, 833.33331])
    assert.equal(pausedSeekLeadIn({ ...stopped, currentTime: position / 1000 }, bilingual, position, true, 750), undefined)
})

test('muted language recovery follows either proven outgoing picture, restores the original 100 ns clock and rejects drift', async () => {
  for (const stripe of [9, 10]) for (const drift of [false, true]) {
    const f = decoder(), position = 833.3333, retainedTime = bilingual.times[stripe]!
    const video = Object.assign(new EventTarget(), f.state, {
      currentTime: .8333333, muted: true,
      async play() { video.paused = false },
      pause() {
        if (!video.paused) {
          video.paused = true
          video.dispatchEvent(new Event('pause'))
        }
      },
    })
    let copies = 0
    const start = pausedSeekLeadIn(video, bilingual, position, true, retainedTime)!
    assert.equal(start, stripe === 9 ? 550 : 633.334)
    const replay = replayPausedSample(video as unknown as HTMLVideoElement, {
      timeline: bilingual, start, position, useInterval: true, retainedTime,
      previousFrames: 4, signal: f.abort.signal, current() {},
      schedule(callback, delay) {
        const handle = setTimeout(callback, delay)
        return () => clearTimeout(handle)
      },
      async seek(milliseconds) {
        f.writes.push(milliseconds)
        video.currentTime = milliseconds / 1000
      },
      capture() { return Uint8Array.of(stripe, 12, 34, ++copies === 2 && drift ? 254 : 255) },
    })
    await tick()
    assert.deepEqual(f.writes, [start])
    assert.equal(video.paused, false)
    video.currentTime = (retainedTime + 3) / 1000
    f.take()((stripe === 9 ? 10 : 9) / 12, 5)
    f.take()(stripe / 12, 5)
    assert.equal(copies, 0)
    f.take()(stripe / 12, 6)
    if (drift) await assert.rejects(replay.result, /changed the submitted picture/)
    else assert.equal((await replay.result).mediaTime, stripe / 12)
    assert.equal(copies, 2)
    assert.deepEqual(f.writes, [start, position])
    assert.equal(video.currentTime, position / 1000)
    assert.equal(video.paused, true)
    assert.equal(f.pending.size, 0)
  }
})

// Tests 377, WebKit: the WMV edit begins with 43 ms of sound. The initial
// 63 ms seek still showed PTS 83 ms, then 53 ms produced no callback.
const wmv: VideoTimeline = { ...timeline, times: timeline.times.map(time => time + 3), duration: 4043 }

function openingVisit(f: ReturnType<typeof decoder>, canVisit = () => true): PrivateOpeningVisit {
  return {
    history: f.history, canVisit,
    schedule(callback, delay) {
      assert.equal(delay, 100)
      f.alarms.neighbour = callback
      return () => { delete f.alarms.neighbour }
    },
  }
}

test('private opening recovery stays within one seekable interval and skips the rejected picture', () => {
  const state = { ...stopped, currentTime: .053, duration: 4.043 }
  assert.deepEqual(privateOpeningExcursion(state, wmv, 53, 1), { frame: 2, via: 123, back: 43 })
  assert.deepEqual(privateOpeningExcursion(state, wmv, 53, 2), { frame: 1, via: 83, back: 43 })
  for (const overrides of [
    { paused: false }, { seeking: true }, { readyState: 1 }, { currentTime: .063 }, { duration: .1 },
    { seekable: { length: 2, start: (i: number) => i ? .1 : 0, end: (i: number) => i ? 4 : .08 } },
    { seekable: { length: 1, start: () => .051, end: () => 4 } },
  ]) assert.equal(privateOpeningExcursion({ ...state, ...overrides }, wmv, 53, 1), undefined)
  for (const times of [[43], [43, 83], [43, 43, 123], [43, 83, 123, 123]])
    assert.equal(privateOpeningExcursion(state, { ...wmv, times }, 53, 1), undefined)
  const f = decoder()
  f.state.currentTime = .053
  f.state.seekable = { length: 1, start: () => 0, end: () => .07 }
  const target = privateSampleTarget(f.video, wmv, 0, f.schedule, openingVisit(f))
  f.state.seekable = stopped.seekable
  assert(target.privateRetry?.opening)
  assert.equal(target.privateRetry.opening.plan(53, 1), undefined, 'never widen the initial seekable range')
})

test('a silent WMV Prepare recovers from picture one, then compares the entire opening at the zero audio clock', async () => {
  for (const drift of [false, true]) {
    const f = decoder()
    f.state.currentTime = .353
    f.state.duration = 4.043
    let copies = 0
    const done = seekPausedOpening(f.video, {
      timeline: wmv, middle: 63, position: 0, previousFrames: 6, signal: f.abort.signal,
      current() {}, seek: f.seek, scheduleRetry: f.schedule, watchRefresh: f.watch, openingVisit: openingVisit(f),
      capture() { return Uint8Array.of(224, 34, 34, 255, 1, 2, 3, ++copies === 2 && drift ? 254 : 255) },
    })
    await tick()
    f.take()(.083, 7)
    f.alarms.retry!()
    await tick()
    assert.deepEqual(f.writes, [63, 53])
    const stale = f.pending.values().next().value!
    const revisit = f.alarms.retry!
    revisit(); revisit()
    await tick()
    assert.deepEqual(f.writes, [63, 53, 123])
    f.take()(.123, 8)
    await tick()
    assert(f.history.has(2))
    assert.deepEqual(f.writes, [63, 53, 123, 43])
    stale(performance.now(), { mediaTime: .043, presentedFrames: 100, presentationTime: performance.now() } as VideoFrameCallbackMetadata)
    f.take()(.043, 8)
    f.take()(.083, 9)
    assert.equal(copies, 0)
    f.take()(.043, 10)
    if (drift) await assert.rejects(done, /changed the opening picture/)
    else assert.equal((await done).metadata.presentedFrames, 10)
    assert.equal(copies, 2)
    assert.deepEqual(f.writes, [63, 53, 123, 43, 0])
    f.released(3)
  }
})

test('initial warmup needs an earlier audio clock and the full opening sample in the same range', () => {
  const state = { ...stopped, currentTime: .123, duration: 4.043, ended: false }
  assert.equal(startupOpeningLeadIn(state, wmv, 0, 43)?.middle, 63)
  assert.equal(startupOpeningLeadIn(state, wmv, 15, 43)?.clock, 15)
  assert.equal(startupOpeningLeadIn(state, wmv, 43, 43), undefined)
  assert.equal(startupOpeningLeadIn(state, wmv, 0, 63), undefined)
  assert.equal(startupOpeningLeadIn(state, { ...wmv, audioStreams: 0 }, 0, 43), undefined)
  for (const changes of [
    { currentTime: .043 }, { currentTime: .082 }, { paused: false }, { seeking: true },
    { ended: true }, { readyState: 1 }, { duration: .083 },
    { seekable: { ...stopped.seekable, start: () => .02 } },
    { seekable: { length: 2, start: (i: number) => i ? .08 : 0, end: (i: number) => i ? 4 : .07 } },
  ]) assert.equal(startupOpeningLeadIn({ ...state, ...changes }, wmv, 0, 43), undefined)
})

// Tests 474 WebKit: the rewind clock reached zero but the picture
// advanced from 43 to 83 ms. Submissions 3 and 4 both belonged to the
// private visit. Returning to 43 ms produced no submission at all.
test('a displaced WMV opening can recover from the audio clock without publishing the visiting pictures', async () => {
  for (const replay of [false, true]) {
    const f = decoder()
    f.state.currentTime = .0574439
    f.state.duration = 4.043
    const rewind = await observeOpeningRewind(f.video, wmv, 1, f.abort.signal, async () => {
      f.state.currentTime = 0
      f.take()(.043, 1)
      f.take()(.083, 2)
      return false
    }, () => assert.fail('new submission already displaced the opening'))
    assert.deepEqual(rewind, { retained: false, count: 2, displaced: 83 })
    assert.equal(startupOpeningLeadIn(f.video, wmv, 0, 43), undefined)
    for (const invalid of [43, 82, NaN, Infinity, 4043])
      assert.equal(startupOpeningLeadIn(f.video, wmv, 0, 43, invalid), undefined)
    assert.equal(startupOpeningLeadIn(f.video, wmv, 15, 43, 83), undefined)
    assert.equal(startupOpeningLeadIn({ ...f.state, ended: false, seekable: { length: 1, start: () => 0, end: () => .1 } },
      wmv, 0, 43, 123), undefined)
    const leadIn = startupOpeningLeadIn(f.video, wmv, 0, 43, rewind.displaced)
    assert(leadIn)
    let played = 0
    leadIn.replay = async (previous, signal) => {
      played++
      assert.equal(previous, 4)
      assert(!signal.aborted)
      assert.equal(editedOpeningReplayStart(f.video, wmv, leadIn.clock, leadIn.middle), 0)
      return { mediaTime: .043, presentedFrames: 5, presentationTime: performance.now() } as VideoFrameCallbackMetadata
    }
    const target = privateSampleTarget(f.video, wmv, 0, f.schedule, { ...openingVisit(f), leadIn })
    target.refreshPaused = target.requireNewCounter = true
    const done = waitForClockPresentation(f.video, 43, rewind.count, f.abort.signal, () => {}, f.seek, undefined,
      sample => f.observed.push(sample.mediaTime), undefined, target, undefined, f.watch)
    await tick(); f.alarms.retry!(); await tick(); f.alarms.retry!(); await tick()
    assert.deepEqual(f.writes, [43, 63, 123])
    f.take()(.043, 3); f.take()(.123, 4)
    await tick()
    assert.deepEqual(f.writes, [43, 63, 123, 43])
    f.alarms.retry!(); await tick()
    assert.deepEqual(f.writes, [43, 63, 123, 43, 63])
    f.take()(.043, 4)
    assert.deepEqual(f.observed, [])
    if (replay) f.alarms.retry!()
    else f.take()(.043, 5)
    await done
    assert.equal(played, Number(replay))
    assert.deepEqual(f.observed, [.043])
    f.released(4)
  }
})

// Tests 460, WebKit WMV1: the callback at the 123 ms visit carried PTS
// 43 ms and counter 4. Nothing followed the subsequent seek to 43 ms.
test('Open never publishes the visiting callback and can recover picture zero on a second interior seek', async () => {
  for (const mode of ['midpoint', 'replay', 'stale', 'cancel', 'gap', 'expired']) {
    const f = decoder()
    f.state.currentTime = .123
    f.state.duration = 4.043
    const leadIn = startupOpeningLeadIn(f.video, wmv, 0, 43)
    assert(leadIn)
    let replays = 0
    leadIn.replay = async (previous, signal) => {
      replays++
      assert(!signal.aborted)
      assert.equal(previous, 4)
      assert.equal(editedOpeningReplayStart(f.video, wmv, leadIn.clock, leadIn.middle), 0)
      return { mediaTime: .043, presentedFrames: mode === 'stale' ? 4 : 5,
        presentationTime: performance.now() } as VideoFrameCallbackMetadata
    }
    const target = privateSampleTarget(f.video, wmv, 0, f.schedule, { ...openingVisit(f), leadIn })
    const done = waitForClockPresentation(f.video, 43, 3, f.abort.signal, () => {}, f.seek, expired => {
      f.alarms.expire = expired
      return () => { delete f.alarms.expire }
    }, frame => f.observed.push(frame.mediaTime), undefined, target, undefined, f.watch)
    await tick()
    f.alarms.retry!()
    await tick()
    assert.deepEqual(f.writes, [43, 63])
    f.alarms.retry!()
    await tick()
    f.take()(.043, 4)
    f.alarms.neighbour!()
    await tick()
    assert.deepEqual(f.observed, [])
    assert.deepEqual(f.writes, [43, 63, 123, 43])
    const last = f.alarms.retry!
    if (mode === 'gap') f.state.seekable = { ...stopped.seekable, start: () => .03 }
    if (mode === 'cancel') f.abort.abort()
    if (mode === 'expired') f.alarms.expire!()
    last()
    if (mode === 'gap' || mode === 'cancel' || mode === 'expired') {
      if (mode === 'gap') f.alarms.expire!()
      await assert.rejects(done, mode === 'cancel' ? /cancelled/ : /timed out/)
      assert.deepEqual(f.writes, [43, 63, 123, 43])
      assert.equal(replays, 0)
      f.released(3)
      continue
    }
    await tick()
    assert.deepEqual(f.writes, [43, 63, 123, 43, 63])
    const play = f.alarms.retry!
    if (mode === 'midpoint') {
      f.take()(.043, 4)
      assert.deepEqual(f.observed, [])
      f.take()(.043, 5)
    }
    play()
    if (mode === 'stale') await assert.rejects(done, /did not resubmit/)
    else await done
    assert.equal(replays, mode === 'midpoint' ? 0 : 1)
    assert.deepEqual(f.observed, mode === 'stale' ? [] : [.043])
    f.released(4)
  }
})

test('a muted opening requires an intact audio lead-in and the entire first picture at the final midpoint', () => {
  const state = { ...stopped, ended: false, currentTime: .063 }
  assert.equal(editedOpeningReplayStart(state, wmv, 0, 63), 0)
  assert.equal(editedOpeningReplayStart(state, wmv, 20, 63), 20)
  for (const changes of [
    { currentTime: .043 }, { paused: false }, { seeking: true }, { ended: true }, { readyState: 1 },
    { duration: .083 }, { seekable: { ...stopped.seekable, start: () => .02 } },
    { seekable: { length: 2, start: (i: number) => i ? .08 : 0, end: (i: number) => i ? 4 : .07 } },
  ]) assert.equal(editedOpeningReplayStart({ ...state, ...changes }, wmv, 0, 63), undefined)
  for (const times of [[43], [43, 83, 83], [0, 126], [43, 83.01]])
    assert.equal(editedOpeningReplayStart(state, { ...wmv, times }, 0, 63), undefined)
  const late = { ...wmv, times: [543, 583, 623] }
  assert.equal(editedOpeningReplayStart({ ...state, currentTime: .563 }, late, 0, 563), 343)
})

// WebKit JSPI, Tests 415, WMV1. The decoder stopped at 89.039874 ms.
// A rejected 83 ms submission and the visit at 123 ms raised the counter
// to nine. Exercise a silent final midpoint as well as a late success.
test('a stalled edited opening can replay privately once and must survive two complete pixel comparisons', async () => {
  for (const mode of ['early', 'skip', 'late', 'changed', 'cancel', 'gap', 'stale', 'interval', 'silent']) {
    const f = decoder(), events = new EventTarget(), timers = new Map<number, () => void>()
    const state = Object.assign(f.state, {
      currentTime: .089039874, duration: 4.043, ended: false,
      addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
      async play() { f.state.paused = false },
      pause() {
        if (f.state.paused) return
        f.state.paused = true
        events.dispatchEvent(new Event('pause'))
      },
    })
    const reads: number[] = [], privateWrites: number[] = []
    const capture = () => {
      reads.push(state.currentTime)
      return Uint8Array.of(1, 2, 3, mode === 'changed' && reads.length === 2 ? 254 : 255)
    }
    let replays = 0
    const done = seekPausedOpening(f.video, {
      timeline: wmv, middle: 63, position: 0, previousFrames: 6, signal: f.abort.signal,
      current() {}, seek: f.seek, scheduleRetry: f.schedule, watchRefresh: f.watch, openingVisit: openingVisit(f), capture,
      replay(previousFrames, signal) {
        replays++
        assert.equal(previousFrames, 9)
        if (mode === 'stale' || mode === 'interval') return Promise.resolve({
          presentedFrames: mode === 'stale' ? 9 : 10, presentationTime: performance.now(),
          mediaTime: mode === 'stale' ? .043 : .063,
        } as VideoFrameCallbackMetadata)
        const start = editedOpeningReplayStart(state, wmv, 0, 63)
        assert.equal(start, 0)
        return replayPausedSample(f.video, {
          timeline: wmv, start, position: 63, previousFrames, signal, useInterval: true, capture,
          current() {}, watchRefresh: f.watch,
          schedule(run, delay) { timers.set(delay, run); return () => { timers.delete(delay) } },
          async seek(time) { privateWrites.push(time); state.currentTime = time / 1000 },
        }).result
      },
    })
    await tick()
    f.take()(.083, 7)
    f.alarms.retry!()
    await tick()
    f.alarms.retry!()
    await tick()
    f.take()(.123, 9)
    await tick()
    f.alarms.retry!()
    await tick()
    const steps = [63, 53, 123, 43, 63], last = f.alarms.retry!, retired = f.pending.values().next().value!
    assert.deepEqual(f.writes, steps)
    assert.equal(replays, 0)
    if (mode === 'late') f.take()(.043, 10)
    if (mode === 'gap') state.seekable = { ...stopped.seekable, start: () => .03 }
    last()
    if (mode === 'late') {
      assert.equal((await done).metadata.presentedFrames, 10)
      assert.deepEqual(reads, [.063, 0])
      assert.equal(replays, 0)
    } else if (mode === 'gap') {
      f.abort.abort()
      await assert.rejects(done, /cancelled/)
      assert.equal(replays, 0)
    } else if (mode === 'stale' || mode === 'interval') {
      await assert.rejects(done, /did not resubmit/)
    } else {
      await tick()
      last()
      retired(performance.now(), { mediaTime: .043, presentedFrames: 99, presentationTime: performance.now() } as VideoFrameCallbackMetadata)
      assert.equal(replays, 1)
      assert.equal(state.paused, false)
      assert.deepEqual(privateWrites, [0])
      if (mode === 'skip') {
        state.currentTime = .085
        f.take()(.083, 10)
        assert.deepEqual(privateWrites, [0, 0])
      }
      f.take()(.043, mode === 'skip' ? 10 : 9)
      assert.equal(timers.has(8), false)
      if (mode === 'silent') {
        timers.get(2000)!()
        await assert.rejects(done, /did not present/)
      } else {
        state.currentTime = .032
        f.take()(.043, 11)
        const read = timers.get(8)!
        assert.deepEqual(reads, [])
        if (mode === 'cancel') {
          f.abort.abort()
          await assert.rejects(done, /cancelled/)
          read()
          assert.deepEqual(reads, [])
        } else {
          state.currentTime = .045
          read()
          if (mode === 'changed') {
            await assert.rejects(done, /changed the submitted picture/)
            assert.deepEqual(reads, [.045, .063])
          } else {
            assert.equal((await done).metadata.presentedFrames, 11)
            assert.deepEqual(reads, [.045, .063, .063, 0])
          }
        }
      }
    }
    assert.deepEqual(f.writes, ['early', 'skip', 'late'].includes(mode) ? [...steps, 0] : steps)
    assert.equal(state.paused, true)
    assert.equal(timers.size, 0)
    f.released(4)
  }
})

// Chromium, Tests 458. The registration after resume delivered counter 10
// for PTS .043 at clock .022553. At expiry the clock was only .996392.
async function resumedMixer(change = false) {
  const f = decoder(), events = new EventTarget(), timers = new Map<number, () => void>()
  const track = { ...timeline, times: [43, 1043, 2043], duration: 6000, frameDuration: 1000 }
  const state = Object.assign(f.state, {
    currentTime: .543, duration: 6, muted: true, playbackRate: .5, ended: false,
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    async play() { f.state.paused = false },
    pause() {
      if (f.state.paused) return
      f.state.paused = true
      events.dispatchEvent(new Event('pause'))
    },
  })
  const reads: number[] = []
  let release: (() => void) | undefined
  const settle = async (clock: number) => {
    assert(release)
    state.currentTime = clock
    state.seeking = false
    state.readyState = 4
    release()
    release = undefined
    await tick()
  }
  const replay = replayPausedSample(f.video, {
    timeline: track, start: 20, position: 543, useInterval: true, previousFrames: 9,
    signal: f.abort.signal, current() {}, watchRefresh: f.watch,
    schedule(run, delay) {
      timers.set(delay, run)
      return () => { if (timers.get(delay) === run) timers.delete(delay) }
    },
    async seek(time) {
      f.writes.push(time)
      state.currentTime = time / 1000
      if (f.writes.length === 1 || time === 543) return
      state.seeking = true
      state.readyState = 1
      await new Promise<void>(resolve => { release = resolve })
    },
    capture() {
      reads.push(state.currentTime)
      return Uint8Array.of(7, 8, 9, change && reads.length === 2 ? 254 : 255)
    },
  })
  const submit = (mediaTime: number, presentedFrames: number, presentationTime = performance.now()) => {
    assert.equal(f.pending.size, 1)
    const [id, callback] = [...f.pending][0]!
    f.pending.delete(id)
    callback(performance.now(), { mediaTime, presentedFrames, presentationTime } as VideoFrameCallbackMetadata)
  }
  await tick()
  const old = [...f.pending.values()][0]!
  state.currentTime = .02181
  replay.suspend()
  assert.equal(f.pending.size + timers.size, 0)
  replay.resume()
  await tick()
  old(performance.now(), { mediaTime: .043, presentedFrames: 90, presentationTime: performance.now() } as VideoFrameCallbackMetadata)
  assert.deepEqual(f.writes, [20, 20])
  const limit = timers.get(2000)!
  assert(limit)
  return { ...f, state, replay, reads, timers, limit, settle, submit }
}

test('an old opening timestamp after resume permits one private visit but never proves a mixer picture', async () => {
  for (const mode of ['restored', 'early', 'changed', 'timeout', 'cancel', 'lost-range', 'late-clock']) {
    const f = await resumedMixer(mode === 'changed')
    const failure = mode === 'changed' ? /changed the submitted picture/ : mode === 'timeout' ? /did not present/ :
      mode === 'cancel' ? /cancelled/ : mode === 'lost-range' || mode === 'late-clock' ? /lost its addressable neighbour/ : undefined
    const result = failure ? assert.rejects(f.replay.result, failure) : f.replay.result
    if (mode !== 'early') await f.settle(.022553)
    f.submit(.043, 10, 0)
    if (mode === 'early') {
      await tick()
      assert.deepEqual(f.writes, [20, 20], 'the first seek must finish before the visit')
      await f.settle(.022553)
    }
    await tick()
    assert.deepEqual(f.writes, [20, 20, 1053])
    assert.equal(f.timers.get(2000), f.limit)
    assert.equal(f.reads.length, 0)
    assert.equal(f.pending.size, 1)
    if (mode === 'cancel') f.abort.abort()
    else if (mode !== 'timeout') {
      f.submit(.043, 10)
      f.submit(1.043, 11)
    }
    if (mode === 'lost-range') f.state.seekable = { ...stopped.seekable, start: () => .5 }
    await f.settle(mode === 'late-clock' ? 2.05 : 1.054)
    if (mode === 'timeout') {
      f.timers.get(100)!()
      await tick()
    }
    if (mode === 'cancel' || mode === 'lost-range' || mode === 'late-clock') {
      assert.deepEqual(f.writes, [20, 20, 1053])
    } else {
      assert.deepEqual(f.writes, [20, 20, 1053, 20])
      assert.equal(f.timers.get(2000), f.limit)
      f.submit(.043, mode === 'timeout' ? 10 : 11) // reused counter
      f.submit(1.043, 12) // the neighbour cannot complete the return
      f.submit(.043, 13, 0) // a second stale submission cannot start another visit
      if (mode === 'timeout') {
        await f.settle(.022)
        f.limit()
      } else {
        f.submit(.043, 14)
        await tick()
        assert.equal(f.reads.length + Number(f.timers.has(8)), 0)
        await f.settle(.022)
        assert.deepEqual(f.reads, [])
        f.state.currentTime = .048
        f.timers.get(8)!()
      }
    }
    const frame = await result
    if (frame) assert.equal(frame.presentedFrames, 14)
    if (!failure || mode === 'changed') {
      assert.deepEqual(f.writes, [20, 20, 1053, 20, 543])
      assert.deepEqual(f.reads, [.048, .543])
    } else assert.deepEqual(f.reads, [])
    assert.equal(f.state.paused, true)
    assert.equal(f.timers.size, 0)
    f.released(0)
  }
})

test('suspending during the private visit retires its clock, callback and deadline before resume', async () => {
  const f = await resumedMixer()
  await f.settle(.022553)
  f.submit(.043, 10, 0)
  await tick()
  await f.settle(1.054)
  const expired = f.timers.get(100), late = f.pending.values().next().value
  assert(expired && late)
  f.replay.suspend()
  await tick()
  assert.equal(f.timers.size + f.pending.size, 0)
  assert.deepEqual(f.writes, [20, 20, 1053])
  f.replay.resume()
  await tick()
  expired()
  f.limit()
  late(performance.now(), { mediaTime: 1.043, presentedFrames: 99, presentationTime: performance.now() } as VideoFrameCallbackMetadata)
  await f.settle(.023)
  f.submit(.043, 11, 0)
  f.submit(.043, 12)
  assert.deepEqual(f.writes, [20, 20, 1053, 20])
  assert.deepEqual(f.reads, [])
  f.state.currentTime = .05
  f.timers.get(8)!()
  assert.equal((await f.replay.result).presentedFrames, 12)
  assert.deepEqual(f.reads, [.05, .543])
  assert.equal(f.timers.size, 0)
  f.released(0)
})

test('short, hidden, audible, discontinuous or already advanced openings cannot make the extra visit', async () => {
  for (const mode of ['short', 'gap', 'hidden', 'audible', 'advanced', 'repeated', 'invalid']) {
    const f = await resumedMixer()
    await f.settle(mode === 'advanced' ? .05 : .022553)
    if (mode === 'short') f.state.playbackRate = 1
    if (mode === 'gap') f.state.seekable = { length: 2, start: (i = 0) => i ? 1.05 : 0, end: (i = 0) => i ? 6 : 1.043 }
    if (mode === 'hidden') f.state.ownerDocument.visibilityState = 'hidden'
    if (mode === 'audible') f.state.muted = false
    f.submit(.043, mode === 'repeated' ? 9 : 10, mode === 'invalid' ? -1 : 0)
    await tick()
    assert.deepEqual(f.writes, [20, 20])
    assert.equal(f.timers.get(2000), f.limit)
    assert.equal(f.pending.size, 1)
    f.replay.cancel()
    await assert.rejects(f.replay.result, /cancelled/)
    assert.deepEqual(f.reads, [])
    assert.equal(f.timers.size, 0)
    f.released(0)
  }
})

// Tests 380 WebKit, VC-1 Prepare: after the presentation at 40 ms the
// stopped clock was already beyond frame 1. Seeking to 60 ms submitted
// 80 ms, and seeking to 50 ms did not produce a callback.
test('VC-1 lead-in retries wait for visibility and game resume and retire on a late picture or close', async () => {
  for (const phase of ['interior', 'visit', 'close', 'late'] as const) {
    const f = decoder()
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState })
    f.state.ownerDocument = page
    f.state.currentTime = phase === 'interior' ? .088829833 : .090828167
    let paused = false, copies = 0
    const retries = new VideoSeekRetries(() => paused)
    const done = seekPausedOpening(f.video, {
      timeline, middle: 60, position: 0, previousFrames: 9, signal: f.abort.signal,
      current() {}, seek: f.seek, scheduleRetry: retry => retries.schedule(f.video.ownerDocument, f.schedule, retry),
      watchRefresh: f.watch, openingVisit: openingVisit(f, () => !paused),
      capture() { copies++; return Uint8Array.of(10, 20, 30, 255) },
    })
    await tick()
    f.take()(.08, 10)
    if (phase !== 'interior') { f.alarms.retry!(); await tick() }
    const pending = phase === 'interior' ? [60] : [60, 50]
    assert.deepEqual(f.writes, pending)
    paused = true
    page.visibilityState = 'hidden'
    const expired = f.alarms.retry!
    expired()
    await tick()
    assert.deepEqual(f.writes, pending)
    if (phase === 'close') {
      f.abort.abort()
      await assert.rejects(done, /cancelled/)
    } else if (phase === 'late') {
      f.take()(.04, 11)
      assert.equal((await done).metadata.presentedFrames, 11)
    }
    const show = () => { page.visibilityState = 'visible'; page.dispatchEvent(new Event('visibilitychange')) }
    const resume = () => { paused = false; retries.resume() }
    if (phase === 'interior') show()
    else resume()
    await tick()
    const expected = phase === 'late' ? [60, 50, 0] : pending
    assert.deepEqual(f.writes, expected)
    if (phase === 'interior') resume()
    else show()
    expired()
    await tick()
    if (phase === 'close' || phase === 'late') {
      assert.deepEqual(f.writes, expected)
      assert.equal(copies, phase === 'late' ? 2 : 0)
    } else {
      if (phase === 'interior') {
        assert.deepEqual(f.writes, [60, 50])
        f.alarms.retry!()
        await tick()
      }
      assert.deepEqual(f.writes, [60, 50, 120])
      f.take()(.12, 11)
      await tick()
      assert.deepEqual(f.writes, [60, 50, 120, 40])
      f.take()(.04, 11)
      assert.equal(copies, 0)
      f.take()(.04, 12)
      assert.equal((await done).metadata.presentedFrames, 12)
      assert.deepEqual(f.writes, [60, 50, 120, 40, 0])
      assert.equal(copies, 2)
    }
    f.released(phase === 'close' || phase === 'late' ? 2 : 3)
  }
})

// WebKit Tests 415: returning to 43 ms did not always submit the first
// picture. A 543 ms request could then deliver a real PTS of 43 ms.
test('a private return to a silent edit boundary can reacquire picture zero once inside it', async () => {
  const clip = { ...timeline, times: [43, 1043, 2043], frameDuration: 1000, duration: 3043 }
  for (const mode of ['rewind', 'resume', 'late', 'gap', 'lost-range', 'retired', 'drift', 'close', 'silent']) {
    const f = decoder(), position = mode === 'resume' ? 20 : 0
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState })
    f.state.ownerDocument = page
    f.state.currentTime = 2.043
    f.state.duration = 3.043
    let paused = false, retired = false, copies = 0
    const retries = new VideoSeekRetries(() => paused)
    const done = seekPausedOpening(f.video, {
      timeline: clip, middle: 543, position, previousFrames: 3, signal: f.abort.signal,
      current() { if (retired) throw new Error('superseded') },
      scheduleRetry: retry => retries.schedule(f.video.ownerDocument, f.schedule, retry),
      watchRefresh: f.watch, openingVisit: openingVisit(f, () => !paused),
      async seek(time) {
        if (time !== 20) return f.seek(time)
        assert.equal(f.pending.size, 0)
        f.writes.push(time)
        f.state.currentTime = .02
      },
      capture() {
        const pixels = new Uint8Array(64 * 48 * 4).fill(255)
        if (++copies === 2 && mode === 'drift') pixels[pixels.length - 1] = 254
        return pixels
      },
    })
    await tick()
    f.alarms.retry!()
    await tick()
    f.alarms.retry!()
    await tick()
    assert.deepEqual(f.writes, [543, 293, 2043])
    f.take()(2.043, 4)
    await tick()
    const edge = [543, 293, 2043, 43], retry = f.alarms.retry!, stale = f.pending.values().next().value!
    assert.deepEqual(f.writes, edge)
    assert.equal(copies, 0)
    if (mode === 'resume') {
      paused = true
      page.visibilityState = 'hidden'
      retry()
      paused = false
      retries.resume()
      assert.deepEqual(f.writes, edge)
      page.visibilityState = 'visible'
      page.dispatchEvent(new Event('visibilitychange'))
    }
    if (mode === 'gap') f.state.seekable = { ...stopped.seekable, start: () => .03 }
    if (mode === 'late') f.take()(.043, 5)
    if (mode === 'close') f.abort.abort()
    retired = mode === 'retired'
    retry()
    if (mode === 'retired') await assert.rejects(done, /superseded/)
    else if (mode === 'close') await assert.rejects(done, /cancelled/)
    else if (mode === 'late') {
      assert.equal((await done).metadata.presentedFrames, 5)
      assert.deepEqual(f.writes, [...edge, 0])
    } else {
      await tick()
      if (mode === 'gap') {
        f.abort.abort()
        await assert.rejects(done, /cancelled/)
      } else {
        retry()
        assert.deepEqual(f.writes, [...edge, 543])
        assert.equal(f.alarms.retry, undefined)
        stale(performance.now(), { mediaTime: .043, presentedFrames: 99, presentationTime: performance.now() } as VideoFrameCallbackMetadata)
        f.take()(.043, 4)
        f.take()(1.043, 5)
        f.take()(.043, 5)
        const invalid = f.pending.values().next().value!
        f.pending.clear()
        invalid(performance.now(), { mediaTime: .043, presentedFrames: 6, presentationTime: NaN } as VideoFrameCallbackMetadata)
        f.take()(.043, 6)
        assert.equal(copies, 0)
        if (mode === 'silent') {
          f.abort.abort()
          await assert.rejects(done, /cancelled/)
        } else {
          if (mode === 'lost-range') f.state.seekable = { ...stopped.seekable, start: () => .03 }
          f.take()(.043, 7)
          if (mode === 'lost-range') await assert.rejects(done, /seekable audio lead-in/)
          else if (mode === 'drift') await assert.rejects(done, /changed the opening picture/)
          else assert.equal((await done).metadata.presentedFrames, 7)
        }
        assert.deepEqual(f.writes, [...edge, 543, ...(copies ? [position] : [])])
      }
    }
    if (['gap', 'retired', 'close'].includes(mode)) assert.deepEqual(f.writes, edge)
    assert.equal(copies, ['rewind', 'resume', 'late', 'drift'].includes(mode) ? 2 : 0)
    f.released(3)
  }
})

test('a parked 12 fps AAC graph retries a stalled zero without extending the deadline or publishing a neighbour', async () => {
  for (const mode of ['submitted', 'absent', 'timeout', 'abort', 'hidden', 'retired', 'detached', 'final-timeout'] as const) {
    const f = decoder()
    f.state.currentTime = .125
    f.state.duration = 6
    const target = privateSampleTarget(f.video, bilingual, 0, f.schedule, openingVisit(f, () => mode !== 'retired'))
    const done = waitForClockPresentation(f.video, 0, 2, f.abort.signal, () => {}, async time => {
      assert.equal(f.pending.size, 1)
      f.writes.push(time)
      f.state.currentTime = time / 1000
    }, expired => {
      assert.equal(f.alarms.expire, undefined)
      f.alarms.expire = expired
      return () => { delete f.alarms.expire }
    }, frame => f.observed.push(frame.mediaTime), undefined, target, undefined, f.watch)
    await tick()
    const expire = f.alarms.expire!
    f.take()(1 / 12, 3)
    f.alarms.retry!()
    await tick()
    assert.deepEqual(f.writes, [0, 1000 / 24])
    if (mode === 'hidden') f.state.ownerDocument.visibilityState = 'hidden'
    if (mode === 'detached') f.state.isConnected = false
    const late = f.alarms.retry!
    late()
    await tick()
    assert.equal(f.alarms.expire, expire)
    if (mode === 'hidden' || mode === 'retired' || mode === 'detached') {
      assert.equal(f.writes.length, 2)
      f.take()(0, 4)
      await done
    } else {
      assert.equal(f.writes.length, 3)
      assert(Math.abs(f.writes[2]! - 2500 / 12) < 1e-8)
      const finish = f.alarms.neighbour!
      if (mode === 'timeout' || mode === 'abort') {
        const stale = f.pending.values().next().value!
        const rejected = assert.rejects(done, mode === 'abort' ? /cancelled/ : /timed out/)
        if (mode === 'abort') f.abort.abort()
        else expire()
        await rejected
        finish()
        stale(performance.now(), { mediaTime: 2 / 12, presentedFrames: 4 } as VideoFrameCallbackMetadata)
        await tick()
        assert.equal(f.writes.length, 3)
        assert.deepEqual(f.observed, [])
      } else {
        if (mode === 'absent') finish()
        else f.take()(2 / 12, 4)
        await tick()
        assert.equal(f.writes[3], 0)
        assert.equal(f.alarms.retry, undefined)
        f.take()(2 / 12, 5)
        f.take()(0, 5)
        assert.deepEqual(f.observed, [])
        if (mode === 'final-timeout') {
          const rejected = assert.rejects(done, /timed out/)
          expire()
          await rejected
          assert.equal(f.writes.length, 4)
        } else {
          f.take()(0, 6)
          await done
        }
      }
    }
    late()
    assert.deepEqual(f.observed, mode === 'timeout' || mode === 'abort' || mode === 'final-timeout' ? [] : [0])
    f.released(2)
  }
})
