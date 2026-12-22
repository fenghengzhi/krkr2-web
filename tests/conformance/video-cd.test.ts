import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { CddaDiscs } from '../../src/engine/storage/cdda.ts'
import { StorageResolver } from '../../src/engine/storage/resolver.ts'
import { videoCdPayload } from '../../src/formats/video/video-cd.ts'
import { cacheMovieReads } from '../../src/backends/video/legacy/convert.ts'
import { legacyMediaLimits, type LegacyFsNode } from '../../src/backends/video/legacy/module.ts'
import { vcdDiscInput } from '../helpers/vcd-disc.ts'
import { vcdMusic } from '../helpers/vcd-music.ts'

function source(bytes: Buffer, stride = 2352) {
  return videoCdPayload(bytes.length, (buffer, offset, length, position) => {
    assert(length <= 32 * stride && position >= 0 && position + length <= bytes.length)
    return bytes.copy(buffer, offset, position, position + length)
  })
}

function checkCachedSectors(bytes: Buffer, expected: Buffer) {
  const reads: number[] = [], page = legacyMediaLimits.readPageBytes
  const node: LegacyFsNode = { usedBytes: bytes.length, stream_ops: {
    read(_stream, buffer, offset, length, position) {
      reads.push(position)
      return bytes.copy(buffer, offset, position, position + length)
    },
    write() { throw new Error('unexpected Video CD write') },
  } }
  cacheMovieReads(node, bytes.length)
  const movie = videoCdPayload(bytes.length, (output, offset, length, start) =>
    node.stream_ops.read(null, output, offset, length, start))
  assert(movie)
  assert.equal(movie.size, expected.length)
  const output = Buffer.alloc(movie.size)
  for (let start = 0; start < movie.size; start += 32768) {
    const length = Math.min(movie.size - start, 32768)
    assert.equal(movie.read(output, start, length, start), length)
  }
  assert.deepEqual(output, expected)
  assert.deepEqual(reads, Array.from({ length: Math.ceil(bytes.length / page) }, (_, i) => i * page))
}

