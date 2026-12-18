import type { ByteSource } from '../../engine/ports/storage.ts'
import type { DiscEntry, DiscFilesystem } from './filesystem.ts'
import { discPathParts, foldDiscName } from './path.ts'
import type { TrackReader } from './track.ts'
import { readAllocatedRuns, descriptor, readCurrentFileEntry, longAddress, runIndex, udfBlock, udfError, UdfFormatError, viewOf,
  type IcbExtent, type UdfPartition, type UdfRun } from './udf-allocation.ts'
import { readUdfVolume, udfText, type UdfVolume } from './udf-volume.ts'

interface Node {
  type: number
  source: ByteSource
  runs: UdfRun[]
  icb: IcbExtent
  embedded: boolean
  mirrored: boolean
  directoryLayout?: { mode: number; bytes: Uint8Array }
}
interface Child { name: string; icb: IcbExtent; directory: boolean; offset: number }

function identifier(node: Node, bytes: Uint8Array, offset: number): { length: number; child?: Child } {
  if (bytes.length < 38) return udfError('invalid directory length or record count')
  const chars = bytes[18]!, nameBytes = bytes[19]!, impl = viewOf(bytes).getUint16(36, true)
  const length = Math.ceil((38 + impl + nameBytes) / 4) * 4
  if (length > udfBlock || length > bytes.length) return udfError('incomplete file identifier')
  let location = node.icb.block
  if (!node.embedded) {
    const run = node.runs[runIndex(node.runs, offset)]!
    if (run.physical === undefined) return udfError('unrecorded directory')
    location = run.block + Math.floor((offset - run.offset) / udfBlock)
  }
  const fid = descriptor(bytes.subarray(0, length), location)
  if (fid.getUint16(0, true) !== 257) return udfError('expected a file identifier descriptor')
  if (chars & (4 | 8)) return { length } // deleted or parent directory
  const name = udfText(bytes.subarray(38 + impl, 38 + impl + nameBytes))
  if (!name || /[\0\\/]/.test(name) || name === '.' || name === '..') return udfError('invalid file name')
  return { length, child: { name, icb: longAddress(fid, 20), directory: !!(chars & 2), offset } }
}

// Two logical partitions can point at the same physical sector. Short
// allocations and embedded directory tags depend on the logical address.
const addressKey = (icb: IcbExtent) => icb.partition * 0x100000000 + icb.block

// Readers may retain an individual file view independently of either cache.
// Only metadata and embedded bytes are charged here, never a DVD payload.
class MetadataCache<T> {
  private readonly entries = new Map<number, { value: T; bytes: number }>()
  private bytes = 0
  get(key: number): T | undefined {
    const item = this.entries.get(key)
    if (item) { this.entries.delete(key); this.entries.set(key, item) }
    return item?.value
  }
  save(key: number, value: T, bytes: number): T {
    const existing = this.get(key)
    if (existing !== undefined) return existing
    const limit = 16 * 1024 * 1024
    if (bytes > limit) return value
    while (this.entries.size >= 4096 || this.bytes + bytes > limit) {
      const oldest = this.entries.keys().next().value!
      this.bytes -= this.entries.get(oldest)!.bytes; this.entries.delete(oldest)
    }
    this.entries.set(key, { value, bytes }); this.bytes += bytes
    return value
  }
}

function readBounds(size: number, offset: number, length: number): void {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset > size || length > size - offset)
    udfError('read outside file')
}

function extentSource(reader: TrackReader, size: number, runs: UdfRun[], inline?: Uint8Array): ByteSource {
  const source: ByteSource = { size, async read(offset, length) {
    readBounds(size, offset, length)
    if (length > 64 * 1024 * 1024) return udfError('single file read exceeds 64 MiB')
    if (inline) return inline.slice(offset, offset + length)
    const out = new Uint8Array(length)
    let written = 0
    for (let i = runIndex(runs, offset); written < length; i++) {
      const run = runs[i]!, within = offset + written - run.offset
      const take = Math.min(length - written, run.length - within)
      if (run.physical !== undefined) {
        for (let at = 0; at < take; at += 65536) {
          const bytes = await reader.read(run.physical + within + at, Math.min(65536, take - at))
          out.set(bytes, written + at)
        }
      }
      written += take
    }
    return out
  } }
  if (!inline && reader.canBorrow && runs.every((run) => run.physical !== undefined))
    source.borrowBlob = reader.fileBorrower(runs.map((run) => ({ start: run.physical!, size: run.length })))
  return source
}

