import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { crc32, deflateRawSync } from 'node:zlib'
import { BlobSource } from '../../src/backends/files/blob-source.ts'
import { createArchiveInflatePool } from '../../src/backends/files/archive-inflater.ts'
import { readZip } from '../../src/formats/zip/archive.ts'
import { readNativeSaves } from '../../src/player/native-saves.ts'
import { bzip2Concatenated, bzip2ExpectedRange, bzip2GameInput, bzip2LargeSize, bzip2Reference } from '../helpers/bzip2-game.ts'
import { nativeSdkSaveFiles } from '../helpers/native-saves.ts'
import { centralRecords, zipCodecs } from '../helpers/zip-fixtures.ts'
import { distributionZip } from '../helpers/deflated-distribution.ts'

const source = (bytes: Uint8Array) => new BlobSource(new Blob([Uint8Array.from(bytes).buffer]))
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

test('system Python BZIP2 releases preserve the original KAG inputs and native SDK bookmark bytes through ordinary ZIP and save readers', { timeout: 60000 }, async () => {
  for (const binary of [false, true]) {
    const game = await bzip2GameInput(binary), { record } = await bzip2Reference(binary ? 'bytecode' : 'source'),
      entries = await readZip(source(game.bytes), zipCodecs)
    assert.equal(entries.length, record.entries.length)
    for (const entry of entries) {
      const expected = record.entries.find(row => row.name === entry.name); assert(expected)
      assert.equal(entry.zip.method, 12); assert.equal(entry.zip.crc32, expected.crc32)
      const bytes = await entry.read()
      assert.equal(bytes.length, expected.size); assert.equal(hash(bytes), expected.sha256)
    }
  }
  const native = await bzip2Reference('native-saves'), expected = nativeSdkSaveFiles(),
    files = await readNativeSaves([new File([Uint8Array.from(native.bytes).buffer], 'native-saves.zip')], false)
  assert.deepEqual(files.map(file => file.path).sort(), [...expected.keys()].sort())
  for (const file of files) assert.deepEqual(Buffer.from(file.bytes), expected.get(file.path))
})

test('a method12 member consumes independent concatenated BZIP2 streams including an empty stream before its ZIP size and CRC are published', async () => {
  const { packed, plain } = await bzip2Concatenated(),
    bytes = distributionZip([{ name: 'chapter.bin', packed, size: plain.length, crc: crc32(plain) }]),
    record = centralRecords(bytes).records[0]!
  bytes.writeUInt16LE(46, record.local + 4); bytes.writeUInt16LE(12, record.local + 8)
  bytes.writeUInt16LE(46, record.at + 6); bytes.writeUInt16LE(12, record.at + 10)
  const [entry] = await readZip(source(bytes), zipCodecs)
  assert.equal(entry!.zip.method, 12)
  assert.deepEqual(Buffer.from(await entry!.source!.read(360, 40)), plain.subarray(360, 400))
  assert.deepEqual(Buffer.from(await entry!.read()), plain)
  const checksum = Buffer.from(bytes)
  checksum.writeUInt32LE((crc32(plain) ^ 1) >>> 0, record.local + 14)
  checksum.writeUInt32LE((crc32(plain) ^ 1) >>> 0, record.at + 16)
  const [badCrc] = await readZip(source(checksum), zipCodecs)
  await assert.rejects(badCrc!.source!.read(0, 1), /CRC32/)
  const length = Buffer.from(bytes)
  length.writeUInt32LE(plain.length + 1, record.local + 22); length.writeUInt32LE(plain.length + 1, record.at + 24)
  const [badSize] = await readZip(source(length), zipCodecs)
  await assert.rejects(badSize!.source!.read(0, 1), /size mismatch|Short decompressed/)
  // This entire Deflate input is shorter than 258 bytes, so it cannot use
  // the length 258 code which method9 redefines. Both codecs share readZip's
  // default pool while retaining their own actual stream and checksum.
  const legacy = Buffer.from('A previous Deflate64 game member\n'.repeat(3)),
    mixed = distributionZip([{ name: 'chapter.bin', packed, size: plain.length, crc: crc32(plain) },
      { name: 'previous.bin', packed: deflateRawSync(legacy), size: legacy.length, crc: crc32(legacy) }])
  for (const [index, row] of centralRecords(mixed).records.entries()) {
    const method = index ? 9 : 12, version = index ? 21 : 46
    mixed.writeUInt16LE(version, row.local + 4); mixed.writeUInt16LE(method, row.local + 8)
    mixed.writeUInt16LE(version, row.at + 6); mixed.writeUInt16LE(method, row.at + 10)
  }
  const members = await readZip(source(mixed), zipCodecs),
    [chapter, previous] = await Promise.all([members[0]!.source!.read(360, 40), members[1]!.read()])
  assert.deepEqual(Buffer.from(chapter), plain.subarray(360, 400)); assert.deepEqual(Buffer.from(previous), legacy)
  assert.deepEqual(Buffer.from(await members[0]!.read()), plain)
})

test('a multi-block BZIP2 asset larger than 64 MiB supports verified distant reads, backward seeks and cancelled first verification without widening the read budget', { timeout: 180000 }, async () => {
  const fixture = await bzip2Reference('large'), expected = fixture.record.entries[0]!,
    input = fixture.bytes, reads: Array<[number, number]> = [], pool = createArchiveInflatePool(true),
    stopped = new Error('The player stopped the BZIP2 load')
  let checkpoints = 0, cancelAt = Infinity, payload = false
  try {
    assert.equal(fixture.record.entries.length, 1); assert.equal(expected.name, 'assets/chapter.bin')
    assert.equal(expected.size, bzip2LargeSize); assert(expected.blockMarkers.length > 1)
    const entries = await readZip({ size: input.length, async read(offset, length) {
      if (payload) { assert(length <= 65536); reads.push([offset, length]) }
      return input.subarray(offset, offset + length)
    } }, { ...zipCodecs, compressedRanges: pool, checkpoint: async () => {
      if (++checkpoints >= cancelAt) throw stopped
    } }), entry = entries[0]!
    assert.equal(entry.zip.method, 12); assert.equal(entry.size, bzip2LargeSize)
    payload = true
    await assert.rejects(entry.read(), /64 MiB/)
    cancelAt = checkpoints + 40
    await assert.rejects(entry.source!.read(bzip2LargeSize - 129, 129), (error: unknown) => error === stopped)
    const dataStart = centralRecords(input).records[0]!.data
    assert(reads.some(([offset, length]) => offset >= dataStart && length > 1024), 'Cancellation occurred during real compressed input')
    cancelAt = Infinity
    for (const [offset, length] of [[bzip2LargeSize - 129, 129], [3 * 1024 ** 2 + 65520, 128],
      [5 * 1024 ** 2 + 65520, 300], [0, 512]] as const)
      assert.deepEqual(Buffer.from(await entry.source!.read(offset, length)), bzip2ExpectedRange(offset, length))
    assert(reads.every(([, length]) => length <= 65536))
  } finally { pool.dispose() }
})
