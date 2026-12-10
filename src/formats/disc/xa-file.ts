import type { ByteSource } from '../../engine/ports/storage.ts'
import { resourceReadBounds } from '../../engine/storage/resource-source.ts'
import type { TrackReader } from './track.ts'

const cooked = 2048, raw = 2352, headerSize = 44

export interface IsoSection { start: number; size: number; unit: number; gap: number }
export interface XaFileAttributes { attributes: number; fileNumber: number }

/** The XA system-use area follows the even-aligned ISO file identifier.
 * Its attributes are big endian on disk. CD-DA entries use a different RIFF format. */
export function form2Attributes(record: Uint8Array): XaFileAttributes | undefined {
  const at = (33 + record[32]! + 1) & ~1
  if (at + 14 > record.length || record[at + 6] !== 0x58 || record[at + 7] !== 0x41) return
  const attributes = record[at + 4]! * 256 + record[at + 5]!
  if ((attributes & 0x5000) !== 0x1000) return
  return { attributes, fileNumber: record[at + 8]! }
}

export function xaFileSize(sections: readonly IsoSection[]): number {
  // CDFS counts complete 2048-byte logical sectors in each file section.
  return sections.reduce((size, section) => size + Math.floor(section.size / cooked) * raw, headerSize)
}

export function xaFile(reader: TrackReader, sections: readonly IsoSection[], xa: XaFileAttributes): ByteSource {
  const size = xaFileSize(sections)
  if (size - 8 > 0xffffffff) throw new Error('XA file exceeds the RIFF size limit')
  const header = new Uint8Array(headerSize), view = new DataView(header.buffer)
  header.set([82, 73, 70, 70]) // RIFF
  view.setUint32(4, size - 8, true)
  header.set([67, 68, 88, 65, 102, 109, 116, 32], 8) // CDXA, fmt
  view.setUint32(16, 16, true)
  view.setUint16(24, xa.attributes) // CDFS copies these two directory bytes verbatim.
  header.set([88, 65, xa.fileNumber], 26)
  header.set([100, 97, 116, 97], 36) // data
  view.setUint32(40, size - headerSize, true)
  return { size, async read(offset, length) {
    resourceReadBounds(size, offset, length)
    const out = new Uint8Array(length)
    let written = 0, base = headerSize
    if (offset < headerSize) {
      written = Math.min(headerSize - offset, length)
      out.set(header.subarray(offset, offset + written))
    }
    for (const section of sections) {
      if (written === length) break
      const sectionSectors = Math.floor(section.size / cooked)
      const end = Math.min(offset + length, base + sectionSectors * raw)
      for (let at = Math.max(offset, base); at < end;) {
        const index = Math.floor((at - base) / raw), skip = (at - base) % raw
        const unit = section.unit / cooked
        const sector = section.start / cooked + index + (unit ? Math.floor(index / unit) * (section.gap / cooked) : 0)
        const count = Math.min(Math.ceil((end - at + skip) / raw), unit ? unit - index % unit : Infinity,
          Math.floor(65536 / raw))
        const bytes = await reader.readRawForm2(sector, count)
        if (bytes.length !== count * raw) throw new Error('Incomplete XA file sector read')
        const take = Math.min(bytes.length - skip, end - at)
        out.set(bytes.subarray(skip, skip + take), written)
        at += take
        written += take
      }
      base += sectionSectors * raw
    }
    return out
  } }
}
