import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32 } from 'node:zlib'
import { BlobSource } from '../../src/backends/files/blob-source.ts'
import { createArchiveInflatePool } from '../../src/backends/files/archive-inflater.ts'
import { readZip } from '../../src/formats/zip/archive.ts'
import { readNativeSaves } from '../../src/player/native-saves.ts'
import { lzmaExpectedRange, lzmaGameInput, lzmaLargeSize, lzmaReference } from '../helpers/lzma-game.ts'
import { nativeSdkSaveFiles } from '../helpers/native-saves.ts'
import { centralRecords, zipCodecs } from '../helpers/zip-fixtures.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'

const source = (bytes: Uint8Array) => new BlobSource(new Blob([Uint8Array.from(bytes).buffer]))
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

test('Python method14 games and original SDK bookmarks retain every independent entry and CRC', { timeout: 60000 }, async () => {
  for (const binary of [false, true]) {
    const game = await lzmaGameInput(binary), { record } = await lzmaReference(binary ? 'bytecode' : 'source'),
      entries = await readZip(source(game.bytes), zipCodecs)
    assert.equal(entries.length, record.entries.length)
    for (const entry of entries) {
      const expected = record.entries.find(row => row.name === entry.name); assert(expected)
      assert.equal(entry.zip.method, 14); assert.equal(entry.zip.crc32, expected.crc32)
      const bytes = await entry.read()
      assert.equal(bytes.length, expected.size); assert.equal(hash(bytes), expected.sha256)
    }
    assert(centralRecords(game.bytes).records.every(row => (game.bytes.readUInt16LE(row.at + 8) & 2) !== 0))
  }
  const native = await lzmaReference('native-saves'), expected = nativeSdkSaveFiles(),
    files = await readNativeSaves([new File([Uint8Array.from(native.bytes).buffer], 'native-saves.zip')], false)
  assert.deepEqual(files.map(file => file.path).sort(), [...expected.keys()].sort())
  for (const file of files) assert.deepEqual(Buffer.from(file.bytes), expected.get(file.path))
})

test('system liblzma size-terminated ZIP members, empty files and mixed compression keep their normal completion rules', { timeout: 60000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'krkr-zip-lzma-')), executable = join(directory, 'author')
  try {
    execFileSync('cc', ['-std=c11', '-O2', fileURLToPath(new URL('../helpers/lzma-no-eos.c', import.meta.url)),
      '-llzma', '-o', executable], { timeout: 30000, stdio: 'pipe' })
    for (const plain of [Buffer.alloc(0), lzmaExpectedRange(0, 196645)]) {
      const author = spawnSync(executable, { input: plain, maxBuffer: 2 * 1024 ** 2, timeout: 30000 })
      if (author.error) throw author.error
      assert.equal(author.status, 0, author.stderr.toString())
      t.diagnostic(author.stderr.toString().trim())
      const packed = author.stdout,
        bytes = distributionZip([{ name: 'chapter.bin', packed, size: plain.length, crc: crc32(plain) }, member('next.txt', 'NEXT')]),
        record = centralRecords(bytes).records[0]!
      bytes.writeUInt16LE(63, record.local + 4); bytes.writeUInt16LE(14, record.local + 8)
      bytes.writeUInt16LE(63, record.at + 6); bytes.writeUInt16LE(14, record.at + 10)
      assert.equal(bytes.readUInt16LE(record.at + 8) & 2, 0)
      const entries = await readZip(source(bytes), zipCodecs)
      assert.deepEqual(Buffer.from(await entries[0]!.read()), plain)
      assert.equal(Buffer.from(await entries[1]!.read()).toString(), 'NEXT')
      const checksum = Buffer.from(bytes)
      checksum.writeUInt32LE((crc32(plain) ^ 1) >>> 0, record.local + 14)
      checksum.writeUInt32LE((crc32(plain) ^ 1) >>> 0, record.at + 16)
      const [badCrc] = await readZip(source(checksum), zipCodecs)
      await assert.rejects(badCrc!.read(), /CRC32/)
      const marked = Buffer.from(bytes)
      marked.writeUInt16LE(marked.readUInt16LE(record.local + 6) | 2, record.local + 6)
      marked.writeUInt16LE(marked.readUInt16LE(record.at + 8) | 2, record.at + 8)
      const [missingEnd] = await readZip(source(marked), zipCodecs)
      await assert.rejects(missingEnd!.read(), /LZMA/)
    }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('large LZMA members verify all bytes before bounded distant reads and survive cancellation and backward seeking', { timeout: 180000 }, async () => {
  const fixture = await lzmaReference('large'), expected = fixture.record.entries[0]!,
    input = fixture.bytes, reads: Array<[number, number]> = [], pool = createArchiveInflatePool(true),
    stopped = new Error('The player stopped the LZMA load')
  let checkpoints = 0, cancelAt = Infinity, payload = false
  try {
    assert.equal(fixture.record.entries.length, 1); assert.equal(expected.name, 'assets/chapter.bin')
    assert.equal(expected.size, lzmaLargeSize)
    const [entry] = await readZip({ size: input.length, async read(offset, length) {
      if (payload) { assert(length <= 65536); reads.push([offset, length]) }
      return input.subarray(offset, offset + length)
    } }, { ...zipCodecs, compressedRanges: pool, checkpoint: async () => {
      if (++checkpoints >= cancelAt) throw stopped
    } })
    assert.equal(entry!.zip.method, 14); assert.equal(entry!.size, lzmaLargeSize)
    payload = true
    await assert.rejects(entry!.read(), /64 MiB/)
    cancelAt = checkpoints + 40
    await assert.rejects(entry!.source!.read(lzmaLargeSize - 129, 129), (error: unknown) => error === stopped)
    const dataStart = centralRecords(input).records[0]!.data
    assert(reads.some(([offset, length]) => offset >= dataStart && length > 1024))
    cancelAt = Infinity
    for (const [offset, length] of [[lzmaLargeSize - 129, 129], [3 * 1024 ** 2 + 65520, 128],
      [5 * 1024 ** 2 + 65520, 300], [0, 512]] as const)
      assert.deepEqual(Buffer.from(await entry!.source!.read(offset, length)), lzmaExpectedRange(offset, length))
    assert(reads.every(([, length]) => length <= 65536))
  } finally { pool.dispose() }
})
