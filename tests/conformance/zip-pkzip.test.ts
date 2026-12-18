import assert from 'node:assert/strict'
import test from 'node:test'
import { crc32 } from 'node:zlib'
import { BlobSource } from '../../src/backends/files/blob-source.ts'
import { createArchiveInflatePool } from '../../src/backends/files/archive-inflater.ts'
import { readZip } from '../../src/formats/zip/archive.ts'
import { openNativeSaveZip, readNativeSaves } from '../../src/player/native-saves.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { nativeSdkSaveFiles, saveBytesDigest } from '../helpers/native-saves.ts'
import { pkzipGameInput, pkzipModes, pkzipPattern, pkzipReference } from '../helpers/pkzip-game.ts'
import { saveBackupParts, splitZipFixture } from '../helpers/split-zip.ts'
import { centralRecords, openZip, zipCodecs } from '../helpers/zip-fixtures.ts'

const file = (name: string, bytes: Uint8Array) => new File([Uint8Array.from(bytes).buffer], name)

for (const binary of [false, true]) test(`HWZip ${binary ? 'bytecode' : 'source'} release preserves the XP3, loose chapters and split SDK bookmark`, async () => {
  const saves = nativeSdkSaveFiles()
  const game = await pkzipGameInput(binary), { entries } = game.evidence.pkzipReference,
    index = centralRecords(game.bytes), resources = await openZip(game.bytes)
  assert.deepEqual(new Set(entries.map(row => row.method)), new Set([1, 2, 3, 4, 5, 6]))
  assert.equal(resources.length, entries.length)
  for (const [i, item] of resources.entries()) {
    const record = entries[i], { data, at } = index.records[i]
    assert.equal(item.name, record.name)
    assert.equal(item.zip.method, record.method)
    assert.equal(item.zip.crc32, record.crc)
    assert.equal(game.bytes.readUInt16LE(at + 8), 0x800 | record.flags)
    assert.equal(saveBytesDigest(game.bytes.subarray(data, data + record.packed)), record.packedSha256)
    assert.equal(saveBytesDigest(await item.read()), record.sha256, item.name)
  }
  const slot = index.records.find(row => row.name.endsWith('/native-bookmark.tjs'))!
  const [first, middle, last] = splitZipFixture(game.bytes, [slot.data + 1, index.records[1].at])
  const volumes = [file('game.zip', last), file('game.z02', middle), file('game.z01', first)]
  const picker = await openNativeSaveZip(volumes, () => {}), root = 'release/REFERENCE/'
  assert.equal(picker.directory(root).count, saves.size)
  const selected = picker.select(root)
  selected.set(selected.files.findIndex(row => row.name === 'native-bookmark.tjs'), true)
  const [bookmark] = await selected.read()
  assert.equal(selected.count, 1)
  assert.deepEqual(Buffer.from(bookmark.bytes), saves.get('native-bookmark.tjs'))
  const all = await picker.read(root)
  assert.deepEqual(all.map(row => row.path).sort(), [...saves.keys()].sort())
  for (const row of all) assert.deepEqual(Buffer.from(row.bytes), saves.get(row.path))
})

for (const [i, [method, flags]] of pkzipModes.entries()) test(`HWZip method ${method} flags ${flags} crosses input and output pages with exact ranges and CRC`, async () => {
  const { bytes, record } = await pkzipReference('patterns'), expected = pkzipPattern(),
    resources = await openZip(bytes)
  assert.equal(resources.length, pkzipModes.length)
  const entry = resources[i], name = `voice-${method}-${flags}.bin`
  assert.equal(entry.name, name)
  assert.equal(entry.zip.method, method)
  const row = record.entries[i], { at, local, data } = centralRecords(bytes).records[i]
  assert.equal(row.flags, flags)
  assert.equal(row.name, name)
  assert.equal(bytes.readUInt16LE(at + 8), 0x800 | flags)
  assert.equal(bytes.readUInt16LE(local + 6), 0x800 | flags)
  assert.equal(saveBytesDigest(bytes.subarray(data, data + row.packed)), row.packedSha256)
  assert.equal(row.sha256, saveBytesDigest(expected))
  assert(row.packed > 2 * 65536)
  assert.equal(entry.zip.crc32, crc32(expected))
  assert.deepEqual(Buffer.from(await entry.source!.read(65519, 68)), expected.subarray(65519, 65587), name)
  assert.equal(saveBytesDigest(await entry.read()), saveBytesDigest(expected), name)
})

