import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import type { ByteSource, Resource } from '../../src/engine/ports/storage.ts'
import { discOnlyInput, prepareProject } from '../../src/engine/storage/distribution.ts'
import { openDiscFilesystem } from '../../src/formats/disc/filesystem.ts'
import { possibleSingleTrack, readSingleTrack } from '../../src/formats/disc/single-track.ts'
import { readDiscVolumeLabel } from '../../src/formats/disc/volume-label.ts'
import { discBootInput } from '../helpers/disc-boot.ts'
import { dataTrackDump, singleTrackRelease } from '../helpers/single-track.ts'
import { udfGameDisc } from '../helpers/udf-game-discs.ts'

const checkpoint = async () => {}
function media(name: string, data: Uint8Array, reads: number[] = []): Resource & { source: ByteSource } {
  const size = data.length
  return { name, size, source: { size, async read(at, length) {
    assert(at >= 0 && length > 0 && length <= 65536 && at + length <= size)
    reads.push(length)
    return data.subarray(at, at + length)
  } }, async read() { throw new Error('The complete track must not be materialized') } }
}

test('a sheetless image reads the original Joliet chapter and complete XP3 with bounded sector requests', async () => {
  const cooked = discBootInput(false).files[0]!.buffer, backing = media('source.iso', cooked)
  const fs = await openDiscFilesystem(backing.source, { file: backing.name, first: 0, layout: { bytes: 2048, payload: 0 } })
  assert(fs)
  for (const [mode, bytes, payload, first] of [
    ['cooked', 2048, 0, 0], ['mode1', 2352, 16, 0], ['mode1', 2352, 16, 150],
    ['mode2', 2352, 24, 0], ['mode2', 2352, 24, 150], ['xa2336', 2336, 8, 0], ['xa2336', 2336, 8, 150],
  ] as const) {
    const reads: number[] = []
    const file = media('Story.BIN', mode === 'cooked' ? cooked : dataTrackDump(cooked, mode, !!first), reads)
    const track = await readSingleTrack(file.source, file.name)
    assert(track)
    assert.deepEqual(track.layout, { bytes, payload })
    assert.equal(track.first, first)
    assert(reads.length > 0 && reads.length <= 5 && Math.max(...reads) <= 31)
    assert.equal(await readDiscVolumeLabel(file.source, track), 'KRKR_STORY')
    const image = await openDiscFilesystem(file.source, track)
    assert(image)
    assert.deepEqual(await image.list(), await fs.list())
    for (const path of ['DiscGame/data.xp3', 'Routes/開幕.tjs']) {
      const original = await fs.file(path), actual = await image.file(path)
      assert(original && actual)
      assert.equal(actual.size, original.size)
      assert.deepEqual(await actual.read(0, actual.size), await original.read(0, original.size))
    }
  }
})

test('single-track recognition rejects ordinary files, malformed headers and competing volume starts', async () => {
  for (const size of [-1, 0, 16 * 2048, 17 * 2352 - 1, Infinity, NaN, 240000.5])
    assert(!possibleSingleTrack(size))
  const logical = Buffer.alloc(200 * 2048)
  logical.set([1, 67, 68, 48, 48, 49, 1], 16 * 2048)
  const raw = dataTrackDump(logical, 'mode2'), header = 16 * 2352
  for (const field of [0, 1, 11, 15, 16, 21, 24, 25, 30]) {
    const corrupt = Buffer.from(raw)
    corrupt[header + field] ^= 0x80
    assert.equal(await readSingleTrack(media('corrupt.bin', corrupt).source, 'corrupt.bin'), undefined)
  }
  const form2 = Buffer.from(raw)
  form2[header + 18] |= 32
  form2[header + 22] |= 32
  assert.equal(await readSingleTrack(media('movie.img', form2).source, 'movie.img'), undefined)
  assert.equal(await readSingleTrack(media('song.bin', Buffer.alloc(raw.length)).source, 'song.bin'), undefined)
  const short = { size: raw.length, read: async () => new Uint8Array(0) }
  await assert.rejects(readSingleTrack(short, 'short.bin'), /Incomplete/)
  const ambiguous = Buffer.from(raw)
  raw.copy(ambiguous, 166 * 2352, header, header + 2352)
  await assert.rejects(readSingleTrack(media('ambiguous.img', ambiguous).source, 'ambiguous.img'), /多个可能/)
})

