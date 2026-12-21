import assert from 'node:assert/strict'
import test from 'node:test'
import { Bitmap } from '../../src/engine/graphics/bitmap.ts'
import { imageTypes } from '../../src/engine/graphics/blend.ts'
import { ProvincePlane } from '../../src/engine/graphics/province.ts'

const width = 13, height = 9
const clip = { x: 1, y: 1, width: 11, height: 7 }
const source = { x: -1, y: -1, width: width + 2, height: height + 2 }
const shifts = [[0, 0], [1, 0], [-2, 0], [0, 1], [0, -2], [2, 1], [2, -1], [-2, 1], [-2, -1]] as const
const bytes = Uint8Array.from({ length: width * height * 4 }, (_, i) =>
  i % 4 === 3 && i % 9 < 6 ? 255 : (11 + 73 * i + Math.floor(i / 7)) & 255)
function makeBitmap() {
  const bitmap = new Bitmap(width, height)
  bitmap.writeBytes(bytes)
  bitmap.setClip(clip)
  bitmap.frameUpdate()
  return bitmap
}

test('clipped scrolling keeps the correct RGB, mask and province bytes in each direction', () => {
  const regions = bytes.slice(0, width * height)
  for (const [dx, dy] of shifts) {
    const left = dx - 1, top = dy - 1
    for (const part of ['rgba', 'rgb', 'mask', 'province', 'pixels', 'pixels-rgb'] as const) {
      const expected = (part === 'province' ? regions : bytes).slice()
      // Sample the immutable picture at the inverse displacement. Only the
      // MainImage paths use a local clip. ProvincePlane has its own bounds.
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const sx = x - dx, sy = y - dy
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue
        const dst = y * width + x, src = sy * width + sx
        if (part === 'province') expected[dst] = regions[src]!
        else if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
          if (part !== 'mask') expected.set(bytes.subarray(src * 4, src * 4 + 3), dst * 4)
          if (part !== 'rgb' && part !== 'pixels-rgb') expected[dst * 4 + 3] = bytes[src * 4 + 3]!
        }
      }
      const label = `${part} moved by (${dx},${dy})`
      if (part === 'province') {
        const plane = new ProvincePlane(width, height, regions)
        assert(plane.copy(plane, left, top, source))
        assert.deepEqual(plane.readData, expected, label)
      } else {
        const bitmap = makeBitmap(), from = bitmap.revision
        if (part === 'pixels' || part === 'pixels-rgb')
          assert(bitmap.copyPixels(bitmap.readPixels, left, top, source, part === 'pixels-rgb'))
        else assert(bitmap.copy(bitmap, left, top, source, part === 'mask' ? 2 : 1, part === 'rgb'))
        assert.deepEqual(bitmap.readPixels.data, expected, label)
        const x = Math.max(1, dx), y = Math.max(1, dy)
        assert.deepEqual(bitmap.frameUpdate(), { from, area: {
          x, y, width: Math.min(width - 1, width + dx) - x, height: Math.min(height - 1, height + dy) - y,
        } }, label)
      }
    }
  }
})

test('in-place blends preserve original inputs and paired pixel alignment across scroll directions', () => {
  const pristine = { width, height, data: bytes }
  for (const mode of imageTypes) for (const [dx, dy] of shifts)
    for (const [face, opacity, hold] of [[1, 255, false], [1, 159, true], [0, 177, false], [4, 255, false]] as const) {
      const actual = makeBitmap(), expected = makeBitmap()
      expected.operate(pristine, dx - 1, dy - 1, source, mode, face, opacity, hold)
      actual.operate(actual.readPixels, dx - 1, dy - 1, source, mode, face, opacity, hold)
      assert.deepEqual(actual.readPixels.data, expected.readPixels.data, `${mode}/${face}/${opacity}/${dx},${dy}`)
    }
})

test('self-copy detaches assigned images once and does not clone an exclusive bitmap for a small scroll', () => {
  const original = makeBitmap(), target = original.share(() => true), before = target.readPixels.data
  assert.equal(before, original.readPixels.data)
  target.copy(target, 2, 1, { x: 1, y: 1, width: 6, height: 3 }, 0)
  assert.notEqual(target.readPixels.data, before)
  assert.deepEqual(before, bytes)
  const data = target.readPixels.data
  Object.defineProperty(data, 'slice', { value() { throw new Error('Unexpected image snapshot') } })
  const area = { x: 1, y: 1, width: 5, height: 3 }
  assert(target.copy(target, 2, 1, area, 0))
  assert(target.copy(target, 2, 1, area, 2))
  assert(target.copyPixels(target.readPixels, 2, 2, area, true))
  assert(target.operate(target.readPixels, 2, 1, area, 2, 1))
  assert.equal(target.readPixels.data, data)
  assert.deepEqual(original.readPixels.data, bytes)
})

test('subviews sharing the output buffer respect byte offsets and different row strides', () => {
  for (const [offset, stride] of [[4, width], [width * 4, width - 2], [0, width + 1]] as const) {
    const actual = makeBitmap(), expected = makeBitmap()
    const input = actual.readPixels.data.subarray(offset)
    const view = { width: stride, height: Math.floor(input.length / (4 * stride)), data: input }
    const rect = { x: 0, y: 0, width: 10, height: 7 }
    actual.copyPixels(view, 2, 1, rect)
    expected.copyPixels({ ...view, data: bytes.subarray(offset) }, 2, 1, rect)
    assert.deepEqual(actual.readPixels.data, expected.readPixels.data)
  }
})
