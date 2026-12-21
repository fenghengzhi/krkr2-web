import assert from 'node:assert/strict'
import test from 'node:test'
import { deflateSync, inflateSync } from 'node:zlib'
import { archiveReader } from '../../src/backends/files/archive-reader.ts'
import { inflateChunks } from '../../src/backends/files/archive-inflater.ts'
import { inflate } from '../../src/backends/files/blob-source.ts'
import type { ByteSource, Resource } from '../../src/engine/ports/storage.ts'
import { StorageResolver } from '../../src/engine/storage/resolver.ts'
import { TvpError } from '../../src/engine/system/tvp-error.ts'
import { readXp3 } from '../../src/formats/xp3/archive.ts'
import { embedXp3, xp3Fixture, xp3Signature } from '../helpers/xp3-fixtures.ts'
import { largeXp3Index, splitXp3Index, xp3Field, xp3Size } from '../helpers/xp3-index-fixtures.ts'

const page = 65536, name = '剧情/雪の夜🌙.ks', chapter = 'A saved moonlit chapter'
const raw = xp3Fixture({ [name]: chapter }), { prefix, table } = splitXp3Index(raw.bytes)
const same = (data: Uint8Array) => Buffer.from(data).toString()
const compressionFailure = (error: unknown) => error instanceof TvpError && error.tvpMessage.id === 'TVPUncompressionFailed'

function source(bytes: Buffer): ByteSource {
  return { size: bytes.length, async read(offset, length) {
    assert(offset >= 0 && offset + length <= bytes.length)
    assert(length <= page, 'no unbounded index read')
    return bytes.subarray(offset, offset + length)
  } }
}
function resource(input: ByteSource): Resource {
  return { source: input, name: 'patch.xp3', size: input.size,
    async read() { throw new Error('Attempted to buffer the archive') } }
}
function stored(body: Buffer) {
  return Buffer.concat([prefix, Buffer.from([0]), xp3Size(body.length), body])
}
function compressed(body: Buffer, size = body.length) {
  const packed = deflateSync(body)
  return Buffer.concat([prefix, Buffer.from([1]), xp3Size(packed.length), xp3Size(size), packed])
}

test('raw XP3 fields cross page boundaries, including a UTF-16 surrogate pair and 64-bit segment addresses', async () => {
  for (const split of [1, 4, 11, 13, 21, 29, 45, 47, table.indexOf(Buffer.from('🌙', 'utf16le')) + 2,
    table.indexOf('segm') + 19, table.indexOf('adlr') + 13, table.length - 1]) {
    const input = stored(Buffer.concat([xp3Field('skip', Buffer.alloc(page - 12 - split)), table]))
    const entries = await readXp3(source(input), inflate, { verifyAdler32: true })
    assert.equal(entries.length, 1)
    assert.equal(entries[0]!.name, name)
    assert.equal(same(await entries[0]!.read()), chapter)
  }
  const longName = '長'.repeat(65532) + '.ks'
  const large = xp3Fixture({ [longName]: '42' })
  const [file] = await readXp3(source(large.bytes), inflate)
  assert.equal(file!.name, longName)
  assert.equal(same(await file!.read()), '42')
})

test('one-byte zlib output pieces are reassembled before exposing fields and the last read checks the trailer', async () => {
  let drained = 0, closed = 0
  const entries = await readXp3(source(compressed(table)), inflate, {
    async *compressedIndexes(input, at, length, check, format) {
      assert.equal(format, 'deflate')
      const data = inflateSync(await input.read(at, length))
      try {
        for (const value of data) { await check(); yield Uint8Array.of(value) }
        drained++
      } finally { closed++ }
    },
  })
  assert.deepEqual([drained, closed], [1, 1])
  assert.equal(entries[0]!.name, name)
  assert.equal(same(await entries[0]!.read()), chapter)
})

test('a sparse raw index after 4 GiB skips a large extension without fetching it or preloading a member', async () => {
  const at = 2 ** 32 + 23, gap = 96 * 1024 * 1024 + 7
  const first = Buffer.concat([xp3Signature, xp3Size(at), Buffer.from(chapter)])
  const index = Buffer.concat([Buffer.from([0]), xp3Size(12 + gap + table.length), Buffer.from('xtra'), xp3Size(gap)])
  const tail = at + index.length + gap, reads: number[][] = []
  const input: ByteSource = { size: tail + table.length, async read(start, length) {
    assert(length <= page)
    reads.push([start, length])
    const data = Buffer.alloc(length)
    for (const [base, bytes] of [[0, first], [at, index], [tail, table]] as const) {
      const from = Math.max(start, base), until = Math.min(start + length, base + bytes.length)
      if (from < until) bytes.copy(data, from - start, from - base, until - base)
    }
    return data
  } }
  const [entry] = await readXp3(input, inflate)
  assert.equal(entry!.name, name)
  assert(reads.every(([start, length]) => start! >= at || start! + length! <= 19))
  assert(reads.reduce((sum, [, length]) => sum + length!, 0) < page * 2)
  assert.equal(same(await entry!.source!.read(2, 5)), chapter.slice(2, 7))
  assert.deepEqual(reads.at(-1), [21, 5])
})

