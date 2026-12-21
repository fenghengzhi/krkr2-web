import { MAX_RESOURCE_BYTES, type ByteSource, type Inflater } from '../../engine/ports/storage.ts'
import { resourceViewBounds } from '../../engine/storage/resource-source.ts'
import { normalizeArchiveMemberSeparators } from '../archive-names.ts'
import { BinaryReader } from '../binary/reader.ts'
import { CompressionError } from '../binary/compression-error.ts'
import type { InflateChunks } from '../binary/deflate-ranges.ts'
import type { Xp3Segment } from './segments.ts'

type Checkpoint = () => void | Promise<void>
export interface Xp3IndexOptions {
  checkpoint?: Checkpoint
  compressedIndexes?: InflateChunks
}
interface Xp3Entry {
  name: string
  fileSize: number
  checksum?: number
  protectedStorage: boolean
  segments: Xp3Segment[]
}

// Limit work on extension data separately from the fields that can
// allocate names, files and segments. All continuations share these limits.
const pageSize = 64 * 1024
const maxIndexBytes = 256 * 1024 * 1024
const maxIndexes = 4096

async function readAt(source: ByteSource, at: number, length: number) {
  resourceViewBounds(source.size, at, length)
  const bytes = await source.read(at, length)
  if (bytes.length !== length) throw new Error('Short XP3 index read')
  return bytes
}

/** Compatibility for callers supplying just the one-shot inflater. The
 * browser archive reader always supplies a streaming zlib decoder. */
async function* buffered(source: ByteSource, start: number, length: number, size: number, inflate: Inflater) {
  if (length > MAX_RESOURCE_BYTES || size > MAX_RESOURCE_BYTES)
    throw new Error('XP3 index exceeds 64 MiB budget without a streaming decoder')
  const plain = await inflate(await readAt(source, start, length), size)
  if (plain.length) yield plain
}

interface Budget {
  fields: number
  files: number
  names: number
}

class IndexFormatError extends Error {}

/** One forward pass per index. A File chunk is a range, never an
 * allocation. Only fields split across pages require a scratch buffer. */
class IndexCursor {
  position = 0
  private page: Uint8Array = new Uint8Array(0)
  private next = 0
  private work = 0
  private headers = 0

  constructor(
    private readonly source: ByteSource,
    private readonly start: number,
    readonly size: number,
    private readonly stream: AsyncGenerator<Uint8Array> | undefined,
    private readonly check: Checkpoint,
    private readonly budget: Budget,
  ) {}

  private async refill() {
    await this.check()
    this.work = 0
    if (this.stream) {
      const chunk = await this.stream.next()
      if (chunk.done || !chunk.value.length || chunk.value.length > this.size - this.position)
        throw new CompressionError('inflate', 'XP3 index decompressed size mismatch')
      this.page = chunk.value
    } else {
      this.page = await readAt(this.source, this.start + this.position, Math.min(pageSize, this.size - this.position))
    }
    this.next = 0
  }

  private advance(length: number) {
    this.next += length
    this.position += length
    this.work += length
  }

  async take(length: number, end: number) {
    if (length > end - this.position) throw new IndexFormatError('Truncated XP3 index field')
    this.budget.fields += length
    if (this.budget.fields > MAX_RESOURCE_BYTES) throw new Error('XP3 index fields exceed 64 MiB budget')
    if (this.work >= pageSize) {
      await this.check()
      this.work = 0
    }
    if (this.next === this.page.length && length) await this.refill()
    if (length <= this.page.length - this.next) {
      const view = this.page.subarray(this.next, this.next + length)
      this.advance(length)
      return new BinaryReader(view)
    }
    // The largest individual field is a 65535-unit UTF-16 name.
    const bytes = new Uint8Array(length)
    for (let copied = 0; copied < length;) {
      if (this.next === this.page.length) await this.refill()
      const count = Math.min(length - copied, this.page.length - this.next)
      bytes.set(this.page.subarray(this.next, this.next + count), copied)
      this.advance(count)
      copied += count
    }
    return new BinaryReader(bytes)
  }

  async header(limit: number) {
    if (++this.headers % 256 === 0) await this.check()
    const header = await this.take(12, limit), tag = header.tag(), length = header.u64()
    if (length > limit - this.position) throw new IndexFormatError('XP3 chunk extends beyond its parent')
    return { tag, end: this.position + length }
  }

  async skipTo(end: number) {
    if (!this.stream && end - this.position > this.page.length - this.next) {
      // The enclosing range has already been checked against source.size.
      this.position = end
      this.next = this.page.length
      return
    }
    while (this.position < end) {
      if (this.next === this.page.length) await this.refill()
      this.advance(Math.min(end - this.position, this.page.length - this.next))
    }
  }

  async finish() {
    // A final read is required even after consuming every advertised byte.
    // The zlib trailer can still fail, including on an empty continuation.
    if (this.stream && !(await this.stream.next()).done)
      throw new CompressionError('inflate', 'XP3 index exceeds declared decompressed size')
    await this.check()
  }
}

