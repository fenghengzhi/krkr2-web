import type { TrackReader } from './track.ts'

export const udfBlock = 2048
export class UdfFormatError extends Error {}
export function udfError(reason: string): never { throw new UdfFormatError('UDF: ' + reason) }

// Check the physical address after any VAT, sparing or metadata mapping.
// An unrecorded address is a format error eligible for reserve metadata or
// the ISO side of a bridge. Preserve actual source errors unchanged.
function checkRecorded(reader: TrackReader, offset: number, length: number) {
  if (reader.session && !reader.session.recorded(offset, length)) udfError('extent outside a recorded data track')
}
export function readUdfBytes(reader: TrackReader, offset: number, length: number) {
  checkRecorded(reader, offset, length)
  return reader.read(offset, length)
}

export const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
export interface IcbAddress { block: number; partition: number }
export interface IcbExtent extends IcbAddress { length: number }
export interface SparedPacket { original: number; physical: number }
export interface UdfPartitionCopies {
  partitions: UdfPartition[]
  mirror?: () => Promise<UdfPartition[]>
}
export interface UdfPartition {
  start: number
  blocks: number
  vat?: { entries: DataView; recordedBlocks: number }
  metadata?: UdfRun[]
  sparing?: { packetSize: number; packets: SparedPacket[] }
}

export function longAddress(view: DataView, at: number): IcbExtent {
  return { block: view.getUint32(at + 4, true), partition: view.getUint16(at + 8, true), length: view.getUint32(at, true) }
}
/** Return the first physically contiguous portion of a logical extent. Most
 * DVD files span thousands of unchanged packets and need only one run. */
export function mappedExtent(partitions: UdfPartition[], address: IcbAddress, bytes: number) {
  const part = partitions[address.partition]
  if (!part || address.block >= part.blocks || Math.ceil(bytes / udfBlock) > part.blocks - address.block)
    return udfError('extent outside its physical partition')
  const block = address.block, sparing = part.sparing
  if (part.vat) {
    const { entries, recordedBlocks } = part.vat
    const first = entries.getUint32(block * 4, true)
    if (first >= recordedBlocks) return udfError('unrecorded virtual partition block')
    let count = 1
    const wanted = Math.ceil(bytes / udfBlock)
    while (count < wanted && first + count < recordedBlocks &&
      entries.getUint32((block + count) * 4, true) === first + count) count++
    return { physical: part.start + first, bytes: Math.min(bytes, count * udfBlock) }
  }
  if (part.metadata) {
    const offset = block * udfBlock, run = part.metadata[runIndex(part.metadata, offset)]
    if (!run || run.physical === undefined) return udfError('unrecorded metadata partition block')
    const within = offset - run.offset
    return { physical: (run.physical + within) / udfBlock, bytes: Math.min(bytes, run.length - within) }
  }
  if (!sparing?.packets.length) return { physical: part.start + block, bytes }
  const { packets, packetSize } = sparing, within = block % packetSize, packet = block - within
  let low = 0, high = packets.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (packets[middle]!.original < packet) low = middle + 1
    else high = middle
  }
  const next = packets[low]
  if (next?.original === packet)
    return { physical: next.physical + within, bytes: Math.min(bytes, (packetSize - within) * udfBlock) }
  return { physical: part.start + block, bytes: next ? Math.min(bytes, (next.original - block) * udfBlock) : bytes }
}

/** ECMA-167 descriptor tag and CRC-ITU-T, initial value zero. The tag's
 * location is absolute in a volume sequence and partition-relative in an ICB. */
export function descriptor(bytes: Uint8Array, location?: number): DataView {
  if (bytes.length < 16) return udfError('short descriptor tag')
  const view = viewOf(bytes), version = view.getUint16(2, true), length = view.getUint16(10, true)
  let sum = 0, crc = 0
  for (let i = 0; i < 16; i++) if (i !== 4) sum += bytes[i]!
  if ((version !== 2 && version !== 3) || (sum & 255) !== bytes[4] ||
      (location !== undefined && view.getUint32(12, true) !== location) || length > bytes.length - 16)
    return udfError('inconsistent descriptor tag')
  for (const byte of bytes.subarray(16, 16 + length)) {
    crc ^= byte << 8
    for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff
  }
  if (crc !== view.getUint16(8, true)) return udfError('descriptor CRC mismatch')
  return view
}

