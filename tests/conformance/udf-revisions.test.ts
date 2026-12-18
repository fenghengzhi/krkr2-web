import assert from 'node:assert/strict'
import test from 'node:test'
import { openDiscFilesystem } from '../../src/formats/disc/filesystem.ts'
import { TrackReader } from '../../src/formats/disc/track.ts'
import { readAllocatedRuns, readCurrentFileEntry } from '../../src/formats/disc/udf-allocation.ts'
import { readDiscVolumeLabel } from '../../src/formats/disc/volume-label.ts'
import { blockSize, dataView, descriptor, fileEntry, image, partitionStart, shortAd, track } from '../helpers/udf-fixture.ts'
import { recordedLabel, revisionEntry, revisionSlot, revisedStory } from '../helpers/udf-revisions.ts'

test('strategy 4096 follows the updated root and two XP3 generations without opening stale payloads', async () => {
  const disc = revisedStory(false), { sector, source, reads } = disc
  assert.equal(await readDiscVolumeLabel(source, track()), recordedLabel)
  const fs = await openDiscFilesystem(source, track()); assert(fs)
  assert.deepEqual((await fs.list())?.map(row => [row.name, row.directory]), [['Release', true]])
  assert.equal(await fs.file('startup.tjs'), undefined)
  const release = await fs.list('release')
  assert(release?.every(row => !row.directory))
  assert.deepEqual(release?.map(row => [row.name, row.size]), Object.entries(disc.files)
    .map(([path, bytes]) => [path.slice('Release/'.length), bytes.length]))
  const touches = (block: number) => reads.some(([at, size]) => at <= sector(block) && at + size > sector(block))
  for (const block of [1, 2, 12, 13, 20, 21]) assert(touches(block))
  assert(!touches(4), 'An obsolete directory entry is never visited')
  for (const [name, record] of disc.updates) {
    for (const offset of [0, 1, 32, 33, 64, 65]) assert(touches(record + offset))
    const at = (record - 32) / 2
    assert(!touches(150 + at)); assert(!touches(180 + at))
    const before = reads.length, source = await fs.file('Release/' + name); assert(source)
    assert.equal(await fs.file('release/' + name.toUpperCase()), source)
    assert.equal(reads.length, before)
    const expected = disc.files['Release/' + name]!
    if (name === 'routes.xp3') {
      assert.deepEqual(Buffer.from(await source.read(blockSize - 12, 36)), expected.subarray(blockSize - 12, blockSize + 24))
      assert(touches(220 + at * 8))
    }
    assert.deepEqual(Buffer.from(await source.read(0, source.size)), expected)
    assert(!touches(150 + at), 'A superseded payload must not be fetched')
  }
  assert(reads.reduce((total, [, n]) => total + n, 0) < 256 * 1024)
})

test('an updated root must still identify a strategy 4096 subdirectory as a directory', async () => {
  const disc = revisedStory(false), root = disc.regions.get(disc.sector(12))!
  const contents = root.subarray(176), child = contents.subarray(40) // 40-byte parent FID
  assert.equal(dataView(child).getUint16(0, true), 257)
  assert.equal(child[18], 2)
  child[18] = 0
  descriptor(257, 12, child)
  descriptor(261, 12, root)
  const fs = await openDiscFilesystem(disc.source, track()); assert(fs)
  await assert.rejects(fs.file('Release/data.xp3'), /inconsistent directory flag/)
  await assert.rejects(fs.list('release'), /inconsistent directory flag/)
  await assert.rejects(fs.list(), /inconsistent directory flag/)
  await assert.rejects(fs.file('RELEASE/routes.xp3'), /inconsistent directory flag/)
  assert(!disc.reads.some(([at]) => at === disc.sector(32)), 'Do not descend through a contradictory directory entry')
})

test('strategy 4096 handles blank, terminal and zero-length indirect final slots, including empty files', async () => {
  const disc = image()
  disc.root([{ name: 'blank', icb: 10, pair: true }, { name: 'terminal', icb: 12, pair: true },
    { name: 'empty', icb: 14, pair: true }])
  for (const at of [10, 12, 14]) {
    const bytes = at === 14 ? new Uint8Array() : Uint8Array.of(at)
    disc.putFile(at, revisionEntry(at, fileEntry(at, bytes.length, bytes, 3)))
  }
  disc.putFile(13, revisionSlot(13, undefined))
  disc.putFile(15, revisionSlot(15, 0, 1, 0, 0))
  const fs = await openDiscFilesystem(disc.source, track()); assert(fs)
  assert.deepEqual((await fs.list())?.map(({ name, size }) => [name, size]), [['blank', 1], ['terminal', 1], ['empty', 0]])
  assert.deepEqual(await (await fs.file('terminal'))?.read(0, 1), Uint8Array.of(12))
})