test('mounted PAL Video CDs with 2352 and 2336 sectors expose identical complete CDXA files to game storage', async (t) => {
  const original = vcdDiscInput(), originalImage = original.files.find(file => file.name.endsWith('.bin'))!
  let originalCdxa: Buffer | undefined
  for (const sectorBytes of [2352, 2336] as const) {
    const { files, manifest } = sectorBytes === 2352 ? original : vcdDiscInput(sectorBytes),
      { movie, firstDataIndex1, tracks } = manifest.layout, cue = files.find(file => file.name.endsWith('.cue'))!
    const resources = new Map(files.map(({ name, buffer }): [string, Resource] => [name, {
      name, size: buffer.length,
      source: { size: buffer.length, async read(at, length) {
        assert(length <= 65536 && at >= 0 && at + length <= buffer.length)
        return buffer.subarray(at, at + length)
      } },
      async read() { assert.equal(name, cue.name, 'only the CUE sheet needs a complete read'); return buffer },
    }]))
    const discs = new CddaDiscs({ currentDirectory: '', cues: async () => [cue.name],
      exact: async path => resources.get(path), exists: async path => resources.has(path),
      read: resource => resource.read(), decodeText: bytes => new TextDecoder().decode(bytes), checkpoint: async () => {} })
    const resolver = new StorageResolver('', true, undefined, undefined, discs)
    t.after(() => { resolver.dispose(); discs.dispose() })
    const path = await resolver.qualifyDrive('D:/' + movie.path)
    const resource = await resolver.findAsync(path); assert(resource?.source)
    const recordedLba = firstDataIndex1 + movie.extent
    assert(recordedLba >= tracks[1]!.index1)
    assert.equal(movie.extent, original.manifest.layout.movie.extent)
    assert.equal(movie.dataLength, movie.sectors * 2048)
    const size = 44 + movie.sectors * 2352
    assert.equal(resource.size, size)
    const fs = await discs.filesystem('D')
    const entry = (await fs?.list('MPEGAV'))?.find(file => file.name === 'AVSEQ01.DAT')
    assert.equal(entry?.size, size)
    const bytes = Buffer.from(await resource.read())
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
    assert.equal(bytes.readUInt32LE(4), size - 8)
    assert.equal(bytes.toString('ascii', 8, 16), 'CDXAfmt ')
    assert.equal(bytes.readUInt32LE(16), 16)
    assert.equal(bytes.readUInt32LE(20), 0)
    assert.equal(bytes.readUInt16BE(24), movie.attributes)
    assert.equal(bytes.toString('ascii', 26, 28), 'XA')
    assert.equal(bytes[28], movie.fileNumber)
    assert(bytes.subarray(29, 36).every(value => !value))
    assert.equal(bytes.toString('ascii', 36, 40), 'data')
    assert.equal(bytes.readUInt32LE(40), size - 44)
    // The independent 2352 author supplies the expected sync, absolute BCD
    // addresses and Mode2 byte too; do not duplicate production reconstruction.
    assert.deepEqual(bytes.subarray(44), originalImage.buffer.subarray(recordedLba * 2352, (recordedLba + movie.sectors) * 2352))
    if (originalCdxa) assert.deepEqual(bytes, originalCdxa)
    else originalCdxa = bytes
    // Both authored tracks use one contiguous data stream. Without its
    // sheet the directory can still point to the movie by absolute LBA.
    // Compare every reconstructed address and payload to the full CUE view.
    const image = files.find(file => file.name.endsWith('.bin'))!
    const bare = new CddaDiscs({ currentDirectory: '', cues: async () => [],
      exact: async name => name === image.name ? resources.get(name) : undefined,
      exists: async name => name === image.name, read: file => file.read(),
      decodeText: () => assert.fail('Missing sheet'), checkpoint: async () => {} }, [{ drive: 'F', cue: image.name }])
    t.after(() => bare.dispose())
    assert.equal(await bare.searchVolume('KRKR_VCD'), 'F')
    const volume = await bare.filesystem('F'), film = await volume?.file(movie.path)
    assert(film)
    assert.equal(film.size, size)
    assert.deepEqual(Buffer.from(await film.read(0, film.size)), bytes)
    assert.equal((await bare.prepare('F:2'))?.parts, undefined)
    if (sectorBytes === 2336) {
      // A standalone extraction from the other author output carries no
      // CUE, RIFF, sync or MSF, and starts with empty Form 2 sectors.
      const bin = files.find(file => file.name.endsWith('.bin'))!.buffer,
        movieBytes = bin.subarray(recordedLba * sectorBytes, (recordedLba + movie.sectors) * sectorBytes)
      assert(movieBytes.subarray(8, 2332).every(byte => byte === 0))
      const movieSource = source(movieBytes, sectorBytes)
      assert(movieSource)
      assert.equal(movieSource.size, movie.sectors * 2324)
      const actual = Buffer.alloc(movieSource.size)
      assert.equal(movieSource.read(actual, 0, actual.length, 0), actual.length)
      for (let sector = 0; sector < movie.sectors; sector++) {
        const start = 44 + sector * 2352 + 24
        assert.deepEqual(actual.subarray(sector * 2324, (sector + 1) * 2324), bytes.subarray(start, start + 2324))
      }
      checkCachedSectors(movieBytes, actual)
      checkCachedSectors(bytes, actual)
    }
    for (const [offset, length] of [[0, 44], [44 + 11, 10], [44 + 2351, 36],
      [44 + 26 * 2352 + 2300, 33 * 2352]] as const) {
      assert(offset + length < size)
      assert.deepEqual(Buffer.from(await resource.source.read(offset, length)), bytes.subarray(offset, offset + length))
    }
  }
})

test('a two-track ADPCM interlude preserves the complete authored XA movie and its sector clock', async (t) => {
  const reference = vcdDiscInput(), { movie } = reference.manifest.layout
  const bin = reference.files.find(file => file.name.endsWith('.bin'))!.buffer
  const expected = bin.subarray(movie.extent * 2352, (movie.extent + movie.sectors) * 2352)
  for (const stride of [2352, 2336] as const) {
    const files = vcdMusic(stride === 2352 ? reference : vcdDiscInput(stride))
    const audioReads: [number, number][] = [], cue = files[0]!.name
    const resources = new Map(files.map(({ name, buffer }): [string, Resource] => [name, {
      name, size: buffer.length,
      source: { size: buffer.length, async read(offset, length) {
        assert(length <= 65536 && offset >= 0 && offset + length <= buffer.length)
        if (name === 'interlude.wav') audioReads.push([offset, length])
        return buffer.subarray(offset, offset + length)
      } },
      async read() { assert.equal(name, cue); return buffer },
    }]))
    const discs = new CddaDiscs({ currentDirectory: '', cues: async () => [cue],
      exact: async name => resources.get(name), exists: async name => resources.has(name),
      read: file => file.read(), decodeText: data => new TextDecoder().decode(data), checkpoint: async () => {} })
    t.after(() => discs.dispose())
    assert.equal(await discs.searchVolume('KRKR_VCD'), 'D')
    assert.equal(audioReads.length, 0)
    const fs = await discs.filesystem('D')
    assert(fs)
    const count = audioReads.length
    assert(count > 0 && audioReads.every(([at, size]) => at + size <= 60), 'no ADPCM payload needed')
    assert.equal(await discs.filesystem('D'), fs)
    assert.equal(audioReads.length, count)
    const film = await fs.file(movie.path)
    assert(film)
    assert.equal(film.size, 44 + expected.length)
    assert.deepEqual(Buffer.from(await film.read(44, expected.length)), expected)
    const boundary = 27 * 2352 - 5
    assert.deepEqual(Buffer.from(await film.read(44 + boundary, 35)), expected.subarray(boundary, boundary + 35))
  }
})

