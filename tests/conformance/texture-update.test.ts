import assert from 'node:assert/strict'
import test from 'node:test'
import { Bitmap } from '../../src/engine/graphics/bitmap.ts'
import { LayerTree } from '../../src/engine/scene/layers.ts'
import { SceneComposer } from '../../src/engine/scene/composer.ts'

test('ordinary Layer updates span every written row in bitmap coordinates, independent of the viewport', () => {
  const tree = new LayerTree(), root = tree.create(0), layer = tree.create(root),
    composer = new SceneComposer(tree)
  tree.resize(root, 80, 40)
  tree.resizeImage(layer, 128, 56)
  tree.resize(layer, 80, 40)
  tree.set(layer, 'visible', 1)
  tree.set(layer, 'imageLeft', -16)
  const bitmap = tree.bitmap(layer), draw = () => composer.frame(160, 80, 0, 0, 2)[1]!
  const first = draw()
  assert.equal(first.update, undefined)
  assert.equal(first.source.x, 16)
  const clip = { x: 2, y: 4, width: 84, height: 40 }
  bitmap.setClip(clip)
  // Text and its shadow can both change before the next screen submission.
  const glyph = new Bitmap(12, 10, 0x8040a0d0)
  bitmap.composite(glyph.readPixels, -4, 0, 0)
  bitmap.composite(glyph.readPixels, 14, 9, 0, 255, false, true)
  bitmap.setPixel(80, 30, 56, 'mask')
  assert.equal(bitmap.setPixel(90, 31, 55, 'mask'), false)
  const second = draw()
  assert.deepEqual(second.update, { from: first.revision, area: { x: 2, y: 4, width: 79, height: 27 } })
  bitmap.resetClip()
  bitmap.setPixel(127, 55, 0x123456, 'main')
  const third = draw()
  assert.deepEqual(third.update, { from: second.revision, area: { x: 127, y: 55, width: 1, height: 1 } })
  assert.equal(third.pixels.data.at(-2), 0x56)
  assert.equal(draw().update, undefined)
  // Skipping second would leave the receiver on first, which cannot use
  // third's hint. The complete backing still carries all earlier edits.
  assert.notEqual(third.update!.from, first.revision)
  assert.equal(third.pixels.data[(30 * 128 + 80) * 4 + 3], 56)
  assert.equal(second.update!.area.width, 79)
})

test('full rewrites, mutable views, resize and shared images cannot reuse an unrelated patch', () => {
  const image = new Bitmap(40, 20, 0xff225599)
  image.frameUpdate()
  const shared = image.share(() => true), original = image.revision
  image.setPixel(3, 4, 1, 'main')
  assert.equal(shared.getPixel(3, 4, 'main'), 0x225599)
  assert.equal(shared.frameUpdate(), undefined)
  assert.deepEqual(image.frameUpdate(), { from: original, area: { x: 3, y: 4, width: 1, height: 1 } })
  const box = { x: 9, y: 10, width: 15, height: 5 }
  for (const reset of [
    () => image.fill(image.clip, 0xff203040, 1, false),
    () => image.flip(true),
    () => image.writeBytes(new Uint8Array(16), 56),
    () => image.resize(48, 25),
    () => image.touch(),
    () => { image.pixels.data[0] = 222 },
  ]) {
    image.fill(box, 0xff123456, 1, false)
    reset()
    image.fill(box, 0xff132456, 1, false)
    assert.equal(image.frameUpdate(), undefined)
  }
})

test('applying only the coalesced changes reconstructs the entire RGBA image after clipped sprite operations', () => {
  const image = new Bitmap(61, 23, 0x89122334), sprite = new Bitmap(19, 10, 0x88556677),
    bytes = image.readPixels.data.slice(), clip = { x: 9, y: 2, width: 48, height: 20 }
  image.setClip(clip)
  image.frameUpdate()
  for (const write of [
    () => image.copy(sprite, 4, 0, sprite.clip, 0),
    () => image.copyPixels(sprite.readPixels, 52, 17, sprite.clip),
    () => image.operate(sprite.readPixels, 37, 10, sprite.clip, 2, 0, 180),
    () => image.color({ x: 0, y: 0, width: 17, height: 19 }, 0xfedcba, 111, 0),
    () => image.grayscale(),
    () => image.adjustGamma(Array(3).fill({ floor: 20, ceil: 223, gamma: 1.1 })),
  ]) {
    const revision = image.revision
    write()
    const update = image.frameUpdate()
    assert(update && update.from === revision)
    const { x, y, width, height } = update.area
    assert(width * height <= clip.width * clip.height)
    for (let row = y; row < y + height; row++) {
      const offset = (row * image.width + x) * 4
      bytes.set(image.readPixels.data.subarray(offset, offset + width * 4), offset)
    }
    assert.deepEqual(bytes, image.readPixels.data)
  }
})
