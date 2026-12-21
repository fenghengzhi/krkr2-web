import assert from 'node:assert/strict'
import test from 'node:test'
import { canReplayLayerZero, pausedOpeningPosition, pausedSeekLeadIn, replayPausedSample, scheduleVisibleSeekRetry,
  rewindPreparedOpening, seekPausedOpening, VideoSeekRetries } from '../../src/backends/video/browser/paused-seek.ts'
import { frameRetryTarget, pausedSeekExcursion, pausedVisibleRetry, positionPresentationTarget,
  VideoSampleHistory, waitForClockPresentation } from '../../src/backends/video/browser/clock-seek.ts'
import type { VideoTimeline } from '../../src/engine/ports/video.ts'

const timeline: VideoTimeline = { times: Array.from({ length: 60 }, (_, i) => i * 100),
  frameDuration: 100, videoStreams: 2, audioStreams: 2, duration: 6000 }
const ranges = { length: 1, start: () => 0, end: () => 6 }
const stopped = { currentTime: 3, paused: true, seeking: false, readyState: 4, duration: 6, seekable: ranges }
const tick = () => new Promise<void>(resolve => setImmediate(resolve))
const metadata = (mediaTime: number, presentedFrames: number) =>
  ({ mediaTime, presentedFrames, presentationTime: performance.now() } as VideoFrameCallbackMetadata)

test('a paused seek retry survives either resume order but cannot outlive its caller', () => {
  for (const mode of ['page-first', 'game-first', 'cancel-hidden', 'cancel-scheduled', 'active']) {
    const page = Object.assign(new EventTarget(), { visibilityState: mode === 'active' ? 'visible' : 'hidden' })
    let paused = mode !== 'active', runs = 0, stopped = 0, fired!: () => void
    const retries = new VideoSeekRetries(() => paused)
    const revoke = retries.schedule(page as unknown as Document, run => {
      fired = run
      return () => { stopped++ }
    }, () => { runs++ })
    if (mode === 'cancel-scheduled') revoke()
    fired()
    assert.equal(runs, mode === 'active' ? 1 : 0)
    if (mode === 'cancel-hidden') revoke()
    if (mode === 'page-first') {
      page.visibilityState = 'visible'
      page.dispatchEvent(new Event('visibilitychange'))
      assert.equal(runs, 0)
    }
    paused = false
    retries.resume()
    if (mode === 'game-first') assert.equal(runs, 0)
    page.visibilityState = 'visible'
    page.dispatchEvent(new Event('visibilitychange'))
    retries.resume()
    fired()
    revoke()
    assert.equal(runs, mode.startsWith('cancel') ? 0 : 1, mode)
    assert.equal(stopped, 1)
  }
})
const first = 982 / 90 // 982 ticks on the 90 kHz clock of the Video CD conversion
const opening: VideoTimeline = { times: Array.from({ length: 100 }, (_, i) => first + i * 40),
  duration: first + 4000, frameDuration: 40, videoStreams: 1, audioStreams: 1 }

test('returning to the sound before picture zero requires two clocks in the same continuous range', () => {
  const video = { ...stopped, currentTime: 2 }
  for (const position of [0, 3, 10])
    assert(Math.abs(pausedOpeningPosition(video, opening, position)! - (first + 20)) < 1e-9)
  assert.equal(pausedOpeningPosition(video, { ...opening, times: [43, 1043, 2043] }, 20), 543)
  for (const position of [first - .0001, first, first + 1, 2000, -1, NaN, Infinity])
    assert.equal(pausedOpeningPosition(video, opening, position), undefined)
  for (const change of [{ paused: false }, { seeking: true }, { currentTime: 0 }, { currentTime: .023 },
    { currentTime: NaN }, { duration: Infinity }, { readyState: 1 }, { seekable: { ...ranges, length: 0 } },
    { seekable: { ...ranges, start: () => first / 1000 } }, { seekable: { ...ranges, end: () => .02 } },
    { seekable: { length: 2, start: (i: number) => i ? .012 : 0, end: (i: number) => i ? 4 : .011 } }])
    assert.equal(pausedOpeningPosition({ ...video, ...change }, opening, 0), undefined)
  for (const times of [[], [first], [0, 40], [first, first], [first, first + .001], [first, 4900], [NaN, 40]])
    assert.equal(pausedOpeningPosition(video, { ...opening, times }, 0), undefined)
})

test('only a confirmed Layer Prepare can start a silent return inside the first picture', () => {
  const movie = { ...opening, times: [43, 83, 123] }
  for (const time of [.043, .044495, .053, .0829]) {
    const video = { ...stopped, currentTime: time }
    assert.equal(pausedOpeningPosition(video, movie, 0, 43), 63)
    for (const pts of [undefined, 0, 44, 83, NaN])
      assert.equal(pausedOpeningPosition(video, movie, 0, pts), undefined)
  }
  const partial = { ...stopped, currentTime: .08, seekable: { ...ranges, end: () => .07 } }
  assert.equal(pausedOpeningPosition(partial, movie, 0, 43), undefined)
  for (const time of [0, .02, .0429, .0829999])
    assert.equal(pausedOpeningPosition({ ...stopped, currentTime: time }, movie, 0, 43), undefined)
})