test('a headerless single XA track restores each movie address relative to INDEX 01', async () => {
  for (const pregap of [false, true]) {
    const logical = Buffer.alloc(100 * 2048)
    logical.set([1, 67, 68, 48, 48, 49, 1], 16 * 2048)
    const raw = dataTrackDump(logical, 'xa2336', pregap)
    const offset = ((pregap ? 150 : 0) + 74) * 2336
    for (const at of [offset, offset + 2336]) raw.set([7, 3, 0x28, 0, 7, 3, 0x28, 0], at)
    const track = await readSingleTrack(media('cine.img', raw).source, 'cine.img')
    assert(track?.rawForm2)
    const sectors = await track.rawForm2.read(74, 2)
    assert.deepEqual([...sectors.subarray(12, 16)], [0, 2, 0x74, 2])
    assert.deepEqual([...sectors.subarray(2364, 2368)], [0, 3, 0, 2])
    assert.deepEqual(sectors.subarray(16, 2352), new Uint8Array(raw.subarray(offset, offset + 2336)))
    await assert.rejects(track.rawForm2.read(73, 2), /Form 2/)
  }
})

test('an explicit track binding, ZIP member and UDF filename survive saved project selection', async t => {
  const reader = createSessionArchiveReader()
  t.after(() => reader.dispose())
  const expected = { directory: 'file://./d/discgame/data.xp3>', executableDirectory: 'file://./d/discgame/' }
  const dump = singleTrackRelease(false).files[0]!, udf = udfGameDisc(false).files[0]!
  for (const file of [media(dump.name, dump.buffer), media('Original.UDF', udf.buffer)]) {
    for (const mode of ['collection', 'auto'] as const) {
      const result = await prepareProject([file], { mode }, reader, checkpoint)
      assert.deepEqual(result.project, { ...expected, bootDisc: file.name })
      const restored = await prepareProject([file], { mode: 'root', ...result.project! }, reader, checkpoint)
      assert.deepEqual(restored.project, result.project)
    }
  }
  const zipped = singleTrackRelease(true).files[0]!
  const outer: Resource = { name: zipped.name, size: zipped.buffer.length, async read() { return zipped.buffer } }
  const selected = { ...expected, bootDisc: 'Media/Story.IMG', distribution: zipped.name }
  for (const executable of [undefined, 'Disc.zip>Media/Story.IMG']) {
    const result = await prepareProject([outer], { mode: 'auto', executable }, reader, checkpoint)
    assert.deepEqual(result.project, selected)
    const restored = await prepareProject([outer], { mode: 'root', ...selected }, reader, checkpoint)
    assert.deepEqual(restored.project, selected)
  }
  const reads: number[] = [], unrelated = media('levels.bin', new Uint8Array(90 * 2352), reads)
  const files = [unrelated, media(dump.name, dump.buffer)]
  assert(!discOnlyInput(files.map(file => file.name)))
  assert.equal((await prepareProject(files, { mode: 'collection' }, reader, checkpoint)).project, undefined)
  for (const mode of ['collection', 'auto'] as const) {
    const mapped = await prepareProject(files, { mode }, reader, checkpoint, 'startup.tjs', [{ drive: 'G', cue: dump.name }])
    assert.deepEqual(mapped.project, { directory: 'file://./g/discgame/data.xp3>', executableDirectory: 'file://./g/discgame/', bootDisc: dump.name })
  }
  const chosen = await prepareProject(files, { mode: 'auto', executable: dump.name }, reader, checkpoint)
  assert.deepEqual(chosen.project, { ...expected, bootDisc: dump.name })
  assert.deepEqual(reads, [])
})

test('ordinary binaries and companion tracks cannot displace an installed project or a track sheet', async t => {
  const reader = createSessionArchiveReader()
  t.after(() => reader.dispose())
  const data = singleTrackRelease(false).files[0]!, reads: number[] = []
  const file = media('audio.bin', data.buffer, reads), installed = media('data.xp3', new Uint8Array(1))
  assert.deepEqual((await prepareProject([installed, file], { mode: 'auto' }, reader, checkpoint)).project,
    { directory: 'data.xp3>', executableDirectory: '' })
  assert.deepEqual(reads, [])
  const cue = Buffer.from('FILE "audio.bin" BINARY\n TRACK 01 AUDIO\n INDEX 01 00:00:00\n')
  const sheet: Resource = { name: 'album.cue', size: cue.length, read: async () => cue }
  const album = await prepareProject([sheet, file], { mode: 'collection' }, reader, checkpoint, 'startup.tjs',
    undefined, bytes => new TextDecoder().decode(bytes))
  assert.equal(album.project, undefined)
  assert.deepEqual(reads, [])
  assert.equal((await prepareProject([file], { mode: 'collection' }, reader, checkpoint, 'Audio.BIN')).project, undefined)
  assert.equal((await prepareProject([file], { mode: 'collection' }, reader, checkpoint, 'startup.tjs', [])).project, undefined)
  assert.deepEqual(reads, [])
  const ordinary = media('alone.bin', new Uint8Array(120 * 2352))
  assert.equal((await prepareProject([ordinary], { mode: 'collection' }, reader, checkpoint)).project, undefined)
  await assert.rejects(prepareProject([ordinary], { mode: 'auto', executable: ordinary.name }, reader, checkpoint), /CUE 或 CCD/)
})