export interface UdfRun { offset: number; length: number; block: number; physical?: number }
export function runIndex(runs: UdfRun[], offset: number): number {
  let low = 0, high = runs.length
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2)
    if (runs[middle]!.offset <= offset) low = middle
    else high = middle
  }
  return low
}

function* mappedRuns(partitions: UdfPartition[], address: IcbAddress, length: number) {
  for (let offset = 0; offset < length;) {
    const block = address.block + offset / udfBlock
    const span = mappedExtent(partitions, { partition: address.partition, block }, length - offset)
    yield { ...span, block, offset }
    offset += span.bytes
  }
}

async function allocationTable(reader: TrackReader, partitions: UdfPartition[], address: IcbAddress, length: number, seen: Set<number>) {
  const bytes = new Uint8Array(length)
  let first = -1
  for (const run of mappedRuns(partitions, address, length)) {
    if (!run.offset) {
      first = run.physical
      if (seen.has(first)) return udfError('repeated allocation extent continuation')
    }
    bytes.set(await readUdfBytes(reader, run.physical * udfBlock, run.bytes), run.offset)
  }
  const next = descriptor(bytes, address.block), fields = next.getUint32(20, true)
  if (next.getUint16(0, true) !== 258 || fields > bytes.length - 24) return udfError('bad allocation extent descriptor')
  return { first, table: bytes.subarray(24, 24 + fields) }
}

export async function readAllocatedRuns(reader: TrackReader, partitions: UdfPartition[], start: Uint8Array, mode: number,
  partition: number, size: number, copies?: UdfPartitionCopies): Promise<UdfRun[]> {
  if (mode !== 0 && mode !== 1) return udfError('unsupported allocation descriptor type')
  const width = mode === 0 ? 8 : 16, seen = new Set<number>(), runs: UdfRun[] = []
  const logical = copies?.mirror ? new Set<number>() : undefined
  let table = start, written = 0, count = 0
  for (;;) {
    if (table.length % width !== 0) return udfError('incomplete allocation descriptor')
    const view = viewOf(table)
    let continuation: Uint8Array | undefined
    for (let at = 0; at < table.length; at += width) {
      if (++count > 65536) return udfError('too many allocation descriptors')
      const raw = view.getUint32(at, true), length = raw & 0x3fffffff, kind = raw >>> 30
      if (!length) break
      const address = { block: view.getUint32(at + 4, true), partition: mode === 0 ? partition : view.getUint16(at + 8, true) }
      if (kind === 3) {
        if (at + width !== table.length || length < 24 || length > 1024 * 1024 || seen.size >= 1024)
          return udfError('invalid allocation extent continuation')
        // Continuations have independent tags. A recovered file entry or
        // directory extent does not force the rest of its chain onto that copy.
        const primary = copies?.partitions ?? partitions
        if (logical) {
          const key = address.partition * 0x100000000 + address.block
          if (logical.has(key)) return udfError('repeated allocation extent continuation')
          logical.add(key)
        }
        let next
        try { next = await allocationTable(reader, primary, address, length, seen) }
        catch (error) {
          if (!(error instanceof UdfFormatError) || !copies?.mirror || !primary[address.partition]?.metadata) throw error
          next = await allocationTable(reader, await copies.mirror(), address, length, seen)
        }
        seen.add(next.first)
        continuation = next.table
      } else {
        if (!Number.isSafeInteger(written + length)) return udfError('file length exceeds exact byte offsets')
        const visible = Math.min(length, size - written)
        if (kind === 0) {
          for (const run of mappedRuns(partitions, address, length)) {
            if (run.offset >= visible) break
            checkRecorded(reader, run.physical * udfBlock, run.bytes)
            runs.push({ offset: written + run.offset, length: Math.min(run.bytes, visible - run.offset),
              block: run.block, physical: run.physical * udfBlock })
            if (runs.length > 131072) return udfError('too many recorded file extents')
          }
        } else {
          // An allocated but unrecorded extent has an address. A sparse
          // unallocated extent has none. Both return zero bytes to the game.
          if (kind === 1) mappedExtent(partitions, address, length)
          if (visible > 0) runs.push({ offset: written, length: visible, block: address.block })
        }
        written += length
      }
    }
    if (!continuation) break
    table = continuation
  }
  if (written < size) return udfError('file allocation is shorter than its information length')
  return runs
}