test('a prepared Layer keeps its opening at sound zero or needs a newer real first frame', async () => {
  const movie = { ...opening, times: [43, 83, 123] }
  for (const mode of ['held', 'identical-next', 'pixel-drift', 'twice', 'double-shift', 'gap', 'cancel'] as const) {
    const writes: number[] = [], callbacks = new Map<number, VideoFrameRequestCallback>(), abort = new AbortController()
    let handle = 0, copies = 0, expire: (() => void) | undefined, retired: VideoFrameRequestCallback | undefined
    const video = { ...stopped, currentTime: .053,
      requestVideoFrameCallback(fn: VideoFrameRequestCallback) { callbacks.set(++handle, fn); return handle },
      cancelVideoFrameCallback(id: number) { callbacks.delete(id) } }
    const submit = (time: number, count: number) => {
      const callback = callbacks.get(handle)!
      assert(callback)
      callbacks.delete(handle)
      callback(performance.now(), metadata(time, count))
    }
    const result = rewindPreparedOpening(video as unknown as HTMLVideoElement, {
      timeline: movie, middle: 63, position: 0, previousFrames: 7, signal: abort.signal, current() {},
      async seek(time) {
        writes.push(time)
        video.currentTime = time / 1000
        if (writes.length === 3 && mode === 'double-shift') submit(.083, 10)
        if (writes.length !== 1) return
        retired = callbacks.get(handle)
        assert(retired, 'register before restoring zero')
        if (mode === 'identical-next' || mode === 'twice' || mode === 'double-shift' || mode === 'gap') submit(.083, 8)
        if (mode === 'gap') video.seekable = { ...ranges, end: () => .04 }
      },
      capture() {
        copies++
        const changed = copies === 2 && (mode === 'pixel-drift' || mode === 'cancel') || copies === 4 && mode === 'twice'
        return Uint8Array.of(9, 7, 3, 255, 1, 2, 3, changed ? 254 : 255)
      },
    }, (run, delay) => {
      assert.equal(delay, 100)
      expire = run
      return () => { expire = undefined }
    })
    if (mode === 'held') {
      assert.deepEqual(await result, { retainedFrames: 7 })
    } else if (mode === 'gap') {
      await assert.rejects(result, /lost the seekable audio lead-in/)
    } else {
      await tick()
      if (mode === 'cancel' || mode === 'pixel-drift') {
        assert(expire)
        if (mode === 'cancel') abort.abort()
        else expire()
      }
      if (mode === 'cancel') await assert.rejects(result, /cancelled/)
      else {
        await tick()
        assert.deepEqual(writes, [0, 63])
        retired!(performance.now(), metadata(.043, 90))
        submit(.043, mode === 'pixel-drift' ? 7 : 8)
        assert.equal(copies, 2, 'the displaced or previous count cannot prove the opening')
        submit(.043, 9)
        if (mode === 'twice') await assert.rejects(result, /changed the opening picture/)
        else if (mode === 'double-shift') await assert.rejects(result, /displaced the recovered opening picture/)
        else {
          const restored = await result
          assert.equal(restored.submitted?.presentedFrames, 9)
          assert.equal(restored.retainedFrames, 9)
        }
      }
    }
    const retried = mode === 'identical-next' || mode === 'pixel-drift' || mode === 'twice' || mode === 'double-shift'
    assert.deepEqual(writes, retried ? [0, 63, 0] : [0])
    assert.equal(copies, retried ? 4 : 2)
    assert.equal(expire, undefined)
    assert.equal(callbacks.size, 0)
  }
})

test('a Video CD rewind requires the new first picture, exact sound clock and all channels after the return', async () => {
  for (const mode of ['success', 'interior', 'changed', 'empty', 'clock', 'closed', 'return-cancelled', 'superseded'] as const) {
    const writes: number[] = [], tasks = new Map<number, VideoFrameRequestCallback>(), abort = new AbortController()
    let serial = 0, captures = 0, retired = false
    const position = mode === 'interior' ? 5 : 0
    const video = { ...stopped, currentTime: 2,
      requestVideoFrameCallback(fn: VideoFrameRequestCallback) { tasks.set(++serial, fn); return serial },
      cancelVideoFrameCallback(handle: number) { tasks.delete(handle) } }
    const middle = pausedOpeningPosition(video, opening, position)!
    const send = (milliseconds: number, count: number) => {
      const job = tasks.get(serial)!
      tasks.delete(serial)
      job(performance.now(), metadata(milliseconds / 1000, count))
    }
    const result = seekPausedOpening(video as unknown as HTMLVideoElement, {
      position, middle, timeline: opening, previousFrames: 4, signal: abort.signal,
      current() { if (retired) throw new Error('Superseded') },
      async seek(time) {
        assert.equal(tasks.size, writes.length ? 0 : 1)
        writes.push(time)
        video.currentTime = time / 1000
        if (time !== position) return
        if (mode === 'return-cancelled') abort.abort()
        if (mode === 'clock') video.currentTime += .001
        if (mode === 'superseded') retired = true
      },
      capture() {
        captures++
        return mode === 'empty' ? new Uint8Array(8) :
          Uint8Array.of(0, 2, 3, 255, 5, 7, 9, mode === 'changed' && captures > 1 ? 254 : 255)
      },
    })
    await tick()
    assert.deepEqual(writes, [middle])
    send(first + 1960, 5) // 1.970911 s was the last image at 2 seconds.
    send(first + 40, 6)
    send(first, 4)
    assert.equal(captures, 0)
    assert.equal(tasks.size, 1)
    if (mode === 'closed') {
      const late = tasks.get(serial)!
      abort.abort()
      late(performance.now(), metadata(first / 1000, 9))
      await assert.rejects(result, /cancelled/)
      assert.equal(captures, 0)
    } else {
      send(mode === 'interior' ? middle : first, 7)
      if (mode === 'success' || mode === 'interior') {
        const { metadata, pixels } = await result
        assert.equal(metadata.presentedFrames, 7)
        assert.deepEqual(pixels, Uint8Array.of(0, 2, 3, 255, 5, 7, 9, 255))
        assert.equal(video.currentTime, position / 1000)
        assert.equal(captures, 2)
      } else await assert.rejects(result, mode === 'changed' ? /changed the opening picture/ :
        mode === 'empty' ? /readable opening/ : mode === 'superseded' ? /Superseded/ : /opening clock/)
      assert.deepEqual(writes, mode === 'empty' ? [middle] : [middle, position])
    }
    assert.equal(tasks.size, 0)
    assert(video.paused)
  }
})

test('a paused 3 s seek can only replay from an earlier sample in the same seekable range', () => {
  assert.equal(pausedSeekLeadIn(stopped, timeline, 3000), 2800)
  assert.equal(pausedSeekLeadIn({ ...stopped, seekable: { ...ranges, start: () => 2.95 } }, timeline, 3000), 2950)
  for (const change of [{ paused: false }, { currentTime: NaN }, { currentTime: 2.9 }, { seeking: true },
    { readyState: 1 }, { duration: 3 }, { seekable: { ...ranges, length: 0 } }, { seekable: { ...ranges, start: () => 3 } },
    { seekable: { length: 2, start: (i: number) => i ? 3.01 : 0, end: (i: number) => i ? 6 : 2.99 } }])
    assert.equal(pausedSeekLeadIn({ ...stopped, ...change }, timeline, 3000), undefined)
  for (const position of [0, 2995, 3010, 6000, NaN, Infinity])
    assert.equal(pausedSeekLeadIn({ ...stopped, currentTime: position / 1000 }, timeline, position), undefined)
  for (const times of [[0, 3000, 3000, 3100], [3000, 3100], []])
    assert.equal(pausedSeekLeadIn(stopped, { ...timeline, times }, 3000), undefined)
})

