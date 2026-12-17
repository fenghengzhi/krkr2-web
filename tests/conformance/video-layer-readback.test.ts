import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { readVideoTimeline } from '../../src/formats/video/mp4.ts'
import { LayerReadback, layerReadbackIsEarly } from '../../src/backends/video/browser/layer-readback.ts'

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
