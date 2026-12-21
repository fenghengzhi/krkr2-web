import assert from 'node:assert/strict'
import test from 'node:test'
import { openDiscFilesystem } from '../../src/formats/disc/filesystem.ts'
import { readDiscVolumeLabel } from '../../src/formats/disc/volume-label.ts'
import { blockSize, descriptor, fileEntry, image, partitionStart, shortAd, track } from '../helpers/udf-fixture.ts'
import { openRecording } from '../helpers/udf-open-recording.ts'

const at = (block: number) => block * blockSize
const covers = (block: number) => ([offset, length]: [number, number]) =>
  offset <= at(block) && at(block) < offset + length

for (const revision of [0x150, 0x201] as const) {
  test(`open UDF ${revision.toString(16)} selects the latest recording at sector 512 or after blank padding`, async () => {
    for (const [anchor, padding] of [[512, 0], [512, 3], [512, 4], [256, 36], [512, 97], [256, 4096]] as const) {
      const { source, requests, latest } = openRecording(revision, { anchor, padding })
      assert.equal(await readDiscVolumeLabel(source, track()), latest.label)
      const fs = await openDiscFilesystem(source, track())
      assert(fs)
      assert.deepEqual((await fs.list())?.map(row => row.name), ['Data', 'Mixed.bin', 'Physical.txt'])
      const chapter = await fs.file('DATA/CHAPTER.TJS'), physical = await fs.file('physical.txt')
      assert(chapter && physical)
      assert.deepEqual(await chapter.read(blockSize - 2, 11), latest.chapterBytes.slice(blockSize - 2, blockSize + 9))
      assert.deepEqual(await physical.read(0, physical.size), latest.physicalText)
      assert(requests.some(covers(anchor)))
      assert(requests.some(covers(latest.last)))
      assert(!requests.some(covers(735)), 'Never opened the previous VAT')
      if (anchor === 256) assert(!requests.some(covers(512)))
    }
  })

  test(`a corrupt UDF ${revision.toString(16)} update cannot reveal a stale VAT behind a blank suffix`, async () => {
    const { bytes, source, latest, requests } = openRecording(revision, { padding: 159 })
    const atUpdate = at(latest.last + 7)
    bytes[atUpdate + 199] = 17
    await assert.rejects(openDiscFilesystem(source, track()), /missing virtual allocation table/)
    bytes[atUpdate + 199] = 0
    bytes[at(latest.last) + 4]! ^= 1
    await assert.rejects(readDiscVolumeLabel(source, track()), /inconsistent descriptor tag/)
    assert(!requests.some(covers(735)))
  })
}

test('do not reinterpret ordinary recorded media or ignore a valid anchor with bad sequences', async () => {
  const { source, bytes, requests } = openRecording(0x201)
  // Both sequence locations are invalid but the descriptor itself checks out.
  const primary = Buffer.from(bytes.subarray(at(512), at(512) + 512))
  primary.writeUInt32LE(9000, 20); primary.writeUInt32LE(9016, 28)
  bytes.set(descriptor(2, 256, primary, 3), at(256))
  await assert.rejects(readDiscVolumeLabel(source, track()), /volume descriptor sequence/)
  assert(!requests.some(covers(512)))
  const conventional = image()
  conventional.root([])
  const anchor = conventional.regions.get(at(256))!
  for (const block of [256, 767, 1023]) conventional.regions.delete(at(block))
  conventional.put(512, descriptor(2, 512, anchor))
  await assert.rejects(openDiscFilesystem(conventional.source, track()), /without a virtual partition/)
})

test('a padded image cannot turn the blank suffix into a physical or virtual game file', async () => {
  const { source, latest, bytes } = openRecording(0x201, { padding: 260 })
  const hole = latest.last + 1 - partitionStart
  // File in the physical partition and a virtual allocation used by chapter.tjs.
  bytes.set(descriptor(261, 200, fileEntry(200, 1, shortAd(1, hole), 0), 3), at(partitionStart + 200))
  bytes.writeUInt32LE(hole, at(latest.last - 1) + 152 + 9 * 4)
  const fs = await openDiscFilesystem(source, track())
  assert(fs)
  await assert.rejects(fs.file('Physical.txt'), /outside its physical partition/)
  await assert.rejects(fs.file('Data/chapter.tjs'), /unrecorded virtual partition block/)
  const unaffected = await fs.file('Mixed.bin')
  assert(unaffected)
  assert.deepEqual(await unaffected.read(0, unaffected.size), latest.mixed)
})

test('the external VAT itself cannot be stored in blank capacity', async () => {
  const { source, latest, bytes } = openRecording(0x201, { padding: 97 })
  const entry = bytes.subarray(at(latest.last), at(latest.last) + 216 + 16)
  entry.writeUInt32LE(latest.last + 1 - partitionStart, 220)
  descriptor(266, latest.last - partitionStart, entry, 3)
  await assert.rejects(openDiscFilesystem(source, track()), /outside its physical partition/)
})

test('blank tail scanning has a fixed budget and preserves source errors', async () => {
  const large = openRecording(0x201, { padding: 4097 })
  await assert.rejects(openDiscFilesystem(large.source, track()), /missing virtual allocation table/)
  assert(!large.requests.some(covers(large.latest.last)))
  const { source, latest } = openRecording(0x150, { padding: 131 })
  const failure = new Error('drive removed')
  await assert.rejects(readDiscVolumeLabel({ size: source.size, async read(offset, length) {
    if (offset > at(latest.last) && length > blockSize) throw failure
    return source.read(offset, length)
  } }, track()), error => error === failure)
})
