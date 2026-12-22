import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { readVideoTimeline } from '../../src/formats/video/mp4.ts'
import { videoClockFrameAt } from '../../src/engine/media/video-time.ts'
import { finalLayerSample, lateLayerOpening, layerPlaybackFrame, LayerReadback, layerReadbackIsEarly, retryLayerSubmission } from '../../src/backends/video/browser/layer-readback.ts'

test('only a late first readback of a continuous silent Layer can return to its opening', async () => {
  const timeline = await readVideoTimeline(new Uint8Array(readFileSync(new URL('../fixtures/video/colors.mp4', import.meta.url))))
  assert(timeline)
  const playing = { currentTime: .55, duration: 1.5, paused: false, ended: false, error: null,
    seeking: false, readyState: 4, seekable: { length: 1, start: () => 0, end: () => 1.5 } }
  assert(lateLayerOpening(playing, timeline))
  for (const change of [{ paused: true }, { seeking: true }, { ended: true }, { currentTime: .249 },
    { currentTime: 1.49 }, { readyState: 1 }, { duration: Infinity }, { error: {} as MediaError },
    { seekable: { ...playing.seekable, start: () => .04 } }, { seekable: { ...playing.seekable, end: () => .5 } }])
    assert(!lateLayerOpening({ ...playing, ...change }, timeline))
  for (const media of [undefined, { ...timeline, audioStreams: 1 }, { ...timeline, times: [0, 0, 100, 400, 800] },
    { ...timeline, times: [43, 143, 243, 343, 643] }, { ...timeline, times: [0, 300, 600, 900, 1200] }])
    assert(!lateLayerOpening(playing, media))
})

test('only the uniquely indexed last Layer picture can delay EOF for a real period callback', async () => {
  const timeline = await readVideoTimeline(new Uint8Array(readFileSync(new URL('../fixtures/video/colors.mp4', import.meta.url))))
  assert(timeline)
  assert.equal(finalLayerSample(timeline, 1500, 17), 17)
  for (const cue of [-1, 0, 12, 16, 18, NaN]) assert.equal(finalLayerSample(timeline, 1500, cue), undefined)
  for (const duration of [0, 1400, 1900, Infinity, NaN]) assert.equal(finalLayerSample(timeline, duration, 17), undefined)
  assert.equal(finalLayerSample(undefined, 1500, 17), undefined)
  assert.equal(finalLayerSample({ ...timeline, times: [0, 1416, 1416] }, 1500, 17), undefined)
  assert.equal(finalLayerSample({ ...timeline, times: [0, 420, 1416] }, 1500, 17), 2)
  // Re-arm while there is time to submit another real frame. A rounded
  // frame clock, duplicate PTS or a stalled final picture cannot authorize it.
  assert(retryLayerSubmission(timeline, 17, 0, 250))
  assert(retryLayerSubmission(timeline, 17, 83.333, 800))
  assert(!retryLayerSubmission(timeline, 17, 0, 249))
  assert(!retryLayerSubmission(timeline, 17, 1000, 1100))
  assert(!retryLayerSubmission(timeline, 17, 0, 1450))
  for (const prior of [undefined, NaN, -1, 270]) assert(!retryLayerSubmission(timeline, 17, prior, 850))
  const variable = { ...timeline, times: [0, 500, 500, 740, 1050, 1310, 1416] }
  assert(!retryLayerSubmission(variable, 6, 500, 1350))
  assert(!retryLayerSubmission(variable, 6, 0, 620))
  assert(retryLayerSubmission(variable, 6, 0, 740))
})

test('a late Layer readback cannot round an earlier sample into the final period event', async () => {
  const timeline = await readVideoTimeline(new Uint8Array(readFileSync(new URL('../fixtures/video/colors.mp4', import.meta.url))))
  assert(timeline)
  const last = finalLayerSample(timeline, 1500, 17), previous = 1000 * (16 / 12)
  // Tests 472 WebKit, colors.mp4. The decoder had not fired ended yet.
  const clock = videoClockFrameAt(timeline, 1479.392415999673)
  assert.equal(clock, 18)
  assert.equal(last, 17)
  assert.equal(layerPlaybackFrame(timeline, clock, previous, last), undefined)
  assert.equal(layerPlaybackFrame(timeline, 17, 1250, last), undefined)
  assert.equal(layerPlaybackFrame(timeline, clock, 1416.7, last), undefined)
  assert.equal(layerPlaybackFrame(timeline, clock, 1416.667, last), 17)
  assert.equal(layerPlaybackFrame(timeline, clock, 1000 * (17 / 12), last), 17)
  assert.equal(layerPlaybackFrame(timeline, 17, previous, last), 16)
  // Respect ordinary EC_UPDATE correction without a pending last-frame cue.
  assert.equal(layerPlaybackFrame(timeline, clock, previous, undefined), 18)
  assert.equal(layerPlaybackFrame(timeline, 15, 1000, last), 15)
  assert.equal(layerPlaybackFrame(undefined, -1, 1000, undefined), -1)
  const sparse = { ...timeline, times: [0, previous, 1000 * (17 / 12)] }
  const final = finalLayerSample(sparse, 1500, 17)
  assert.equal(final, 2)
  assert.equal(layerPlaybackFrame(sparse, clock, previous, final), undefined)
  assert.equal(layerPlaybackFrame(sparse, clock, 1416.666, final), 17)
  const seen: number[] = [], { reader } = scheduler()
  let current = 16
  reader.submit(0, () => true, () => {
    const frame = layerPlaybackFrame(timeline, current, previous, last)
    if (frame !== undefined) seen.push(frame)
  })
  current = clock
  reader.finish()
  assert.deepEqual(seen, [])
})

