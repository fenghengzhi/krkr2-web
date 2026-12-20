import { extentBorrower } from '../../engine/storage/resource-source.ts'
import type { ArchiveReader, ByteSource } from '../../engine/ports/storage.ts'
import { descrambleCdSectors } from './cd-scrambler.ts'
import { hasForm2Header } from './xa-sector.ts'

export interface SectorLayout { bytes: number; payload: number }
/** Addresses follow the ISO directory, relative to the volume INDEX 01
 * on one recording and absolute on a multi-session disc. */
export interface RawForm2Sectors {
  readonly sectors: number
  read(firstLba: number, count: number): Promise<Uint8Array>
}
export interface DiscVolumeTrack {
  file: string
  first: number
  /** Byte position of INDEX 01 if earlier tracks in this FILE use a different stride. */
  firstByte?: number
  end?: number
  layout: SectorLayout
  scrambled?: true
  rawForm2?: RawForm2Sectors
  /** Optional CUE timeline. The selected ISO descriptor must identify XA
   * before the filesystem asks for lengths of interleaved music files. */
  openRawForm2?(): Promise<RawForm2Sectors | undefined>
  /** A sparse disc view. Recognition is confined to its first data track.
   * Physical references elsewhere on the disc still use absolute LBAs. */
  session?: {
    lba: number
    recognitionEnd: number
    udf: boolean
    recorded(start: number, length: number): boolean
  }
}

export function isRawForm2Sector(bytes: Uint8Array): boolean {
  return bytes.length === 2352 && hasForm2Header(bytes)
}

export function isDataSector(bytes: Uint8Array, { bytes: stride, payload }: SectorLayout): boolean {
  if (stride === 2352) {
    if (bytes[0] !== 0 || bytes[11] !== 0 || bytes[15] !== (payload === 16 ? 1 : 2)) return false
    for (let i = 1; i <= 10; i++) if (bytes[i] !== 255) return false
  }
  if (payload === 8 || payload === 24) {
    const sub = payload - 8
    if (bytes[sub + 2]! & 32) return false // XA Form 2 does not carry 2048-byte logical blocks.
    for (let i = 0; i < 4; i++) if (bytes[sub + i] !== bytes[sub + 4 + i]) return false
  }
  return true
}

const sectorSize = 2048, maxRead = 64 * 1024 * 1024
const invalid = (detail: string): never => { throw new Error('Invalid disc track: ' + detail) }
function range(offset: number, length: number, size: number) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 ||
      offset > size || length > size - offset) invalid('read or extent outside its data range')
}
/** Map logical 2048-byte sectors to the selected CUE track, preserving the
 * headers of raw sectors for Mode 1 / Mode 2 Form 1 validation. */
