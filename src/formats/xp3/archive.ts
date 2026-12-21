import { TvpError } from '../../engine/system/tvp-error.ts'
import { CompressionError } from '../binary/compression-error.ts'
import { xp3Entries, type Xp3IndexOptions } from './index.ts'
import type { DeflateRangeReader } from '../binary/deflate-ranges.ts'
import { BinaryReader } from '../binary/reader.ts'
import type { ArchiveReader, ByteSource, Inflater, Resource } from '../../engine/ports/storage.ts'
import { MAX_RESOURCE_BYTES } from '../../engine/ports/storage.ts'
import { borrowResourceBlob, extentBorrower, resourceReadBounds, resourceViewBounds } from '../../engine/storage/resource-source.ts'
export { MAX_RESOURCE_BYTES } from '../../engine/ports/storage.ts'

const signature = [0x58, 0x50, 0x33, 0x0d, 0x0a, 0x20, 0x0a, 0x1a, 0x8b, 0x67, 0x01]
export function hasXp3Signature(bytes: Uint8Array, offset = 0): boolean {
  return signature.every((byte, i) => bytes[offset + i] === byte)
}

/** KRKR2's TVPGetXP3ArchiveOffset accepts an XP3 at zero, or the first
 * 16-byte-aligned mark after an MZ header. It does not parse or execute PE
 * code. Keep the archive-relative index/segment offsets in a bounded view. */
export async function findXp3Archive(source: ByteSource,
  options: { checkpoint?: () => void | Promise<void> } = {},
): Promise<{ offset: number; source: ByteSource } | undefined> {
  if (!Number.isSafeInteger(source.size) || source.size < 0) throw new Error('Invalid XP3 source size')
  const read = async (offset: number, length: number) => {
    resourceReadBounds(source.size, offset, length)
    await options.checkpoint?.()
    const bytes = await source.read(offset, length)
    await options.checkpoint?.()
    if (bytes.length !== length) throw new Error('Short XP3 archive read')
    return bytes
  }
  const prefix = await read(0, Math.min(11, source.size))
  if (hasXp3Signature(prefix)) return { offset: 0, source }
  if (prefix[0] !== 0x4d || prefix[1] !== 0x5a) return
  const blockSize = 256 * 1024
  for (let offset = 16; offset <= source.size - signature.length; offset += blockSize) {
    const bytes = await read(offset, Math.min(blockSize, source.size - offset))
    for (let at = 0; at + signature.length <= bytes.length; at += 16) {
      if (!(at % (64 * 1024))) await options.checkpoint?.()
      if (!hasXp3Signature(bytes, at)) continue
      const base = offset + at, size = source.size - base
      return { offset: base, source: { size, archiveDepth: source.archiveDepth,
        ...(source.borrowBlob ? { async borrowBlob(offset: number, length: number, checkpoint?: () => void | Promise<void>) {
          resourceViewBounds(size, offset, length)
          return borrowResourceBlob(source, base + offset, length, async () => { await options.checkpoint?.(); await checkpoint?.() })
        } } : {}),
        async read(offset, length) {
          resourceReadBounds(size, offset, length)
          return read(base + offset, length)
        },
      } }
    }
  }
}
export interface Xp3Resource extends Resource {
  readonly xp3: { fileHash: number | undefined; protected: boolean }
}

function inflateError(error: unknown): never {
  if (error instanceof CompressionError && error.operation === 'inflate')
    throw new TvpError('TVPUncompressionFailed', [], error.message, { cause: error })
  throw error
}

