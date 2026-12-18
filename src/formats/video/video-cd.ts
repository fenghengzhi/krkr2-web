import { hasForm2Header, hasForm2Subheader } from '../disc/xa-sector.ts'

// Mode 2 Form 2 stores a 2324-byte user area between the sync/address/XA
// subheader and the four-byte error detection code.
const compactBytes = 2336, payloadBytes = 2324, sectorsPerRead = 32, mpegPackStart = 0x000001ba
type ReadAt = (buffer: Uint8Array, offset: number, length: number, position: number) => number
type ReadExactly = (buffer: Uint8Array, length: number, position: number) => void

// Without sync/address bytes, a repeated four-byte word is weak evidence.
// Require an MPEG pack at a user-area boundary. vcdimager may put empty
// Form 2 sectors first. Inspect at most two seconds of padding at 75 Hz.
function compactMovie(fileSize: number, scratch: Uint8Array, readExactly: ReadExactly): boolean {
  const view = new DataView(scratch.buffer, scratch.byteOffset, scratch.byteLength)
  const end = Math.min(fileSize, 150 * compactBytes + 12)
  for (let pos = 0; pos < end; pos += scratch.length) {
    const length = Math.min(end - pos, scratch.length)
    readExactly(scratch, length, pos)
    for (let at = 0; at + 12 <= length; at += compactBytes) {
      if (!hasForm2Subheader(scratch, at)) return false
      if (view.getUint32(at + 8) === mpegPackStart) return true
      if (at + compactBytes > length || scratch.subarray(at + 8, at + 8 + payloadBytes).some(byte => byte !== 0))
        return false
    }
  }
  return false
}

/** Windows presents a Video CD movie as RIFF/CDXA. Sector-preserving
 * extractions may omit RIFF and the 16 sync/address bytes per sector.
 * A plain MPEG stream gets no adapter. */
export function videoCdPayload(fileSize: number, readAt: ReadAt): { size: number; read: ReadAt } | undefined {
  const readExactly = (buffer: Uint8Array, length: number, position: number) => {
    if (readAt(buffer, 0, length, position) !== length) throw new Error('Incomplete Video CD sector data')
  }
  if (fileSize < 24) return
  const header = new Uint8Array(24), view = new DataView(header.buffer)
  readExactly(header, header.length, 0)
  let dataStart = 0, dataBytes = fileSize, compact = false
  if (view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x43445841) { // RIFF / CDXA
    const end = 8 + view.getUint32(4, true)
    if (end > fileSize) throw new Error('Incomplete Video CD RIFF file')
    let at = 12, chunks = 0
    while (at + 8 <= end) {
      if (++chunks > 65536) throw new Error('Video CD RIFF chunk limit exceeded')
      readExactly(header, 8, at)
      const length = view.getUint32(4, true)
      at += 8
      if (length > end - at) throw new Error('Incomplete Video CD RIFF chunk')
      if (view.getUint32(0) === 0x64617461) { // data
        dataStart = at
        dataBytes = length
        break
      }
      at += length + (length & 1)
    }
    if (!dataStart) throw new Error('Video CD RIFF file has no data chunk')
  } else if (!hasForm2Header(header)) {
    if (!hasForm2Subheader(header)) return
    compact = true
  }
  const sectorBytes = compact ? compactBytes : 2352, headerBytes = compact ? 8 : 24,
    validSector = compact ? hasForm2Subheader : hasForm2Header, scratch = new Uint8Array(sectorBytes * sectorsPerRead)
  if (compact && view.getUint32(8) !== mpegPackStart && !compactMovie(fileSize, scratch, readExactly)) return
  if (!dataBytes || dataBytes % sectorBytes) throw new Error('Incomplete Video CD XA sector')

  const size = dataBytes / sectorBytes * payloadBytes
  return {
    size,
    read(buffer, offset, length, position) {
      if (!Number.isSafeInteger(position) || position < 0 || !Number.isInteger(offset) || offset < 0 ||
          !Number.isInteger(length) || length < 0 || length > buffer.length - offset)
        throw new Error('Invalid Video CD read range')
      const count = Math.min(length, Math.max(0, size - position))
      let copied = 0
      while (copied < count) {
        const absolute = position + copied, firstSector = Math.floor(absolute / payloadBytes)
        let skip = absolute % payloadBytes
        const sectors = Math.min(sectorsPerRead, Math.ceil((skip + count - copied) / payloadBytes))
        readExactly(scratch, sectors * sectorBytes, dataStart + firstSector * sectorBytes)
        for (let i = 0; i < sectors; i++) {
          const at = i * sectorBytes
          if (!validSector(scratch, at)) throw new Error('Expected a Mode 2 Form 2 Video CD sector')
          const take = Math.min(payloadBytes - skip, count - copied), start = at + headerBytes + skip
          buffer.set(scratch.subarray(start, start + take), offset + copied)
          copied += take
          skip = 0
        }
      }
      return count
    },
  }
}