export class TrackReader {
  readonly size: number
  readonly canBorrow: boolean
  readonly session?: DiscVolumeTrack['session']
  /** Exclusive sector limit for volume recognition, independent of the
   * last recorded sector and the filesystem's accessible file extents. */
  readonly recognitionEnd: number
  readonly rawSectorCount: number
  private readonly track: DiscVolumeTrack
  private readonly firstByte: number
  private readonly borrow: ByteSource['borrowBlob']
  private readonly raw?: RawForm2Sectors['read']
  constructor(private readonly source: ByteSource, track: DiscVolumeTrack, private readonly join?: ArchiveReader['joinBlobs']) {
    this.session = track.session
    this.track = { ...track, layout: { ...track.layout } }
    this.borrow = source.borrowBlob?.bind(source)
    const { bytes, payload } = track.layout
    if (!Number.isSafeInteger(source.size) || source.size < 0 || !Number.isSafeInteger(track.first) || track.first < 0 ||
        (track.end !== undefined && (!Number.isSafeInteger(track.end) || track.end < track.first)) ||
        (track.scrambled && bytes !== 2352) ||
        !((bytes === 2048 && payload === 0) || (bytes === 2352 && (payload === 16 || payload === 24)) ||
          (bytes === 2336 && payload === 8))) invalid('unsupported track geometry')
    this.firstByte = track.firstByte ?? track.first * bytes
    if (!Number.isSafeInteger(this.firstByte) || this.firstByte < 0) invalid('unsupported track geometry')
    if (this.firstByte > source.size) invalid('track starts after its data')
    this.size = Math.min(Math.floor((source.size - this.firstByte) / bytes), (track.end ?? Infinity) - track.first) * sectorSize
    if (!Number.isSafeInteger(this.size)) invalid('track size is not an exact byte offset')
    this.recognitionEnd = track.session?.recognitionEnd ?? this.size / sectorSize
    if (track.session && (!Number.isSafeInteger(track.session.lba) || track.session.lba < 0 ||
        !Number.isSafeInteger(this.recognitionEnd) || this.recognitionEnd <= track.session.lba ||
        this.recognitionEnd > this.size / sectorSize)) invalid('invalid session recognition bounds')
    this.canBorrow = bytes === sectorSize && payload === 0 && !!this.borrow
    this.rawSectorCount = track.rawForm2?.sectors ?? (bytes === 2352 && payload === 24 ? this.size / sectorSize : 0)
    if (!Number.isSafeInteger(this.rawSectorCount) || this.rawSectorCount < 0) invalid('invalid raw sector capacity')
    this.raw = track.rawForm2?.read.bind(track.rawForm2)
  }
  private async readSectors(sector: number, length: number): Promise<Uint8Array> {
    const raw = await this.source.read(this.firstByte + sector * this.track.layout.bytes, length)
    return this.track.scrambled && raw.length === length ? descrambleCdSectors(raw) : raw
  }
  /** Recognition needs only the header, including the XA mode bytes if present. */
  async recognitionHeader(sector: number, length: number): Promise<Uint8Array | undefined> {
    const { payload } = this.track.layout
    range(sector * sectorSize, length, this.size)
    const raw = await this.readSectors(sector, payload + length)
    if (raw.length === payload + length && isDataSector(raw, this.track.layout)) return raw.subarray(payload)
  }
  async borrowBlob(offset: number, length: number, checkpoint?: () => void | Promise<void>) {
    range(offset, length, this.size)
    if (!this.canBorrow || !this.borrow) throw new Error('Disc track has no contiguous Blob backing')
    await checkpoint?.()
    const blob = await this.borrow(this.firstByte + offset, length, checkpoint)
    await checkpoint?.()
    if (blob.size !== length) invalid('borrowed Blob has an inconsistent size')
    return blob
  }
  fileBorrower(extents: { start: number; size: number }[]): ByteSource['borrowBlob'] {
    if (!this.canBorrow) return
    return extentBorrower(extents, (offset, length, check) => this.borrowBlob(offset, length, check), this.join)
  }
  /** Headerless MODE2/2336 needs the track map to provide absolute disc time.
   * The selected track alone still suffices for ordinary Form 1 / UDF access. */
  async readRawForm2(firstLba: number, count: number): Promise<Uint8Array> {
    range(firstLba, count, this.rawSectorCount)
    if (count > Math.floor(maxRead / 2352)) invalid('single raw read exceeds 64 MiB')
    if (this.raw) return this.raw(firstLba, count)
    if (this.track.layout.bytes !== 2352 || this.track.layout.payload !== 24) invalid('no raw Mode 2 sector mapping')
    const output = new Uint8Array(count * 2352)
    for (let at = 0; at < count;) {
      const take = Math.min(count - at, Math.floor(65536 / 2352)), bytes = await this.readSectors(firstLba + at, take * 2352)
      if (bytes.length !== take * 2352) invalid('short raw sector read')
      for (let sector = 0; sector < take; sector++)
        if (!isRawForm2Sector(bytes.subarray(sector * 2352, (sector + 1) * 2352))) invalid('expected raw Mode 2 Form 2 sector')
      output.set(bytes, at * 2352); at += take
    }
    return output
  }
  async read(offset: number, length: number): Promise<Uint8Array> {
    range(offset, length, this.size)
    if (length > maxRead) invalid('single read exceeds 64 MiB')
    const out = new Uint8Array(length), { bytes: stride, payload } = this.track.layout
    let written = 0
    while (written < length) {
      const at = offset + written, sector = Math.floor(at / sectorSize), within = at % sectorSize,
        sectors = Math.min(Math.floor(65536 / stride), Math.ceil((within + length - written) / sectorSize)),
        count = Math.min(length - written, sectors * sectorSize - within),
        raw = await this.readSectors(sector, sectors * stride)
      if (raw.length !== sectors * stride) invalid('short sector read')
      if (stride === sectorSize) out.set(raw.subarray(within, within + count), written)
      else {
        let remaining = count, skip = within, destination = written
        for (let i = 0; i < sectors; i++) {
          const data = raw.subarray(i * stride, (i + 1) * stride)
          if (!isDataSector(data, this.track.layout)) invalid('unsupported or incomplete data sector')
          const take = Math.min(remaining, sectorSize - skip)
          out.set(data.subarray(payload + skip, payload + skip + take), destination)
          remaining -= take; destination += take; skip = 0
        }
      }
      written += count
    }
    return out
  }
}
