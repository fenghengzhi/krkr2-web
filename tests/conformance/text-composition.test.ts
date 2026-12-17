import test from 'node:test'
import assert from 'node:assert/strict'
import { Bitmap } from '../../src/engine/graphics/bitmap.ts'
import { rasterGlyph } from '../../src/engine/graphics/glyph.ts'
import { LayerTree } from '../../src/engine/scene/layers.ts'
import type { Pixels } from '../../src/engine/ports/graphics.ts'

const glyph: Pixels = {
  width: 3,
  height: 1,
  data: new Uint8Array([255, 64, 32, 0, 255, 64, 32, 128, 255, 64, 32, 255]),
}

test('only padded host rasters shrink to ink, retaining interior zeroes and faint antialias samples', () => {
  function finish(work: ReturnType<typeof rasterGlyph>) {
    for (;;) {
      const step = work.next()
      if (step.done) return step.value
    }
  }
  const box = { width: 5, height: 3, left: -4, top: -1 },
    coverage = new Uint8Array([0,0,0,0,0, 0,1,0,254,0, 0,0,0,0,0]),
    data = Uint8Array.from([...coverage].flatMap((alpha) => [255,255,255,alpha])),
    expected = { width: 3, height: 1, left: -3, top: 0, coverage: new Uint8Array([1,0,254]) }
  assert.deepEqual(finish(rasterGlyph({ ...box, coverage, advance: 9, padded: true })), expected)
  assert.deepEqual(finish(rasterGlyph({ ...box, data, padded: true })), expected)
  assert.deepEqual(finish(rasterGlyph({ ...box, data })), { ...box, coverage })
  const native = { ...box, advance: 9, coverage: new Uint8Array(15) }
  assert.deepEqual(finish(rasterGlyph(native)), native)
  assert.deepEqual(finish(rasterGlyph({ ...native, padded: true })), {
    width: 0, height: 0, left: 0, top: 0, coverage: new Uint8Array(),
  })
})

test('text composition rejects unsupported faces before touching empty or transparent glyphs', () => {
  for (const [face, opacity] of [
    [2, 0],
    [3, 255],
    [4, -1],
  ]) {
    const tree = new LayerTree(),
      id = tree.create(0)
    tree.resizeImage(id, 3, 1)
    const bitmap = tree.bitmap(id)
    bitmap.fill(bitmap.clip, 0x7f123456, 0, false)
    tree.get(id).face = face!
    const before = bitmap.pixels.data.slice(),
      revision = bitmap.revision
    for (const image of [glyph, { width: 0, height: 0, data: new Uint8Array() }])
      assert.throws(() => tree.composite(id, image, 20, 20, opacity!), /dfAlpha|dfAddAlpha/)
    assert.deepEqual(bitmap.pixels.data, before)
    assert.equal(bitmap.revision, revision)
    assert.equal(tree.get(id).province, undefined)
  }
})

test('zero text opacity and negative opaque opacity preserve every plane and revision', () => {
  for (const [face, opacity] of [
    [0, 0],
    [1, 0],
    [4, 0],
    [1, -1],
    [1, -1000],
  ])
    for (const hold of [false, true]) {
      const tree = new LayerTree(),
        id = tree.create(0)
      tree.resizeImage(id, 3, 1)
      const bitmap = tree.bitmap(id),
        layer = tree.get(id)
      bitmap.fill(bitmap.clip, 0x7f123456, 0, false)
      for (let x = 0; x < 3; x++) tree.setPixel(id, x, 0, x + 7, 'province')
      layer.face = face!
      layer.holdAlpha = hold
      const before = bitmap.pixels.data.slice(),
        revision = bitmap.revision
      assert.equal(tree.composite(id, glyph, 0, 0, opacity!), false)
      assert.deepEqual(bitmap.pixels.data, before)
      assert.deepEqual([...layer.province!.data], [7, 8, 9])
      assert.equal(bitmap.revision, revision)
    }
})

test('text clamps over-range positive opacity and Alpha removal at their supported endpoints', () => {
  for (const face of [0, 1, 4]) {
    const full = new Bitmap(3, 1, 0x7f123456),
      clamped = new Bitmap(3, 1, 0x7f123456)
    full.composite(glyph, 0, 0, face, 255)
    clamped.composite(glyph, 0, 0, face, 500)
    assert.deepEqual(clamped.pixels.data, full.pixels.data)
  }
  const full = new Bitmap(3, 1, 0x7f123456),
    clamped = new Bitmap(3, 1, 0x7f123456)
  full.composite(glyph, 0, 0, 0, -255)
  clamped.composite(glyph, 0, 0, 0, -500)
  assert.deepEqual(clamped.pixels.data, full.pixels.data)
  assert.deepEqual([...clamped.pixels.data.subarray(8)], [0x12, 0x34, 0x56, 0])
})

