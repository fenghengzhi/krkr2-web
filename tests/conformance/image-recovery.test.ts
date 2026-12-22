import assert from 'node:assert/strict'
import test from 'node:test'
import { Bitmap } from '../../src/engine/graphics/bitmap.ts'
import { boxBlur } from '../../src/engine/graphics/processing.ts'
import { LayerTree } from '../../src/engine/scene/layers.ts'
import { SceneComposer } from '../../src/engine/scene/composer.ts'
import { TvpError } from '../../src/engine/system/tvp-error.ts'

const old = { x: 2, y: 0, width: 3, height: 1 }
const bounded = { x: 2, y: 0, width: 1, height: 1 }
const source = new Bitmap(3, 1, 0xff89abcd)
const raster = { pixels: source.readPixels, top: 0, left: 2, spans: Int32Array.of(0, 3) }

const draws: Record<string, (bitmap: Bitmap) => void> = {
  fill: b => b.fill(old, 0xffeeff00, 0, false),
  mask: b => b.fill(old, 133, 2, false),
  copy: b => b.copy(source, 2, 0, source.clip, 0),
  color: b => b.color(old, 0xaabbcc, 202, 0),
  affine: b => b.affine(raster, 'copy', 0),
  'clear and blend': b => b.affine(raster, 1, 1, 128, false, 0xff556677),
  text: b => b.composite(source.readPixels, 2, 0, 0),
  '65-level text': b => b.composite(source.readPixels, 2, 0, 1, 255, false, true),
  gamma: b => b.adjustGamma(Array(3).fill({ gamma: 1, floor: 100, ceil: 100 })),
  grayscale: b => b.grayscale(),
}
for (const [operation, draw] of Object.entries(draws))
  test(operation + ' after a smaller partial decode cannot wrap onto the next scanline or publish damage outside the image', () => {
    const tree = new LayerTree(), id = tree.create(0)
    try {
      tree.resizeImage(id, 5, 3)
      tree.bitmap(id).setClip(old)
      const load = tree.beginImageLoad(id)
      assert(tree.sizeImageLoad(load, 3, 2))
      const bytes = Uint8Array.of(17, 34, 51, 255, 68, 85, 102, 255, 119, 136, 153, 255)
      for (let y = 0; y < 2; y++) assert(tree.rowImageLoad(load, y, bytes))
      const image = tree.bitmap(id), from = image.revision, reference = new Bitmap(3, 2)
      reference.writeBytes(bytes); reference.writeBytes(bytes, bytes.length)
      reference.setClip(bounded)
      assert.deepEqual(image.clip, old)
      assert.deepEqual(image.drawingClip, bounded)
      assert.equal(image.frameUpdate(), undefined)
      draw(image); draw(reference)
      assert.notEqual(image.revision, from)
      assert.deepEqual(image.readPixels.data, reference.readPixels.data)
      assert.deepEqual(image.readPixels.data.slice(bytes.length), bytes)
      assert.deepEqual(image.clip, old)
      assert.deepEqual(image.frameUpdate(), { from, area: bounded })
      assert.equal(tree.rowImageLoad(load, 1, new Uint8Array(12)), false)
    } finally { tree.clear() }
  })

test('point edits check the original Layer clip before bitmap bounds and do not detach shared pixels on failure', () => {
  const tree = new LayerTree(), id = tree.create(0), other = tree.create(0)
  try {
    tree.resizeImage(id, 5, 3)
    tree.bitmap(id).setClip(old)
    tree.setPixel(id, 4, 0, 17, 'province')
    assert(tree.sizeImageLoad(tree.beginImageLoad(id), 3, 2))
    tree.assignImages(other, id)
    const image = tree.bitmap(id), bytes = image.readPixels.data
    assert.equal(bytes, tree.bitmap(other).readPixels.data)
    for (const plane of ['main', 'mask'] as const) {
      assert.equal(tree.setPixel(id, 1, 0, 1, plane), false)
      assert.throws(() => tree.setPixel(id, 4, 0, 1, plane), { tvpMessage: { id: 'TVPOutOfRectangle', args: [] } })
      assert.equal(image.readPixels.data, bytes)
    }
    assert.equal(tree.getPixel(id, 4, 0, 'province'), 17)
    assert(tree.setPixel(id, 4, 0, 19, 'province'))
    assert.equal(tree.getPixel(id, 4, 0, 'province'), 19)
  } finally { tree.clear() }
})

test('a failed province flip retires the main load, preserves shared province and skips the success flag', () => {
  const tree = new LayerTree(), id = tree.create(0), peer = tree.create(0)
  try {
    tree.resizeImage(id, 2, 1)
    tree.provinceImage(id, Uint8Array.of(7, 9))
    tree.resize(peer, 2, 1)
    tree.assignImages(peer, id)
    const ticket = tree.beginImageLoad(id)
    assert(tree.sizeImageLoad(ticket, 3, 2))
    const row = Uint8Array.of(1, 0, 0, 44, 2, 0, 0, 88, 3, 0, 0, 132)
    assert(tree.rowImageLoad(ticket, 0, row))
    tree.get(id).imageModified = false
    const plane = tree.get(id).province!.readData
    assert.equal(tree.get(peer).province!.readData, plane)
    assert.throws(() => tree.flip(id, true), { tvpMessage: { id: 'TVPSrcRectOutOfBitmap', args: [] } })
    assert.equal(tree.get(id).imageModified, false)
    assert.equal(tree.get(id).province!.readData, plane)
    assert.deepEqual([...plane], [7, 9])
    assert.equal(tree.getPixel(id, 0, 0, 'main'), 0x030000)
    assert.equal(tree.getPixel(id, 0, 0, 'mask'), 132)
    assert.equal(tree.rowImageLoad(ticket, 0, row), false)
  } finally { tree.clear() }
})

