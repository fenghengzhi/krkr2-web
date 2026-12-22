import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { crc32 } from 'node:zlib'
import { createArchiveInflatePool } from '../../src/backends/files/archive-inflater.ts'
import { readZip } from '../../src/formats/zip/archive.ts'
import { readNativeSaves } from '../../src/player/native-saves.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { lzmaExpectedRange, lzmaGameInput, lzmaLargeSize, lzmaReference } from '../helpers/lzma-game.ts'
import { nativeSdkSaveFiles } from '../helpers/native-saves.ts'
import { splitZipFixture } from '../helpers/split-zip.ts'
import { centralRecords, openZip, zipCodecs } from '../helpers/zip-fixtures.ts'

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const volume = (bytes: Buffer, name: string) => new File([Uint8Array.from(bytes).buffer], name)

test('7-Zip PPMd KAG releases retain the script, template and fixed SDK bookmark bytes', { timeout: 90000 }, async () => {
  const modes = new Set<number>()
  for (const binary of [false, true]) {
    const game = await lzmaGameInput(binary, 'ppmd')
    const { record } = await lzmaReference(binary ? 'bytecode' : 'source', 'ppmd')
    const entries = await openZip(game.bytes), { records } = centralRecords(game.bytes)
    assert.equal(entries.length, record.entries.length)
    for (const entry of entries) {
      const row = record.entries.find(row => row.name === entry.name)
      assert(row && (row.method === 98 || row.method === 0))
      const position = records.find(field => field.name === entry.name)!.data
      assert.equal(entry.zip.method, row.method)
      assert.equal(entry.zip.crc32, row.crc32)
      assert.equal(hash(game.bytes.subarray(position, position + row.packed)), row.packedSha256)
      if (row.method === 98) {
        assert.equal(row.ppmd.order, binary ? 16 : 8)
        modes.add(row.ppmd.restore)
        assert.equal(game.bytes.readUInt16LE(position),
          (row.ppmd.order - 1) | ((row.ppmd.memoryMiB - 1) << 4) | (row.ppmd.restore << 12))
      }
      const bytes = await entry.read()
      assert.equal(bytes.length, row.size)
      assert.equal(hash(bytes), row.sha256)
    }
  }
  assert.deepEqual(modes, new Set([0, 1]))
})

test('a split ZIPX can divide a method-98 property word or its initial range without changing the restored files', async () => {
  const { bytes, record } = await lzmaReference('native-saves', 'ppmd')
  const expected = nativeSdkSaveFiles(), { records } = centralRecords(bytes)
  const slot = records.find(row => row.name === 'native-bookmark.tjs')!
  const row = record.entries.find(entry => entry.name === slot.name)
  assert(row?.method === 98 && row.ppmd.order === 2)
  const names = ['saves.zx01', 'saves.ZX02', 'saves.zipx']
  for (const cut of [1, 3, row.packed - 1]) {
    const parts = splitZipFixture(bytes, [slot.data + cut, records[1]!.at])
    const saves = await readNativeSaves([2, 0, 1].map(i => volume(parts[i]!, names[i]!)), false)
    assert.deepEqual(saves.map(file => file.path).sort(), [...expected.keys()].sort())
    for (const file of saves) assert.deepEqual(Buffer.from(file.bytes), expected.get(file.path))
  }
})

test('invalid PPMd streams release no prefix and cannot consume a following Deflate file', async () => {
  const { bytes } = await lzmaReference('native-saves', 'ppmd')
  const slot = centralRecords(bytes).records.find(row => row.name === 'native-bookmark.tjs')!
  const good = bytes.subarray(slot.data, slot.data + bytes.readUInt32LE(slot.at + 20))
  const plain = nativeSdkSaveFiles().get(slot.name)!
  const pack = (packed: Buffer, size = plain.length, crc = crc32(plain)) =>
    distributionZip([{ name: slot.name, method: 98, size, crc, packed }, member('next.ks', 'NEXT')])
  const properties = (fields: number) => {
    const copy = Buffer.from(good)
    copy.writeUInt16LE(fields)
    return copy
  }
  const brokenRange = Buffer.from(good), brokenEnd = Buffer.from(good)
  brokenRange.fill(255, 2, 6)
  brokenEnd[brokenEnd.length - 1] ^= 1
  for (const [archive, reason] of [
    [pack(properties(0)), /PPMd.*order/],
    [pack(properties(0x2001)), /PPMd.*restoration/],
    [pack(properties(0xf001)), /PPMd.*restoration/],
    [pack(properties(0x201)), /PPMd.*32 MiB/],
    [pack(properties(0xfff)), /PPMd.*32 MiB/],
    [pack(good.subarray(0, 1)), /PPMd/],
    [pack(good.subarray(0, 5)), /PPMd/],
    [pack(good.subarray(0, -1)), /PPMd/],
    [pack(brokenRange), /PPMd/],
    [pack(brokenEnd), /PPMd/],
    [pack(Buffer.concat([good, Buffer.of(0)])), /PPMd.*unused/],
    [pack(good, plain.length - 1), /PPMd/],
    [pack(good, plain.length + 1), /PPMd/],
    [pack(good, plain.length, (crc32(plain) ^ 1) >>> 0), /ZIP CRC32/],
  ] as const) {
    const [bad, adjacent] = await openZip(archive)
    await assert.rejects(bad!.source!.read(0, 1), reason)
    assert.equal(Buffer.from(await adjacent!.read()).toString(), 'NEXT')
  }
  const [valid] = await openZip(pack(good))
  assert.deepEqual(Buffer.from(await valid!.read()), plain)
})