class UdfFilesystem implements DiscFilesystem {
  private readonly nodes = new MetadataCache<Node>()
  private readonly dirs = new MetadataCache<Map<string, Child>>()
  constructor(private readonly reader: TrackReader, private readonly volume: UdfVolume) {}

  get label(): string { return this.volume.label }

  private async readNode(start: IcbExtent, partitions: UdfPartition[], root = false): Promise<Node> {
    const { icb, file } = await readCurrentFileEntry(this.reader, partitions, start)
    const { mode, type, size, allocation, embedded } = file
    if (root && type !== 4) return udfError('file set root is not a directory')
    const inline = embedded ? allocation.slice(0, size) : undefined
    const runs = embedded ? [] : await readAllocatedRuns(this.reader, partitions, allocation, mode, icb.partition, size, this.volume)
    // Keep the validated allocation table for external directory data.
    // Its alternate location does not require a second valid copy of the ICB.
    const directoryLayout = type === 4 && !embedded && this.volume.mirror && partitions[icb.partition]?.metadata
      ? { mode, bytes: allocation.slice() } : undefined
    return { icb, type, embedded, runs, source: extentSource(this.reader, size, runs, inline),
      mirrored: partitions !== this.volume.partitions, directoryLayout }
  }

  private async node(start: IcbExtent, path?: { parent: Node; child: Child }): Promise<Node> {
    const block = addressKey(start), cached = this.nodes.get(block)
    if (cached && cached.icb.length !== start.length) return udfError('inconsistent file entry extent')
    const { partitions, mirror } = this.volume
    let node = cached
    if (!node) {
      try { node = await this.readNode(start, partitions, !path) }
      catch (error) {
        if (!(error instanceof UdfFormatError) || !mirror || !partitions[start.partition]?.metadata) throw error
        node = await this.readNode(start, await mirror(), !path)
      }
    }
    if (path && (node.type === 4 || node.type === 5) && (node.type === 4) !== path.child.directory) {
      // An already opened file keeps its identity even when another name
      // refers to it with a contradictory directory flag.
      node = await this.reconcileType(path.parent, path.child, node, !cached)
    }
    return cached ?? this.saveNode(block, node)
  }

  private saveNode(key: number, node: Node) {
    return this.nodes.save(key, node, 240 + node.runs.length * 64 +
      (node.embedded ? node.source.size : node.directoryLayout?.bytes.length ?? 0))
  }

  private async otherDirectory(node: Node): Promise<Node | undefined> {
    const { partitions, mirror } = this.volume, { icb, directoryLayout } = node
    if (!mirror || !partitions[icb.partition]?.metadata) return
    // Negative keys keep alternate layouts in the same bounded metadata cache.
    const key = -1 - 2 * addressKey(icb) - Number(node.mirrored), cached = this.nodes.get(key)
    if (cached) return cached
    const alternate = node.mirrored ? partitions : await mirror(), size = node.source.size
    if (!directoryLayout) {
      const other = await this.readNode(icb, alternate)
      if (other.type !== 4 || other.source.size !== size || !other.embedded)
        return udfError('inconsistent mirrored directory')
      return this.saveNode(key, other)
    }
    const runs = await readAllocatedRuns(this.reader, alternate, directoryLayout.bytes, directoryLayout.mode, icb.partition, size, this.volume)
    return this.saveNode(key, { ...node, runs, mirrored: !node.mirrored, source: extentSource(this.reader, size, runs) })
  }