test('a Layer can approach the indexed picture containing its clock without crossing an edit or an ambiguous boundary', () => {
  const edited = { ...timeline, times: [5.333333, 45.333333, 85.333333, 125.333333, 165.333333, 205.333333, 245.333333],
    frameDuration: 40, duration: 285.333333 }
  const source = { ...stopped, currentTime: .24 }
  assert.equal(pausedSeekLeadIn(source, edited, 240), undefined)
  assert.equal(pausedSeekLeadIn(source, edited, 240, true), 5.334)
  assert.equal(pausedSeekLeadIn({ ...source, seekable: { ...ranges, start: () => .17 } }, edited, 240, true), 170)
  for (const seekable of [{ ...ranges, start: () => .21 }, { ...ranges, end: () => .23 },
    { length: 2, start: (i: number) => i ? .21 : 0, end: (i: number) => i ? 6 : .208 }])
    assert.equal(pausedSeekLeadIn({ ...source, seekable }, edited, 240, true), undefined)
  for (const position of [0, 5.333333, 205.333, 245.333, 285.333333, NaN])
    assert.equal(pausedSeekLeadIn({ ...source, currentTime: position / 1000 }, edited, position, true), undefined)
  const inherited = { ...timeline, times: [1000 / 6, 250, 1000 / 3, 1250 / 3, 500, 1750 / 3] }
  assert.equal(pausedSeekLeadIn({ ...source, currentTime: .5 }, inherited, 500, true), 300)
  assert.equal(pausedSeekLeadIn(source, { ...edited, times: [0, 205, 205, 245] }, 240, true), undefined)
})

function fixture(fault?: 'deny' | 'changed' | 'empty' | 'clock', layer = false, zero = false) {
  const position = zero ? 0 : layer ? 3025 : 3000, neighbour = zero ? 100 : 2900
  const callbacks = new Map<number, VideoFrameRequestCallback>(), submissions: number[] = [], writes: number[] = []
  const deadlines = new Map<number, () => void>(), controller = new AbortController()
  let serial = 0, plays = 0, reads = 0, watching = 0, refreshes = 0
  const video = Object.assign(new EventTarget(), stopped, {
    async play() {
      if (fault === 'deny') throw new DOMException('Policy', 'NotAllowedError')
      plays++
      video.paused = false
    },
    pause() {
      if (!video.paused) {
        video.paused = true
        video.dispatchEvent(new Event('pause'))
      }
    },
    requestVideoFrameCallback(callback: VideoFrameRequestCallback) { callbacks.set(++serial, callback); return serial },
    cancelVideoFrameCallback(handle: number) { callbacks.delete(handle) },
  })
  const frame = (seconds: number, count: number, clock = seconds + .003, at = performance.now()) => {
    const send = callbacks.get(serial)
    assert(send)
    callbacks.delete(serial)
    video.currentTime = clock
    send(performance.now(), { ...metadata(seconds, count), presentationTime: at })
  }
  const schedule = (callback: () => void, delay: number) => {
    deadlines.set(delay, callback)
    return () => { if (deadlines.get(delay) === callback) deadlines.delete(delay) }
  }
  const fire = (delay: number) => {
    const task = deadlines.get(delay)
    assert(task, 'missing scheduled action at ' + delay)
    deadlines.delete(delay)
    task()
  }
  const seek = async (milliseconds: number) => {
    writes.push(milliseconds)
    video.currentTime = milliseconds / 1000 + (fault === 'clock' && writes.length === (layer ? 5 : 4) ? .1 : 0)
  }
  let replay: ReturnType<typeof replayPausedSample> | undefined
  const element = video as unknown as HTMLVideoElement
  const target = positionPresentationTarget(timeline, position)
  const wait = waitForClockPresentation(element, position, 1, controller.signal, () => {}, seek,
    expired => schedule(expired, 15000), record => submissions.push(record.mediaTime), undefined, target,
    { schedule: callback => schedule(callback, 1000), alternate: () => layer ? neighbour : 3000, contains: target.contains,
      replay(previousFrames, signal) {
        const start = layer && position === 0 && canReplayLayerZero(video, timeline)
          ? 0 : pausedSeekLeadIn(video, timeline, position, layer)
        assert.equal(start, zero ? 0 : 2800)
        replay = replayPausedSample(element, { start, position, useInterval: layer, previousFrames, signal, schedule, timeline,
          watchRefresh() {
            assert.equal(watching++, 0)
            refreshes++
            return () => { assert.equal(--watching, 0) }
          },
          current() {}, seek, capture() {
            reads++
            return fault === 'empty' ? new Uint8Array(8) :
              Uint8Array.of(0, 1, 2, 255, 3, 4, 5, fault === 'changed' && reads > 1 ? 254 : 255)
          } })
        return replay.result
      } })
  const recover = async () => {
    await tick()
    const retired = callbacks.get(1)!
    fire(1000)
    await tick()
    const repeated = callbacks.get(2)!
    assert.deepEqual(writes, layer ? [position, neighbour, position] : [3000, 3000])
    fire(1000)
    await tick()
    retired(performance.now(), metadata(3, 96))
    repeated(performance.now(), metadata(3, 97))
    assert.deepEqual(submissions, [])
  }
  return { wait, callbacks, deadlines, video, submissions, writes, frame, recover, controller, fire,
    replay: () => replay!, plays: () => plays, reads: () => reads,
    refresh: () => ({ watching, refreshes }) }
}

test('a Layer can only replay clock zero when its complete first interval is indexed and addressable', () => {
  const zero = { ...stopped, currentTime: 0 }
  assert(canReplayLayerZero(zero, timeline))
  for (const times of [[1, 100], [0, 0, 100], [0, 100, 100], [0], [0, 6000]])
    assert(!canReplayLayerZero(zero, { ...timeline, times }))
  for (const change of [{ currentTime: .000001 }, { duration: .1 }, { duration: Infinity }, { seeking: true },
    { paused: false }, { readyState: 1 }, { seekable: { ...ranges, length: 0 } },
    { seekable: { ...ranges, start: () => .001 } }, { seekable: { ...ranges, end: () => .099 } }])
    assert(!canReplayLayerZero({ ...zero, ...change }, timeline))
})

test('a stalled Layer rewind needs a fresh first submission, even if moving playback skips picture zero', async () => {
  for (const mode of ['first', 'skipped', 'changed', 'cancel', 'missing'] as const) {
    const f = fixture(mode === 'changed' ? 'changed' : undefined, true, true)
    const failure = mode === 'changed' ? /changed the submitted picture/ : mode === 'cancel' ? /cancelled/ :
      mode === 'missing' ? /did not present/ : undefined
    const result = failure ? assert.rejects(f.wait, failure) : f.wait
    await f.recover()
    const limit = f.deadlines.get(2000)
    assert(limit)
    assert.deepEqual(f.writes, [0, 100, 0, 0])
    if (mode !== 'first') {
      f.frame(.1, 3)
      f.frame(0, 3)
      f.frame(.1, 4)
      assert.equal(f.deadlines.get(2000), limit)
      assert.deepEqual(f.writes, [0, 100, 0, 0, 0])
    }
    assert.equal(f.reads(), 0)
    if (mode === 'cancel') f.controller.abort()
    else if (mode === 'missing') f.fire(2000)
    else f.frame(0, 5)
    await result
    assert.deepEqual(f.submissions, failure ? [] : [0])
    if (!failure) {
      assert.equal(f.video.currentTime, 0)
      assert.equal(f.reads(), 2)
    }
    assert(f.video.paused)
    assert.equal(f.callbacks.size + f.deadlines.size, 0)
  }
})