test('a numbered PPMd chapter crosses input pages, retries a cancelled read and supports later seeks', { timeout: 180000 }, async () => {
  const { bytes, record } = await lzmaReference('large', 'ppmd')
  const name = 'assets/chapter.bin', row = record.entries.find(entry => entry.name === name)!
  const start = centralRecords(bytes).records.find(entry => entry.name === name)!.data
  assert(row.method === 98 && row.packed > 65538)
  const stop = new Error('Stop opening the compressed chapter'), pool = createArchiveInflatePool(true)
  let payload = false, cancel = true, reads = 0, next = start
  try {
    const entries = await readZip({ size: bytes.length, async read(offset, length) {
      if (payload && offset >= start && offset < start + row.packed) {
        assert(length <= 65536 && offset + length <= start + row.packed)
        if (offset === start) next = start
        assert.equal(offset, next)
        next += length
        reads++
      }
      return bytes.subarray(offset, offset + length)
    } }, { ...zipCodecs, compressedRanges: pool, checkpoint: async () => {
      // Stop after the header and first input page, during a real refill.
      if (cancel && reads >= 3) throw stop
    } })
    const entry = entries.find(entry => entry.name === name)!
    assert.equal(entry.size, lzmaLargeSize)
    assert.equal(entry.zip.method, 98)
    payload = true
    await assert.rejects(entry.read(), /64 MiB/)
    const source = entry.source!
    await assert.rejects(source.read(0, 1), (error: unknown) => error === stop)
    cancel = false
    const ranges = [[lzmaLargeSize - 129, 129], [3 * 1024 ** 2 + 65520, 128],
      [5 * 1024 ** 2 + 65520, 300], [0, 512]] as const
    await Promise.all(ranges.map(async ([offset, length]) => {
      const part = await source.read(offset, length)
      assert.deepEqual(Buffer.from(part), lzmaExpectedRange(offset, length))
    }))
    assert(reads >= 6)
    pool.compact()
    assert.deepEqual(Buffer.from(await source.read(65530, 256)), lzmaExpectedRange(65530, 256))
    assert.equal(next, start + row.packed)
  } finally { pool.dispose() }
})

test('switching two 32 MiB models reclaims the idle cursor while retaining both verified windows', { timeout: 90000 }, async () => {
  const { bytes, record } = await lzmaReference('large', 'ppmd')
  const pool = createArchiveInflatePool(true)
  let reads = 0
  try {
    const entries = await readZip({ size: bytes.length, async read(offset, length) {
      reads++
      return bytes.subarray(offset, offset + length)
    } }, { ...zipCodecs, compressedRanges: pool })
    const asset = (name: string, pattern: string) => {
      const row = record.entries.find(entry => entry.name === name)!
      assert(row.method === 98 && row.ppmd.memoryMiB === 32)
      const entry = entries.find(entry => entry.name === name)!
      assert.equal(entry.size, 40 * 65536)
      return async (offset: number) => {
        const data = await entry.source!.read(offset, 128)
        assert.equal(Buffer.from(data).toString(), pattern.repeat(32))
      }
    }
    const first = asset('assets/opening.bin', 'abcd'), last = asset('assets/ending.bin', '0123')
    // The Deflate stream lives outside the SDK heap. One compressed page
    // suffices for the whole file, so reopening it is observable as extra IO.
    const voice = distributionZip([member('voice.pcm', Buffer.alloc(40 * 65536, 71))])
    let voiceReads = 0
    const [sound] = await readZip({ size: voice.length, async read(offset, length) {
      voiceReads++
      return voice.subarray(offset, offset + length)
    } }, { ...zipCodecs, compressedRanges: pool })
    const audio = sound!.source!
    await audio.read(audio.size - 128, 128)
    await audio.read(0, 128)
    const voiceBefore = voiceReads
    // Verify both tails, then leave a live decoder at the end of each
    // one-MiB window. A second 32 MiB model cannot fit beside the first.
    await first(40 * 65536 - 128)
    await last(40 * 65536 - 128)
    await first(0)
    await last(0)
    const before = reads
    await first(524288)
    await last(524288)
    assert.equal(reads, before)
    await first(1048576)
    assert(reads > before)
    await last(1048576)
    await first(0)
    assert.deepEqual(Buffer.from(await audio.read(1048576, 128)), Buffer.alloc(128, 71))
    assert.equal(voiceReads, voiceBefore)
  } finally { pool.dispose() }
})
