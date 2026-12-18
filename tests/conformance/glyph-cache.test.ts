import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FontService } from '../../src/engine/graphics/fonts.ts'
import { GlyphCache } from '../../src/engine/graphics/glyph-cache.ts'
import type { FontSpec, GraphicsDecoder, TextOptions } from '../../src/engine/ports/graphics.ts'

const font: FontSpec = { height: 8, face: 'serif', angle: 0, bold: false, italic: false, underline: false, strikeout: false }
const outline: TextOptions = { antialiased: true, shadowLevel: 512, shadowWidth: 2, shadowColor: 0x776655, shadowX: 0, shadowY: 1 }
async function finish<T>(work: Generator<void, T>): Promise<T> {
  for (;;) {
    const step = work.next()
    if (step.done) return step.value
  }
}
function fixture() {
  let generation = 0, calls = 0, yields = 0
  const bytes = new Uint8Array(readFileSync(new URL('../fixtures/font/coverage-v1.tft', import.meta.url))),
    mapping = { name: 'mapped.tft', size: bytes.length, read: async () => bytes },
    coverage = Uint8Array.of(0, 64, 255, 0),
    graphics: GraphicsDecoder = {
      get glyphCacheRevision() { return generation },
      async decode() { throw new Error('unexpected image') },
      measure: text => ({ width: text.length * 4, height: 8, ascent: 6 }),
      cachedAscent: () => 6,
      text() { throw new Error('unexpected fallback') },
      glyph() { calls++; return { width: 4, height: 1, left: -2, top: 3, advance: 7, padded: true, coverage } },
    },
    service = new FontService(() => mapping, graphics, async work => {
      for (;;) {
        const step = work.next()
        if (step.done) return step.value
        yields++
      }
    })
  return { service, coverage, replace() { generation++ }, calls: () => calls, yields: () => yields }
}

test('successive dialogue calls reuse uncolored glyphs and blurs while retaining independent pixels and pen offsets', async t => {
  const f = fixture(), draw = (color: number, options = outline) => f.service.draw('AA', font, color, options)
  t.after(() => f.service.dispose())
  const first = await draw(0x112233), original = structuredClone(first), cold = f.yields()
  assert.equal(f.calls(), 1)
  assert.deepEqual(first.map(p => [p.x, p.y, p.pixels.left, p.pixels.top]), [[0,1,-3,1],[7,1,-3,1],[0,0,-1,3],[7,0,-1,3]])
  for (const image of first) image.pixels.data.fill(0)
  f.coverage.fill(0)
  const hot = await draw(0x112233)
  assert.deepEqual(hot, original)
  assert(f.yields() - cold < cold, 'The cached shadow must skip the blur pass')
  const changed = await draw(0xabcdef, { ...outline, shadowX: -3, shadowY: 5, shadowColor: 0x123456 })
  assert.equal(f.calls(), 1)
  assert.deepEqual(changed.map(p => [p.x, p.y]), [[-3,5],[4,5],[0,0],[7,0]])
  assert.deepEqual([...changed[2]!.pixels.data], [171,205,239,64,171,205,239,255])
  assert.deepEqual([...changed[0]!.pixels.data.subarray(0,3)], [18,52,86])
  f.replace()
  assert.deepEqual(await draw(0), [])
  assert.equal(f.calls(), 2)
})

test('font identity, orientation, blur, antialias, mapping and catalog changes cannot reuse another face', async t => {
  const f = fixture(), draw = (spec = font, options = outline) => f.service.draw('A', spec, 0xffffff, options)
  t.after(() => f.service.dispose())
  const original = await draw()
  for (const changes of [{ angle: 2700 }, { bold: true }, { italic: true }, { height: 10 },
    { mappingHeight: -8 }, { underline: true }, { strikeout: true }, { verticalFace: true }, { face: 'monospace' }])
    await draw({ ...font, ...changes })
  await draw(font, { ...outline, antialiased: false })
  await draw(font, { ...outline, shadowWidth: -2 })
  await draw(font, { ...outline, shadowLevel: 255 })
  assert.equal(f.calls(), 13)
  assert.deepEqual(await draw(), original)
  assert.equal(f.calls(), 13)
  f.service.registerSystem(['Example'])
  await draw()
  assert.equal(f.calls(), 14)
  await f.service.map(font, 'mapped.tft')
  const mapped = await draw()
  assert.equal(mapped.at(-1)!.native65, true)
  assert.deepEqual(await draw(), mapped)
  f.service.compact()
  assert.deepEqual(await draw(), mapped)
  assert.equal(f.calls(), 14)
  f.service.unmap(font)
  assert.deepEqual(await draw(), original)
  assert.equal(f.calls(), 15)
})

test('a glyph raster suspended across compact may finish but cannot repopulate the released cache', async t => {
  let calls = 0, signal!: () => void, release!: () => void
  const entered = new Promise<void>(resolve => { signal = resolve }),
    paused = new Promise<void>(resolve => { release = resolve }),
    service = new FontService(() => { throw new Error('unexpected file') }, {
      glyphCacheRevision: 0, async decode() { throw new Error('unexpected image') },
      measure: () => ({ width: 8, height: 8 }),
      text() { calls++; return { width: 1, height: 1, data: Uint8Array.of(0, 0, 0, 255), padded: true } },
    }, async work => {
      const step = work.next()
      if (step.done) return step.value
      signal(); await paused
      return finish(work)
    })
  t.after(() => { release(); service.dispose() })
  const draw = () => service.draw('A', font, 42, outline), before = draw()
  await entered
  service.compact()
  release()
  const held = await before
  assert.deepEqual(await draw(), held)
  assert.deepEqual(await draw(), held)
  assert.equal(calls, 2)
})

