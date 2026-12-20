import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { FontSpec, GraphicsDecoder, TextOptions } from '../../src/engine/ports/graphics.ts'
import { FontService } from '../../src/engine/graphics/fonts.ts'
import { resampleGlyph } from '../../src/engine/graphics/glyph.ts'

async function finish<T>(work: Generator<void, T>): Promise<T> {
  for (;;) {
    const next = work.next()
    if (next.done) return next.value
  }
}

for (const scale of [4, 8] as const) {
  test(`res${scale} keeps every native coverage level, partial blocks and signed bearings`, async () => {
    const area = scale ** 2, width = (area + 1) * scale + 1, height = scale + 1,
      coverage = new Uint8Array(width * height)
    for (let level = 0; level <= area; level++)
      for (let pixel = 0; pixel < level; pixel++)
        coverage[Math.floor(pixel / scale) * width + level * scale + pixel % scale] = 255
    coverage[width - 1] = 128
    coverage[2 * width - 1] = 127
    coverage.fill(255, width * scale)
    const original = coverage.slice(), mask = await finish(resampleGlyph({
      width, height, left: -3 * scale - 1, top: 2 * scale - 1, coverage,
    }, scale))
    assert.deepEqual(coverage, original)
    assert.deepEqual([mask.width, mask.height, mask.left, mask.top, mask.native65], [area + 2, 2, -3, 1, true])
    const step = 256 / area
    assert.deepEqual([...mask.coverage], [
      ...Array.from({ length: area + 1 }, (_, count) => Math.min(255, step * count)), step,
      ...Array(area + 1).fill(step * scale), step,
    ])
    const empty = await finish(resampleGlyph({ width: 0, height: 0, left: -1, top: -1, coverage: new Uint8Array() }, scale))
    assert.deepEqual([empty.left, empty.top, empty.coverage.length], [0, 0, 0])
  })
}

const font: FontSpec = { height: 40, face: 'serif', angle: 0, bold: false, italic: false, underline: false, strikeout: false }
const options: TextOptions = { antialiased: true, shadowLevel: 0, shadowWidth: 0, shadowX: 0, shadowY: 0, shadowColor: 0 }

function fixture() {
  const calls: Array<[string, number, boolean]> = [], bytes = new Uint8Array(
    readFileSync(new URL('../fixtures/font/coverage-v1.tft', import.meta.url))),
    graphics: GraphicsDecoder = {
      glyphCacheRevision: 1,
      async decode() { throw new Error('Unexpected image decode') },
      measure: text => ({ width: text.length * 19, drawAdvance: text.length * 17, height: 40, ascent: 30 }),
      text() { throw new Error('Unexpected fallback') },
      glyph(character, physical, aa) {
        calls.push([character, physical.height, aa])
        const factor = physical.height / 40, width = 2 * factor, height = factor,
          coverage = new Uint8Array(width * height)
        for (let y = 0; y < height; y++) coverage.fill(aa ? 73 : 255, y * width, y * width + factor + 1)
        return { width, height, left: -factor, top: 3 * factor, advance: 17 * factor, coverage }
      },
    }, service = new FontService(() => ({ name: 'abc.tft', size: bytes.length, read: async () => bytes }), graphics, finish)
  return { service, calls }
}

test('dialog previews and blank strings leave the first Layer choice open, including at cache hits and after compaction', async t => {
  const { service, calls } = fixture()
  t.after(() => service.dispose())
  const preview = await service.draw('A', font, 0xffffff, options)
  assert.equal(preview[0]!.pixels.data[3], 73)
  await service.measure('A', font)
  await service.draw('\0A', font, 0xffffff, options, 'res4')
  const first = await service.draw('AA', font, 0x204060, options, 'res8')
  assert.deepEqual(calls, [['A', 40, true], ['A', 320, false]])
  assert.deepEqual(first.map(item => [item.native65, item.x, item.y, item.pixels.left, item.pixels.top]),
    [[true, 0, 0, -1, 3], [true, 17, 0, -1, 3]])
  assert.deepEqual([...first[0]!.pixels.data], [32, 64, 96, 255, 32, 64, 96, 32])
  await service.draw('A', font, 0xffff00, options, 'res4')
  assert.equal(calls.length, 2)
  assert.deepEqual(await service.draw('A', font, 0xffffff, options), preview)
  service.compact()
  const custom = await service.draw('BB', { ...font, angle: 2700 }, 0xffffff,
    { ...options, shadowLevel: 128, shadowColor: 0x123456, shadowX: 3, shadowY: -1 }, 'api')
  assert.deepEqual(calls.at(-1), ['B', 320, false])
  assert.deepEqual(custom.map(item => [item.x, item.y]), [[3, -1], [3, 16], [0, 0], [0, 17]])
  assert.deepEqual([...custom[0]!.pixels.data], [18, 52, 86, 128, 18, 52, 86, 16])
})

