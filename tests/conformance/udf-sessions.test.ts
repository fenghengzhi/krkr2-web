import assert from 'node:assert/strict'
import test from 'node:test'
import { archiveReader } from '../../src/backends/files/archive-reader.ts'
import { openDiscFilesystem } from '../../src/formats/disc/filesystem.ts'
import { sessionVolume } from '../../src/formats/disc/session-volume.ts'
import { readDiscVolumeLabel } from '../../src/formats/disc/volume-label.ts'
import { sessionTracks, type SessionFormat } from '../helpers/disc-sessions.ts'
import { sessionLayout, sessionSource } from '../helpers/session-sources.ts'
import { blockSize, descriptor, fileEntry, partitionStart, shortAd, track, vatImage } from '../helpers/udf-fixture.ts'
import { sessionLabel, sessionStoryParts } from '../helpers/udf-sessions.ts'
import { openRecording } from '../helpers/udf-open-recording.ts'

type Parts = ReturnType<typeof sessionStoryParts>
const at = (block: number) => block * blockSize
async function openParts({ base, update }: Parts, format: SessionFormat = 'ETN2', reads: number[][] = []) {
  const { tracks } = sessionTracks(base, update, format), { sheet, open } = await sessionLayout(tracks, reads)
  return sessionVolume(sheet, open)
}

for (const format of ['CCD', 'full CCD', 'DAOX', 'DAOI', 'ETNF', 'ETN2'] as const)
  test(format + ' opens the last UDF root, an inherited XP3 and a chapter spanning recordings', async () => {
    const disc = sessionStoryParts(format.startsWith('D')), reads: number[][] = [],
      { source, track } = await openParts(disc, format, reads)
    assert.equal(track.session?.lba, disc.row.lba)
    assert.equal(await readDiscVolumeLabel(source, track), sessionLabel)
    const fs = await openDiscFilesystem(source, track, archiveReader.joinBlobs)
    assert(fs)
    assert.deepEqual((await fs.list())?.map(item => item.name), ['Release'])
    assert.equal((await fs.list('release'))?.length, Object.keys(disc.files).length)
    assert.equal(await fs.file('startup.tjs'), undefined)
    for (const [path, data] of Object.entries(disc.files)) {
      const file = await fs.file(path.toLowerCase())
      assert(file, path)
      assert.deepEqual(Buffer.from(await file.read(0, file.size)), data)
      if (path === 'Release/routes.xp3') {
        const from = blockSize - 11, expected = data.subarray(from, from + 37)
        assert.deepEqual(Buffer.from(await file.read(from, 37)), expected)
        assert.equal(!!file.borrowBlob, !format.includes('CCD'))
        if (file.borrowBlob) assert.deepEqual(Buffer.from(await (await file.borrowBlob(from, 37)).arrayBuffer()), expected)
      }
    }
    if (format.includes('CCD')) {
      const gap = disc.base.length / blockSize * 2352,
        end = (format === 'CCD' ? disc.row.leadOut + 150 : disc.row.lba) * 2352
      assert(reads.every(([offset, n]) => offset! + n! <= gap || offset! >= end))
    }
  })

test('UDF uses only current anchors, follows reserve descriptors and never probes an earlier root', async () => {
  const parts = sessionStoryParts(false), { base, row, update } = parts
  const original = { size: base.length, read: async (i: number, n: number) => base.subarray(i, i + n) }
  assert.equal(await readDiscVolumeLabel(original, track()), 'ORIGINAL')
  assert(await (await openDiscFilesystem(original, track()))?.file('startup.tjs'))
  const tail = update.subarray(at(767), at(767) + 512), saved = Buffer.from(tail)
  tail.fill(0)
  const primary = await openParts(parts)
  assert.equal(await readDiscVolumeLabel(primary.source, primary.track), sessionLabel)
  assert(await (await openDiscFilesystem(primary.source, primary.track))?.file('Release/data.xp3'))
  update.fill(0, at(256), at(257))
  tail.set(saved)
  tail.writeUInt32LE(row.audioLba, 20)
  descriptor(2, row.lba + 767, tail)
  const reserve = await openParts(parts)
  assert.equal(await readDiscVolumeLabel(reserve.source, reserve.track), sessionLabel)
  assert(await (await openDiscFilesystem(reserve.source, reserve.track))?.file('Release/routes.xp3'))
  tail.fill(0)
  const broken = await openParts(parts)
  await assert.rejects(readDiscVolumeLabel(broken.source, broken.track), /UDF: no readable anchor/)
  await assert.rejects(openDiscFilesystem(broken.source, broken.track), /UDF: no readable anchor/)
})

