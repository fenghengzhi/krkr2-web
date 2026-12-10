import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { crc32 } from 'node:zlib'
import { BlobSource } from '../../src/backends/files/blob-source.ts'
import { createArchiveInflatePool } from '../../src/backends/files/archive-inflater.ts'
import { readZip } from '../../src/formats/zip/archive.ts'
import { openNativeSaveZip, readNativeSaves } from '../../src/player/native-saves.ts'
import { nativeSdkSaveFiles } from '../helpers/native-saves.ts'
import { centralRecords, zipCodecs } from '../helpers/zip-fixtures.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { zstdExpectedRange, zstdGameInput, zstdLargeSize, zstdReference } from '../helpers/zstd-game.ts'

const source = (bytes: Uint8Array) => new BlobSource(new Blob([Uint8Array.from(bytes).buffer]))
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const zipFile = (bytes: Uint8Array, name: string) => new File([Uint8Array.from(bytes).buffer], name)

test('independent Python method93 and historical method20 games retain their members and permit native bookmark directory selection', { timeout: 120000 }, async () => {
  const expectedSaves = nativeSdkSaveFiles()
  for (const method of [93, 20] as const) {
    for (const binary of [false, true]) {
      const game = await zstdGameInput(binary, method),
        { record } = await zstdReference(binary ? 'bytecode' : 'source', method),
        entries = await readZip(source(game.bytes), zipCodecs)
      assert.equal(entries.length, record.entries.length)
      for (const entry of entries) {
        const expected = record.entries.find(row => row.name === entry.name); assert(expected)
        assert.equal(entry.zip.method, method); assert.equal(entry.zip.crc32, expected.crc32)
        const bytes = await entry.read()
        assert.equal(bytes.length, expected.size); assert.equal(hash(bytes), expected.sha256)
      }
      // The player can choose the saved-data subtree in the real release,
      // without importing its executable, template or scenario as save files.
      const picker = await openNativeSaveZip(zipFile(game.bytes, method === 93 ? 'release.zipx' : 'release.zip'), () => {}),
        folder = picker.directory('Release/Reference/'), saves = await picker.read('Release/Reference/')
      assert.equal(folder.count, expectedSaves.size); assert.equal(folder.fits, true)
      assert.deepEqual(saves.map(file => file.path).sort(), [...expectedSaves.keys()].sort())
      for (const file of saves) assert.deepEqual(Buffer.from(file.bytes), expectedSaves.get(file.path))
    }
    const native = await zstdReference('native-saves', method),
      file = zipFile(native.bytes, method === 93 ? 'native-saves.zipx' : 'native-saves.zip'),
      picker = await openNativeSaveZip(file, () => {}),
      saves = await picker.read('')
    assert.deepEqual(saves.map(file => file.path).sort(), [...expectedSaves.keys()].sort())
    for (const file of saves) assert.deepEqual(Buffer.from(file.bytes), expectedSaves.get(file.path))
    assert.deepEqual(await readNativeSaves([file], false), saves)
  }
})

// The CI-installed system CLI is independent of the shipped decoder. Explicit
// --check adds the frame checksum, including to a real empty Zstandard frame.
// https://github.com/facebook/zstd/blob/v1.5.7/programs/zstd.1.md
const compress = (plain: Buffer) => execFileSync('zstd', ['--compress', '--stdout', '--quiet', '--check'],
  { input: plain, maxBuffer: 4 * 1024 ** 2, timeout: 30000 })

function framedZip(method: 20 | 93, packed: Buffer, plain: Buffer, checksum = crc32(plain), size = plain.length) {
  const bytes = distributionZip([
    { name: 'chapter.bin', method, packed, size, crc: checksum }, member('next.txt', 'NEXT'),
  ])
  const record = centralRecords(bytes).records[0]!
  bytes.writeUInt16LE(63, record.local + 4); bytes.writeUInt16LE(63, record.at + 6)
  return bytes
}