for (const scale of [4, 8]) test(`res${scale} measures the file but positions the next character after its actual substitute`, async t => {
  let renders = 0
  const graphics: GraphicsDecoder = {
    glyphCacheRevision: 0,
    async decode() { throw new Error('Unexpected image') },
    measure: text => ({ width: text.length * 40, height: 40, ascent: 34 }),
    text() { throw new Error('Unexpected system run') },
    glyph(ch, spec) {
      renders++
      const side = spec.rasterScale ?? 1
      return { width: side, height: side, coverage: new Uint8Array(side * side).fill(255),
        top: 0, left: 0, advance: side === 1 ? 21 : 21 * side - 3,
        nominalAdvance: ch === 'Z' ? 21 : ch === ' ' ? 7 : undefined }
    },
  }
  const service = new FontService(() => { throw new Error('Unexpected storage') }, graphics, finish)
  t.after(() => service.dispose())
  const label = 'Z QZ', style = { ...options, shadowLevel: 255, shadowWidth: 0, shadowX: -3, shadowY: 2 }
  for (const angle of [0, 2700]) {
    const spec = { ...font, angle }
    assert.equal((await service.measure(label, spec)).width, 160)
    const start = renders
    for (const color of [0x123456, 0x654321]) {
      const runs = await service.draw(label, spec, color, style, `res${scale}`)
      const positions = [0, 21, 28, 68].map(p => angle ? [0, p] : [p, 0])
      assert.deepEqual(runs.map(run => [run.x, run.y]), [
        ...positions.map(([x, y]) => [x - 3, y + 2]), ...positions,
      ])
      assert.equal(renders - start, 3)
    }
    const plain = await service.draw(label, spec, 0xffffff, { ...options, antialiased: false }, `res${scale}`)
    assert.deepEqual(plain.map(run => angle ? run.y : run.x), [0, 21, 42, 63])
  }
})

test('the first character freezes the method even when mapped or explicitly monochrome', async t => {
  for (const mapped of [false, true]) {
    const { service, calls } = fixture()
    t.after(() => service.dispose())
    if (mapped) await service.map(font, 'abc.tft')
    const first = await service.draw('A', font, 0xffffff, { ...options, antialiased: mapped }, 'res4')
    if (mapped) {
      assert.deepEqual(calls, [])
      assert.deepEqual([first[0]!.pixels.width, first[0]!.pixels.height], [3, 2])
      assert.deepEqual([...first[0]!.pixels.data.filter((_, i) => i % 4 === 3)], [0, 64, 128, 192, 255, 255])
    } else assert.deepEqual(calls, [['A', 40, false]])
    const [letter] = await service.draw('V', font, 0xffffff, options, 'res8')
    assert.deepEqual(calls.at(-1), ['V', 160, false])
    assert.equal(letter!.pixels.data[7], 64)
  }
})

test('default, unsupported and case-mismatched settings preserve regular backend coverage', async t => {
  for (const method of ['api', 'auto', 'RES4', 'res8 ', 'rgb', 'bgr', '']) {
    const { service, calls } = fixture()
    t.after(() => service.dispose())
    await service.draw('A', font, 0xffffff, options, method)
    const [next] = await service.draw('B', font, 0xffffff, options, 'res8')
    assert.deepEqual(calls, [['A', 40, true], ['B', 40, true]])
    assert.equal(next!.pixels.data[3], 73)
  }
})