export function parseFileEntry(bytes: Uint8Array, location: number) {
  const view = descriptor(bytes, location)
  if (view.getUint16(20, true) !== 4) return udfError('expected a direct file entry')
  return fileEntry(bytes, view)
}

function fileEntry(bytes: Uint8Array, view: DataView) {
  const id = view.getUint16(0, true), type = bytes[27]!, mode = view.getUint16(34, true) & 7
  if (id !== 261 && id !== 266)
    return udfError('expected a direct file entry or extended file entry')
  const base = id === 261 ? 176 : 216, start = base + view.getUint32(base - 8, true), length = view.getUint32(base - 4, true)
  const size = Number(view.getBigUint64(56, true))
  if (!Number.isSafeInteger(size) || start + length > bytes.length) return udfError('invalid file entry lengths')
  const allocation = bytes.subarray(start, start + length), embedded = mode === 3
  if (embedded && size > allocation.length) return udfError('truncated embedded file')
  return { mode, type, size, allocation, embedded }
}

function checkPair(view: DataView) {
  if (view.getUint16(20, true) !== 4096 || view.getUint16(22, true) !== 1 || view.getUint16(24, true) !== 2)
    udfError('invalid strategy 4096 ICB pair')
}

/** UDF 1.02 §6.6. A write-once file can have several generations. The
 * next logical block contains either an indirect entry, a terminal entry
 * or an unwritten slot. Never open superseded payloads on the way to the
 * last entry. Embedded directory tags use the final direct entry location. */
export async function readCurrentFileEntry(reader: TrackReader, partitions: UdfPartition[], icb: IcbExtent) {
  let seen: Set<number> | undefined, firstType: number | undefined
  for (;;) {
    if (seen && seen.size >= 256) return udfError('strategy 4096 hierarchy exceeds 256 file entries')
    const { physical } = mappedExtent(partitions, icb, udfBlock)
    if (seen?.has(physical)) return udfError('repeated strategy 4096 file entry')
    const bytes = await readUdfBytes(reader, physical * udfBlock, udfBlock), view = descriptor(bytes, icb.block)
    const file = fileEntry(bytes, view)
    if (!seen && view.getUint16(20, true) === 4) return { icb, file }
    checkPair(view)
    if (icb.length !== 2 * udfBlock) return udfError('invalid strategy 4096 extent length')
    firstType ??= file.type
    if (file.type !== firstType) return udfError('file type changed in strategy 4096 hierarchy')
    seen ??= new Set<number>()
    seen.add(physical)

    // The next logical sector may be remapped to a different physical packet.
    const block = icb.block + 1, slot = mappedExtent(partitions, { partition: icb.partition, block }, udfBlock)
    const tail = await readUdfBytes(reader, slot.physical * udfBlock, udfBlock)
    if (tail.every(byte => byte === 0)) return { icb, file }
    const link = descriptor(tail, block), id = link.getUint16(0, true)
    checkPair(link)
    const checked = link.getUint16(10, true)
    if (id === 260 && tail[27] === 11 && checked >= 20) return { icb, file }
    if (id !== 259 || tail[27] !== 3 || checked < 36)
      return udfError('expected an indirect or terminal entry')
    const next = longAddress(link, 36)
    if (!next.length) return { icb, file }
    if (next.length !== 2 * udfBlock) return udfError('invalid strategy 4096 indirect extent')
    icb = next
  }
}