class Payload {
  private bytes: number[] = []
  private bits = 0
  put(value: number, width: number) {
    for (let bit = 0; bit < width; bit++) {
      if (!this.bits) this.bytes.push(0)
      this.bytes[this.bytes.length - 1] |= ((value >>> bit) & 1) << this.bits
      this.bits = (this.bits + 1) % 8
    }
    return this
  }
  done() { return Buffer.from(this.bytes) }
}

type Method = 1 | 2 | 3 | 4 | 5 | 6
function zip(method: Method, packed: Buffer, plain: Buffer, flags: 0 | 2 | 4 | 6 = 0, checksum = crc32(plain)) {
  return distributionZip([{ name: '章/slot.kdt', method, packed, size: plain.length, crc: checksum, implodeFlags: flags },
    member('other.dat', 'unchanged')])
}

async function check(method: Method, packed: Buffer, plain: Buffer, flags: 0 | 2 | 4 | 6 = 0) {
  const bytes = zip(method, packed, plain, flags)
  const [entry] = await openZip(bytes)
  assert.deepEqual(Buffer.from(await entry.read()), plain)
  const parts = saveBackupParts(bytes, 'bytes').map(row => file(row.path, row.bytes))
  const saves = await readNativeSaves(parts, false)
  assert.equal(saves.length, 2)
  assert.deepEqual(Buffer.from(saves.find(row => row.path === '章/slot.kdt')!.bytes), plain)
  assert.equal(Buffer.from(saves.find(row => row.path === 'other.dat')!.bytes).toString(), 'unchanged')
}

async function reject(bytes: Buffer, reason: RegExp) {
  const [bad, good] = await openZip(bytes)
  await assert.rejects(bad.source!.read(0, 1), reason)
  await assert.rejects(bad.read(), reason)
  assert.equal(Buffer.from(await good.read()).toString(), 'unchanged')
  const selected = (await openNativeSaveZip(file('save.zip', bytes), () => {})).select('')
  selected.all(true)
  await assert.rejects(selected.read(), reason)
  selected.set(0, false)
  assert.equal(Buffer.from((await selected.read())[0].bytes).toString(), 'unchanged')
}

function shrink(...codes: number[]) {
  const payload = new Payload()
  let width = 9, control = false
  for (const code of codes) {
    payload.put(code, width)
    if (control && code === 1) width++
    control = code === 256
  }
  return payload.done()
}

test('Shrink follows explicit width changes, new words, and increasing free indices after partial clears', async () => {
  await check(1, shrink(65, 257, 258, 259), Buffer.from('A'.repeat(10)))
  await check(1, shrink(65, 256, 1, 66, 256, 1, 257, 256, 1, 258, 256, 1, 259), Buffer.from('ABABBAABB'))
  // AB is still a prefix. Reuse 258 for CA and 259 for ABC.
  await check(1, shrink(65, 66, 257, 67, 256, 2, 257, 258, 259), Buffer.from('ABABCABCAABC'))
  // Clear BC (258), leave the new 257 dependent on it, then reuse 258
  // for DE. Referencing 257 now yields DED.
  await check(1, shrink(65, 66, 67, 258, 256, 2, 68, 69, 257), Buffer.from('ABCBCDEDED'))
  // The next available code is 513, but the writer can still use 9 bits.
  const literals = Array.from({ length: 257 }, (_, i) => i & 255)
  await check(1, shrink(...literals, 256, 1, 512), Buffer.from([...literals, 255, 0]))
  const [empty] = await openZip(zip(1, Buffer.alloc(0), Buffer.alloc(0)))
  assert.equal((await empty.read()).length, 0)
})