test('many segment records are processed in bounded batches and ranges retain their logical order', async () => {
  const count = 5107, input = Buffer.alloc(count)
  for (let i = 0; i < count; i++) input[i] = (i * 37) & 255
  const base = splitXp3Index(xp3Fixture({ 'scene.bin': input }).bytes)
  const info = base.table.subarray(12, base.table.indexOf('segm'))
  const segments = Buffer.alloc(count * 28)
  for (let i = 0; i < count; i++) {
    segments.writeBigUInt64LE(BigInt(19 + count - i - 1), i * 28 + 4)
    segments.writeBigUInt64LE(1n, i * 28 + 12)
    segments.writeBigUInt64LE(1n, i * 28 + 20)
  }
  const body = xp3Field('File', Buffer.concat([info, xp3Field('segm', segments), xp3Field('adlr', Buffer.alloc(4))]))
  const file = Buffer.concat([base.prefix, Buffer.from([0]), xp3Size(body.length), body])
  const [entry] = await readXp3(source(file), inflate)
  const expected = Buffer.from(input).reverse()
  assert.deepEqual(Buffer.from(await entry!.source!.read(2038, 2068)), expected.subarray(2038, 4106))
  assert.deepEqual(Buffer.from(await entry!.read()), expected)
})

test('an extended zlib index is streamed by the session reader and the result can be reused and reopened', { timeout: 60000 }, async () => {
  const fixture = await largeXp3Index(xp3Fixture({ [name]: chapter, 'second.tjs': '42' }, { compressed: true }).bytes)
  assert(fixture.evidence.expanded > 64 * 1024 * 1024)
  assert(fixture.evidence.packed > page)
  const rawSource = source(fixture.bytes), reads: number[] = []
  const input = resource({ size: rawSource.size, async read(offset, length) {
    reads.push(offset)
    return rawSource.read(offset, length)
  } })
  const resolver = new StorageResolver('', false, archiveReader)
  resolver.mount([input])
  try {
    const [first, second] = await Promise.all([name, 'second.tjs'].map(path => resolver.lookupAsync('patch.xp3>' + path)))
    assert(!reads.includes(19))
    assert.equal(reads.filter(at => at === fixture.evidence.offset).length, 1)
    assert.equal(same(await first!.read()), chapter)
    assert.equal(same(await second!.read()), '42')
    assert.equal(same(await (await resolver.lookupAsync('patch.xp3>' + name))!.read()), chapter)
    assert.equal(reads.filter(at => at === fixture.evidence.offset).length, 1)
    resolver.clear()
    resolver.mount([input])
    assert.equal(same(await (await resolver.lookupAsync('patch.xp3>second.tjs'))!.read()), '42')
    assert.equal(reads.filter(at => at === fixture.evidence.offset).length, 2)
  } finally { resolver.dispose() }
})

test('continued raw and compressed indexes keep archive-relative offsets beyond the sixty-fourth pointer', async () => {
  const files = Object.fromEntries(Array.from({ length: 87 }, (_, i) => ['scene/' + i + '.ks', 'chapter ' + i]))
  for (const compressed of [false, true]) {
    const fixture = xp3Fixture(files, { compressed, continuation: true })
    const bytes = embedXp3(fixture.bytes, 256)
    // The MZ signature scan is separate from the small indexed reads.
    const [first, ...rest] = await readXp3(source(bytes), inflate, { compressedIndexes: inflateChunks, verifyAdler32: true })
    assert.equal(same(await first!.read()), 'chapter 0')
    assert.equal(rest.length, 86)
    assert.equal(same(await rest[63]!.read()), 'chapter 64')
    assert.equal(same(await rest[85]!.read()), 'chapter 86')
    bytes.writeBigUInt64LE(BigInt(fixture.indexOffsets[2]!), 256 + fixture.indexOffsets[72]! - 8)
    await assert.rejects(readXp3(source(bytes), inflate, { compressedIndexes: inflateChunks }), /Cyclic XP3 index/)
  }
})

test('late zlib corruption rejects all waiting readers and a retry cannot see earlier provisional files', async () => {
  const body = Buffer.concat([table, xp3Field('more', Buffer.alloc(page * 6))]), good = compressed(body)
  const broken = Buffer.from(good)
  broken[broken.length - 1]! ^= 1
  let attempt = broken
  const resolver = new StorageResolver('', false, archiveReader)
  resolver.mount([resource({ size: good.length, async read(start, count) { return attempt.subarray(start, start + count) } })])
  try {
    const open = () => resolver.lookupAsync('patch.xp3>' + name)
    await Promise.all([assert.rejects(open(), compressionFailure), assert.rejects(open(), compressionFailure)])
    assert.deepEqual(resolver.knownResources().map(file => file.name), ['patch.xp3'])
    attempt = good
    assert.equal(same(await (await open())!.read()), chapter)
    assert.equal(resolver.knownResources().length, 2)
  } finally { resolver.dispose() }
})

