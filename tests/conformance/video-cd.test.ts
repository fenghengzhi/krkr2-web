import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { CddaDiscs } from '../../src/engine/storage/cdda.ts'
import { StorageResolver } from '../../src/engine/storage/resolver.ts'
import { videoCdPayload } from '../../src/formats/video/video-cd.ts'
import { vcdDiscInput } from '../helpers/vcd-disc.ts'

test('a mounted PAL Video CD returns the exact CDXA header and movie track bytes to game storage', async (t) => {
  const { files, manifest } = vcdDiscInput(), { movie, firstDataIndex1, tracks } = manifest.layout
  const image = files.find(file => file.name.endsWith('.bin'))!, cue = files.find(file => file.name.endsWith('.cue'))!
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
  assert.deepEqual(bytes.subarray(44), image.buffer.subarray(recordedLba * 2352, (recordedLba + movie.sectors) * 2352))
  const offset = 44 + 26 * 2352 + 2300, length = 33 * 2352
  assert(offset + length < size)
  assert.deepEqual(Buffer.from(await resource.source.read(offset, length)), bytes.subarray(offset, offset + length))
})

test('arbitrary seeks in raw and Windows CDXA movies return the original MPEG pack bytes', () => {
  const directory = resolve('out/verification/video-tracks')
  const original = readFileSync(resolve(directory, 'legacy-vcd.mpg'))
  const raw = readFileSync(resolve(directory, 'legacy-vcd-raw.dat'))
  const wrapped = readFileSync(resolve(directory, 'legacy-vcd#opening.DAT'))
  assert.equal(wrapped.readUInt16BE(24), 0x1000)
  const source = (bytes: Buffer) => videoCdPayload(bytes.length, (buffer, offset, length, position) =>
    bytes.copy(buffer, offset, position, position + length))
  assert.equal(source(original), undefined)
  assert.equal(raw.length / 2352 * 2324, original.length)
  const withPadding = Buffer.concat([wrapped.subarray(0, 12),
    Buffer.from([74, 85, 78, 75, 1, 0, 0, 0, 42, 0]), wrapped.subarray(12)])
  withPadding.writeUInt32LE(withPadding.length - 8, 4)
  for (const file of [raw, wrapped, withPadding]) {
    const payload = source(file)
    assert(payload)
    assert.equal(payload.size, original.length)
    // Seek forwards, backwards, across two physical reads, and past EOF.
    for (const [position, length] of [[2323, 36 * 2324], [200, 32], [0, 2324],
      [original.length - 1, 16], [original.length, 16], [original.length + 4, 16]] as const) {
      const buffer = Buffer.alloc(length + 4, 0xcc)
      const expected = original.subarray(position, position + length)
      assert.equal(payload.read(buffer, 2, length, position), expected.length)
      assert.deepEqual(buffer.subarray(2, 2 + expected.length), expected)
      assert(buffer.subarray(0, 2).every(value => value === 0xcc))
      assert(buffer.subarray(2 + expected.length).every(value => value === 0xcc))
    }
  }
})