test('a Layer with two missing submissions plays through its target then restores the original interior clock', async () => {
  for (const outcome of ['success', 'changed', 'clock', 'cancel', 'deadline'] as const) {
    const f = fixture(outcome === 'changed' || outcome === 'clock' ? outcome : undefined, true)
    const failed = outcome === 'success' ? undefined : assert.rejects(f.wait, outcome === 'changed' ? /changed the submitted picture/
      : outcome === 'clock' ? /restore the requested clock/ : outcome === 'cancel' ? /cancelled/ : /presentation timed out/)
    await f.recover()
    assert.equal(f.plays(), 1)
    assert.deepEqual(f.writes, [3025, 2900, 3025, 2800])
    f.frame(2.9, 3)
    f.frame(3.025, 4) // Merely reporting the requested clock is insufficient during playback.
    f.frame(3, 4)
    assert.equal(f.reads(), 0)
    if (outcome === 'cancel') f.replay().cancel()
    else if (outcome === 'deadline') f.fire(15000)
    else f.frame(3, 5)
    await (failed ?? f.wait)
    assert.deepEqual(f.submissions, failed ? [] : [3])
    if (!failed) {
      assert.equal(f.reads(), 2)
      assert.equal(f.video.currentTime, 3.025)
      assert.deepEqual(f.writes, [3025, 2900, 3025, 2800, 3025])
    }
    assert(f.video.paused)
    assert.equal(f.callbacks.size + f.deadlines.size, 0)
  }
})

test('two missing 3 s submissions require a fresh indexed target and exact picture after stopping', async () => {
  const f = fixture()
  await f.recover()
  assert.equal(f.plays(), 1)
  assert.deepEqual(f.writes, [3000, 3000, 2800])
  f.frame(2.9, 4)
  f.frame(3, 4) // Replayed counter
  f.frame(3.01, 5) // Inside the interval but not its PTS
  f.frame(3.1, 6)
  assert.equal(f.reads(), 0)
  assert.deepEqual(f.submissions, [])
  f.frame(3, 7)
  await f.wait
  assert.equal(f.reads(), 2)
  assert.deepEqual(f.writes, [3000, 3000, 2800, 3000])
  assert.deepEqual(f.submissions, [3])
  assert.equal(f.video.currentTime, 3)
  assert(f.video.paused)
  assert.equal(f.callbacks.size + f.deadlines.size, 0)
})

test('an ordinary paused seek or its in-place repeat never starts muted playback', async () => {
  for (const retry of [false, true]) {
    const f = fixture()
    await tick()
    if (retry) { f.fire(1000); await tick() }
    const callback = [...f.callbacks.values()][0]!
    f.callbacks.clear()
    callback(performance.now(), metadata(3, 2))
    await f.wait
    assert.equal(f.plays(), 0)
    assert.equal(f.deadlines.size, 0)
    assert.deepEqual(f.submissions, [3])
  }
})

test('an early real callback waits for the image, and its deferred read is cancelled on close', async () => {
  for (const close of [false, true]) {
    const f = fixture()
    await f.recover()
    f.frame(3, 3, 2.972, 0) // Stale observation of a previous seek
    assert.equal(f.deadlines.has(8), false)
    f.frame(3, 4, 2.979)
    f.fire(8)
    const delayed = f.deadlines.get(8)
    assert(delayed)
    assert.equal(f.reads(), 0)
    if (close) {
      f.controller.abort()
      await assert.rejects(f.wait, /cancelled/)
      delayed()
      assert.equal(f.reads(), 0)
      assert.deepEqual(f.submissions, [])
    } else {
      f.video.currentTime = 3.002
      f.fire(8)
      await f.wait
      assert.equal(f.reads(), 2)
      assert.deepEqual(f.submissions, [3])
    }
    assert.equal(f.deadlines.size + f.callbacks.size, 0)
  }
})

test('page suspension cancels the private callback and a resume cannot accept its late delivery', async () => {
  const f = fixture()
  await f.recover()
  const old = [...f.callbacks.values()][0]!
  assert.deepEqual(f.refresh(), { watching: 1, refreshes: 1 })
  f.replay().suspend()
  assert(f.video.paused)
  assert.equal(f.callbacks.size, 0)
  assert.deepEqual(f.refresh(), { watching: 0, refreshes: 1 })
  f.replay().resume()
  await tick()
  old(performance.now(), metadata(3, 99))
  assert.deepEqual(f.refresh(), { watching: 1, refreshes: 2 })
  assert.equal(f.plays(), 2)
  assert.deepEqual(f.submissions, [])
  f.frame(3, 3)
  await f.wait
  assert.deepEqual(f.writes, [3000, 3000, 2800, 2800, 3000])
  assert.deepEqual(f.refresh(), { watching: 0, refreshes: 2 })
  assert.equal(f.deadlines.size + f.callbacks.size, 0)
})

test('cancellation, original deadline, muted playback limit, policy denial and image or clock mismatch cannot publish a frame', async () => {
  for (const [mode, reason] of [['cancel', /cancelled/], ['close', /cancelled/], ['deadline', /presentation timed out/],
    ['stalled', /did not present/], ['deny', /Policy/], ['changed', /changed the submitted picture/],
    ['empty', /no readable image/], ['clock', /restore the requested clock/]] as const) {
    const f = fixture(mode === 'deny' || mode === 'changed' || mode === 'empty' || mode === 'clock' ? mode : undefined)
    const failed = assert.rejects(f.wait, reason)
    await f.recover()
    const stale = [...f.callbacks.values()][0]
    if (mode === 'cancel') f.replay().cancel()
    else if (mode === 'close') f.controller.abort()
    else if (mode === 'deadline') f.fire(15000)
    else if (mode === 'stalled') f.fire(2000)
    else if (mode !== 'deny') f.frame(3, 7)
    await failed
    stale?.(performance.now(), metadata(3, 99))
    assert.equal(f.refresh().watching, 0)
    assert.equal(f.deadlines.size + f.callbacks.size, 0)
    assert.deepEqual(f.submissions, [])
    assert(f.video.paused)
  }
})