test('glyph LRU counts both native entry tiers and bounds owned coverage bytes independently', () => {
  const cache = new GlyphCache(), raster = { dx: 1, dy: 0,
    mask: { width: 1, height: 1, left: 0, top: 0, coverage: Uint8Array.of(255) } }
  for (const maximum of [1300, 100]) {
    if (maximum === 100) cache.useLowMemory()
    for (let i = 0; i < maximum; i++) cache.put(String(i), raster)
    assert(cache.get('0'))
    cache.put('next', raster)
    assert.equal(cache.get('1'), undefined)
    assert(cache.get('0'))
  }
  cache.clear()
  const large = { ...raster, mask: { ...raster.mask, width: 2048, height: 2048, coverage: new Uint8Array(4194304) } }
  cache.put('a', large); cache.put('b', large)
  assert(!cache.get('a'))
  assert(cache.get('b'))
  cache.useRevision(14)
  assert(!cache.get('b'))
})

test('cached cells recolor the original outline, keep offsets, and honor changes in roster, raster and mapping', async t => {
  const f = fixture(), service = f.service
  t.after(() => service.dispose())
  const warm = () => service.draw('A', font, 0xff00ff, outline, 'auto')
  const next = { ...outline, shadowX: -2, shadowY: 3, shadowColor: 0x123456 }
  const read = () => service.cachedCell('A', font, 0xf0c960, next)
  assert.equal(read(), undefined)
  await warm()
  await Promise.resolve()
  const calls = f.calls(), yields = f.yields()
  const first = read()
  assert(first)
  assert.equal(f.calls(), calls)
  assert.equal(f.yields(), yields)
  assert.deepEqual(first.map(({ x, y }) => [x, y]), [[-2, 3], [0, 0]])
  assert.deepEqual([...first[0]!.pixels.data.slice(0, 3)], [18, 52, 86])
  assert.deepEqual([...first[1]!.pixels.data.slice(0, 3)], [240, 201, 96])
  const expected = structuredClone(first)
  for (const draw of first) draw.pixels.data.fill(0)
  assert.deepEqual(read(), expected)
  for (const ch of ['B', '', 'AA', '\0']) assert.equal(service.cachedCell(ch, font, 0, next), undefined)
  for (const fields of [{ height: 12 }, { angle: 900 }, { italic: true }, { faceIsFileName: true }])
    assert.equal(service.cachedCell('A', { ...font, ...fields }, 0, next), undefined)
  for (const fields of [{ shadowLevel: 255 }, { shadowWidth: 3 }, { antialiased: false }])
    assert.equal(service.cachedCell('A', font, 0, { ...next, ...fields }), undefined)
  const queued = service.draw('A', font, 0xf0c960, next, 'auto')
  assert.equal(read(), undefined)
  assert.deepEqual(await queued, expected)
  await Promise.resolve()
  assert.deepEqual(read(), expected)
  f.replace()
  assert.equal(read(), undefined)
  await warm()
  await Promise.resolve()
  assert.deepEqual(read(), expected)
  service.registerSystem(['another'])
  assert.equal(read(), undefined)
  await warm()
  await Promise.resolve()
  assert.deepEqual(read(), expected)
  service.compact()
  assert.equal(read(), undefined)
  await warm()
  await service.map(font, 'mapped.tft')
  await warm()
  await Promise.resolve()
  assert.equal(read(), undefined)
})

test('only bounded single-cell rasters with the current ascent can draw without suspending', async t => {
  let ascent: number | undefined = 4
  const service = new FontService(() => { throw new Error('Unexpected lookup') }, {
    glyphCacheRevision: 0,
    async decode() { throw new Error('Unexpected image') },
    text() { throw new Error('Unexpected text fallback') },
    measure() { return { width: 1, height: 8, ascent: 4 } },
    cachedAscent() { return ascent },
    glyph(character) {
      const height = character === 'A' ? 64 : 65
      return { width: 64, height, advance: 1, top: 0, left: 0, coverage: new Uint8Array(64 * height).fill(127) }
    },
  }, finish)
  t.after(() => service.dispose())
  const plain = { ...outline, shadowLevel: 0 }
  const read = () => service.cachedCell('A', font, 0xfefefe, plain)
  const draws = await service.draw('AB', font, 0xfefefe, plain, 'auto')
  await Promise.resolve()
  assert.deepEqual(read(), [draws[0]])
  assert.equal(service.cachedCell('B', font, 0, plain), undefined)
  ascent = undefined
  assert.equal(read(), undefined)
  ascent = 5
  assert.equal(read(), undefined)
  ascent = 4
  const shadow = { ...plain, shadowLevel: 255, shadowWidth: 0 }
  await service.draw('A', font, 0, shadow, 'auto')
  await Promise.resolve()
  assert.equal(service.cachedCell('A', font, 0, shadow), undefined)
  service.useLowMemory()
  assert.equal(read(), undefined)
})
