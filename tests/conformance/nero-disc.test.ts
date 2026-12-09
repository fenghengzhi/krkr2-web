import assert from 'node:assert/strict'
import test from 'node:test'
import type { ByteSource } from '../../src/engine/ports/storage.ts'
import { neroTrackSource, readNeroLayout } from '../../src/formats/disc/nrg.ts'

const chunk = (id: string, bytes: Buffer) => {
  const head = Buffer.alloc(8)
  head.write(id, 0, 4, 'ascii'); head.writeUInt32BE(bytes.length, 4)
  return Buffer.concat([head, bytes])
}

test('a 64-bit Nero track past 4 GiB strips the 96 subchannel bytes from every audio sector', async () => {
  const start = 2 ** 32 + 33, sectors = 64, stride = 2448,
    raw = Buffer.alloc(sectors * stride, 0xee), expected = Buffer.alloc(sectors * 2352)
  for (let i = 0; i < sectors; i++) {
    expected.fill(i, i * 2352, (i + 1) * 2352)
    raw.fill(i, i * stride, i * stride + 2352)
  }
  const row = Buffer.alloc(32), footer = Buffer.alloc(12)
  row.writeBigUInt64BE(BigInt(start)); row.writeBigUInt64BE(BigInt(raw.length), 8); row.writeUInt32BE(16, 16)
  footer.write('NER5'); footer.writeBigUInt64BE(BigInt(start + raw.length), 4)
  const bytes = Buffer.concat([raw, chunk('ETN2', row), chunk('END!', Buffer.alloc(0)), footer])
  const reads: number[] = []
  const source: ByteSource = { size: start + bytes.length, async read(at, length) {
    assert(at >= start && length <= 65536)
    reads.push(at); return bytes.subarray(at - start, at - start + length)
  } }
  const image = await readNeroLayout(source)
  assert(reads.every(at => at >= start + raw.length))
  const track = neroTrackSource(source, image.files.get('1')!)
  assert.equal(track.size, expected.length); assert.equal(track.borrowBlob, undefined)
  assert.deepEqual(Buffer.from(await track.read(2349, 105001)), expected.subarray(2349, 107350))
  assert.deepEqual(Buffer.from(await track.read(track.size - 31, 31)), expected.subarray(-31))
})

test('old DAOI track offsets retain contiguous ISO Blob slices after a recorded pregap', async () => {
  const raw = Buffer.alloc(12 * 2048)
  for (let i = 0; i < 12; i++) raw.fill(i, i * 2048, (i + 1) * 2048)
  const table = Buffer.alloc(52), footer = Buffer.alloc(8), end = chunk('END!', Buffer.alloc(0))
  table.writeUInt32BE(table.length, 0); table[20] = table[21] = 1
  table.writeUInt16BE(2048, 34); table.writeUInt32BE(2048, 40)
  table.writeUInt32BE(3 * 2048, 44); table.writeUInt32BE(raw.length, 48)
  footer.write('NERO'); footer.writeUInt32BE(raw.length, 4)
  const bytes = Buffer.concat([raw, chunk('DAOI', table), end, footer]), backing = new Blob([bytes])
  const source: ByteSource = { size: bytes.length,
    read: async (at, len) => bytes.subarray(at, at + len), borrowBlob: async (at, len) => backing.slice(at, at + len) }
  const image = await readNeroLayout(source)
  const track = neroTrackSource(source, image.files.get('1')!)
  assert.deepEqual([...image.sheet.tracks[0]!.indices], [[0, 0], [1, 2]])
  assert.equal(track.size, 11 * 2048)
  const slice = await track.borrowBlob!(2 * 2048 + 99, 5000)
  assert.deepEqual(Buffer.from(await slice.arrayBuffer()), raw.subarray(3 * 2048 + 99, 3 * 2048 + 5099))
})

test('legacy twelve-byte TINF rows preserve the track length and recorded mode', async () => {
  const raw = Buffer.alloc(4 * 2352, 0x52), row = Buffer.alloc(12), footer = Buffer.alloc(8)
  row.writeUInt32BE(raw.length, 4); row.writeUInt32BE(7, 8)
  footer.write('NERO'); footer.writeUInt32BE(raw.length, 4)
  const bytes = Buffer.concat([raw, chunk('TINF', row), chunk('END!', Buffer.alloc(0)), footer])
  const source: ByteSource = { size: bytes.length, read: async (at, n) => bytes.subarray(at, at + n) }
  const image = await readNeroLayout(source)
  assert.equal(image.sheet.tracks[0]!.mode, 'AUDIO')
  assert.equal(neroTrackSource(source, image.files.get('1')!).size, raw.length)
})