for (const format of ['CCD', 'ETN2'] as const)
  test(format + ' resolves the open CD-R anchor relative to the newest session, not to the physical image', async () => {
    const parts = sessionStoryParts(false)
    const prior = openRecording(0x150), current = openRecording(0x201, { session: parts.row.lba })
    parts.base.set(prior.bytes)
    parts.base.fill(0, at(736)) // Keep only the first recording and a blank tail.
    assert.equal(await readDiscVolumeLabel(sessionSource(parts.base), track()), 'VAT_ORIGINAL')
    parts.update.set(current.bytes)
    const { source, track: latestTrack } = await openParts(parts, format)
    assert.equal(latestTrack.session?.lba, parts.row.lba)
    assert.equal(await readDiscVolumeLabel(source, latestTrack), current.latest.label)
    const fs = await openDiscFilesystem(source, latestTrack)
    assert(fs)
    const file = await fs.file('data/chapter.tjs')
    assert(file)
    assert.deepEqual(await file.read(0, file.size), current.latest.chapterBytes)
    // A missing current anchor cannot promote the earlier, still valid one.
    parts.update.fill(0, at(512), at(513))
    const broken = await openParts(parts, format)
    await assert.rejects(openDiscFilesystem(broken.source, broken.track), /no readable anchor/)
  })

test('a volume sequence cannot implicitly reactivate the VAT at the end of an earlier recording', async () => {
  const parts = sessionStoryParts(true), vat = vatImage(0x201)
  parts.base.fill(0)
  for (const [offset, bytes] of vat.regions) parts.base.set(bytes, offset)
  for (const block of [258, 289]) {
    const pd = parts.base.subarray(at(block), at(block) + 512)
    pd.writeUInt32LE(1024 - partitionStart, 192)
    descriptor(5, block, pd, 3)
  }
  const original = sessionSource(parts.base)
  assert.equal(await readDiscVolumeLabel(original, track()), vat.versions[1]!.label)
  // New anchors point explicitly to the old descriptor sequences. Those
  // reference a virtual partition ending at the previous session's VAT.
  for (const block of [256, 767]) {
    const anchor = parts.update.subarray(at(block), at(block) + 512)
    anchor.set(parts.base.subarray(at(block), at(block) + 512))
    descriptor(2, parts.row.lba + block, anchor, 3)
  }
  const { source, track: latest } = await openParts(parts)
  await assert.rejects(readDiscVolumeLabel(source, latest), /missing virtual allocation table/)
  await assert.rejects(openDiscFilesystem(source, latest), /missing virtual allocation table/)
})

test('recorded allocations cannot expose audio, lead-out, a gap or a partial span across a track end', async () => {
  const parts = sessionStoryParts(false), { base, row } = parts
  for (const block of [row.audioLba, row.leadOut, row.lba - 1, base.length / blockSize - 1]) {
    const size = blockSize + 1
    base.set(fileEntry(10, size, shortAd(size, block - partitionStart), 0), at(partitionStart + 10))
    const volume = await openParts(parts), fs = await openDiscFilesystem(volume.source, volume.track)
    assert(fs)
    await assert.rejects(fs.file('release/data.xp3'), /UDF: extent outside a recorded data track/)
  }
  base.set(fileEntry(10, blockSize, shortAd(blockSize, row.audioLba - partitionStart, 1), 0), at(partitionStart + 10))
  const volume = await openParts(parts), fs = await openDiscFilesystem(volume.source, volume.track)
  assert.deepEqual(await (await fs?.file('release/data.xp3'))?.read(0, blockSize), new Uint8Array(blockSize))
})