function scheduler() {
  let serial = 0
  const requests = new Map<number, FrameRequestCallback>(), cancelled: FrameRequestCallback[] = [],
    reader = new LayerReadback({
      requestAnimationFrame(callback) { requests.set(++serial, callback); return serial },
      cancelAnimationFrame(id) {
        const callback = requests.get(id)
        assert(callback)
        cancelled.push(callback)
        requests.delete(id)
      },
    })
  return { reader, requests, cancelled,
    refresh(time: number) {
      for (const [id, callback] of [...requests]) {
        requests.delete(id)
        callback(time)
      }
    },
  }
}

test('index the real MP4 submission separately from the rounded playback clock before copying a Layer', async () => {
  const timeline = await readVideoTimeline(new Uint8Array(readFileSync(new URL('../fixtures/video/colors.mp4', import.meta.url))))
  assert(timeline && timeline.times.length === 18)
  // The two Firefox failures had a 0.978666 second clock and a real 1 s
  // submission (frame counter 13). The copied bitmap still held frame 11.
  assert.equal(layerReadbackIsEarly(timeline, 978.666, 1000), true)
  assert.equal(layerReadbackIsEarly(timeline, 1000, 1000), false)
  assert.equal(layerReadbackIsEarly(timeline, 1000.01, 1000), false)
  assert.equal(layerReadbackIsEarly(timeline, 978.666, 1000.2), false)
  assert.equal(layerReadbackIsEarly(timeline, 896, 1000), false)
  assert.equal(layerReadbackIsEarly(timeline, 0, 0), false)
  assert.equal(layerReadbackIsEarly(undefined, 978.666, 1000), false)
  assert.equal(layerReadbackIsEarly({ ...timeline, times: [0, 500, 1000, 1000] }, 978.666, 1000), false)
  assert.equal(layerReadbackIsEarly({ ...timeline, times: [0, 10, 95, 300] }, 299, 300), true)
  assert.equal(layerReadbackIsEarly({ ...timeline, times: [0, 10, 95, 300] }, 94, 300), false)
})

test('a rounded Firefox VFR submission waits for the actual sample even when both DOM clocks coincide', () => {
  const variable = { times: [0, 1000 / 12, 250, 1000 / 3], duration: 500, frameDuration: 1000 / 12,
    videoStreams: 1, audioStreams: 1 }
  for (const clock of [83.332, 83.333, 83.3331]) assert(layerReadbackIsEarly(variable, clock, 83.333))
  for (const clock of [1000 / 12, 83.334, 245.333, 250, NaN, -1])
    assert.equal(layerReadbackIsEarly(variable, clock, 83.333), false)
  assert.equal(layerReadbackIsEarly(variable, 83.333, 83.33), false)
  assert.equal(layerReadbackIsEarly(variable, 83.333, 250), false)
  assert.equal(layerReadbackIsEarly({ ...variable, times: [0, 1000 / 12, 1000 / 12] }, 83.333, 83.333), false)
})

test('copy after the compositor advances, with no synthetic updates and no delay for current pictures', () => {
  const { reader, requests, refresh } = scheduler(), images: string[] = []
  let bitmap = 'green'
  reader.submit(10, () => false, () => images.push(bitmap))
  reader.submit(20, () => bitmap === 'green', () => images.push(bitmap))
  assert.equal(reader.pending, true)
  refresh(20)
  assert.deepEqual(images, ['green'])
  bitmap = 'blue'
  refresh(36)
  refresh(52)
  assert.deepEqual(images, ['green', 'blue'])
  assert.equal(reader.pending, false)
  assert.equal(requests.size, 0)
  // A low-resolution timer may give two distinct refreshes the same time.
  reader.submit(64, () => true, () => images.push('last'))
  refresh(64); refresh(64)
  assert.equal(reader.pending, true)
  refresh(64)
  assert.deepEqual(images, ['green', 'blue', 'last'])
})

test('a submission leading the old image by 21 ms waits past the first 60 Hz refresh', () => {
  const { reader, refresh } = scheduler(), seen: number[] = []
  let clock = 978.666
  reader.submit(8, () => clock < 1000, () => seen.push(clock))
  clock += 16.67
  refresh(24.67)
  assert.deepEqual(seen, [])
  clock = 1012
  refresh(41.34)
  assert.deepEqual(seen, [1012])
  assert.equal(reader.pending, false)
})

test('replacement, cancellation and EOF cannot double-deliver or relabel a newer picture', () => {
  const { reader, requests, refresh, cancelled } = scheduler(), seen: number[] = []
  const submit = (frame: number) => reader.submit(frame, () => true, () => seen.push(frame))
  submit(1); refresh(1); reader.cancel()
  submit(2); cancelled[0]!(32)
  assert.equal(reader.pending, true)
  submit(3)
  assert.deepEqual(seen, [3])
  assert.equal(requests.size, 0)
  submit(4)
  reader.finish(); reader.finish()
  for (const callback of cancelled) callback(99)
  refresh(100)
  assert.deepEqual(seen, [3, 4])
  assert.equal(requests.size, 0)
  assert.equal(reader.pending, false)
})
