import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { crc32 } from 'node:zlib'
import { createArchiveInflatePool } from '../../src/backends/files/archive-inflater.ts'
import { readZip } from '../../src/formats/zip/archive.ts'
import { readNativeSaves } from '../../src/player/native-saves.ts'
import { lzmaExpectedRange, lzmaGameInput, lzmaLargeSize, lzmaReference } from '../helpers/lzma-game.ts'
import { nativeSdkSaveFiles } from '../helpers/native-saves.ts'
import { centralRecords, openZip, zipCodecs } from '../helpers/zip-fixtures.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const xz = (input: Buffer, ...options: string[]) => execFileSync('xz',
  ['--stdout', '--threads=1', ...options], { input, timeout: 30000, maxBuffer: 2 * 1024 ** 2 })
const pack = (plain: Buffer, packed: Buffer, size = plain.length, crc = crc32(plain)) =>
  distributionZip([{ name: 'chapter.ks', method: 95, size, crc, packed }, member('following.ks', 'NEXT')])

test('method 95 opens original KAG releases and desktop bookmarks, including all member hashes', { timeout: 90000 }, async () => {
  for (const binary of [false, true]) {
    const game = await lzmaGameInput(binary, 'xz')
    const { record } = await lzmaReference(binary ? 'bytecode' : 'source', 'xz')
    const entries = await openZip(game.bytes), { records } = centralRecords(game.bytes)
    assert.deepEqual(entries.map(entry => entry.name), record.entries.map(entry => entry.name))
    for (const [i, entry] of entries.entries()) {
      const row = record.entries[i]!, position = records[i]!.data
      assert(row.method === 95)
      assert.equal(entry.zip.method, 95)
      assert.equal(entry.zip.crc32, row.crc32)
      assert.equal(hash(game.bytes.subarray(position, position + row.packed)), row.packedSha256)
      const bytes = await entry.read()
      assert.equal(bytes.length, row.size)
      assert.equal(hash(bytes), row.sha256)
    }
  }
  const native = await lzmaReference('native-saves', 'xz'), expected = nativeSdkSaveFiles()
  const files = await readNativeSaves([new File([Uint8Array.from(native.bytes).buffer], 'bookmarks.zip')], false)
  assert.deepEqual(files.map(file => file.path).sort(), [...expected.keys()].sort())
  for (const file of files) assert.deepEqual(Buffer.from(file.bytes), expected.get(file.path))
})

test('XZ streams retain supported checks, block boundaries, filters, stream padding and adjacent ZIP entries', { timeout: 90000 }, async () => {
  const plain = lzmaExpectedRange(0, 4 * 65536)
  const streams = [
    xz(plain, '--check=none', '--block-size=32768', '--lzma2=dict=1MiB'),
    xz(plain, '--check=crc32', '--delta=dist=3', '--lzma2=dict=1MiB'),
    xz(plain, '--check=crc64', '--x86', '--lzma2=dict=1MiB'),
    xz(plain, '--check=sha256', '--lzma2=dict=1MiB'),
  ]
  const empty = xz(Buffer.alloc(0), '--check=crc64')
  const multiple = Buffer.concat([streams[0]!, Buffer.alloc(8), empty, streams[1]!, streams[2]!, streams[3]!, Buffer.alloc(4)])
  const cases = [[Buffer.alloc(0), empty], ...streams.map(stream => [plain, stream] as const),
    [Buffer.concat(streams.map(() => plain)), multiple]] as const
  for (const [raw, packed] of cases) {
    const [first, second] = await openZip(pack(raw, packed))
    assert.deepEqual(Buffer.from(await first!.read()), raw)
    assert.equal(Buffer.from(await second!.read()).toString(), 'NEXT')
  }
})