test('two-axis display growth discards old bottom hotspots even when the final province dimensions match', () => {
  const tree = new LayerTree(), id = tree.create(0), peer = tree.create(0)
  try {
    tree.resizeImage(id, 5, 3)
    const ids = Uint8Array.from({ length: 15 }, (_, i) => i + 1)
    tree.provinceImage(id, ids)
    tree.resize(peer, 5, 3)
    tree.assignImages(peer, id)
    const ticket = tree.beginImageLoad(id)
    assert(tree.sizeImageLoad(ticket, 3, 2))
    const original = tree.get(peer).province!.readData
    assert.equal(tree.get(id).province!.readData, original)
    tree.resize(id, 5, 3)
    tree.set(id, 'imageWidth', 3)
    tree.set(id, 'imageHeight', 2)
    tree.resize(id, 3, 2)
    assert(tree.rowImageLoad(ticket, 1, new Uint8Array(12).fill(42)))
    assert.equal(tree.bitmap(id).clip.width, 5)
    tree.resize(id, 5, 3)
    assert(!tree.rowImageLoad(ticket, 1, new Uint8Array(12)))
    assert.equal(tree.getPixel(id, 0, 1, 'main'), 0x2a2a2a)
    assert.notEqual(tree.get(id).province!.readData, original)
    assert.deepEqual(tree.get(id).province!.readData, ids.slice().fill(0, 10))
    assert.deepEqual(original, ids)
    assert.equal(tree.inspect().bitmapBytes, 150)
  } finally { tree.clear() }
})

test('rejected recovery keeps both planes and offsets and allows the interrupted decoder to continue', () => {
  const tree = new LayerTree(), id = tree.create(0)
  try {
    tree.resize(id, 5, 3)
    tree.resizeImage(id, 7, 5)
    tree.imagePosition(id, -2, -2)
    tree.setPixel(id, 6, 4, 77, 'province')
    const ticket = tree.beginImageLoad(id)
    assert(tree.sizeImageLoad(ticket, 3, 2))
    const layer = tree.get(id), saved = { ...layer }
    assert.throws(() => tree.bounds(id, 1, 1, -1, 2), { tvpMessage: { id: 'TVPInvalidParam', args: [] } })
    assert.throws(() => tree.resizeImage(id, 4096, 4096), /64 MiB budget/)
    assert.deepEqual({ ...layer }, saved)
    assert.equal(tree.getPixel(id, 6, 4, 'province'), 77)
    assert(tree.rowImageLoad(ticket, 0, new Uint8Array(12)))
  } finally { tree.clear() }
})

test('blur errors retain the TVP message for the area and the Win32 center check', () => {
  const image = new Bitmap(3, 2)
  for (const [x, y, name] of [
    [2048, 2048, 'TVPBoxBlurAreaMustBeSmallerThan16Million'],
    [-0x80000000, 0, 'TVPBoxBlurAreaMustContainCenterPixel'],
    [1, -0x80000000, 'TVPBoxBlurAreaMustContainCenterPixel'],
  ] as const) {
    assert.throws(() => boxBlur(image.readPixels, image.clip, x, y, false).next(),
      (e: unknown) => e instanceof TvpError && e.tvpMessage.id === name)
    assert.equal(boxBlur(image.readPixels, { ...old, width: 0 }, x, y, false).next().done, true)
  }
})

for (const type of [1, 2]) for (const lowMemory of [false, true])
  test(`type ${type}, low memory ${lowMemory}: an offset partial image draws only available rows over its parent`, () => {
    const tree = new LayerTree(), root = tree.create(0), child = tree.create(root), scene = new SceneComposer(tree)
    try {
      if (lowMemory) scene.useLowMemory()
      tree.resizeImage(root, 6, 5)
      tree.bitmap(root).fill(tree.bitmap(root).clip, 0xff102030, 0, false)
      tree.set(child, 'type', type)
      tree.resizeImage(child, 5, 4)
      tree.bounds(child, 1, 1, 4, 3)
      tree.imagePosition(child, -1, -1)
      tree.set(child, 'visible', 1)
      const ticket = tree.beginImageLoad(child)
      assert(tree.sizeImageLoad(ticket, 3, 2))
      const row = Uint8Array.of(10, 30, 50, 255, 80, 60, 40, 255, 90, 70, 20, 255)
      assert(tree.rowImageLoad(ticket, 0, row))
      assert(tree.rowImageLoad(ticket, 1, row))
      const expected = tree.bitmap(root).readPixels.data.slice()
      expected.set(row.subarray(4), (6 + 1) * 4)
      const check = () => {
        assert.deepEqual(scene.snapshot(root).data, expected)
        for (const software of [false, true]) {
          const frames = scene.frame(6, 5, 0, 0, 1, undefined, 1, root, software)
          assert.equal(frames.length, 1)
          assert.deepEqual(frames[0]!.pixels.data, expected)
        }
      }
      check()
      assert(tree.setPixel(child, 1, 1, 0x987654, 'main'))
      expected.set([0x98, 0x76, 0x54], (6 + 1) * 4)
      check()
      tree.image(child, new Bitmap(5, 4, 0xffb0b0b0).readPixels)
      const direct = scene.frame(6, 5)
      assert.equal(direct.length, 2)
      assert.equal(direct[1]!.id, child)
      assert.deepEqual(direct[1]!.source, { x: 1, y: 1, width: 4, height: 3 })
    } finally { scene.clear(); tree.clear() }
  })