  private async directory(node: Node): Promise<Map<string, Child>> {
    const block = addressKey(node.icb), cached = this.dirs.get(block)
    if (cached) return cached
    const size = node.source.size
    if (size > 8 * 1024 * 1024) return udfError('directory exceeds 8 MiB')
    const bytes = await node.source.read(0, size), entries = new Map<string, Child>()
    let charge = 128, count = 0, alternate: { node: Node; bytes: Uint8Array } | undefined
    for (let at = 0; at < size;) {
      if (++count > 65536) return udfError('invalid directory length or record count')
      let record
      try { record = identifier(node, bytes.subarray(at), at) }
      catch (error) {
        if (!(error instanceof UdfFormatError)) throw error
        if (!alternate) {
          const other = await this.otherDirectory(node)
          if (!other) throw error
          alternate = { node: other, bytes: await other.source.read(0, size) }
        }
        // A record can span two blocks. Validate it as a whole and advance
        // using only the length from the successfully checked descriptor.
        record = identifier(alternate.node, alternate.bytes.subarray(at), at)
      }
      const { child, length } = record
      if (child) {
        const key = foldDiscName(child.name)
        if (!entries.has(key)) {
          entries.set(key, child)
          charge += 152 + 4 * child.name.length
        }
      }
      at += length
    }
    return this.dirs.save(block, entries, charge)
  }

  private async reconcileType(parent: Node, child: Child, node: Node, canReplace: boolean): Promise<Node> {
    // A valid tag can still disagree with the entry it points to. Consult
    // the other copy only at the same offset, name and logical address.
    const copy = await this.otherDirectory(parent)
    if (!copy) return udfError('inconsistent directory flag')
    const data = await copy.source.read(child.offset, Math.min(udfBlock, copy.source.size - child.offset))
    const other = identifier(copy, data, child.offset).child
    if (!other || other.name !== child.name || addressKey(other.icb) !== addressKey(child.icb) ||
        other.icb.length !== child.icb.length) return udfError('inconsistent directory flag')
    if (other.directory === (node.type === 4)) {
      child.directory = other.directory
      return node
    }
    // Both identifiers agree. Check the duplicate ICB before caching a
    // potentially incorrect type from the first one.
    const { partitions, mirror } = this.volume
    if (canReplace && !node.mirrored && mirror && partitions[child.icb.partition]?.metadata) {
      const alternate = await this.readNode(child.icb, await mirror())
      if (alternate.type === (child.directory ? 4 : 5)) return alternate
    }
    return udfError('inconsistent directory flag')
  }

  private async lookup(path: string): Promise<Node | undefined> {
    let node = await this.node(this.volume.root)
    if (node.type !== 4) return udfError('file set root is not a directory')
    for (const part of discPathParts(path)) {
      if (node.type !== 4) return
      const child = (await this.directory(node)).get(foldDiscName(part))
      if (!child) return
      node = await this.node(child.icb, { parent: node, child })
    }
    return node
  }
  async file(path: string): Promise<ByteSource | undefined> {
    const node = await this.lookup(path)
    return node?.type === 5 ? node.source : undefined
  }
  async list(path = ''): Promise<readonly DiscEntry[] | undefined> {
    const dir = await this.lookup(path)
    if (!dir || dir.type !== 4) return
    const result: DiscEntry[] = []
    for (const child of (await this.directory(dir)).values()) {
      const node = await this.node(child.icb, { parent: dir, child })
      if (node.type !== 4 && node.type !== 5) continue // Device nodes and links are not game resources.
      result.push({ name: child.name, directory: node.type === 4, size: node.source.size })
    }
    return result
  }
  async openRoot(): Promise<void> { await this.lookup('') }
}

export async function openUdfVolume(reader: TrackReader, begin: number): Promise<(DiscFilesystem & { readonly label: string }) | undefined> {
  const volume = await readUdfVolume(reader, begin)
  if (!volume) return
  const fs = new UdfFilesystem(reader, volume)
  await fs.openRoot()
  return fs
}

/** A bridge advertises UDF in the recognition area adjoining the ISO
 * descriptors. A disc with an unreadable or unsupported UDF still has
 * its separately mountable ISO directory. Source I/O errors propagate. */
export async function openBridgedUdf(reader: TrackReader, after: number, terminated: boolean) {
  if ((reader.session && !reader.session.udf) || reader.size <= 256 * udfBlock) return
  for (let sector = after + 1; sector < Math.min(after + 65, reader.recognitionEnd); sector++) {
    const header = await reader.recognitionHeader(sector, 7)
    if (!header || header[6] !== 1) return
    const id = String.fromCharCode(...header.subarray(1, 6))
    if (id === 'BEA01' && header[0] === 0) {
      try { return await openUdfVolume(reader, sector) }
      catch (error) { if (!(error instanceof UdfFormatError)) throw error; return }
    }
    if (terminated || id !== 'CD001') return
    terminated = header[0] === 255
  }
}