test('bad XZ trailers, lengths, inner checks or ZIP CRCs cannot release even a one-byte prefix', async () => {
  const plain = lzmaExpectedRange(0, 98305), good = xz(plain, '--check=crc64')
  const corrupt = (index: number) => { const copy = Buffer.from(good); copy[index] ^= 1; return copy }
  const indexSize = (good.readUInt32LE(good.length - 8) + 1) * 4
  const innerDigest = good.length - 12 - indexSize - 8
  for (const packed of [good.subarray(0, 21), good.subarray(0, -1), corrupt(9), corrupt(innerDigest),
    corrupt(good.length - 13), corrupt(good.length - 1), Buffer.concat([good, Buffer.alloc(2)]),
    Buffer.concat([good, Buffer.from([1, 2, 3, 4])]), Buffer.concat([good, good.subarray(0, 12)])]) {
    const [entry] = await openZip(pack(plain, packed))
    await assert.rejects(entry!.source!.read(0, 1), /XZ/)
  }
  for (const length of [plain.length - 1, plain.length + 1]) {
    const [entry] = await openZip(pack(plain, good, length))
    await assert.rejects(entry!.read(), /XZ|size mismatch/)
  }
  const [wrong] = await openZip(pack(plain, good, plain.length, (crc32(plain) ^ 1) >>> 0))
  await assert.rejects(wrong!.source!.read(42, 1), /ZIP CRC32/)
  // A valid XZ header can request a check that the SDK would ordinarily
  // skip. Reject it even if it appears only in the second stream.
  const unknown = Buffer.from(xz(Buffer.alloc(0), '--check=crc32'))
  unknown[7] = 2
  unknown.writeUInt32LE(crc32(unknown.subarray(6, 8)), 8)
  unknown[unknown.length - 3] = 2
  unknown.writeUInt32LE(crc32(unknown.subarray(-8, -2)), unknown.length - 12)
  const [unsupported] = await openZip(pack(plain, Buffer.concat([good, unknown])))
  await assert.rejects(unsupported!.read(), /XZ/)
})

test('a large advertised XZ window may shrink to a small member, but a large member cannot exceed the dictionary limit', async () => {
  const plain = Buffer.from('Debug.message("small-startup");')
  const packed = xz(plain, '--lzma2=dict=1MiB')
  // The first block has just one LZMA2 filter. Set its dictionary property
  // to 28 (64 MiB) and repair its header CRC without changing the data.
  assert.deepEqual([...packed.subarray(13, 16)], [0, 33, 1])
  const crcOffset = 12 + packed[12]! * 4
  packed[16] = 28
  packed.writeUInt32LE(crc32(packed.subarray(12, crcOffset)), crcOffset)
  assert.deepEqual(xz(packed, '--decompress'), plain)
  const [small] = await openZip(pack(plain, packed))
  assert.deepEqual(Buffer.from(await small!.read()), plain)
  const [large] = await openZip(pack(plain, packed, lzmaLargeSize))
  await assert.rejects(large!.source!.read(0, 1), /dictionary exceeds 32 MiB/)
})

test('large XZ chapters survive cancellation, concurrent requests and backward seeks with bounded reads', { timeout: 180000 }, async () => {
  const { bytes, record } = await lzmaReference('large', 'xz')
  assert.equal(record.entries.length, 1)
  const pool = createArchiveInflatePool(true), stop = new Error('Player stopped loading the XZ chapter')
  let payload = false, pages = 0, cancelAt = Infinity, checks = 0
  try {
    const [entry] = await readZip({ size: bytes.length, async read(offset, length) {
      if (payload) { assert(length <= 65536); if (length > 1024) pages++ }
      return bytes.subarray(offset, offset + length)
    } }, { ...zipCodecs, compressedRanges: pool, checkpoint: async () => { if (++checks >= cancelAt) throw stop } })
    assert.equal(entry!.name, 'assets/chapter.bin')
    assert.equal(entry!.size, lzmaLargeSize)
    assert.equal(entry!.zip.method, 95)
    payload = true
    await assert.rejects(entry!.read(), /64 MiB/)
    cancelAt = checks + 40
    const source = entry!.source!
    await assert.rejects(source.read(lzmaLargeSize - 129, 129), (error: unknown) => error === stop)
    assert(pages > 0)
    cancelAt = Infinity
    const ranges = [[lzmaLargeSize - 129, 129], [3 * 1024 ** 2 + 65520, 128],
      [5 * 1024 ** 2 + 65520, 300], [0, 512]] as const
    await Promise.all(ranges.map(async ([offset, length]) => {
      const part = await source.read(offset, length)
      assert.deepEqual(Buffer.from(part), lzmaExpectedRange(offset, length))
    }))
    assert(pages > 1)
    pool.compact()
    assert.deepEqual(Buffer.from(await source.read(65530, 256)), lzmaExpectedRange(65530, 256))
  } finally { pool.dispose() }
})
