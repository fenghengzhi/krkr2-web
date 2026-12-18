import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { SceneComposer } from '../../src/engine/scene/composer.ts'
import { LayerTree } from '../../src/engine/scene/layers.ts'
import { blendAlphaRow } from '../../src/engine/graphics/alpha-row.ts'
import { TvpError } from '../../src/engine/system/tvp-error.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'

test('low memory drops warm XP3 segments across installed and game readers while retaining ZIP integrity and live handles', async () => {
  const distribution = createSessionArchiveReader(), game = createSessionArchiveReader(distribution)
  const content = 'chapter text '.repeat(1100), { bytes, segmentOffsets } = xp3Fixture({ 'story.ks': content }, { compressed: true })
  let payloadReads = 0, zipReads = 0
  const name = 'data.xp3', source = { size: bytes.length, async read(at: number, length: number) {
    if (at === segmentOffsets[0]) payloadReads++
    return bytes.subarray(at, at + length)
  } }, file = { name, size: bytes.length, source, read: async () => bytes },
    zip = distributionZip([member('story.ks', content)]),
    archive = { name: 'story.zip', size: zip.length, read: async () => zip, source: { size: zip.length,
      async read(at: number, length: number) { zipReads++; return zip.subarray(at, at + length) } } }
  try {
    const first = (await distribution.open(file, async () => {}))!.entries[0]!,
      second = (await game.open(file, async () => {}))!.entries[0]!,
      installed = (await distribution.open(archive, async () => {}))!.entries[0]!
    const slice = async (entry: typeof first) => {
      const text = await entry.source!.read(91, 64)
      assert.equal(new TextDecoder().decode(text), content.slice(91, 155))
      text.fill(0)
    }
    await slice(first); await slice(first); await slice(second); await slice(second)
    await slice(installed)
    assert.equal(payloadReads, 2)
    const warm = zipReads
    game.useLowMemory()
    await slice(first); await slice(first); await slice(second); await slice(second)
    assert.equal(payloadReads, 6)
    await slice(installed)
    assert.equal(zipReads, warm)
    assert.equal(new TextDecoder().decode(await second.read()), content)
    game.compact()
    await slice(second); await slice(second)
    assert.equal(payloadReads, 9)
    // A prefix read must still verify the full trailer on every unretained
    // segment. Model a failing source after the previous successful read.
    const trailer = bytes.readUInt32LE(11) - 1
    bytes[trailer] = bytes[trailer]! ^ 1
    await assert.rejects(slice(second), error => error instanceof TvpError && error.tvpMessage.id === 'TVPUncompressionFailed')
  } finally { game.dispose(); distribution.dispose() }
})

test('low memory only retains requested layer caches, preserving the scene and underlying mask', () => {
  const layers = new LayerTree(), id = layers.create(0), composer = new SceneComposer(layers)
  layers.resize(id, 2, 1)
  layers.set(id, 'holdAlpha', 0)
  layers.fill(id, { x: 0, y: 0, width: 2, height: 1 }, 0x37123456)
  const frame = () => composer.frame(2, 1, 0, 0, 1, undefined, 1, id, true)[0]!
  const first = frame()
  assert.equal(frame().revision, first.revision)
  assert.deepEqual([...first.pixels.data], [18,52,86,255,18,52,86,255])
  composer.useLowMemory()
  const second = frame()
  assert.deepEqual(second.pixels, first.pixels)
  assert.notEqual(frame().revision, second.revision)
  layers.set(id, 'cached', 1)
  const saved = frame()
  assert.equal(frame().revision, saved.revision)
  layers.set(id, 'cached', 0)
  composer.releaseUnused(id)
  layers.set(id, 'cached', 1)
  assert.notEqual(frame().revision, saved.revision)
  assert.deepEqual(frame().pixels, first.pixels)
  assert.equal(layers.bitmap(id).readPixels.data[3], 55)
})

