import test from 'node:test'
import assert from 'node:assert/strict'
import { confirmedHeldOpening, watchHeldOpening } from '../../src/backends/video/browser/held-opening.ts'
import type { VideoTimeline } from '../../src/engine/ports/video.ts'

const timeline: VideoTimeline = {
  times: [1000 / 6, 250, 1000 / 3], duration: 6166.666, frameDuration: 1000 / 12,
  audioStreams: 2, videoStreams: 1,
}

function scene() {
  const visibility: { visibilityState: DocumentVisibilityState } = { visibilityState: 'visible' }
  const document = Object.assign(new EventTarget(), visibility)
  const seekable = (): TimeRanges => ({ length: 1, start: () => .166667, end: () => 1.34 })
  const player = () => Object.assign(new EventTarget(), {
    ownerDocument: document, isConnected: true, paused: true, seeking: false, ended: false,
    readyState: 4, videoWidth: 64, videoHeight: 48, currentTime: 0, error: null as MediaError | null,
    seekable: seekable(),
  })
  const video = player(), previous = player()
  const wait = watchHeldOpening(video, previous, timeline, 0, 166.666, 1)!
  return { video, previous, wait, document }
}

test('the held Firefox opening can retire one stalled candidate but a real new submission is still required', () => {
  const { video, previous, wait } = scene()
  assert.equal(wait.check(2539), undefined)
  video.seekable.end = () => 6.166666
  assert.equal(wait.check(3538), undefined)
  const frozen = wait.check(3539)
  assert(frozen)
  assert.deepEqual(frozen, { seconds: 0, sample: 1000 / 6, rangeStart: .166667, width: 64, height: 48, waitedMs: 1000 })
  assert.equal(wait.check(4522), undefined)
  assert.equal(wait.check(5622), undefined)
  assert.equal(previous.currentTime, 0)
  assert.equal(video.currentTime, 0)
  const fresh = scene()
  fresh.wait.close()
  const confirm = (time: number | undefined, frames: number | undefined) =>
    confirmedHeldOpening(fresh.video, timeline, frozen, time, frames)
  assert(confirm(166.666, 1))
  assert(confirm(166.667, 2))
  for (const time of [undefined, NaN, 0, 160, 166.665, 167, 250]) assert(!confirm(time, 1))
  for (const frames of [undefined, NaN, -1, 0, 1.3, 2 ** 53]) assert(!confirm(166.666, frames))
  assert(!confirmedHeldOpening(fresh.video, { ...timeline, times: [166.667, 250] }, frozen, 166.667, 1))
  for (const patch of [{ currentTime: .166667 }, { videoWidth: 63 }, { videoHeight: 49 },
    { seeking: true }, { ended: true }, { paused: false }, { readyState: 1 }, { isConnected: false }, { error: {} as MediaError }])
    assert(!confirmedHeldOpening({ ...fresh.video, ...patch }, timeline, frozen, 166.666, 1))
})

test('missing, ambiguous or unrelated old pictures cannot authorize restarting an audio replacement', () => {
  const { video, previous, wait } = scene()
  wait.close()
  for (const seconds of [-1, NaN, 1 / 6, .25])
    assert(!watchHeldOpening(video, previous, timeline, seconds, 166.666, 1))
  for (const times of [[], [0, 250], [NaN], [1000 / 6, 1000 / 6], [1000 / 6, 7200]])
    assert(!watchHeldOpening(video, previous, { ...timeline, times }, 0, 166.666, 1))
  for (const time of [undefined, NaN, 0, 165, 250])
    assert(!watchHeldOpening(video, previous, timeline, 0, time, 1))
  for (const count of [undefined, NaN, 0, -1, 1.5])
    assert(!watchHeldOpening(video, previous, timeline, 0, 166.666, count))
})

test('an index that can already seek to the clock, lacks the first sample or has no range does not displace the decoder', () => {
  for (const ranges of [{ length: 0 }, { start: () => 0 }, { start: () => .167 },
    { start: () => NaN }, { end: () => .16 }, { end: () => Infinity }]) {
    const { wait, video } = scene(), original = video.seekable
    assert.equal(wait.check(0), undefined)
    video.seekable = { ...original, ...ranges }
    assert.equal(wait.check(1300), undefined)
    video.seekable = original
    assert.equal(wait.check(2400), undefined)
    assert(wait.check(3400))
  }
})

test('no stalled interval crosses a suspension, visibility change, interruption or clock drift', () => {
  for (const event of ['visibilitychange', 'waiting', 'seeking', 'emptied', 'play', 'error', 'suspend']) {
    const { video, document, wait } = scene()
    wait.check(0)
    if (event === 'suspend') wait.reset()
    else (event === 'visibilitychange' ? document : video).dispatchEvent(new Event(event))
    assert.equal(wait.check(2000), undefined)
    assert(wait.check(3000))
  }
  for (const field of ['video', 'previous'] as const)
    for (const patch of [{ currentTime: .001 }, { paused: false }, { readyState: 1 }, { seeking: true },
      { videoWidth: 48 }, { videoHeight: 64 }, { isConnected: false }, { error: {} as MediaError }]) {
      const setup = scene(), target = setup[field], original = { ...target }
      setup.wait.check(0)
      Object.assign(target, patch)
      assert.equal(setup.wait.check(1200), undefined)
      Object.assign(target, original)
      assert.equal(setup.wait.check(2500), undefined)
      assert(setup.wait.check(3500))
    }
  const { wait, document } = scene()
  document.visibilityState = 'hidden'
  assert.equal(wait.check(1), undefined)
  assert.equal(wait.check(5000), undefined)
  document.visibilityState = 'visible'
  assert.equal(wait.check(7000), undefined)
  wait.close()
  wait.reset()
  assert.equal(wait.check(8100), undefined)
})