test('Layer frame 10 after switching languages can return from the 2/3 s private picture only on a fresh counter',
  { timeout: 10000 }, async () => {
    const movie = { ...timeline, times: Array.from({ length: 72 }, (_, i) => (i + 2) * 1000 / 12),
      frameDuration: 1000 / 12, duration: 74000 / 12 }
    const position = 833.3333, target = frameRetryTarget(movie, position, true)
    for (const outcome of ['earlier', 'rounded', 'cancel'] as const) {
      const writes: number[] = [], published: number[] = [], controller = new AbortController(),
        callbacks = new Map<number, VideoFrameRequestCallback>(), history = new VideoSampleHistory(72)
      let id = 0, retry!: () => void
      const video = { ...stopped, currentTime: 1.453332, duration: movie.duration / 1000,
        seekable: { ...ranges, start: () => .166667, end: () => 6.166666 },
        requestVideoFrameCallback(fn: VideoFrameRequestCallback) { callbacks.set(++id, fn); return id },
        cancelVideoFrameCallback(handle: number) { callbacks.delete(handle) } }
      const send = (time: number, count: number, stale = false) => {
        const callback = callbacks.get(id)!
        callbacks.delete(id)
        const frame = metadata(time, count)
        callback(performance.now(), stale ? { ...frame, presentationTime: -1 } : frame)
      }
      const pending = waitForClockPresentation(video, position, 20, controller.signal, () => {},
        async time => { writes.push(time); video.currentTime = time / 1000 }, undefined,
        event => published.push(event.mediaTime), undefined, undefined, {
          schedule(fn, delay) { if (!delay) retry = fn; return () => {} },
          alternate: () => pausedSeekExcursion(video, movie, position), excursion: { timeline: movie, history },
          contains: target.contains,
        })
      try {
        await tick()
        const retired = callbacks.get(id)!
        retry()
        await tick()
        assert.deepEqual(writes, [position, movie.times[6]])
        send(.666667, 21)
        await tick()
        assert(history.has(6))
        assert.deepEqual(writes, [position, movie.times[6], position])
        retired(performance.now(), metadata(.833333, 99))
        send(.833333, 21) // repeated counter
        send(.666667, 22) // private picture
        send(.833333, 23, true)
        send(.833333, 23)
        assert.deepEqual(published, [])
        assert.equal(video.currentTime, position / 1000)
        if (outcome === 'cancel') {
          const late = callbacks.get(id)!
          controller.abort()
          await assert.rejects(pending, /cancelled/)
          late(performance.now(), metadata(.833333, 24))
          assert.deepEqual(published, [])
        } else {
          const pts = outcome === 'earlier' ? .75 : .833333
          send(pts, 24)
          await pending
          assert.deepEqual(published, [pts])
        }
        assert.equal(callbacks.size, 0)
      } finally { controller.abort(); await pending.catch(() => {}) }
    }
  })

for (const [codec, firstTime, neighbour, target] of [['WMV1', 43, 923, 963], ['VC-1', 40, 960, 1000]] as const)
  test(codec + ': seeking back from a neighbouring frame waits for its private submission and a fresh target',
    { timeout: 15000 }, async () => {
      const times = Array.from({ length: 100 }, (_, i) => firstTime + i * 40)
      if (codec === 'VC-1') times[99] = 3980
      const movie: VideoTimeline = { times, frameDuration: 40, duration: codec === 'WMV1' ? 4043 : 4020,
        videoStreams: 1, audioStreams: 1 }
      for (const mode of ['late', 'during-seek', 'missing', 'cancel', 'deadline', 'retire', 'failed'] as const) {
        const writes: number[] = [], published: number[] = [], controller = new AbortController()
        const callbacks = new Map<number, VideoFrameRequestCallback>(), timers = new Map<number, () => void>()
        const history = new VideoSampleHistory(100)
        let id = 0, retired = false
        const video = { ...stopped, currentTime: 0, duration: movie.duration / 1000,
          seekable: { ...ranges, end: () => movie.duration / 1000 },
          requestVideoFrameCallback(fn: VideoFrameRequestCallback) { callbacks.set(++id, fn); return id },
          cancelVideoFrameCallback(handle: number) { callbacks.delete(handle) } }
        const schedule = (fn: () => void, delay = 1000) => {
          assert(!timers.has(delay))
          timers.set(delay, fn)
          return () => { timers.delete(delay) }
        }
        const fire = (delay: number) => {
          const fn = timers.get(delay)
          assert(fn, 'Expected a timer at ' + delay)
          timers.delete(delay)
          fn()
        }
        const send = (time: number, serial: number) => {
          const callback = callbacks.get(id)
          assert(callback, 'Expected a callback in ' + mode)
          callbacks.delete(id)
          callback(performance.now(), metadata(time / 1000, serial))
        }
        const expected = positionPresentationTarget(movie, 1000)
        const pending = waitForClockPresentation(video as unknown as HTMLVideoElement, 1000, 1, controller.signal,
          () => { if (retired) throw new Error('superseded') },
          async position => {
            writes.push(position)
            video.currentTime = position / 1000
            if (position !== neighbour) return
            assert.equal(callbacks.size, 1, 'Arm the private callback before entering the adjacent sample')
            if (mode === 'failed') throw new Error('failed seek')
            if (mode === 'during-seek') send(neighbour, 2)
          }, expire => schedule(expire, 15000), data => published.push(data.mediaTime),
          undefined, undefined, { schedule, excursion: { timeline: movie, history },
            alternate: () => pausedSeekExcursion(video, movie, 1000), contains: expected.contains })
        const failure = mode === 'cancel' ? /cancelled/ : mode === 'deadline' ? /timed out/ :
          mode === 'retire' ? /superseded/ : mode === 'failed' ? /failed seek/ : undefined
        const rejected = failure && assert.rejects(pending, failure)
        try {
          await tick()
          const expiredFirst = callbacks.get(id)!
          fire(1000)
          await tick()
          expiredFirst(performance.now(), metadata(target / 1000, 95))
          assert.deepEqual(published, [])
          if (mode !== 'during-seek') assert.deepEqual(writes, [1000, neighbour])
          const late = callbacks.get(id)
          if (mode === 'cancel') controller.abort()
          else if (mode === 'deadline') fire(15000)
          else if (mode === 'retire') { retired = true; send(neighbour, 2) }
          else if (mode === 'missing') fire(100)
          else if (mode === 'late') {
            send(neighbour, 1) // stale counter
            send(firstTime, 2) // fresh counter for another sample
            await tick()
            assert.deepEqual(writes, [1000, neighbour])
            assert(timers.has(100) && timers.has(15000))
            send(neighbour, 3)
          }
          if (rejected) {
            await rejected
            assert.deepEqual(writes, [1000, neighbour])
            assert.deepEqual(published, [])
          } else {
            await tick()
            assert.deepEqual(writes, [1000, neighbour, 1000])
            assert.equal(history.has(times.indexOf(neighbour)), mode !== 'missing')
            assert(!timers.has(100) && timers.has(15000))
            if (mode === 'missing') late!(performance.now(), metadata(target / 1000, 94))
            send(target, mode === 'late' ? 3 : mode === 'missing' ? 1 : 2)
            send(neighbour, 4)
            send(target, 4) // same compositor counter as the late neighbouring picture
            assert.deepEqual(published, [], 'Neither a reused counter nor the intermediate picture may be shown')
            send(target, 5)
            await pending
            assert.equal(video.currentTime, 1)
            assert.deepEqual(published, [target / 1000])
          }
          assert.equal(timers.size + callbacks.size, 0, mode)
        } finally {
          controller.abort()
          await pending.catch(() => {})
        }
      }
    })

