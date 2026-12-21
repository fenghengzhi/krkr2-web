import type { TrackReader } from './track.ts'
import { parseFileEntry, readAllocatedRuns, readUdfBytes, udfBlock, udfError, viewOf, type UdfPartition } from './udf-allocation.ts'

function entityName(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(...bytes.subarray(at + 1, at + 24)).replace(/\0+$/, '')
}

/** UDF 1.50 errata: a renamed CD can carry its current label in a VAT
 * implementation-use attribute. A stale copy belongs to a different ICB. */
function vat15Label(icb: Uint8Array): Uint8Array | undefined {
  const view = viewOf(icb), base = view.getUint16(0, true) === 261 ? 176 : 216
  const attributes = icb.subarray(base, base + view.getUint32(base - 8, true))
  if (attributes.length < 24) return
  const ea = viewOf(attributes)
  if (ea.getUint16(0, true) !== 262) return
  let at = ea.getUint32(16, true)
  while (at >= 24 && at + 12 <= attributes.length) {
    const length = ea.getUint32(at + 8, true)
    if (length < 12 || length > attributes.length - at) return
    if (ea.getUint32(at, true) === 2048 && length >= 194 && entityName(attributes, at + 16) === '*UDF VAT LVExtension') {
      const used = ea.getUint32(at + 12, true), start = at + 48
      let checksum = 0
      for (const byte of attributes.subarray(at, start)) checksum += byte
      if (used >= 146 && used <= length - 48 && ea.getUint16(start, true) === checksum &&
          ea.getBigUint64(start + 2, true) === view.getBigUint64(base - 16, true))
        return attributes.subarray(start + 18, start + 146)
    }
    at += length
  }
}

async function tableContents(reader: TrackReader, file: ReturnType<typeof parseFileEntry>, backing: UdfPartition, physicalIndex: number) {
  if (file.embedded) return file.allocation.subarray(0, file.size)
  // Keep the original Type 1 map index for long allocation descriptors.
  const partitions: UdfPartition[] = []
  partitions[physicalIndex] = backing
  const runs = await readAllocatedRuns(reader, partitions, file.allocation, file.mode, physicalIndex, file.size)
  const data = new Uint8Array(file.size)
  for (const run of runs) {
    if (run.physical === undefined) return udfError('unrecorded virtual allocation table extent')
    for (let at = 0; at < run.length; at += 65536) {
      const payload = await readUdfBytes(reader, run.physical + at, Math.min(65536, run.length - at))
      data.set(payload, run.offset + at)
    }
  }
  return data
}

function isVatEntry(bytes: Uint8Array, modern: boolean) {
  const id = viewOf(bytes).getUint16(0, true)
  return (id === 261 || id === 266) && bytes[27] === (modern ? 248 : 0)
}

// The ordinary four-sector lookup also covers a short drive lead-out.
// A flat image may instead contain blank sectors up to the declared
// capacity. Only cross a contiguous zero tail in the current data session.
// Stop on the first recorded sector even if it fails tag or VAT validation.
async function locateVat(reader: TrackReader, backing: UdfPartition, modern: boolean) {
  const last = backing.blocks - 1
  const first = Math.max(0, (reader.session?.lba ?? 0) - backing.start)
  let blank = true
  for (let block = last; block >= Math.max(first, last - 3); block--) {
    const bytes = await readUdfBytes(reader, (backing.start + block) * udfBlock, udfBlock)
    if (isVatEntry(bytes, modern)) return { block, bytes }
    if (bytes.some(byte => byte !== 0)) blank = false
  }
  const floor = Math.max(first, last - 4096) // at most 8 MiB of zero padding
  for (let end = last - 3; blank && end > floor;) {
    const begin = Math.max(floor, end - 32)
    const page = await readUdfBytes(reader, (backing.start + begin) * udfBlock, (end - begin) * udfBlock)
    // Walk one page without allocating a view per empty sector.
    let at = page.byteLength - 1
    while (at >= 0 && page[at] === 0) at--
    if (at >= 0) {
      const index = Math.floor(at / udfBlock), offset = index * udfBlock
      const bytes = page.subarray(offset, offset + udfBlock)
      if (isVatEntry(bytes, modern)) return { block: begin + index, bytes }
      return udfError('missing virtual allocation table before blank disc tail')
    }
    end = begin
  }
  return udfError('missing virtual allocation table at end of recorded partition')
}

/** On sequential media the physical partition describes capacity. Clip both
 * physical allocations and virtual mappings at the recorded end, including
 * the extents of the VAT itself. */
export async function readVirtualPartition(reader: TrackReader, capacity: UdfPartition, physicalIndex: number, revision: number) {
  const modern = revision >= 0x0200
  const { block, bytes } = await locateVat(reader, capacity, modern)
  const backing: UdfPartition = { start: capacity.start, blocks: block + 1 }
  const file = parseFileEntry(bytes, block)
  if (file.size < (modern ? 156 : 40) || file.size > 64 * 1024 * 1024 || file.size % 4)
    return udfError('invalid virtual allocation table size')
  const data = await tableContents(reader, file, backing, physicalIndex), table = viewOf(data)
  let start = 0, end = data.length, label: Uint8Array | undefined
  if (modern) {
    start = table.getUint16(0, true)
    const used = table.getUint16(2, true)
    if (start !== 152 + used || start >= end || (used && (used < 32 || used % 4)))
      return udfError('invalid virtual allocation table header')
    label = data.subarray(4, 132)
  } else {
    end -= 36
    if (entityName(data, end) !== '*UDF Virtual Alloc Tbl') return udfError('invalid UDF 1.50 VAT identifier')
    label = vat15Label(bytes)
  }
  const entries = viewOf(data.subarray(start, end))
  const partition: UdfPartition = { start: backing.start, blocks: entries.byteLength / 4,
    vat: { entries, recordedBlocks: backing.blocks } }
  return { backing, partition, label }
}