test('a cached software Window can reuse a clipped opaque child without a second copy of its bitmap', () => {
  const tree = new LayerTree(), root = tree.create(0), binder = tree.create(root), page = tree.create(binder)
  const composer = new SceneComposer(tree)
  composer.useLowMemory()
  tree.set(root, 'cached', 1)
  tree.set(binder, 'type', 0)
  tree.bounds(binder, 1, 1, 7, 3)
  tree.set(binder, 'visible', 1)
  tree.set(page, 'type', 1)
  tree.set(page, 'visible', 1)
  tree.position(page, -2, -1)
  const background = Uint8Array.from({ length: 9 * 5 * 4 }, (_, i) => (i * 37 + 5) & 255)
  const panel = Uint8Array.from({ length: 10 * 5 * 4 }, (_, i) => (i * 17 + 1) & 255)
  tree.image(root, { width: 9, height: 5, data: background })
  tree.image(page, { width: 10, height: 5, data: panel })
  const frame = () => composer.frame(9, 5, 0, 0, 1, undefined, 1, root, true)[0]!
  const expected = (dx: number) => {
    const data = background.slice()
    for (let y = 1; y <= 3; y++) for (let x = 1; x <= 7; x++) {
      const from = (y * 10 + x + dx) * 4
      data.set(panel.subarray(from, from + 4), (y * 9 + x) * 4)
    }
    for (let i = 3; i < data.length; i += 4) data[i] = 255
    return data
  }
  const first = frame(), original = expected(1)
  assert.deepEqual(first.pixels.data, original)
  assert.equal(frame().revision, first.revision, 'Unchanged uncached child must not evict the Window')
  tree.setPixel(page, 2, 1, 0x102030, 'main')
  panel.set([16, 32, 48], (10 + 2) * 4)
  const edited = frame()
  assert.notEqual(edited.revision, first.revision)
  assert.deepEqual(edited.pixels.data, expected(1))
  assert.equal(frame().revision, edited.revision)
  tree.resize(page, 9, 5)
  tree.set(page, 'imageLeft', -1)
  assert.deepEqual(frame().pixels.data, expected(2))
  tree.set(page, 'imageLeft', 0)
  tree.resize(page, 10, 5)
  assert.deepEqual(frame().pixels.data, expected(1))
  assert.deepEqual(first.pixels.data, original)
  assert.deepEqual(tree.bitmap(root).readPixels.data, background)
  assert.deepEqual(tree.bitmap(page).readPixels.data, panel)
  // A writer keeping a mutable view can change bytes without a new revision.
  const view = tree.bitmap(page).pixels.data
  const before = frame()
  view[(10 + 2) * 4] = panel[(10 + 2) * 4] = 111
  assert.deepEqual(frame().pixels.data, expected(1))
  assert.equal(before.pixels.data[(9 + 1) * 4], 16)
})

test('software scene assembly keeps vertically scrolled rows, opacity and raw transition masks independent', () => {
  for (const low of [false, true]) {
    const tree = new LayerTree(), root = tree.create(0), sheet = tree.create(root), next = tree.create(root)
    const page = (base: number) => ({ width: 3, height: 4, data: Uint8Array.from({ length: 48 },
      (_, i) => (base + i * 3) & 255) })
    const front = page(3), back = page(89)
    tree.image(root, { width: 3, height: 3, data: new Uint8Array(36).fill(52) })
    tree.set(sheet, 'type', 1)
    tree.image(sheet, front)
    tree.image(next, back)
    tree.position(sheet, 0, -1)
    tree.set(sheet, 'visible', 1)
    let phase: number | undefined
    const composer = new SceneComposer(tree, id => id === sheet && phase !== undefined ? {
      kind: 'crossfade', token: 1, destination: sheet, source: next, children: true,
      destinationType: 1, phase, vague: 0, stay: 0, from: 0,
    } : undefined)
    if (low) composer.useLowMemory()
    const frame = () => composer.frame(3, 3, 0, 0, 1, undefined, 1, root, true)[0]!.pixels.data
    const rows = (pixels: Uint8Array, opacity = 255) => pixels.slice(12).map((value, at) =>
      at % 4 === 3 ? 255 : opacity === 255 ? value : 52 + (((value - 52) * opacity) >> 8))
    const initial = frame()
    assert.deepEqual(initial, rows(front.data))
    tree.set(sheet, 'opacity', 127)
    assert.deepEqual(frame(), rows(front.data, 127))
    tree.set(sheet, 'opacity', 255)
    phase = 0
    assert.deepEqual(frame(), rows(front.data))
    phase = 1
    assert.deepEqual(frame(), rows(back.data))
    phase = undefined
    assert.deepEqual(frame(), initial)
    assert.deepEqual(initial, rows(front.data))
    assert.deepEqual(tree.bitmap(sheet).readPixels.data, front.data)
    assert.deepEqual(tree.bitmap(next).readPixels.data, back.data)
  }
})