test('Alpha and AddAlpha text ignore holdAlpha for RGB and destination alpha', () => {
  for (const face of [0, 4])
    for (const opacity of [64, 255]) {
      const regular = new Bitmap(3, 1, 0x40123456),
        held = new Bitmap(3, 1, 0x40123456)
      regular.composite(glyph, 0, 0, face, opacity, false)
      held.composite(glyph, 0, 0, face, opacity, true)
      assert.deepEqual(held.pixels.data, regular.pixels.data)
      assert(held.pixels.data[11]! > 0x40)
    }
  const regular = new Bitmap(3, 1, 0x7f123456),
    held = new Bitmap(3, 1, 0x7f123456)
  regular.composite(glyph, 0, 0, 0, -255, false)
  held.composite(glyph, 0, 0, 0, -255, true)
  assert.deepEqual(held.pixels.data, regular.pixels.data)
  assert.equal(held.pixels.data[11], 0)
})

test('full-opacity host text keeps uncovered mask pixels and attenuates ink within the clip', () => {
  const regular = new Bitmap(5, 1, 0x7f123456), held = new Bitmap(5, 1, 0x7f123456),
    alphas = (bitmap: Bitmap) => [...bitmap.pixels.data.filter((_, at) => at % 4 === 3)]
  for (const image of [regular, held]) image.setClip({ x: 1, y: 0, width: 3, height: 1 })
  regular.composite(glyph, 1, 0, 1, 255, false)
  held.composite(glyph, 1, 0, 1, 255, true)
  assert.deepEqual(alphas(regular), [127, 127, 63, 0, 127])
  assert.deepEqual(alphas(held), [127, 127, 127, 127, 127])
  assert.deepEqual(regular.pixels.data.filter((_, at) => at % 4 !== 3), held.pixels.data.filter((_, at) => at % 4 !== 3))
  regular.composite(glyph, 1, 0, 1, 255, false)
  assert.deepEqual(alphas(regular), [127, 127, 31, 0, 127])
  regular.composite(glyph, 1, 0, 1, 254, false)
  assert.deepEqual(alphas(regular), [127, 0, 0, 0, 127])

  // 0/64/128/192/255 are the encodings of native coverage 0/16/32/48/64.
  // Host antialiasing also supplies intermediate values such as 1 and 254.
  const coverage = [0, 1, 64, 128, 192, 254, 255],
    ramp = { width: coverage.length, height: 1, data: Uint8Array.from(coverage.flatMap(a => [255, 255, 255, a])) },
    partialMask = new Bitmap(ramp.width, 1, 0x40000000),
    fullMask = new Bitmap(ramp.width, 1, 0xff000000)
  partialMask.composite(ramp, 0, 0, 1)
  fullMask.composite(ramp, 0, 0, 1)
  assert.deepEqual(alphas(partialMask), [64, 63, 48, 32, 16, 0, 0])
  assert.deepEqual(alphas(fullMask), [255, 254, 191, 127, 63, 1, 0])
})

test('text update state follows clipped glyph rectangles, including zero-coverage intersections', () => {
  const tree = new LayerTree(),
    id = tree.create(0),
    layer = tree.get(id)
  tree.resizeImage(id, 3, 1)
  layer.face = 0
  layer.imageModified = false
  const bitmap = tree.bitmap(id),
    before = bitmap.pixels.data.slice(),
    revision = bitmap.revision
  assert.equal(tree.composite(id, glyph, 3, 0), false)
  assert.equal(tree.composite(id, { width: 0, height: 0, data: new Uint8Array() }, 0, 0), false)
  assert.equal(layer.imageModified, false)
  assert.equal(bitmap.revision, revision)
  bitmap.setClip({ x: 0, y: 0, width: 1, height: 1 })
  assert.equal(tree.composite(id, glyph, 0, 0), true)
  assert.equal(layer.imageModified, true)
  assert(bitmap.revision > revision)
  assert.deepEqual(bitmap.pixels.data, before)
  // A subsequent non-draw must preserve an already true ImageModified flag.
  assert.equal(tree.composite(id, glyph, 0, 0, 0), false)
  assert.equal(layer.imageModified, true)
})