test('the next slot is mapped independently and short allocations inherit the final partition', async () => {
  const disc = image(), reader = new TrackReader(disc.source, track())
  const partitions = [
    { start: partitionStart, blocks: 96, sparing: { packetSize: 16, packets: [{ original: 16, physical: 576 }] } },
    { start: 480, blocks: 64 },
  ]
  disc.putFile(15, revisionEntry(15, fileEntry(15, 1, Uint8Array.of(1), 3)))
  disc.putFile(16, revisionSlot(16, undefined))
  disc.put(576, revisionSlot(16, 4, 1, 1))
  disc.put(484, revisionEntry(4, fileEntry(4, 8, shortAd(8, 17), 0), 1, 15))
  disc.put(485, revisionSlot(5, undefined, 2))
  const { icb, file } = await readCurrentFileEntry(reader, partitions,
    { partition: 0, block: 15, length: 2 * blockSize })
  assert.deepEqual(icb, { partition: 1, block: 4, length: 2 * blockSize })
  const runs = await readAllocatedRuns(reader, partitions, file.allocation, file.mode, icb.partition, file.size)
  assert.deepEqual(runs, [{ block: 17, length: 8, offset: 0, physical: 497 * blockSize }])
  assert.deepEqual(disc.reads.map(([at]) => at / blockSize), [partitionStart + 15, 576, 484, 485])
})

for (const [name, error] of [
  ['loop', /repeated strategy/], ['partition', /outside its physical partition/],
  ['end', /outside its physical partition/], ['short', /indirect extent/],
  ['bad-tag', /inconsistent descriptor tag/], ['bad-crc', /CRC mismatch/],
  ['wrong-kind', /indirect or terminal entry/], ['wrong-type', /file type changed/],
  ['bad-count', /ICB pair/], ['short-fid', /extent length/], ['bad-successor', /descriptor tag/],
] as const) test('strategy 4096 refuses to return the previous script after ' + name, async () => {
  const disc = image(), start = 10, direct = revisionEntry(start, fileEntry(start, 1, Uint8Array.of(1), 3))
  disc.root([{ name: 'chapter.tjs', icb: start, pair: name !== 'short-fid' }])
  let slot = revisionSlot(11, 20)
  if (name === 'loop') {
    disc.putFile(20, revisionEntry(20, fileEntry(20, 0, new Uint8Array(), 3), 1, start))
    disc.putFile(21, revisionSlot(21, start, 2))
  } else if (name === 'partition') slot = revisionSlot(11, 20, 1, 1)
  else if (name === 'end') slot = revisionSlot(11, 500)
  else if (name === 'short') slot = revisionSlot(11, 20, 1, 0, blockSize)
  else if (name === 'bad-tag') slot = revisionSlot(12, 20)
  else if (name === 'bad-crc') slot[40] = 42
  else if (name === 'wrong-kind') { slot[27] = 5; descriptor(259, 11, slot) }
  else if (name === 'wrong-type') disc.putFile(20, revisionEntry(20, fileEntry(20, 0, new Uint8Array(), 3, true), 1, start))
  else if (name === 'bad-count') { dataView(direct).setUint16(24, 3, true); descriptor(261, start, direct) }
  disc.putFile(start, direct); disc.putFile(11, slot)
  const fs = await openDiscFilesystem(disc.source, track()); assert(fs)
  await assert.rejects(fs.file('chapter.tjs'), error)
  assert(disc.reads.every(([at, n]) => at + n <= disc.source.size))
})

test('strategy 4096 bounds long chains and retries a failed read without caching an obsolete chapter', async () => {
  const disc = image(2048)
  disc.root([{ name: 'chapter', icb: 10, pair: true }])
  for (let i = 0; i <= 256; i++) {
    const at = 10 + i * 2
    disc.putFile(at, revisionEntry(at, fileEntry(at, 1, Uint8Array.of(i), 3), i, i ? at - 2 : 0))
    disc.putFile(at + 1, revisionSlot(at + 1, at + 2, i + 1))
  }
  let fail = true
  const fs = await openDiscFilesystem({ size: disc.source.size, async read(at, n) {
    if (fail && at === (partitionStart + 11) * blockSize) { fail = false; throw new Error('disc ejected') }
    return disc.source.read(at, n)
  } }, track())
  assert(fs)
  await assert.rejects(fs.file('chapter'), /disc ejected/)
  await assert.rejects(fs.file('chapter'), /exceeds 256/)
  assert(disc.reads.length < 550)
})
