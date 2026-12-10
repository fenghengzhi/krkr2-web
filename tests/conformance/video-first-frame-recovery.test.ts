import test from 'node:test'
import assert from 'node:assert/strict'
import { firstFrameRecoveryExcursion, pauseVideoForClock, recoverVideoFirstFrame } from '../../src/backends/video/browser/first-frame-recovery.ts'
import type { VideoTimeline } from '../../src/engine/ports/video.ts'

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

function fixture(initialSeek = false) {
  let expire!: () => void, cancelled = false, allowed = true, starts = 0, plays = 0,
    resolve!: () => void, reject!: (error: unknown) => void
  const errors: unknown[] = [], state = {
    paused: true, muted: false, readyState: 4, frames: 0,
    getVideoPlaybackQuality() { return { totalVideoFrames: this.frames } as VideoPlaybackQuality },
    play() { plays++; state.paused = false; return new Promise<void>((yes, no) => { resolve = yes; reject = no }) },
    pause() { state.paused = true },
  }, recovery = recoverVideoFirstFrame(state, {
    schedule(callback, delay) { assert.equal(delay, 1000); expire = callback; return () => { cancelled = true } },
    allowed: () => allowed,
    initialSampleSeek: () => initialSeek,
    started() { starts++ }, failed(error) { errors.push(error) },
  })
  return { state, recovery, errors, expire: () => expire(), allow: (value: boolean) => { allowed = value },
    initialSeek: (value: boolean) => { initialSeek = value },
    resolve: () => resolve(), reject: (error: unknown) => reject(error),
    get starts() { return starts }, get plays() { return plays }, get cancelled() { return cancelled } }
}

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
