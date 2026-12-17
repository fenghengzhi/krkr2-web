import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { SceneComposer } from '../../src/engine/scene/composer.ts'
import { LayerTree } from '../../src/engine/scene/layers.ts'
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