const variable: VideoTimeline = { ...timeline, times: [0, 1000 / 12, 250, 1000 / 3, 500],
  frameDuration: 1000 / 12, duration: 600 }
const requestedFrameTwo = 166.6666

test('an interior visible retry must keep a unique sample, original clock and continuous lead-in', () => {
  for (const position of [requestedFrameTwo, 167, 226.5, 420.25, 599.99]) {
    const video = { ...stopped, currentTime: position / 1000 }
    for (const target of [frameRetryTarget(variable, position), positionPresentationTarget(variable, position)]) {
      assert.equal(target.interiorClock, position)
      assert.equal(target.exact(position), false)
      assert.equal(pausedVisibleRetry(video, position, target), position)
      assert.equal(pausedVisibleRetry({ ...video, currentTime: 0 }, position, target), undefined)
      assert.equal(pausedVisibleRetry({ ...video, seeking: true }, position, target), undefined)
      assert.equal(pausedVisibleRetry({ ...video, paused: false }, position, target), undefined)
      assert.equal(pausedVisibleRetry({ ...video, readyState: 1 }, position, target), undefined)
      assert.equal(pausedVisibleRetry({ ...video, currentTime: (position + 1) / 1000 }, position + 1, target), undefined)
    }
  }
  const position = requestedFrameTwo, video = { ...stopped, currentTime: position / 1000 }
  assert.equal(pausedSeekLeadIn(video, variable, position, true), 0)
  assert.equal(pausedSeekLeadIn({ ...video, seekable: { length: 2, start: i => i === 0 ? 0 : .12,
    end: i => i === 0 ? .1 : .6 } }, variable, position, true), undefined)
  for (const clock of [-2, 0, 50, 1000 / 12 + .0005, 249.9995, 250, 599.9999, 600, Infinity, NaN])
    assert.equal(positionPresentationTarget(variable, clock).interiorClock, undefined)
  for (const presentationTime of [250, 711]) {
    const edited = { ...variable, videoTracks: [{ ...variable, width: 64, height: 48, id: 1,
      fragmentStarts: [{ decodeTime: position, presentationTime }] }] }
    assert.equal(pausedVisibleRetry(video, position, frameRetryTarget(edited, position)), undefined)
  }
  for (const times of [[0, 83, 83, 250], [0, 83, 750], [0, 83, NaN], []])
    assert.equal(pausedVisibleRetry(video, position, frameRetryTarget({ ...variable, times }, position)), undefined)
})

test('a visible VFR seek with no submission or a backdated repeat must reacquire picture 1 before returning frame 2', async t => {
  let now = 9978
  t.mock.method(performance, 'now', () => now)
  for (const mode of ['missing', 'seen', 'adjacent', 'time', 'resubmitted', 'cancel', 'changed', 'clock',
    'rounded', 'rounded-late', 'rounded-cancel'] as const) {
    const rounded = mode.startsWith('rounded')
    now = 9978
    const position = requestedFrameTwo, target = frameRetryTarget(variable, position), controller = new AbortController()
    const callbacks = new Map<number, VideoFrameRequestCallback>(), timers = new Map<number, () => void>()
    const writes: [number, boolean][] = [], published: number[] = [], watches: string[] = []
    const watching = new Set<string>()
    const watch = (phase: string) => {
      assert.equal(watching.size, 0)
      watches.push(phase)
      watching.add(phase)
      return () => { assert(watching.delete(phase)) }
    }
    let serial = 0, reads = 0, plays = 0
    const video = Object.assign(new EventTarget(), stopped, {
      currentTime: 0,
      requestVideoFrameCallback(call: VideoFrameRequestCallback) { callbacks.set(++serial, call); return serial },
      cancelVideoFrameCallback(handle: number) { callbacks.delete(handle) },
      async play() { plays++; video.paused = false },
      pause() {
        if (video.paused) return
        video.paused = true
        video.dispatchEvent(new Event('pause'))
      },
    })
    const element = video as unknown as HTMLVideoElement
    const schedule = (fn: () => void, delay = 1000) => {
      timers.set(delay, fn)
      return () => { if (timers.get(delay) === fn) timers.delete(delay) }
    }
    const advance = async () => {
      const next = timers.get(1000)
      assert(next)
      timers.delete(1000)
      next()
      await tick()
    }
    const seek = async (at: number, repeat = false) => {
      writes.push([at, repeat])
      video.currentTime = at / 1000 + (mode === 'clock' && reads ? .1 : 0)
    }
    const frame = (time: number, count: number, submitted = performance.now()) => {
      const callback = callbacks.get(serial)
      assert(callback)
      callbacks.delete(serial)
      callback(performance.now(), { ...metadata(time, count), presentationTime: submitted })
    }
    const outcome = waitForClockPresentation(element, position, 4, controller.signal, () => {}, seek,
      expired => schedule(expired, 15000), event => published.push(event.mediaTime),
      { timeline: variable, previousTime: 0, seenSamples: new Set([0, 1]) },
      mode === 'time' ? target : undefined, {
        schedule, contains: target.contains, interiorClock: target.interiorClock,
        alternate: () => pausedVisibleRetry(video, position, target),
        replay(previousFrames, signal) {
          const useInterval = target.interiorClock === position
          const start = pausedSeekLeadIn(video, variable, position, useInterval)
          assert.equal(start, 0)
          return replayPausedSample(element, { start, position, timeline: variable, previousFrames,
            useInterval, schedule, signal, watchRefresh: () => watch('moving'),
            current() {}, seek: at => seek(at), capture() {
              reads++
              return Uint8Array.of(255, 12, 0, 255, 0, 6, mode === 'changed' && reads === 2 ? 9 : 8, 255)
            } }).result
        },
      }, () => watch('settled-' + writes.length))
    const failure = mode === 'cancel' || mode === 'rounded-cancel' ? /cancelled/ : mode === 'changed' ? /changed the submitted picture/
      : mode === 'clock' ? /restore the requested clock/ : mode === 'rounded-late' ? /left the submitted sample/ : undefined
    const result = failure ? assert.rejects(outcome, failure) : outcome
    try {
      await tick()
      // Reproduce the previously seen WebKit sample. Its apparent acquisition
      // fits this request, but it was already in the decoder's warmup history.
      now = 9997
      if (mode === 'seen') frame(1 / 12, 5, 9902)
      if (mode === 'adjacent') {
        frame(.25, 5)
        frame(1 / 12, 5)
      }
      assert.deepEqual(published, [])
      await advance()
      assert.deepEqual(writes, [[position, false], [position, true]])
      if (mode === 'resubmitted') {
        frame(1 / 12, 6)
        await result
        assert.equal(plays, 0)
      } else {
        frame(.25, 6) // next picture, even though its timestamp is fresh
        frame(1 / 12, 6) // the neighbour's counter cannot confirm the target
        assert.deepEqual(published, [])
        await advance()
        assert.equal(plays, 1)
        assert.deepEqual(writes[2], [0, false])
        video.currentTime = .095
        frame(1 / 12, 6) // reused counter
        frame(position / 1000, 7) // requested clock is not an actual PTS
        assert.equal(reads, 0)
        if (mode === 'cancel') controller.abort()
        else if (rounded) {
          video.currentTime = .083333
          frame(.083333, 35)
          assert.equal(reads, 0)
          assert.deepEqual(published, [])
          const copy = timers.get(8)
          assert(copy, 'The rounded timestamp must defer the readback')
          if (mode === 'rounded-cancel') controller.abort()
          else timers.delete(8)
          video.currentTime = mode === 'rounded-late' ? .25 : .245333
          copy()
        } else frame(1 / 12, 8)
        await result
        if (mode === 'cancel' || mode === 'rounded-late' || mode === 'rounded-cancel') {
          assert.equal(reads, 0)
          assert.equal(writes.length, 3)
        } else {
          // A bad restore is rejected before capturing the second image.
          // A changed image still needs both readbacks to detect the mismatch.
          assert.equal(reads, mode === 'clock' ? 1 : 2, mode)
          assert.deepEqual(writes[3], [position, false])
          if (mode === 'clock') assert.equal(video.currentTime, position / 1000 + .1)
        }
      }
      if (!failure) assert.equal(video.currentTime, position / 1000)
      assert.deepEqual(published, failure ? [] : [rounded ? .083333 : 1 / 12])
      assert.deepEqual(watches, mode === 'resubmitted' ? ['settled-1', 'settled-2'] : ['settled-1', 'settled-2', 'moving'])
      assert.equal(watching.size, 0)
      assert.equal(video.paused, true)
      assert.equal(timers.size + callbacks.size, 0)
    } finally { controller.abort(); await result.catch(() => {}) }
  }
})

