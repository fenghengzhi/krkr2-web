import type { ByteSource } from '../../engine/ports/storage.ts'
import { resourceReadBounds, resourceViewBounds } from '../../engine/storage/resource-source.ts'
import type { CueSheet } from '../audio/cue.ts'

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
    const track: ByteSource = { size, read(at, length) {
      resourceReadBounds(size, at, length)
      return source.read(start + at, length)
    } }
    if (source.borrowBlob) track.borrowBlob = (at, length, checkpoint) => {
      resourceViewBounds(size, at, length)
      return source.borrowBlob!(start + at, length, checkpoint)
    }
    return track
  }
  return { size, async read(at, length) {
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
    files.set(name, { start: from, end, main, stride })
    sheet.files.push({ name, type: 'BINARY' })
    sheet.tracks.push({ number, file: i, mode, indices, flags: [], pregap: dao ? 0 : 150, postgap: 0 })
  }
  return { sheet, files }
}

export async function readNeroLayout(source: ByteSource) {
  if (!Number.isSafeInteger(source.size) || source.size < 12) return invalid('missing footer')
  const tail = await source.read(source.size - 12, 12)
  const wideFooter = fourCC(tail) === 'NER5'
  if (!wideFooter && fourCC(tail, 4) !== 'NERO') return invalid('unrecognized footer')
  const footer = source.size - (wideFooter ? 12 : 8), metadata = offset(view(tail), wideFooter ? 4 : 8, wideFooter)
  const controls = new Map<number, number>()
  let sessionTracks: number | undefined, layout: Awaited<ReturnType<typeof readTable>> | undefined
  for (let at = metadata, chunks = 0; at <= footer - 8; chunks++) {
    if (chunks >= 4096) return invalid('too many metadata chunks')
    const header = await source.read(at, 8), id = fourCC(header), length = view(header).getUint32(4)
    at += 8
    if (length > footer - at) return invalid('incomplete metadata chunk')
    const start = at
    at += length
    if (id === 'END!') {
      if (length || !layout || (sessionTracks !== undefined && sessionTracks !== layout.sheet.tracks.length))
        return invalid('incomplete track table')
      for (const track of layout.sheet.tracks) {
        const control = controls.get(track.number) ?? 0
        if (control & 1) track.flags.push('PRE')
        if (control & 2) track.flags.push('DCP')
        if (control & 8) track.flags.push('4CH')
      }
      return layout
    }
    if (id === 'SINF') {
      if (sessionTracks !== undefined || length !== 4) return invalid('expected a single session')
      sessionTracks = view(await source.read(start, length)).getUint32(0)
      continue
    }
    if (id === 'CUEX' || id === 'CUES') {
      if (length % 8 || length > 8 * 10001) return invalid('invalid cue index table')
      // ADR=1 carries track control bits. Track numbers in the TOC use BCD.
      for (let pos = 0; pos < length;) {
        const count = Math.min(65536, length - pos), bytes = await source.read(start + pos, count)
        if (bytes.length !== count) return invalid('incomplete cue index table')
        for (let i = 0; i < bytes.length; i += 8) {
          const number = bytes[i + 1]!
          if ((bytes[i]! & 15) === 1 && bytes[i + 2] === 1 && number > 0 && number <= 0x99)
            controls.set((number >> 4) * 10 + (number & 15), bytes[i]! >> 4)
        }
        pos += count
      }
      continue
    }
    const format = tables.get(id)
    if (format) {
      if (layout) return invalid('expected one session track table')
      layout = await readTable(source, start, length, metadata, format)
    }
  }
  return invalid('missing end of track metadata')
}
