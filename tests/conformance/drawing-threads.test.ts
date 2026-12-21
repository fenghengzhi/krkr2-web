import test from 'node:test'
import assert from 'node:assert/strict'
import { Bitmap } from '../../src/engine/graphics/bitmap.ts'
import { DrawingThreads, colorTasks, colorStrip, type ColorStrip } from '../../src/engine/graphics/drawing-threads.ts'
import { ExecutionControl, ExecutionCancelled } from '../../src/engine/scheduler/control.ts'
import { LayerTree } from '../../src/engine/scene/layers.ts'

const clip = { x: 5, y: 7, width: 503, height: 319 }
const panel = { x: 0, y: 0, width: 512, height: 333 }
const pixels = () => Uint8Array.from({ length: panel.width * panel.height * 4 }, (_, i) => (i * 67 + (i >> 9)) % 256)

test('colorRect uses the clipped area and the selected fill or erase threshold', () => {
  for (const [face, opacity, threshold] of [
    [1, 255, 115], [1, 100, 55], [0, 255, 148], [0, 128, 25], [4, 128, 147],
    [0, -255, 83], [0, -128, 50],
  ] as const) {
    const area = { x: 9, y: 0, width: 1000, height: threshold }
    assert.equal(colorTasks(0, 6, { ...area, width: 999 }, opacity, face), 1)
    assert.equal(colorTasks(0, 6, area, opacity, face), 6)
    assert.equal(colorTasks(13, 2, area, opacity, face), 8)
    assert.equal(colorTasks(-2, 2, area, opacity, face), 1)
  }
  for (const [face, opacity] of [[0, 0], [2, 45], [3, 74], [4, -1], [1, -80]] as const)
    assert.equal(colorTasks(8, 4, panel, opacity, face), 1)
})

test('out-of-order strips publish one clipped revision after all results and resume, leaving peers untouched', async () => {
  const control = new ExecutionControl(), tree = new LayerTree(), source = tree.create(0), target = tree.create(0)
  const work: { request: ColorStrip; reply: (output: Uint8Array) => void }[] = []
  let releases = 0
  const threads = new DrawingThreads(control, {
    processorNum: 5, release() { releases++ },
    color(slot, request) { return new Promise(resolve => { work[slot] = { request, reply: resolve } }) },
  })
  try {
    tree.image(source, { ...panel, data: pixels() })
    tree.assignImages(target, source)
    tree.set(target, 'face', 0); tree.set(target, 'imageModified', 0)
    const bitmap = tree.bitmap(target), peer = tree.bitmap(source)
    bitmap.setClip(clip)
    const from = bitmap.revision, old = peer.readPixels.data
    assert.equal(bitmap.frameUpdate(), undefined)
    threads.count = 0
    const done = tree.color(target, panel, 0xd09020, 128, threads)
    assert.equal(work.length, 4)
    control.pause()
    for (const { request, reply } of work.reverse()) {
      assert.notEqual(request.data.buffer, old.buffer)
      reply(colorStrip(request))
    }
    await new Promise<void>(resolve => setImmediate(resolve))
    assert.equal(bitmap.revision, from)
    assert.equal(tree.get(target).imageModified, false)
    assert.deepEqual(bitmap.readPixels.data, old)
    control.resume()
    assert.equal(await done, true)
    const serial = new Bitmap(panel.width, panel.height)
    serial.writeBytes(old); serial.setClip(clip); serial.color(panel, 0xd09020, 128, 0)
    assert.deepEqual(bitmap.readPixels.data, serial.readPixels.data)
    assert.deepEqual(peer.readPixels.data, pixels())
    assert.equal(tree.get(target).imageModified, true)
    assert.deepEqual(bitmap.frameUpdate(), { from, area: clip })
    assert.equal(bitmap.frameUpdate(), undefined)
    threads.count = 1
    assert.ok(releases > 0)
  } finally { control.cancel(); threads.release(); tree.clear() }
})

test('parallel mask erasure, opaque and additive color rows are byte-identical to one-pass rendering', async () => {
  const control = new ExecutionControl(), slots: number[] = []
  const threads = new DrawingThreads(control, {
    processorNum: 3, release() {},
    async color(slot, request) { slots.push(slot); return colorStrip(request) },
  })
  threads.count = 10
  const serial = new Bitmap(panel.width, panel.height), parallel = new Bitmap(panel.width, panel.height)
  serial.writeBytes(pixels()); parallel.writeBytes(pixels())
  for (const [face, opacity] of [[0, -123], [1, 79], [4, 119], [0, 255]] as const) {
    slots.length = 0
    serial.color(clip, 0xcc8855, opacity, face)
    assert.equal(await threads.color(parallel, clip, 0xcc8855, opacity, face), true)
    assert.deepEqual(slots, [0, 1, 2, 3, 4, 5, 6])
    assert.deepEqual(parallel.readPixels.data, serial.readPixels.data)
  }
})

test('a failed helper retries once from the unchanged picture and disables further offload', async () => {
  for (const bad of ['reject', 'short']) {
    const control = new ExecutionControl(), bitmap = new Bitmap(512, 333), serial = new Bitmap(512, 333)
    bitmap.writeBytes(pixels()); serial.writeBytes(pixels())
    let released = false
    const threads = new DrawingThreads(control, {
      processorNum: 2, release() { released = true },
      async color(slot, request) {
        if (!slot) return colorStrip(request)
        if (bad === 'reject') throw new Error('nested worker unavailable')
        return request.data.slice(1)
      },
    })
    threads.count = 3; released = false
    serial.color(clip, 0x3388ff, 119, 0)
    assert.equal(await threads.color(bitmap, clip, 0x3388ff, 119, 0), true)
    assert.equal(released, true)
    assert.deepEqual(bitmap.readPixels.data, serial.readPixels.data)
    assert.equal(threads.color(bitmap, clip, 0x3388ff, 119, 0), undefined)
  }
})

test('a stopped or superseded draw cannot publish late strips', async () => {
  for (const mode of ['cancel', 'change']) {
    const control = new ExecutionControl(), bitmap = new Bitmap(512, 333)
    let resume!: () => void
    const threads = new DrawingThreads(control, {
      processorNum: 2, release() {},
      color(_slot, request) { return new Promise(resolve => { resume = () => resolve(colorStrip(request)) }) },
    })
    threads.count = 2
    const pending = threads.color(bitmap, clip, 0x334455, 120, 0)!
    if (mode === 'cancel') {
      control.cancel()
      await assert.rejects(pending, ExecutionCancelled)
      resume()
    } else {
      bitmap.setPixel(10, 10, 0x334455, 'main')
      resume()
      await assert.rejects(pending, /destination changed/)
    }
    const expected = new Bitmap(512, 333)
    if (mode === 'change') expected.setPixel(10, 10, 0x334455, 'main')
    assert.deepEqual(bitmap.readPixels.data, expected.readPixels.data)
  }
})
