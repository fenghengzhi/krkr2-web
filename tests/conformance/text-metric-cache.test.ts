import assert from 'node:assert/strict'
import test from 'node:test'
import { Bitmap } from '../../src/engine/graphics/bitmap.ts'
import { BitmapFontMetrics } from '../../src/engine/graphics/font-metrics.ts'
import { FontService } from '../../src/engine/graphics/fonts.ts'

test('a physical font replacement retires repeated bitmap widths even during a pending measurement', async () => {
  let faces = 0, glyphs = 0, reads = 0
  const service = new FontService(() => assert.fail('Unexpected file'), {
    get systemFontRevision() { return faces },
    get glyphCacheRevision() { return glyphs },
    async decode() { return assert.fail('Unexpected decode') },
    text() { return assert.fail('Unexpected raster') },
  }, async () => assert.fail('Unexpected draw'))
  const bitmap = new Bitmap(2, 2), cache = new BitmapFontMetrics(), revision = () => service.metricsRevision
  const read = (width: number) => cache.measure(bitmap, 'face', revision, 'A', async () => {
    reads++
    return { width, height: 20 }
  })
  const cached = () => cache.cellWidth(bitmap, 'face', revision(), 'A', 20, () => assert.fail('Unexpected lookup'))
  try {
    assert.equal((await read(13)).width, 13)
    glyphs++
    service.compact()
    assert.equal(cached(), 13)
    assert.equal((await read(99)).width, 13)
    faces++
    assert.equal(cached(), undefined)
    const wide = read(18)
    faces++
    assert.equal((await wide).width, 18)
    assert.equal(cached(), undefined)
    assert.equal((await read(10)).width, 10)
    assert.equal(cached(), 10)
    assert.equal(reads, 3)
  } finally { service.dispose() }
})

test('bitmap text metrics keep successful empty state, retry preparation errors and do not retain a retired measurement', async () => {
  const bitmap = new Bitmap(2, 2), cache = new BitmapFontMetrics(), failure = new Error('Font preparation failed')
  let loads = 0, revision = 0
  const load = async () => { loads++; return { width: 7, height: 24 } }
  await assert.rejects(cache.measure(bitmap, 'font', () => revision, '', async () => { loads++; throw failure }), (error) => error === failure)
  assert.deepEqual(await cache.measure(bitmap, 'font', () => revision, '', load), { width: 0, height: 0 })
  assert.equal(loads, 2)
  assert.deepEqual(await cache.measure(bitmap, 'font', () => revision, '', load), { width: 0, height: 0 })
  assert.equal(loads, 2)
  assert.deepEqual(await cache.measure(bitmap, 'font', () => revision, 'A', load), { width: 7, height: 24 })
  assert.deepEqual(await cache.measure(bitmap, 'font', () => revision, '', async () => ({ width: 0, height: 24 })), { width: 0, height: 24 })
  let release!: (value: { width: number; height: number }) => void
  const pending = cache.measure(bitmap, 'font', () => revision, 'B', () => new Promise((resolve) => { release = resolve }))
  cache.changed(bitmap)
  release({ width: 9, height: 24 })
  assert.deepEqual(await pending, { width: 9, height: 24 })
  assert.deepEqual(await cache.measure(bitmap, 'font', () => revision, '', load), { width: 0, height: 0 })
  await cache.measure(bitmap, 'font', () => revision, 'A', load)
  revision++
  assert.deepEqual(await cache.measure(bitmap, 'font', () => revision, '', load), { width: 0, height: 0 })
  cache.clear()
})

test('a cached cell changes the last string only on an exact prepared bitmap, signature and revision', async () => {
  const bitmap = new Bitmap(3, 3), cache = new BitmapFontMetrics()
  let lookups = 0
  const lookup = () => { lookups++; return 13 }
  const stale = () => { throw new Error('Unexpected lookup') }
  assert.equal(cache.cellWidth(bitmap, 'font', 1, 'A', 16, stale), undefined)
  cache.apply(bitmap, 'font', 1)
  assert.equal(cache.cellWidth(bitmap, 'font', 1, 'A', 16, stale), undefined)
  await cache.measure(bitmap, 'font', () => 1, 'A', async () => ({ width: 7, height: 16 }))
  assert.equal(cache.cellWidth(bitmap, 'font', 1, 'A', 16, stale), 7)
  for (const text of ['', '\0', 'AB', '🌊'])
    assert.equal(cache.cellWidth(bitmap, 'font', 1, text, 16, stale), undefined)
  assert.equal(cache.cellWidth(bitmap, 'font', 2, 'B', 16, stale), undefined)
  assert.equal(cache.cellWidth(bitmap, 'other', 1, 'B', 16, stale), undefined)
  for (const unavailable of [undefined, NaN, 0.25, 2 ** 53])
    assert.equal(cache.cellWidth(bitmap, 'font', 1, 'B', 16, () => unavailable), undefined)
  assert.deepEqual(await cache.measure(bitmap, 'font', () => 1, 'A', stale), { width: 7, height: 16 })
  assert.equal(cache.cellWidth(bitmap, 'font', 1, 'B', 16, lookup), 13)
  assert.equal(lookups, 1)
  assert.deepEqual(await cache.measure(bitmap, 'font', () => 1, 'B', stale), { width: 13, height: 16 })
  cache.changed(bitmap)
  assert.equal(cache.cellWidth(bitmap, 'font', 1, 'B', 16, stale), undefined)
})

test('drawing eligibility never detaches an assigned plane or changes the last measured string', async () => {
  const cache = new BitmapFontMetrics(), bitmap = new Bitmap(4, 2)
  assert.equal(cache.canDraw(bitmap, 'face', 1), false)
  await cache.measure(bitmap, 'face', () => 1, 'A', async () => ({ width: 6, height: 15 }))
  assert(cache.canDraw(bitmap, 'face', 1))
  assert(!cache.canDraw(bitmap, 'face', 2))
  assert(!cache.canDraw(bitmap, 'other', 1))
  let checks = 0
  const shared = bitmap.share(() => { checks++; return true })
  assert(!cache.canDraw(bitmap, 'face', 1))
  assert.equal(checks, 0)
  assert.equal(bitmap.readPixels, shared.readPixels)
  assert.equal(cache.cellWidth(bitmap, 'face', 1, 'A', 15, () => assert.fail()), 6)
  bitmap.independ()
  assert.equal(checks, 1)
  assert(!cache.canDraw(bitmap, 'face', 1))
  cache.apply(bitmap, 'face', 1)
  assert(cache.canDraw(bitmap, 'face', 1))
  cache.changed(bitmap)
  assert(!cache.canDraw(bitmap, 'face', 1))
})
