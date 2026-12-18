import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import type { ByteSource } from '../../src/engine/ports/storage.ts'
import { neroTrackSource, readNeroLayout } from '../../src/formats/disc/nrg.ts'
import { videoCdPayload } from '../../src/formats/video/video-cd.ts'
import { cueTrackParts } from '../../src/formats/audio/cue.ts'
import { openDiscFilesystem } from '../../src/formats/disc/filesystem.ts'
import { discVolumeTrack, readDiscVolumeLabel } from '../../src/formats/disc/volume-label.ts'

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
const root = 'out/ci/nero-reference/'
async function reference(name: string, blobId: string) {
  const bytes = await readFile(root + name)
  assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'), blobId)
  const ranges: [number, number][] = []
  const source: ByteSource = { size: bytes.length, read: async (at, length) => {
    assert(length <= 65536)
    ranges.push([at, length])
    return bytes.subarray(at, at + length)
  } }
  const layout = await readNeroLayout(source)
  return { bytes, ranges, sheet: layout.sheet, rawForm2: layout.rawForm2, track(name: string) { return neroTrackSource(source, layout.files.get(name)!) } }
}

const dao = await reference('p1.nrg', 'ba76e8be3ae111df8c716de198e3d419235c2f29')
assert.deepEqual(dao.sheet.tracks.map(t => [t.number, t.mode, t.indices.get(1), t.flags]), [
  [1, 'AUDIO', 300, ['DCP']], [2, 'AUDIO', 75, ['DCP']],
])
assert.deepEqual(cueTrackParts(dao.sheet, 1), [
  { kind: 'file', file: 0, startFrame: 300 }, { kind: 'file', file: 1, startFrame: 0, endFrame: 75 },
])
const first = dao.track('1'), second = dao.track('2')
assert.equal(first.size, 375 * 2352)
assert.equal(second.size, 77 * 2352)
assert.deepEqual(await first.read(300 * 2352, 2352), dao.bytes.subarray(0xac440, 0xac440 + 2352))
assert.deepEqual(await second.read(75 * 2352, 4704), dao.bytes.subarray(0x102660, 0x1038c0))

// libcdio's independently published test/videocd.right lists five XA tracks,
// the SVIDEOCD volume and SVCD/INFO.SVD at LSN 150 in the first track.
const tao = await reference('videocd.nrg', 'a9161e70462022104933e65039f41fee53a280f0')
assert.deepEqual(tao.sheet.tracks.map(t => t.mode), Array(5).fill('MODE2/2336'))
const data = discVolumeTrack(tao.sheet)
assert(data && data !== 'audio')
const track = tao.track(data.file), label = await readDiscVolumeLabel(track, data)
assert(tao.rawForm2)
const filesystem = await openDiscFilesystem(track, { ...data, rawForm2: tao.rawForm2 })
assert(filesystem)
assert.equal(label, 'SVIDEOCD')
const info = await filesystem.file('SVCD/INFO.SVD')
assert.equal(info?.size, 2048)
assert.deepEqual(Buffer.from(await info!.read(0, 2048)), tao.bytes.subarray(150 * 2336 + 8, 150 * 2336 + 2056))
// The published directory gives absolute LSNs. The ETNF image stores
// the movies back-to-back, omitting the 150 frames before each one.
const movies = [], bcd = (n: number) => parseInt(String(n), 16)
for (const [index, lsn] of [826, 1051, 1276, 1501].entries()) {
  const name = 'MPEG2/AVSEQ0' + (index + 1) + '.MPG', movie = await filesystem.file(name)
  assert(movie)
  assert.equal(movie.size, 44 + 75 * 2352)
  const file: Buffer = Buffer.from(await movie.read(0, movie.size))
  assert.equal(file.toString('ascii', 8, 12), 'CDXA')
  const payload = videoCdPayload(file.length, (buffer, offset, length, pos) => file.copy(buffer, offset, pos, pos + length))
  assert(payload)
  assert.equal(payload.size, 174300)
  const packs = Buffer.alloc(payload.size)
  assert.equal(payload.read(packs, 0, packs.length, 0), packs.length)
  const first = 676 + 75 * index
  for (let i = 0; i < 75; i++) {
    const physical = (first + i) * 2336, frame = lsn + 150 + i, offset = 44 + i * 2352
    assert.equal(file.toString('hex', offset, offset + 12), '00ffffffffffffffffffff00')
    assert.deepEqual([...file.subarray(offset + 12, offset + 16)],
      [bcd(Math.floor(frame / 4500)), bcd(Math.floor(frame / 75) % 60), bcd(frame % 75), 2])
    assert.deepEqual(file.subarray(offset + 16, offset + 2352), tao.bytes.subarray(physical, physical + 2336))
    assert.deepEqual(packs.subarray(i * 2324, (i + 1) * 2324), tao.bytes.subarray(physical + 8, physical + 2332))
  }
  movies.push({ name, lsn, firstStoredSector: first, sectors: 75, fileSize: file.length, payloadBytes: packs.length,
    fileSha256: createHash('sha256').update(file).digest('hex'), payloadSha256: createHash('sha256').update(packs).digest('hex') })
}
await assert.rejects(tao.rawForm2.read(901, 1), /gap, audio track/)
await writeFile(root + 'readback.json', JSON.stringify({
  upstream: 'libcdio/libcdio@0451033ae49d34810c8c54c9fa17d3614899e877',
  audioTracks: dao.sheet.tracks.map(({ number, flags, indices }) => ({ number, flags, index1: indices.get(1) })),
  videoCdLabel: label, videoCdTracks: tao.sheet.tracks.length, infoBytes: info!.size, movies,
  rangeReads: { audio: dao.ranges, videoCd: tao.ranges },
}, null, 2))