test('arbitrary seeks in raw and Windows CDXA movies return the original MPEG pack bytes', () => {
  const directory = resolve('out/verification/video-tracks')
  const original = readFileSync(resolve(directory, 'legacy-vcd.mpg'))
  const raw = readFileSync(resolve(directory, 'legacy-vcd-raw.dat'))
  const compact = readFileSync(resolve(directory, 'legacy-vcd-2336.dat'))
  const wrapped = readFileSync(resolve(directory, 'legacy-vcd#opening.DAT'))
  assert.equal(wrapped.readUInt16BE(24), 0x1000)
  assert.equal(source(original), undefined)
  assert.equal(raw.length / 2352 * 2324, original.length)
  assert.equal(compact.length / 2336 * 2324, original.length)
  const withPadding = Buffer.concat([wrapped.subarray(0, 12),
    Buffer.from([74, 85, 78, 75, 1, 0, 0, 0, 42, 0]), wrapped.subarray(12)])
  withPadding.writeUInt32LE(withPadding.length - 8, 4)
  for (const file of [raw, compact, wrapped, withPadding]) {
    const payload = source(file, file === compact ? 2336 : 2352)
    assert(payload)
    assert.equal(payload.size, original.length)
    // Seek forwards, backwards, across two physical reads, and past EOF.
    for (const [position, length] of [[2323, 36 * 2324], [200, 32], [0, 2324], [2324, 0],
      [original.length - 1, 16], [original.length, 16], [original.length + 4, 16]] as const) {
      const buffer = Buffer.alloc(length + 4, 0xcc)
      const expected = original.subarray(position, position + length)
      assert.equal(payload.read(buffer, 2, length, position), expected.length)
      assert.deepEqual(buffer.subarray(2, 2 + expected.length), expected)
      assert(buffer.subarray(0, 2).every(value => value === 0xcc))
      assert(buffer.subarray(2 + expected.length).every(value => value === 0xcc))
    }
    assert.throws(() => payload.read(Buffer.alloc(2), 1, 2, 0), /Invalid Video CD read range/)
    assert.throws(() => payload.read(Buffer.alloc(2), 0, 2, -1), /Invalid Video CD read range/)
  }
})

test('compact DAT recognition needs a boundary pack and complete duplicated Form 2 subheaders', () => {
  const padding = Buffer.alloc(2336)
  padding.set([1, 0, 0x60, 0, 1, 0, 0x60, 0])
  const pack = Buffer.from(padding)
  pack.writeUInt32BE(0x000001ba, 8)
  assert.equal(source(padding), undefined)
  assert.equal(source(Buffer.alloc(2336, 0x62)), undefined)
  const misplaced = Buffer.from(padding)
  misplaced.writeUInt32BE(0x000001ba, 12)
  assert.equal(source(Buffer.concat([misplaced, pack])), undefined)
  const lead = Buffer.alloc(150 * 2336, padding)
  assert.equal(source(Buffer.concat([lead, pack]))?.size, 151 * 2324)
  assert.equal(source(Buffer.concat([lead, padding, pack])), undefined)
  assert.throws(() => source(pack.subarray(0, -1)), /Incomplete Video CD XA sector/)
  const truncated = pack.subarray(0, -1)
  const shortRead = videoCdPayload(pack.length, (buffer, offset, length, position) =>
    truncated.copy(buffer, offset, position, position + length))
  assert(shortRead)
  assert.throws(() => shortRead.read(Buffer.alloc(1), 0, 1, 0), /Incomplete Video CD sector data/)
  const mismatched = Buffer.from(pack), form1 = Buffer.from(pack)
  mismatched[5] = 1
  form1[2] = form1[6] = 0x40
  for (const damaged of [mismatched, form1]) {
    assert.equal(source(damaged), undefined)
    const file = source(Buffer.concat([pack, damaged]))
    assert(file)
    assert.equal(file.read(Buffer.alloc(1), 0, 1, 0), 1)
    assert.throws(() => file.read(Buffer.alloc(1), 0, 1, 2324), /Expected a Mode 2 Form 2/)
  }
})