test('truncated records cannot consume sibling bytes, and a zlib index must reach exactly its declared size', async () => {
  const tooShort = Buffer.from(table)
  tooShort.writeBigUInt64LE(21n, 16)
  const overrun = Buffer.from(table)
  overrun.writeBigUInt64LE(BigInt(table.length), 16)
  const partial = Buffer.from(table)
  partial.writeBigUInt64LE(27n, partial.indexOf('segm') + 4)
  for (const body of [tooShort, overrun, partial, table.subarray(0, -1), Buffer.concat([table, Buffer.alloc(7)])]) {
    await assert.rejects(readXp3(source(stored(body)), inflate), /Truncated XP3|beyond its parent/)
    await assert.rejects(readXp3(source(compressed(body)), inflate, { compressedIndexes: inflateChunks }),
      /Truncated XP3|beyond its parent/)
  }
  for (const size of [0, table.length - 1, table.length + 1, table.length + 12])
    await assert.rejects(readXp3(source(compressed(table, size)), inflate, { compressedIndexes: inflateChunks }), compressionFailure)
  const damaged = compressed(Buffer.concat([tooShort, xp3Field('tail', Buffer.alloc(page * 3))]))
  damaged[damaged.length - 1]! ^= 1
  await assert.rejects(readXp3(source(damaged), inflate, { compressedIndexes: inflateChunks }), compressionFailure)
  const shortStream = compressed(table).subarray(0, -2)
  shortStream.writeBigUInt64LE(BigInt(shortStream.length - prefix.length - 17), prefix.length + 1)
  await assert.rejects(readXp3(source(shortStream), inflate, { compressedIndexes: inflateChunks }), compressionFailure)
  assert.deepEqual(await readXp3(source(compressed(Buffer.alloc(0))), inflate, { compressedIndexes: inflateChunks }), [])
  await assert.rejects(readXp3(source(compressed(table, 256 * 1024 * 1024 + 1)), inflate, { compressedIndexes: inflateChunks }),
    /streaming budget/)
})

test('empty continuations count towards the limit and extension sizes accumulate across distinct indexes', async () => {
  const chain = Buffer.alloc(4096 * 17 + 9)
  for (let at = 0; at < 4096 * 17; at += 17) {
    chain[at] = 0x80
    chain.writeBigUInt64LE(BigInt(prefix.length + at + 17), at + 9)
  }
  await assert.rejects(readXp3(source(Buffer.concat([prefix, chain])), inflate), /continuation limit/)
  chain[4095 * 17] = 0
  assert.deepEqual(await readXp3(source(Buffer.concat([prefix, chain])), inflate), [])

  const size = 128 * 1024 * 1024 + 1, second = prefix.length + 9 + size + 8
  const head = Buffer.concat([prefix, Buffer.from([0x80]), xp3Size(size), Buffer.from('skip'), xp3Size(size - 12)])
  const tail = Buffer.concat([xp3Size(second), Buffer.from([0]), xp3Size(size)])
  await assert.rejects(readXp3({ size: second + 9 + size, async read(start, length) {
    assert(length <= page)
    if (start >= second - 8) {
      assert(start < second + 9, 'accepted the second oversized index body')
      return tail.subarray(start - second + 8, start - second + 8 + length)
    }
    assert(start < head.length)
    const value = Buffer.alloc(length)
    head.copy(value, 0, start, start + length)
    return value
  } }, inflate), /streaming budget/)
})

test('cancelling during a compressed extension closes the reader and preserves the original reason', async () => {
  const body = Buffer.concat([table, xp3Field('skip', Buffer.alloc(page * 4))])
  const stopped = new Error('disc was ejected')
  let active = false, closed = false, reads = 0
  await assert.rejects(readXp3(source(compressed(body)), inflate, {
    checkpoint() { if (active && reads >= 2) throw stopped },
    async *compressedIndexes(input, offset, length) {
      const data = inflateSync(await input.read(offset, length))
      active = true
      try {
        for (let at = 0; at < data.length; at += page) {
          reads++
          yield data.subarray(at, at + page)
        }
      } finally {
        closed = true
        throw new Error('secondary cleanup failure')
      }
    },
  }), error => error === stopped)
  assert.equal(reads, 2)
  assert.equal(closed, true)
})

test('a late compressed-source I/O error is not relabelled as a zlib error', async () => {
  const failure = new Error('volume unavailable')
  const random = Buffer.alloc(3 * page)
  let number = 123456
  for (let i = 0; i < random.length; i++) {
    number = (Math.imul(number, 1664525) + 1013904223) >>> 0
    random[i] = number >>> 24
  }
  const data = compressed(Buffer.concat([table, xp3Field('xtra', random)]))
  await assert.rejects(readXp3({ size: data.length, async read(start, length) {
    if (start >= prefix.length + 17 + page) throw failure
    return data.subarray(start, start + length)
  } }, inflate, { compressedIndexes: inflateChunks }), error => error === failure)
})