test('Shrink rejects invalid references, loops, width overflow, partial controls and overlong output', async () => {
  const plain = Buffer.alloc(32)
  await reject(zip(1, shrink(257), plain), /unassigned/)
  await reject(zip(1, shrink(65, 258), plain), /unassigned/)
  await reject(zip(1, shrink(65, 257, 256, 2, 66, 257), plain), /cyclic/)
  await reject(zip(1, shrink(65, 256, 3), plain), /control/)
  await reject(zip(1, shrink(65, 256, 1, 256, 1, 256, 1, 256, 1, 256, 1), plain), /control/)
  await reject(zip(1, shrink(65, 256), plain), /truncated/)
  await reject(zip(1, shrink(65, 257), Buffer.from('AA')), /exceeds/)
})

function followers(sets: Record<number, number[]> = {}) {
  const data = new Payload()
  for (let i = 255; i >= 0; i--) {
    const values = sets[i] ?? []
    data.put(values.length, 6)
    for (const byte of values) data.put(byte, 8)
  }
  return data
}

test('Reduce uses the previous control byte, escapes 0x90, overlaps and zero extends the maximum distance', async () => {
  for (const method of [2, 3, 4, 5] as const) {
    const data = followers({ 0: [0x90], 0x90: [0] })
    data.put(0, 2).put(0, 2) // Escape and zero via two singleton sets.
    data.put(1, 1).put(65, 8) // Previous raw byte is zero, so override its set.
    data.put(0x90, 8).put(1, 1).put(1, 8).put(1, 8) // Four bytes from two back.
    data.put(0x90, 8).put(1, 1).put(255, 8).put(255, 8).put(255, 8)
    const zeros = (255 >>> (method - 1)) + 3 + 255
    await check(method, data.done(), Buffer.concat([Buffer.from([144, 65, 144, 65, 144, 65]), Buffer.alloc(zeros)]))
    const set = Array.from({ length: 32 }, (_, i) => i + 70)
    await check(method, followers({ 0: set }).put(0, 1).put(31, 5).done(), Buffer.from([101]))
  }
})

test('Reduce rejects invalid follower counts, unknown followers and incomplete distances', async () => {
  const plain = Buffer.from([1])
  await reject(zip(2, new Payload().put(33, 6).done(), plain), /oversized follower/)
  await reject(zip(3, followers({ 0: [1, 2, 3] }).put(0, 1).put(3, 2).done(), plain), /unknown follower/)
  await reject(zip(4, followers().put(144, 8).put(255, 8).put(3, 8).done(), plain), /truncated/)
  await reject(zip(5, followers().put(144, 8).put(1, 8).put(0, 8).done(), plain), /exceeds/)
})

const uniform = Buffer.from([3, 0xf5, 0xf5, 0xf5, 0xf5])
const twoTrees = Buffer.concat([uniform, uniform])
const threeTrees = Buffer.concat([Buffer.from([15]), Buffer.alloc(16, 0xf7), twoTrees])

test('Implode handles 16-bit symbols, maximum lengths, and the shorter implicit-zero and overlapping copies', async () => {
  // Ten 5-bit symbols, 43 6-bit symbols, one of each length 7..15
  // and two of length 16. Length symbols 0 and 63 are all ones and zeros.
  const widths = Buffer.from([13, 0x94, 0xf5, 0xf5, 0xa5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 0x1f])
  const data = new Payload().put(0, 1).put(63, 6).put(0, 6).put(31, 5) // Two zeros, distance 4096.
    .put(1, 1).put(65, 8)
    .put(0, 1).put(0, 6).put(63, 6).put(0, 16).put(255, 8)
  await check(6, Buffer.concat([widths, uniform, data.done()]), Buffer.concat([Buffer.alloc(2), Buffer.alloc(321, 65)]))
  // Symbol 65 in the uniform literal tree has reversed complement 0x7d.
  for (const flags of [0, 2, 4, 6] as const) {
    const coded = flags & 4, low = flags & 2 ? 7 : 6, length = coded ? 3 : 2
    const code = new Payload().put(1, 1).put(coded ? 0x7d : 65, 8)
      .put(0, 1).put(0, low).put(63, 6).put(63, 6)
    await check(6, Buffer.concat([coded ? threeTrees : twoTrees, code.done()]), Buffer.alloc(1 + length, 65), flags)
  }
})