test('ZIP Zstandard ranges cross independent frames and empty frames while frame checksums, ZIP CRC and declared size remain strict', { timeout: 60000 }, async t => {
  t.diagnostic(execFileSync('zstd', ['--version'], { encoding: 'utf8', timeout: 10000 }).trim())
  const first = zstdExpectedRange(0, 65773), second = zstdExpectedRange(first.length, 65551),
    empty = compress(Buffer.alloc(0)), frames = [compress(first), empty, compress(second)],
    packed = Buffer.concat(frames), plain = Buffer.concat([first, second])
  for (const frame of frames) {
    assert.equal(frame.readUInt32LE(0), 0xfd2fb528)
    assert.equal(frame[4]! & 4, 4, 'Every independently encoded frame carries a content checksum')
  }
  // Also check the independent author's concatenation, before the product
  // consumes it through the ZIP reader and its shared range/CRC machinery.
  assert.deepEqual(execFileSync('zstd', ['--decompress', '--stdout', '--quiet'],
    { input: packed, maxBuffer: plain.length + 1024, timeout: 30000 }), plain)
  // Standard non-single-segment frames with unknown content size preserve
  // the declared window. One final raw block carries ordinary chapter text.
  // Descriptor 0 has no dictionary/checksum/content-size fields; the window
  // exponent is log2(size)-10 and the raw block header is (size<<3)|last.
  // https://github.com/facebook/zstd/blob/v1.5.7/doc/zstd_compression_format.md
  const chapter = Buffer.from('A chapter loaded after returning to the title.\n'),
    windows = ([26, 27] as const).map(log => {
      const header = Buffer.alloc(9)
      header.writeUInt32LE(0xfd2fb528); header[4] = 0; header[5] = (log - 10) << 3
      header.writeUIntLE((chapter.length << 3) | 1, 6, 3)
      const frame = Buffer.concat([header, chapter])
      assert.deepEqual(execFileSync('zstd', ['--decompress', '--stdout', '--quiet', '--memory=128MiB'],
        { input: frame, maxBuffer: 1024, timeout: 30000 }), chapter)
      return { log, frame }
    })
  for (const method of [93, 20] as const) {
    const entries = await readZip(source(framedZip(method, packed, plain)), zipCodecs), entry = entries[0]!
    assert.equal(entry.zip.method, method)
    assert.deepEqual(Buffer.from(await entry.source!.read(first.length - 23, 87)), plain.subarray(first.length - 23, first.length + 64))
    assert.deepEqual(Buffer.from(await entry.read()), plain)
    assert.equal(Buffer.from(await entries[1]!.read()).toString(), 'NEXT')
    const [emptyEntry] = await readZip(source(framedZip(method, empty, Buffer.alloc(0))), zipCodecs)
    assert.deepEqual(await emptyEntry!.read(), new Uint8Array(0))

    const damaged = Buffer.from(packed); damaged[damaged.length - 1] = damaged[damaged.length - 1]! ^ 1
    const [badFrame] = await readZip(source(framedZip(method, damaged, plain)), zipCodecs)
    await assert.rejects(badFrame!.source!.read(0, 1), /zstd|zstandard/i)
    const [badCrc] = await readZip(source(framedZip(method, packed, plain, (crc32(plain) ^ 1) >>> 0)), zipCodecs)
    await assert.rejects(badCrc!.source!.read(0, 1), /CRC32/)
    const [badSize] = await readZip(source(framedZip(method, packed, plain, crc32(plain), plain.length + 1)), zipCodecs)
    await assert.rejects(badSize!.source!.read(0, 1), /size mismatch|Short decompressed/)
    for (const { log, frame } of windows) {
      const [entry] = await readZip(source(framedZip(method, frame, chapter)), zipCodecs)
      if (log === 26) assert.deepEqual(Buffer.from(await entry!.read()), chapter)
      else await assert.rejects(entry!.source!.read(0, 1), /window exceeds 64 MiB/)
    }
  }
})

test('large Zstandard ZIP assets verify before bounded distant reads and can be reopened after a stopped read', { timeout: 180000 }, async () => {
  for (const method of [93, 20] as const) {
    const fixture = await zstdReference('large', method), expected = fixture.record.entries[0]!, input = fixture.bytes,
      reads: Array<[number, number]> = [], stopped = new Error('The player stopped the Zstandard load'),
      pool = createArchiveInflatePool(true), reopenedPool = createArchiveInflatePool(true)
    let checkpoints = 0, cancelAt = Infinity, payload = false
    const bytes = { size: input.length, async read(offset: number, length: number) {
      if (payload) { assert(length <= 65536); reads.push([offset, length]) }
      return input.subarray(offset, offset + length)
    } }
    try {
      assert.equal(fixture.record.entries.length, 1); assert.equal(expected.name, 'assets/chapter.bin')
      assert.equal(expected.size, zstdLargeSize); assert(zstdLargeSize > 64 * 1024 ** 2)
      const [entry] = await readZip(bytes, { ...zipCodecs, compressedRanges: pool, checkpoint: async () => {
        if (++checkpoints >= cancelAt) throw stopped
      } })
      assert.equal(entry!.zip.method, method); assert.equal(entry!.size, zstdLargeSize)
      payload = true
      await assert.rejects(entry!.read(), /64 MiB/)
      cancelAt = checkpoints + 40
      await assert.rejects(entry!.source!.read(zstdLargeSize - 129, 129), (error: unknown) => error === stopped)
      const data = centralRecords(input).records[0]!.data
      assert(reads.some(([offset, length]) => offset >= data && length > 1024), 'Cancellation occurs during actual compressed input')
      cancelAt = Infinity
      for (const [offset, length] of [[zstdLargeSize - 129, 129], [3 * 1024 ** 2 + 65520, 128],
        [5 * 1024 ** 2 + 65520, 300], [0, 512]] as const)
        assert.deepEqual(Buffer.from(await entry!.source!.read(offset, length)), zstdExpectedRange(offset, length))
      assert(reads.some(([offset, length]) => offset + length === data + expected.packed), 'First successful range consumed the complete encoded member')
      assert(reads.every(([, length]) => length <= 65536))
      pool.dispose()
      await assert.rejects(entry!.source!.read(0, 16), /disposed/)
      // A stopped player owns a disposed pool; reopening the same immutable
      // game bytes uses a fresh one and must not inherit its cancelled state.
      payload = false
      const [reopened] = await readZip(bytes, { ...zipCodecs, compressedRanges: reopenedPool })
      payload = true
      assert.deepEqual(Buffer.from(await reopened!.source!.read(65520, 128)), zstdExpectedRange(65520, 128))
    } finally { pool.dispose(); reopenedPool.dispose() }
  }
})