test('a translucent dialogue group crops the premultiplied main plane before adding the next letter', () => {
  for (const low of [true, false]) {
    const tree = new LayerTree(), root = tree.create(0), group = tree.create(root), letter = tree.create(group)
    const composer = new SceneComposer(tree)
    if (low) composer.useLowMemory()
    tree.set(group, 'visible', 1)
    tree.set(group, 'opacity', 127)
    const ink = Uint8Array.of(192, 67, 55, 255)
    const data = Uint8Array.of(44, 55, 66, 255, 18, 52, 86, 0, 255, 0, 0, 1, 101, 130, 0, 128)
    tree.image(group, { width: 4, height: 1, data })
    tree.resize(group, 3, 1)
    tree.set(group, 'imageLeft', -1)
    tree.image(letter, { width: 1, height: 1, data: ink })
    tree.set(letter, 'visible', 1)
    tree.position(letter, 1, 0)
    const display = () => composer.frame(4, 1).find(item => item.id === -group)!
    const first = display()
    assert.equal(first.opacity, 127 / 255)
    assert.deepEqual([...first.pixels.data], [0, 0, 0, 0, ...ink, 51, 65, 0, 128])
    tree.position(letter, 0, 0)
    assert.deepEqual([...display().pixels.data], [...ink, 1, 0, 0, 1, 51, 65, 0, 128])
    tree.set(group, 'imageLeft', 0)
    tree.resize(group, 4, 1)
    tree.position(letter, 4, 0)
    assert.deepEqual([...display().pixels.data], [44, 55, 66, 255, 0, 0, 0, 0, 1, 0, 0, 1, 51, 65, 0, 128])
    assert.deepEqual(tree.bitmap(group).readPixels.data, data)
    assert.deepEqual(tree.bitmap(letter).readPixels.data, ink)
    assert.deepEqual([...first.pixels.data], [0, 0, 0, 0, ...ink, 51, 65, 0, 128])
  }
})

test('transparent dialogue spans preserve the alignment and scalar tail of the original alpha rows', () => {
  for (const x of [0, 1]) for (const opacity of [255, 128]) {
    // The opaque pixel paired with a transparent one has weight 255 at
    // full strength. An opaque scalar or an opaque pair has weight 256.
    const alpha = [...Array<number>(x).fill(255), 0, 0, 255, 0, 0, 0, 255, 255, 0, 255]
    const weights = opacity === 255 ? [0, 0, 255, 0, 0, 0, 256, 256, 0, 256] : [0, 0, 127, 0, 0, 0, 127, 127, 0, 127]
    if (x) weights.unshift(opacity === 255 ? 256 : 127)
    const source = Uint8Array.from(alpha.flatMap(a => [255, 255, 255, a]))
    const destination = Uint8Array.from({ length: 13 * 4 }, (_, i) => (i * 11 + 3) & 255)
    const expected = destination.slice()
    for (const [index, weight] of weights.entries()) for (let c = 0; c < 4; c++) {
      const at = (index + x) * 4 + c, value = expected[at]!
      expected[at] = value + Math.floor((source[index * 4 + c]! - value) * weight / 256)
    }
    blendAlphaRow(destination, x * 4, source, 0, x, alpha.length, opacity)
    assert.deepEqual(destination, expected)
  }
})
