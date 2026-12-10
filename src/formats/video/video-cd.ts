// Mode 2 Form 2 stores a 2324-byte user area between the sync/address/XA
// subheader and the four-byte error detection code.
const sectorBytes = 2352, headerBytes = 24, payloadBytes = 2324, sectorsPerRead = 32
type ReadAt = (buffer: Uint8Array, offset: number, length: number, position: number) => number

function form2Header(bytes: Uint8Array, at: number): boolean {
  if (bytes[at] !== 0 || bytes[at + 11] !== 0 || bytes[at + 15] !== 2 || !(bytes[at + 18]! & 0x20))
    return false
  for (let i = 1; i <= 10; i++) if (bytes[at + i] !== 0xff) return false
  for (let i = 0; i < 4; i++) if (bytes[at + 16 + i] !== bytes[at + 20 + i]) return false
  return true
}

/** Windows presents a Video CD movie as RIFF/CDXA. Sector-preserving
 * extractions may omit the RIFF wrapper. A compact MPEG gets no adapter. */
export function videoCdPayload(fileSize: number, readAt: ReadAt): { size: number; read: ReadAt } | undefined {
  const readExactly = (buffer: Uint8Array, length: number, position: number) => {
    if (readAt(buffer, 0, length, position) !== length) throw new Error('Incomplete Video CD sector data')
  }
  if (fileSize < headerBytes) return
  const header = new Uint8Array(headerBytes), view = new DataView(header.buffer)
  readExactly(header, header.length, 0)
  let dataStart = 0, dataBytes = fileSize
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
  } else if (!form2Header(header, 0)) return
  if (!dataBytes || dataBytes % sectorBytes) throw new Error('Incomplete Video CD XA sector')

  const size = dataBytes / sectorBytes * payloadBytes, scratch = new Uint8Array(sectorBytes * sectorsPerRead)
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
          if (!form2Header(scratch, at)) throw new Error('Expected a Mode 2 Form 2 Video CD sector')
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