test('Implode rejects malformed trees, truncated symbols and extra bytes outside the last partial byte', async () => {
  await reject(zip(6, Buffer.from([0, 0xf5]), Buffer.from([0])), /too few/)
  await reject(zip(6, Buffer.from([4, 0xf5, 0xf5, 0xf5, 0xf5, 0]), Buffer.from([0])), /too many/)
  await reject(zip(6, Buffer.from([3, 0xf4, 0xf4, 0xf4, 0xf4]), Buffer.from([0])), /oversubscribed/)
  await reject(zip(6, Buffer.from([3, 0xf6, 0xf6, 0xf6, 0xf6]), Buffer.from([0])), /incomplete/)
  await reject(zip(6, Buffer.concat([threeTrees, Buffer.from([1])]), Buffer.from([0]), 4), /truncated/)
  await reject(zip(6, Buffer.concat([twoTrees, Buffer.from([0, 0, 0])]), Buffer.from([0])), /truncated/)
  const match = new Payload().put(0, 1).put(0, 6).put(63, 6).put(63, 6)
  await reject(zip(6, Buffer.concat([twoTrees, match.done()]), Buffer.from([0])), /exceeds/)
})

test('legacy ZIP ranges enforce the full CRC, exact lengths, flags and local headers before returning any bytes', async () => {
  for (const [method, data] of [[1, shrink(65)], [2, followers().put(65, 8).done()],
    [6, Buffer.concat([twoTrees, new Payload().put(1, 1).put(65, 8).done()])]] as const) {
    const plain = Buffer.from([65])
    await reject(zip(method, data, plain, 0, 123), /CRC32/)
    await reject(zip(method, Buffer.concat([data, Buffer.from([0])]), plain), /unused compressed bytes/)
    await reject(zip(method, data, Buffer.from([65, 66])), /truncated/)
    const bytes = zip(method, data, plain), row = centralRecords(bytes).records[0]
    bytes.writeUInt16LE(0x802, row.local + 6)
    await reject(bytes, /local flags/)
    bytes.writeUInt16LE(0x801, row.local + 6); bytes.writeUInt16LE(0x801, row.at + 8)
    const [entry] = await openZip(bytes)
    assert.equal(entry.source, undefined)
    await assert.rejects(entry.read(), /Encrypted/)
  }
})

test('an Implode asset above 64 MiB supports cancellation during verification and repeated seeks after retry', async t => {
  const segment = 1 + 1024 * 320, count = 205, size = segment * count
  const bits = new Payload(), chunk = Buffer.alloc(segment)
  let checksum = 0
  for (let i = 0; i < count; i++) {
    checksum = crc32(chunk.fill(i), checksum)
    bits.put(1, 1).put(i, 8)
    for (let repeat = 0; repeat < 1024; repeat++)
      bits.put(0, 1).put(0, 6).put(63, 6).put(0, 6).put(255, 8) // 320 copies at distance 1.
  }
  const packed = Buffer.concat([twoTrees, bits.done()])
  const zipBytes = distributionZip([{ name: 'cutscene.bin', method: 6, size, crc: checksum, packed }])
  const blob = new BlobSource(file('release.zip', zipBytes)), pool = createArchiveInflatePool(true)
  t.after(() => pool.dispose())
  let reads = 0, cancel = true
  const stopped = new Error('Stopped during verification')
  const [entry] = await readZip({ size: blob.size, async read(offset, length) {
    assert(length <= 65557)
    if (length === 65536) reads++
    return blob.read(offset, length)
  } }, { ...zipCodecs, compressedRanges: pool, checkpoint: async () => {
    if (cancel && reads >= 2) throw stopped
  } })
  await assert.rejects(entry.read(), /64 MiB/)
  await assert.rejects(entry.source!.read(0, 1), (error: unknown) => error === stopped)
  cancel = false
  reads = 0
  for (const offset of [size - 32, segment - 4, 6 * segment - 1, 10 * segment + 9, segment * 2 - 15]) {
    const actual = await entry.source!.read(offset, 32)
    assert.deepEqual([...actual], Array.from({ length: 32 }, (_, i) => Math.floor((offset + i) / segment)))
    if (offset === size - 32) assert.equal(reads, Math.floor(packed.length / 65536))
  }
  pool.compact()
  assert.deepEqual([...await entry.source!.read(size - 1, 1)], [count - 1])
})
