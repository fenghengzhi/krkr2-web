import type { ByteSource } from '../../engine/ports/storage.ts'
import { resourceReadBounds, resourceViewBounds } from '../../engine/storage/resource-source.ts'
import type { CueSheet } from '../audio/cue.ts'
import { form2SectorMap, type Form2Extent } from './xa-sector-map.ts'

const invalid = (detail: string): never => { throw new Error('Invalid Nero disc image: ' + detail) }
const fourCC = (bytes: Uint8Array, at = 0) => String.fromCharCode(...bytes.subarray(at, at + 4))
const formats = new Map<number, [string, number, number]>([
  // CUE geometry of the main channel, main bytes, physical bytes per sector.
  [0, ['MODE1/2048', 2048, 2048]], [2, ['MODE1/2048', 2048, 2048]], [3, ['MODE2/2336', 2336, 2336]],
  [5, ['MODE1/2352', 2352, 2352]], [6, ['MODE2/2352', 2352, 2352]], [7, ['AUDIO', 2352, 2352]],
  [15, ['MODE1/2352', 2352, 2448]], [16, ['AUDIO', 2352, 2448]], [17, ['MODE2/2352', 2352, 2448]],
])

/** Each NRG track has an independent byte origin and possibly a different
 * stride. Expose a track-local file to the ordinary ISO/UDF and CDDA readers. */