async function readEntry(cursor: IndexCursor, limit: number, archiveSize: number, budget: Budget): Promise<Xp3Entry> {
  let name: string | undefined, fileSize = -1, archivedSize = -1, protectedStorage = false
  let checksum: number | undefined, logicalSize = 0, storedSize = 0
  const segments: Xp3Segment[] = []
  while (cursor.position < limit) {
    const { tag, end } = await cursor.header(limit)
    if (tag === 'info') {
      if (name !== undefined) throw new IndexFormatError('Duplicate XP3 info chunk')
      const info = await cursor.take(22, end)
      protectedStorage = !!(info.u32() & 0x80000000)
      fileSize = info.u64()
      archivedSize = info.u64()
      const units = info.u16()
      budget.names += units
      if (budget.names > 16 * 1024 * 1024) throw new Error('XP3 index exceeds namespace metadata budget')
      name = normalizeArchiveMemberSeparators((await cursor.take(units * 2, end)).utf16(units))
    } else if (tag === 'segm') {
      if ((end - cursor.position) % 28) throw new IndexFormatError('Truncated XP3 segment record')
      while (cursor.position < end) {
        const data = await cursor.take(Math.min(end - cursor.position, 28 * 2048), end)
        while (data.remaining) {
          const method = data.u32() & 7
          if (method > 1) throw new Error(`Unsupported XP3 segment compression: ${method}`)
          const offset = data.u64(), size = data.u64(), stored = data.u64()
          if (offset > archiveSize || stored > archiveSize - offset)
            throw new IndexFormatError('XP3 segment is outside the archive')
          if (!method && size !== stored) throw new IndexFormatError('XP3 raw segment size mismatch')
          segments.push({ compressed: method === 1, logical: logicalSize, offset, size, stored })
          logicalSize += size
          storedSize += stored
          if (!Number.isSafeInteger(logicalSize) || !Number.isSafeInteger(storedSize))
            throw new Error('XP3 member exceeds the supported address space')
        }
      }
    } else if (tag === 'adlr') checksum = (await cursor.take(4, end)).u32()
    if (cursor.position < end) await cursor.skipTo(end)
  }
  if (!name || logicalSize !== fileSize || storedSize !== archivedSize)
    throw new IndexFormatError('Invalid XP3 file metadata')
  return { name, fileSize, protectedStorage, checksum, segments }
}

/** Each continuation pointer follows the *stored* bytes and remains
 * relative to the XP3 signature, including in a combined executable. */
export async function* xp3Entries(source: ByteSource, first: number, inflate: Inflater, options: Xp3IndexOptions) {
  const check = options.checkpoint ?? (() => {}), visited = new Set<number>()
  const budget: Budget = { fields: 0, files: 0, names: 0 }
  let offset = first, encoded = 0, decoded = 0
  for (;;) {
    await check()
    if (visited.has(offset)) throw new Error('Cyclic XP3 index')
    if (visited.size >= maxIndexes) throw new Error('XP3 index continuation limit exceeded')
    visited.add(offset)
    const flags = (await readAt(source, offset, 1))[0]!, method = flags & 7
    await check()
    if (method > 1) throw new Error(`Unsupported XP3 index compression: ${method}`)
    const lengths = new BinaryReader(await readAt(source, offset + 1, method ? 16 : 8))
    const stored = lengths.u64(), size = method ? lengths.u64() : stored, start = offset + (method ? 17 : 9)
    resourceViewBounds(source.size, start, stored)
    encoded += stored
    decoded += size
    if (encoded > maxIndexBytes || decoded > maxIndexBytes)
      throw new Error('XP3 index exceeds 256 MiB streaming budget')
    const stream = !method ? undefined : options.compressedIndexes
      ? options.compressedIndexes(source, start, stored, check, 'deflate')
      : buffered(source, start, stored, size, inflate)
    const cursor = new IndexCursor(source, start, size, stream, check, budget)
    try {
      while (cursor.position < size) {
        const { tag, end } = await cursor.header(size)
        if (tag === 'File') {
          if (++budget.files > 250000) throw new Error('XP3 index exceeds namespace metadata budget')
          yield await readEntry(cursor, end, source.size, budget)
        } else await cursor.skipTo(end)
      }
      await cursor.finish()
    } catch (error) {
      // A wrong decoded length may appear to truncate a field. As in
      // the one-shot reader, report an invalid zlib stream before its
      // malformed contents. Never drain on cancellation or IO failure.
      if (stream && error instanceof IndexFormatError) {
        await cursor.skipTo(size)
        await cursor.finish()
      }
      throw error
    } finally {
      // An already exhausted stream has closed. Early cleanup must not
      // replace the error that stopped the reader.
      await stream?.return(undefined).catch(() => {})
    }
    if (!(flags & 0x80)) return
    offset = new BinaryReader(await readAt(source, start + stored, 8)).u64()
  }
}