function visibleRetry(position = 3025, source = timeline, readyState = 4) {
  const timers = new Map<number, () => void>(), paints = new Map<number, () => void>()
  let count = 0, enabled = true
  const view = {
    requestAnimationFrame(callback: () => void) { paints.set(7, callback); return 7 },
    cancelAnimationFrame(id: number) { paints.delete(id) },
  }
  const video = { ...stopped, currentTime: position / 1000, readyState, ended: false, isConnected: true,
    ownerDocument: { visibilityState: 'visible', defaultView: view } }
  const retry = () => { count++ }
  const cancel = scheduleVisibleSeekRetry(video as unknown as HTMLVideoElement, source, position,
    positionPresentationTarget(source, position), (callback, delay) => {
      assert(!timers.has(delay))
      timers.set(delay, callback)
      return () => { timers.delete(delay) }
    }, retry, () => enabled)
  const fire = (delay: number) => {
    const action = timers.get(delay)
    assert(action)
    timers.delete(delay)
    action()
  }
  const takePaint = () => {
    const paint = paints.get(7)
    assert(paint)
    paints.delete(7)
    return paint
  }
  return { video, timers, paints, calls: () => count, cancel, pause() { enabled = false }, fire, takePaint }
}

test('an interior seek can retry after three source intervals and a refresh, only once', () => {
  const cases: [number, VideoTimeline, number][] = [
    [3025, timeline, 300],
    [1000, { ...timeline, times: [0, 938.0696614583334, 1021.4029947916666, 1200] }, 250],
    [209, { ...timeline, times: [0, 200, 220, 600] }, 180],
  ]
  for (const [position, source, delay] of cases) {
    const f = visibleRetry(position, source), late = f.timers.get(1000)!
    assert.deepEqual([...f.timers.keys()].sort((a, b) => a - b), [delay, 1000])
    f.fire(delay)
    assert.equal(f.calls(), 0)
    const paint = f.takePaint()
    paint()
    late()
    paint()
    f.cancel()
    assert.equal(f.calls(), 1)
    assert.equal(f.timers.size + f.paints.size, 0)
  }
})

test('pause, disposal, clock changes and a missing page paint cannot authorize early replay', () => {
  for (const change of ['pause', 'cancel', 'remove', 'hidden', 'ended', 'decode', 'move', 'fallback']) {
    const f = visibleRetry(), late = f.timers.get(1000)!
    f.fire(300)
    const paint = f.paints.get(7)!
    if (change === 'cancel') f.cancel()
    if (change === 'pause') f.pause()
    if (change === 'remove') f.video.isConnected = false
    if (change === 'hidden') f.video.ownerDocument.visibilityState = 'hidden'
    if (change === 'ended') f.video.ended = true
    if (change === 'decode') f.video.readyState = 2
    if (change === 'move') f.video.currentTime += .01
    if (change !== 'fallback' && change !== 'cancel') f.takePaint()()
    assert.equal(f.calls(), 0)
    if (change === 'fallback') f.fire(1000)
    else f.cancel()
    paint()
    late()
    assert.equal(f.calls(), change === 'fallback' ? 1 : 0)
    assert.equal(f.timers.size + f.paints.size, 0)
  }
  for (const f of [visibleRetry(3000, timeline, 3), visibleRetry(0), visibleRetry(3025, timeline, 2),
    visibleRetry(3025, { ...timeline, times: [0, 3000, 4500] })]) {
    assert.deepEqual([...f.timers.keys()], [1000])
    f.fire(1000)
    assert.equal(f.calls(), 1)
  }
})