interface NeroExtent { start: number; end: number; main: number; stride: number }
export function neroTrackSource(source: ByteSource, { start, end, main, stride }: NeroExtent): ByteSource {
  const size = (end - start) / stride * main
  if (main === stride) {
    const track: ByteSource = { size, archiveDepth: source.archiveDepth, read(at, length) {
      resourceReadBounds(size, at, length)
      return source.read(start + at, length)
    } }
    if (source.borrowBlob) track.borrowBlob = (at, length, checkpoint) => {
      resourceViewBounds(size, at, length)
      return source.borrowBlob!(start + at, length, checkpoint)
    }
    return track
  }
  return { size, archiveDepth: source.archiveDepth, async read(at, length) {
    resourceReadBounds(size, at, length)
    const result = new Uint8Array(length)
    let written = 0
    while (written < length) {
      const position = at + written, sector = Math.floor(position / main), within = position % main,
        count = Math.min(length - written, Math.floor(65536 / stride) * main - within),
        sectors = Math.ceil((within + count) / main),
        raw = await source.read(start + sector * stride, sectors * stride)
      if (raw.length !== sectors * stride) return invalid('incomplete sector data')
      let consumed = 0
      for (let i = 0; i < sectors; i++) {
        const skip = i === 0 ? within : 0, take = Math.min(main - skip, count - consumed)
        result.set(raw.subarray(i * stride + skip, i * stride + skip + take), written + consumed)
        consumed += take
      }
      written += count
    }
    return result
  } }
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
function offset(data: DataView, at: number, wide: boolean): number {
  const value = wide ? Number(data.getBigUint64(at)) : data.getUint32(at)
  if (!Number.isSafeInteger(value)) return invalid('inexact byte offset')
  return value
}

interface TrackTable { dao: boolean; first: number; row: number; wide: boolean }
const tables = new Map<string, TrackTable>([
  ['DAOI', { dao: true, first: 22, row: 30, wide: false }], ['DAOX', { dao: true, first: 22, row: 42, wide: true }],
  ['TINF', { dao: false, first: 0, row: 12, wide: false }], ['ETNF', { dao: false, first: 0, row: 20, wide: false }],
  ['ETN2', { dao: false, first: 0, row: 32, wide: true }],
])
async function readTable(source: ByteSource, start: number, length: number, metadata: number, { dao, first, row, wide }: TrackTable) {
  const count = (length - first) / row, width = wide ? 8 : 4
  if (!Number.isInteger(count) || count < 1 || count > 99) return invalid('invalid track count')
  const bytes = await source.read(start, length), data = view(bytes), firstNumber = dao ? bytes[20]! : 1
  if (firstNumber < 1 || firstNumber + count > 100 || (dao && bytes[21] !== firstNumber + count - 1))
    return invalid('inconsistent track numbers')
  const sheet: CueSheet = { files: [], tracks: [] }, files = new Map<string, NeroExtent>()
  const sectors: number[] = []
  let previousEnd = 0
  for (let i = 0; i < count; i++) {
    const base = first + i * row,
      modeCode = dao ? bytes[base + 14]! : data.getUint32(base + 2 * width),
      format = formats.get(modeCode)
    if (!format) return invalid('unsupported track mode ' + modeCode)
    const [mode, main, stride] = format
    if (dao && data.getUint16(base + 12) !== stride) return invalid('inconsistent track sector size')
    const pos = base + (dao ? 18 : 0), from = offset(data, pos, wide),
      index1 = dao ? offset(data, pos + width, wide) : from,
      end = dao ? offset(data, pos + width * 2, wide) : from + offset(data, pos + width, wide)
    if (from < previousEnd || from > index1 || index1 >= end || end > metadata ||
        (index1 - from) % stride || (end - from) % stride) return invalid('inconsistent track extent')
    previousEnd = end
    const number = firstNumber + i, name = String(number), indices = new Map<number, number>()
    if (from !== index1) indices.set(0, 0)
    indices.set(1, (index1 - from) / stride)
    if (!dao && row !== 12) sectors.push(data.getUint32(base + 2 * width + 4))
    files.set(name, { start: from, end, main, stride })
    sheet.files.push({ name, type: 'BINARY' })
    sheet.tracks.push({ number, file: i, mode, indices, flags: [], pregap: dao ? 0 : 150, postgap: 0 })
  }
  return { sheet, files, sectors, dao }
}

type Table = Awaited<ReturnType<typeof readTable>>
interface CueIndex { control: number; lba: number }

// Keep original file extents (including a stored DAO pregap) separate
// from the positions visible to an ISO directory on the disc. Audio keeps
// its original global track number across the session boundary.
function combineSessions(source: ByteSource, tables: Table[], counts: number[], cues: Map<number, CueIndex>, duplicate: boolean) {
  if (!tables.length || (counts.length && (counts.length !== tables.length ||
      counts.some((count, i) => tables[i]!.sheet.tracks.length !== count))))
    return invalid('incomplete session track table')
  const sheet: CueSheet = { files: [], tracks: [] }, files = new Map<string, NeroExtent>()
  const movies: Form2Extent[] = []
  let base: number | undefined, complete = true
  let lastByte = 0, lastLba = 0, lastNumber = 0
  for (const [session, table] of tables.entries()) {
    for (const [i, track] of table.sheet.tracks.entries()) {
      const extent = table.files.get(String(track.number))!
      const number = table.dao ? track.number : lastNumber + 1
      if (number > 99 || number <= lastNumber || extent.start < lastByte)
        return invalid('overlapping session track tables')
      const cue = cues.get(number), control = cue?.control ?? 0
      if (control & 1) track.flags.push('PRE')
      if (control & 2) track.flags.push('DCP')
      if (control & 8) track.flags.push('4CH')
      // DAO offsets are bytes, so INDEX 01 must supply the disc LBA.
      // The ETN sector field excludes the earlier virtual TAO pregaps in
      // this session. Old TINF has no sector field of its own.
      const sector = table.sectors[i], first = track.indices.get(1)!,
        lba = cue?.lba ?? (sector === undefined ? undefined : sector + 150 * i),
        endFrame = (extent.end - extent.start) / extent.stride
      if (duplicate || lba === undefined || lba < 0 || lba > 0xffffffff ||
          (lastNumber && lba - first - track.pregap < lastLba) ||
          (cue && !!(control & 4) !== (track.mode !== 'AUDIO'))) {
        if (tables.length > 1) return invalid('missing or inconsistent session address')
        complete = false
      } else {
        lastLba = lba + endFrame - first
        if (lastLba > 0x100000000) {
          if (tables.length > 1) return invalid('session exceeds the address space')
          complete = false
        } else if (tables.length > 1) track.recording = { session: session + 1, lba, endFrame }
        else if (track.mode !== 'AUDIO') {
          // Single-session ISO addresses start at the first data INDEX 01.
          // Track views strip any 96-byte subchannel before the XA read.
          base ??= lba
          if (track.mode === 'MODE2/2352' || track.mode === 'MODE2/2336')
            movies.push({ start: lba - base, end: lastLba - base, source: neroTrackSource(source, extent),
              byteOffset: first * extent.main, stride: extent.main })
        }
      }
      const name = String(number)
      files.set(name, extent)
      track.file = sheet.files.length
      track.number = number
      sheet.files.push({ name, type: 'BINARY' })
      sheet.tracks.push(track)
      lastNumber = number
      lastByte = extent.end
    }
  }
  // A single-session Form 1 image remains usable without a complete TOC.
  // Do not guess the gaps between tracks from their adjacent file offsets.
  const rawForm2 = complete && base !== undefined ? form2SectorMap(movies, lastLba - base, base + 150) : undefined
  return { sheet, files, rawForm2 }
}

export async function readNeroLayout(source: ByteSource) {
  if (!Number.isSafeInteger(source.size) || source.size < 12) return invalid('missing footer')
  const tail = await source.read(source.size - 12, 12)
  const wideFooter = fourCC(tail) === 'NER5'
  if (!wideFooter && fourCC(tail, 4) !== 'NERO') return invalid('unrecognized footer')
  const footer = source.size - (wideFooter ? 12 : 8), metadata = offset(view(tail), wideFooter ? 4 : 8, wideFooter)
  const cues = new Map<number, CueIndex>(), counts: number[] = [], sessions: Table[] = []
  let duplicate = false, total = 0, cueBytes = 0
  for (let at = metadata, chunks = 0; at <= footer - 8; chunks++) {
    if (chunks >= 4096) return invalid('too many metadata chunks')
    const header = await source.read(at, 8), id = fourCC(header), length = view(header).getUint32(4)
    at += 8
    if (length > footer - at) return invalid('incomplete metadata chunk')
    const start = at
    at += length
    if (id === 'END!') {
      if (length) return invalid('invalid end marker')
      return combineSessions(source, sessions, counts, cues, duplicate)
    }
    if (id === 'SINF') {
      if (counts.length >= 99 || length !== 4) return invalid('invalid session count')
      counts.push(view(await source.read(start, length)).getUint32(0))
      continue
    }
    if (id === 'CUEX' || id === 'CUES') {
      cueBytes += length
      if (length % 8 || cueBytes > 8 * 10200) return invalid('invalid cue index table')
      // ADR=1 carries track control bits. Track numbers in the TOC use BCD.
      for (let pos = 0; pos < length;) {
        const count = Math.min(65536, length - pos), bytes = await source.read(start + pos, count)
        if (bytes.length !== count) return invalid('incomplete cue index table')
        for (let i = 0; i < bytes.length; i += 8) {
          const number = bytes[i + 1]!
          if ((bytes[i]! & 15) !== 1 || bytes[i + 2] !== 1 || !number || number > 0x99 || (number & 15) > 9) continue
          const track = (number >> 4) * 10 + (number & 15)
          // CUES stores binary minutes, seconds and frames. An invalid
          // time cannot be normalized into a different XA track position.
          const lba = id === 'CUEX' ? view(bytes).getInt32(i + 4) :
            bytes[i + 6]! >= 60 || bytes[i + 7]! >= 75 ? -1 :
            (bytes[i + 5]! * 60 + bytes[i + 6]!) * 75 + bytes[i + 7]! - 150
          if (cues.has(track)) duplicate = true
          cues.set(track, { control: bytes[i]! >> 4, lba })
        }
        pos += count
      }
      continue
    }
    const format = tables.get(id)
    if (format) {
      const table = await readTable(source, start, length, metadata, format)
      total += table.sheet.tracks.length
      if (total > 99) return invalid('too many recorded tracks')
      sessions.push(table)
    }
  }
  return invalid('missing end of track metadata')
}