export async function readXp3(
  source: ByteSource,
  inflate: Inflater,
  options: Xp3IndexOptions & { verifyAdler32?: boolean; compressedSegments?: DeflateRangeReader; joinBlobs?: ArchiveReader['joinBlobs'] } = {},
): Promise<Xp3Resource[]> {
  const located = await findXp3Archive(source, options)
  if (!located) throw new Error('XP3 signature not found')
  source = located.source
  resourceReadBounds(source.size, 0, 19)
  await options.checkpoint?.()
  const header = await source.read(0, 19)
  await options.checkpoint?.()
  if (header.length !== 19) throw new Error('Short XP3 archive header')
  if (!hasXp3Signature(header))
    throw new Error('Unsupported XP3 signature')
  const unpack = async (bytes: Uint8Array, size: number) => {
    const plain = await inflate(bytes, size).catch(inflateError)
    if (plain.length !== size) throw new TvpError('TVPUncompressionFailed', [], 'XP3 decompressed size mismatch')
    return plain
  }
  const first = new BinaryReader(header.subarray(11)).u64()
  const resources: Xp3Resource[] = []
  try {
    for await (const { name, fileSize, protectedStorage, checksum, segments } of xp3Entries(source, first, inflate, options)) {
      const resourceName = name
      // A range verifies each touched compressed segment before returning its
      // bytes. Whole-file adlr verification remains a separate opt-in contract.
      async function readRange(offset: number, length: number): Promise<Uint8Array> {
        resourceReadBounds(fileSize, offset, length)
        await options.checkpoint?.()
        const output = new Uint8Array(length), end = offset + length
        let low = 0, high = segments.length
        while (offset > 0 && low < high) {
          const mid = Math.floor((low + high) / 2), segment = segments[mid]!
          if (segment.logical + segment.size <= offset) low = mid + 1
          else high = mid
        }
        for (let i = low; i < segments.length && segments[i]!.logical < end; i++) {
          const segment = segments[i]!, start = Math.max(offset, segment.logical),
            until = Math.min(end, segment.logical + segment.size)
          if (!segment.size && segment.compressed && options.compressedSegments) {
            // Native OpenNextSegment initializes even an empty compressed
            // segment encountered while crossing from one payload to another.
            await options.compressedSegments.read(source, segment, 0, output.subarray(0, 0), options.checkpoint).catch(inflateError)
          }
          if (until <= start) continue
          const target = output.subarray(start - offset, until - offset), within = start - segment.logical
          if (segment.compressed) {
            await options.compressedSegments!.read(source, segment, within, target, options.checkpoint).catch(inflateError)
          } else {
            await options.checkpoint?.()
            const bytes = await source.read(segment.offset + within, target.length)
            if (bytes.length !== target.length) throw new Error(`Short XP3 segment read: ${resourceName}`)
            target.set(bytes)
          }
        }
        await options.checkpoint?.()
        return output
      }
      // Stored XP3 segments follow index order even if another member sits
      // between them on disk. Filtered or compressed data uses its decoder.
      const allStored = segments.every((segment) => !segment.compressed)
      const borrowBlob = source.borrowBlob && !options.verifyAdler32 && !protectedStorage && allStored
        ? extentBorrower(segments.map((segment) => ({ start: segment.offset, size: segment.size })),
          (at, length, check) => borrowResourceBlob(source, at, length,
            async () => { await options.checkpoint?.(); await check?.() }), options.joinBlobs)
        : undefined
      const ranged = !options.verifyAdler32 && (options.compressedSegments || allStored)
        ? { size: fileSize, archiveDepth: (source.archiveDepth ?? 0) + 1, read: readRange, ...(borrowBlob && { borrowBlob }) }
        : undefined
      resources.push({
        name,
        size: fileSize,
        xp3: { fileHash: checksum, protected: protectedStorage },
        ...(ranged ? { source: ranged } : {}),
        async read() {
          if (fileSize > MAX_RESOURCE_BYTES)
            throw new Error(`Resource exceeds 64 MiB decode budget: ${resourceName}`)
          const output = new Uint8Array(fileSize)
          let position = 0
          for (const segment of segments) {
            await options.checkpoint?.()
            if (segment.compressed && options.compressedSegments) {
              await options.compressedSegments.read(source, segment, 0, output.subarray(position, position + segment.size), options.checkpoint).catch(inflateError)
            } else {
              const bytes = await source.read(segment.offset, segment.stored)
              if (bytes.length !== segment.stored) throw new Error(`Short XP3 segment read: ${resourceName}`)
              const plain = segment.compressed ? await unpack(bytes, segment.size) : bytes
              if (plain.length !== segment.size) throw new Error(`XP3 decompressed size mismatch: ${resourceName}`)
              output.set(plain, position)
            }
            position += segment.size
          }
          await options.checkpoint?.()
          // TVP passes this field to extraction filters; it need not be a
          // content checksum. Integrity validation is an explicit tool option.
          if (options.verifyAdler32 && checksum !== undefined && adler32(output) !== checksum)
            throw new Error(`XP3 checksum mismatch: ${resourceName}`)
          return output
        },
      })
    }
    return resources
  } catch (error) {
    return inflateError(error)
  }
}

export function adler32(bytes: Uint8Array): number {
  let a = 1,
    b = 0
  for (const byte of bytes) {
    a = (a + byte) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}
