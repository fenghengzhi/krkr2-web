import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import type { ByteSource } from '../../src/engine/ports/storage.ts'
import { neroTrackSource, readNeroLayout } from '../../src/formats/disc/nrg.ts'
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
  return { bytes, ranges, sheet: layout.sheet, track(name: string) { return neroTrackSource(source, layout.files.get(name)!) } }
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
const filesystem = await openDiscFilesystem(track, data)
assert(filesystem)
assert.equal(label, 'SVIDEOCD')
const info = await filesystem.file('SVCD/INFO.SVD')
assert.equal(info?.size, 2048)
assert.deepEqual(Buffer.from(await info!.read(0, 2048)), tao.bytes.subarray(150 * 2336 + 8, 150 * 2336 + 2056))
await writeFile(root + 'readback.json', JSON.stringify({
  upstream: 'libcdio/libcdio@0451033ae49d34810c8c54c9fa17d3614899e877',
  audioTracks: dao.sheet.tracks.map(({ number, flags, indices }) => ({ number, flags, index1: indices.get(1) })),
  videoCdLabel: label, videoCdTracks: tao.sheet.tracks.length, infoBytes: info!.size,
  rangeReads: { audio: dao.ranges, videoCd: tao.ranges },
}, null, 2))