test('UDF recognition must end in the first track of the actual final session', async () => {
  const { base, row, update } = sessionStoryParts(false)
  for (const reason of ['split', 'music-first', 'bonus']) {
    const { sheet, open } = await sessionLayout(sessionTracks(base, update, 'ETN2').tracks)
    const music = sheet.tracks[1]!, data = sheet.tracks[2]!
    if (reason === 'split') {
      const endFrame = data.recording!.endFrame - 18, file = sheet.files.length
      data.recording!.endFrame = 18
      sheet.files.push({ name: 'rest', type: 'BINARY' })
      sheet.tracks.push({ ...data, file, number: 4, indices: new Map([[1, 0]]),
        recording: { session: 2, lba: row.lba + 18, endFrame } })
    } else if (reason === 'music-first') music.recording!.session = 2
    else sheet.tracks.push({ ...music, number: 4, recording: { ...music.recording!, session: 3, lba: row.lba + 12000 } })
    const volume = await sessionVolume(sheet, async name => name === 'rest' ? sessionSource(update.subarray(at(18))) : open(name))
    assert.equal(await readDiscVolumeLabel(volume.source, volume.track), undefined)
    assert.equal(await openDiscFilesystem(volume.source, volume.track), undefined)
  }
})

// A separate, empty ISO root. Both its directory entry and the UDF VDS
// store absolute addresses, even though each volume starts in session two.
function bridge({ update, row }: Parts) {
  update.copyWithin(at(18), at(16), at(19))
  const primary = update.subarray(at(16), at(17)).fill(0), end = update.subarray(at(17), at(18)).fill(0),
    root = row.lba + 22
  function dual16(b: Buffer, p: number, n: number) { b.writeUInt16LE(n, p); b.writeUInt16BE(n, p + 2) }
  function dual32(b: Buffer, p: number, n: number) { b.writeUInt32LE(n, p); b.writeUInt32BE(n, p + 4) }
  primary.write('CD001', 1); primary[0] = primary[6] = primary[881] = 1
  primary.write('ISO_CHAPTER', 40)
  dual32(primary, 80, update.length / blockSize)
  dual16(primary, 120, 1); dual16(primary, 124, 1); dual16(primary, 128, blockSize)
  const entry = primary.subarray(156, 190)
  entry[0] = 34; entry[25] = 2; entry[32] = 1
  dual32(entry, 2, root); dual32(entry, 10, blockSize); dual16(entry, 28, 1)
  update.set(entry, at(22)); update.set(entry, at(22) + 34); update[at(22) + 67] = 1
  end[0] = 255; end.write('CD001', 1); end[6] = 1
}

test('a bridge prefers UDF and falls back to its own ISO only on format errors', async () => {
  const parts = sessionStoryParts(true)
  bridge(parts)
  const { source, track } = await openParts(parts)
  assert.equal(await readDiscVolumeLabel(source, track), sessionLabel)
  assert(await (await openDiscFilesystem(source, track))?.file('Release/data.xp3'))
  const failure = new Error('session read cancelled')
  const interrupted = { ...source, async read(offset: number, length: number) {
    if (offset === at(parts.row.lba + 256)) throw failure
    return source.read(offset, length)
  } }
  await assert.rejects(openDiscFilesystem(interrupted, track), error => error === failure)
  await assert.rejects(readDiscVolumeLabel(interrupted, track), error => error === failure)
  for (const block of [256, 767]) parts.update.fill(0, at(block), at(block + 1))
  const iso = await openParts(parts)
  assert.equal(await readDiscVolumeLabel(iso.source, iso.track), 'ISO_CHAPTER')
  assert.deepEqual(await (await openDiscFilesystem(iso.source, iso.track))?.list(), [])
})
