import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { shadowGlyph, colorGlyph } from '../../src/engine/graphics/glyph.ts'
const reference = JSON.parse(
  readFileSync(new URL('../fixtures/font/native.json', import.meta.url), 'utf8'),
)
function finish<T>(work: Generator<void, T>): T {
  while (true) {
    const next = work.next()
    if (next.done) return next.value
  }
}
const mask = {
  width: 4,
  height: 3,
  left: -2,
  top: 3,
  coverage: new Uint8Array([0, 16, 64, 128, 255, 32, 200, 70, 30, 1, 254, 128]),
}
test('integer glyph shadow agrees with 30 independent native radius/level outputs', () => {
  for (const sample of reference.reports[0].shadows) {
    const actual = finish(shadowGlyph(mask, sample.level, sample.radius))
    assert.deepEqual([...actual.coverage], sample.coverage)
    assert.equal(actual.width, sample.width)
    assert.equal(actual.height, sample.height)
    assert.equal(actual.left, mask.left - sample.radius)
    assert.equal(actual.top, mask.top - sample.radius)
    if (sample.radius) {
      const negative = finish(shadowGlyph(mask, sample.level, -sample.radius))
      assert.deepEqual(negative.coverage, actual.coverage)
      assert.equal(negative.left, mask.left + sample.radius)
    }
  }
})
test('glyph coloring preserves every coverage byte and excludes color alpha', () => {
  const pixels = finish(colorGlyph(mask, 0xff123456))
  assert.equal(pixels.left, -2)
  assert.equal(pixels.top, 3)
  for (let i = 0; i < mask.coverage.length; i++)
    assert.deepEqual([...pixels.data.subarray(i * 4, i * 4 + 4)], [18, 52, 86, mask.coverage[i]])
})

test('mapped TFT shadows retain their native 65-level rounding before expansion to public RGBA', () => {
  const row = [0,64,128,192,255,192,64,0], glyph = { width: 8, height: 3, left: 0, top: 0,
    native65: true, coverage: Uint8Array.from([...row, ...row, ...row]) }
  const half = finish(shadowGlyph(glyph, 128, 0))
  assert.equal(half.native65, true)
  assert.deepEqual([...half.coverage.slice(0, 8)], [0,32,64,96,128,96,32,0])
  const blurred = finish(shadowGlyph(glyph, 255, 1))
  assert.equal(blurred.native65, true)
  assert.deepEqual([blurred.width, blurred.height, blurred.left, blurred.top], [10,5,-1,-1])
  assert.deepEqual([...blurred.coverage.slice(20, 30)], [0,12,56,108,176,192,152,68,12,0])
})

test('KAG outline emphasis 512 saturates coverage instead of rejecting it or wrapping an alpha byte', () => {
  const values = [0,16,64,128,200,255], plain = { width: 6, height: 1, left: 0, top: 0, coverage: Uint8Array.from(values) }
  assert.deepEqual([...finish(shadowGlyph(plain, 512, 0)).coverage], [0,32,128,255,255,255])
  assert.deepEqual([...finish(shadowGlyph(plain, 256, 0)).coverage], values)
  const row = [0,64,128,192,255,192,64,0], mapped = { width: 8, height: 3, left: 0, top: 0,
    native65: true, coverage: Uint8Array.from([...row, ...row, ...row]) }
  assert.deepEqual([...finish(shadowGlyph(mapped, 512, 0)).coverage.slice(0,8)], [0,128,255,255,255,255,128,0])
  const blurred = finish(shadowGlyph(mapped, 512, 1))
  assert.deepEqual([blurred.width,blurred.height,blurred.left,blurred.top], [10,5,-1,-1])
  assert.deepEqual([...blurred.coverage.slice(21,29)], [36,120,240,255,255,255,156,36])
})