test('a settled, fully indexed presentation boundary retries only after three intervals and a page paint', () => {
  const movie = { ...timeline, times: [0, 916.667, 1000, 1083.333, 1166.667] }
  for (const state of ['ready', 'missing-end', 'gap', 'moved', 'paused', 'removed', 'late-paint']) {
    const f = visibleRetry(1000, movie)
    assert.deepEqual([...f.timers.keys()], [1000, 250])
    f.fire(250)
    const paint = f.takePaint()
    if (state === 'missing-end') f.video.seekable = { ...ranges, end: () => 1.01 }
    if (state === 'gap') f.video.seekable = { ...ranges, start: () => 1.001 }
    if (state === 'moved') f.video.currentTime = .9999999
    if (state === 'paused') f.pause()
    if (state === 'removed') f.video.isConnected = false
    if (state === 'late-paint') f.fire(1000)
    paint()
    assert.equal(f.calls(), state === 'ready' || state === 'late-paint' ? 1 : 0)
    f.cancel()
    assert.equal(f.timers.size + f.paints.size, 0)
  }
  const excluded: [VideoTimeline, number][] = [
    [movie, 0], [movie, 1000.0001], [{ ...movie, times: [0, 1000, 1000, 1100] }, 1000],
    [{ ...movie, times: [0, 1000.0001, 1100] }, 1000.0001],
    [{ ...movie, videoTracks: [{ ...movie, width: 64, height: 48, id: 1,
      fragmentStarts: [{ decodeTime: 1000, presentationTime: 1083.333 }] }] }, 1000],
  ]
  for (const [source, position] of excluded) {
    const f = visibleRetry(position, source)
    assert.deepEqual([...f.timers.keys()], [1000])
    f.cancel()
  }
})

test('a truncated SetFrame restores either real boundary picture only with matching complete readback', async t => {
  // WebKit 295: the two paused assignments at 833.3333 ms had no
  // submission. Muted playback crossed PTS 750 and 833 1/3 ms, then
  // restoring the original clock submitted PTS 750 with a higher counter.
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const source = { ...timeline, times: Array.from({ length: 72 }, (_, i) => i * 1000 / 12), frameDuration: 1000 / 12 }
  const position = 833.3333, target = frameRetryTarget(source, position)
  assert(target.truncatedFrame)
  assert(!target.contains(750), 'The normal paused retry must keep its exact gate')
  for (const mode of ['earlier', 'rounded', 'unchanged', 'wrong-byte', 'unseen', 'repeated', 'stale', 'late-stamp',
    'unrelated', 'crossed', 'no-receipt', 'no-space', 'deadline', 'cancel'] as const) {
    const controller = new AbortController(), timers = new Map<number, () => void>()
    const callbacks = new Map<number, VideoFrameRequestCallback>()
    const submitted: number[][] = [], writes: number[] = [], reads: number[] = []
    let expire!: () => void, deadlineCleared = false
    let id = 0, picture = 0
    now = 7991
    const video = Object.assign(new EventTarget(), stopped, {
      currentTime: 0,
      async play() { video.paused = false },
      pause() {
        if (video.paused) return
        video.paused = true
        video.dispatchEvent(new Event('pause'))
      },
      requestVideoFrameCallback(fn: VideoFrameRequestCallback) { callbacks.set(++id, fn); return id },
      cancelVideoFrameCallback(handle: number) { callbacks.delete(handle) },
    })
    const schedule = (callback: () => void, delay: number) => {
      timers.set(delay, callback)
      return () => { if (timers.get(delay) === callback) timers.delete(delay) }
    }
    const fire = (delay: number) => {
      const run = timers.get(delay)
      assert(run)
      timers.delete(delay)
      run()
    }
    const frame = (number: number, count: number, clock: number, timestamp: number) => {
      const callback = callbacks.get(id)
      assert(callback)
      callbacks.delete(id)
      video.currentTime = clock
      picture = number
      callback(now, { ...metadata(number / 12, count), presentationTime: timestamp })
    }
    const seek = async (time: number) => {
      writes.push(time)
      video.currentTime = time / 1000
      if (writes.length === 4 && (mode === 'unseen' || mode === 'no-space')) picture = 9
    }
    const pending = waitForClockPresentation(video, position, 2, controller.signal, () => {}, seek,
      timeout => { expire = timeout; return () => { deadlineCleared = true } },
      receipt => submitted.push([receipt.mediaTime, receipt.presentedFrames]),
      undefined, undefined, {
        schedule: (fn, delay = 1000) => schedule(fn, delay), alternate: () => position,
        contains: target.contains, replayContains: frameRetryTarget(source, position, true).exact,
        replay(previousFrames, signal) {
          const start = pausedSeekLeadIn(video, source, position)
          assert.equal(start, 633.334)
          return replayPausedSample(video as unknown as HTMLVideoElement, {
            start: start!, position, signal, previousFrames, schedule, seek, timeline: source, current() {},
            verifyPrevious: mode !== 'no-space',
            capture() {
              reads.push(picture)
              const pixels = new Uint8Array(12288).fill(255)
              pixels[pixels.length - 1] = mode === 'wrong-byte' && video.paused ? 8 : picture
              return pixels
            },
          }).result
        },
      })
    const success = mode === 'earlier' || mode === 'rounded' || mode === 'unchanged'
    const failure = mode === 'deadline' ? /presentation timed out/ : mode === 'cancel' ? /cancelled/ :
      mode === 'crossed' ? /crossed the preceding/ : mode === 'unrelated' ? /unrelated picture/ : /changed the submitted picture/
    const checked = success ? pending : assert.rejects(pending, failure)
    try {
      await tick()
      now = 9008; fire(1000); await tick()
      now = 10014; fire(1000); await tick()
      assert.deepEqual(writes, [position, position, 633.334])
      assert(!video.paused)
      now = 10361
      if (mode !== 'unseen') frame(9, 6, .773842, 10330)
      now = 10526
      frame(10, 7, .856226, 10497)
      now = 10531
      await tick()
      assert.deepEqual(writes, [position, position, 633.334, position])
      assert(video.paused)
      assert.deepEqual(submitted, [])
      now = 10549
      if (mode === 'unchanged' || mode === 'no-receipt') {
        picture = mode === 'unchanged' ? 10 : 9
        fire(120)
      } else if (mode === 'cancel' || mode === 'deadline') {
        const late = callbacks.get(id)!
        if (mode === 'cancel') controller.abort()
        else expire()
        late(now, metadata(.75, 8))
      } else if (mode !== 'unseen' && mode !== 'no-space') {
        frame(mode === 'rounded' ? 10 : mode === 'unrelated' ? 8 : 9, mode === 'repeated' ? 7 : 8,
          mode === 'crossed' ? .833334 : .8333333,
          mode === 'rounded' || mode === 'unrelated' ? 10541 : mode === 'stale' ? 10000 : mode === 'late-stamp' ? 10550 : 10459)
      }
      await checked
      assert.deepEqual(submitted, success ? [[mode === 'earlier' ? .75 : 10 / 12, mode === 'unchanged' ? 7 : 8]] : [])
      if (mode === 'earlier') assert.deepEqual(reads, [9, 10, 9])
      assert(Math.abs(video.currentTime - (mode === 'crossed' ? .833334 : position / 1000)) < 1e-12)
      assert(deadlineCleared)
      assert.equal(timers.size + callbacks.size, 0)
    } finally { controller.abort(); await checked.catch(() => {}) }
  }
})