for (const native65 of [false, true]) {
  test(`large ${native65 ? '65-level' : 'Canvas'} shadows match individual stamps at every pixel and all four edges`, () => {
    const width = 920, height = 800, coverage = new Uint8Array(width * height)
    // Include row boundaries, long equal runs, faint strokes, and ink just
    // before and after the same row in the circular buffer is recycled.
    const values = native65 ? [4, 64, 124, 128, 192, 252, 255] : [1, 13, 62, 127, 183, 254, 255]
    for (let y = 0; y < height; y++) {
      const start = y * width
      coverage.fill(values[y % values.length]!, start, start + y % 19 + 1)
      coverage.fill(values[(y + 1) % values.length]!, start + width - 9, start + width)
      if (y % 11 < 2) coverage.fill(255, start + 128, start + 192)
      if (y % 13 === 0) coverage.fill(128, start + 192, start + 216)
    }
    coverage.fill(255, 0, width)
    coverage.fill(255, -width)
    const original = coverage.slice(), input = { width, height, left: -27, top: 13, native65, coverage }
    const interrupted = shadowGlyph(input, 1024, 5)
    for (let i = 0; i < 12; i++) assert.equal(interrupted.next().done, false)
    assert.equal(interrupted.return(mask).done, true)
    assert.deepEqual(coverage, original)

    // Independently tabulated radius five, 101 offsets summing to 250.
    // floor(2^18/250) = 1048. At 1024 even weight one survives for full ink.
    const quadrant = ['654321', '554321', '444321', '333210', '222110', '111000']
    assert(101 * coverage.length > 64 * 1024 * 1024)
    const expected = new Uint8Array((width + 10) * (height + 10))
    for (let src = 0; src < original.length; src++) {
      if (!original[src]) continue
      const ink = native65 ? Math.round(original[src]! / 4) : original[src]!
      const at = Math.floor(src / width) * (width + 10) + src % width
      for (let y = 0; y <= 10; y++) for (let x = 0; x <= 10; x++) {
        const weight = Number(quadrant[Math.abs(y - 5)]![Math.abs(x - 5)]!)
        const delta = Math.floor(ink * weight * 1048 / 65536) * (native65 ? 4 : 1)
        const pos = at + y * (width + 10) + x
        expected[pos] = Math.min(255, expected[pos]! + delta)
      }
    }
    for (const radius of [5, -5]) {
      const result = finish(shadowGlyph(input, 1024, radius))
      assert.deepEqual([result.width, result.height, result.left, result.top, !!result.native65],
        [width + 10, height + 10, -27 - radius, 13 - radius, native65])
      assert.equal(result.coverage.length, expected.length)
      assert.equal(expected.findIndex((v, i) => result.coverage[i] !== v), -1)
      assert.deepEqual(coverage, original)
    }
  })
}

test('a wide shadow rounded entirely to zero still returns its original expanded box', () => {
  const input = { width: 128, height: 128, left: 2, top: -6, coverage: new Uint8Array(128 * 128).fill(255) }
  for (const native65 of [false, true]) {
    const result = finish(shadowGlyph({ ...input, native65 }, 255, -64))
    assert.deepEqual([result.width, result.height, result.left, result.top, !!result.native65], [256, 256, 66, 58, native65])
    assert.deepEqual(result.coverage, new Uint8Array(256 * 256))
  }
})

test('overly fragmented shadows still hit the work limit without changing the source', () => {
  const coverage = new Uint8Array(920 * 800)
  for (let i = 0; i < coverage.length; i++) coverage[i] = i % 2 ? 255 : 252
  const input = { width: 920, height: 800, left: -2, top: 1, coverage, native65: true }, original = coverage.slice()
  assert.throws(() => finish(shadowGlyph(input, 1024, 5)), /Glyph shadow work exceeds/)
  assert.deepEqual(coverage, original)
  const lighter = shadowGlyph(input, 128, 0)
  assert.equal(lighter.next().done, false)
  const result = finish(lighter)
  assert.deepEqual([...result.coverage.slice(0, 4)], [124, 128, 124, 128])
})
