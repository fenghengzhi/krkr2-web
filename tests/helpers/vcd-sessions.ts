import { sessionMovieTracks, sessionPositions, type SessionFormat } from './disc-sessions.ts'
import type { vcdDiscInput } from './vcd-disc.ts'

type Movie = ReturnType<typeof vcdDiscInput>
const bcd = (value: number) => parseInt(String(value), 16)
function paired(bytes: Buffer, offset: number, value: number) {
  bytes.writeUInt32LE(value, offset)
  bytes.writeUInt32BE(value, offset + 4)
}

function record(name: string, lba: number, fileBytes?: number) {
  const data = Buffer.alloc((34 + name.length) & ~1)
  data[0] = data.length
  paired(data, 2, lba); paired(data, 10, fileBytes ?? 2048)
  data[25] = fileBytes === undefined ? 2 : 0
  data[28] = data[31] = 1; data[32] = name.length
  data.write(name, 33, 'ascii')
  return data
}

/** Reuse the hosted author's Form 2 bytes and XA directory attributes.
 * The two recordings, intervening CDDA, new ISO directory and TOC are
 * authored here. No parity or lead-in information is regenerated. */
export function vcdSessions(input: Movie, format: SessionFormat, split = true) {
  const { sectorBytes, manifest: { layout: { movie } } } = input,
    image = input.files.find(file => file.name.endsWith('.bin'))!.buffer,
    stride = format === 'DAOX' ? 2448 : sectorBytes,
    kept = split ? Math.floor(movie.sectors / 2) : movie.sectors, oldEnd = movie.extent + kept,
    { lba } = sessionPositions(oldEnd), tail = movie.sectors - kept, start = lba + 32,
    base = image.subarray(0, oldEnd * sectorBytes), update = Buffer.alloc((32 + tail) * sectorBytes)
  if (stride === 2448 && sectorBytes !== 2352) throw new Error('Expected a raw movie before adding subchannels')
  function sectorHeader(index: number) {
    const at = index * sectorBytes, frame = lba + index + 150
    if (sectorBytes === 2352) {
      update.fill(255, at + 1, at + 11)
      update.set([bcd(Math.floor(frame / 4500)), bcd(Math.floor(frame / 75) % 60), bcd(frame % 75), 2], at + 12)
    }
    return at + (sectorBytes === 2352 ? 16 : 0)
  }
  const blocks = Array.from({ length: 32 }, (_, i) => {
    const at = sectorHeader(i)
    update.set([0, 0, 8, 0, 0, 0, 8, 0], at)
    return update.subarray(at + 8, at + 2056)
  })
  const pvd = blocks[16]!, end = blocks[17]!
  pvd.set([1, 67, 68, 48, 48, 49, 1])
  pvd.write('APPEND_XA'.padEnd(32), 40)
  paired(pvd, 80, 32 + tail)
  pvd[120] = pvd[123] = pvd[124] = pvd[127] = pvd[881] = 1
  pvd.writeUInt16LE(2048, 128); pvd.writeUInt16BE(2048, 130)
  pvd.write('CD-XA001', 1024)
  const root = record('\0', lba + 20), marker = Buffer.from('second recording')
  root.copy(pvd, 156)
  end.set([255, 67, 68, 48, 48, 49, 1])
  Buffer.concat([root, record('\x01', lba + 20), record('MPEGAV', lba + 21), record('DISC.DAT;1', lba + 22, marker.length)]).copy(blocks[20]!)
  marker.copy(blocks[22]!)
  const section = (where: number, count: number, more: boolean) => {
    const entry = Buffer.from(movie.directoryRecordHex, 'hex')
    paired(entry, 2, where); paired(entry, 10, count * 2048)
    entry[25] = more ? 128 : 0
    return entry
  }
  const entries = [record('\0', lba + 21), record('\x01', lba + 20), section(movie.extent, kept, !!tail)]
  if (tail) entries.push(section(start, tail, false))
  Buffer.concat(entries).copy(blocks[21]!)
  image.copy(update, 32 * sectorBytes, oldEnd * sectorBytes, (movie.extent + movie.sectors) * sectorBytes)
  for (let i = 0; i < tail; i++) sectorHeader(i + 32)

  const physical = (main: Buffer) => {
    if (stride !== 2448) return main
    const out = Buffer.alloc(main.length / 2352 * stride, 0xab)
    for (let i = 0; i < main.length / 2352; i++) main.copy(out, i * stride, i * 2352, (i + 1) * 2352)
    return out
  }
  return { ...sessionMovieTracks(physical(base), physical(update), format, stride), kept, start, stride }
}

/** Single recording with an omitted TAO gap. The first table entry ends
 * 150 frames before INDEX 01 of the second. */
export function vcdNero(input: Movie) {
  const { sectorBytes, manifest: { layout } } = input, first = layout.tracks[1]!.index1,
    bin = input.files.find(file => file.name.endsWith('.bin'))!.buffer,
    volume = bin.subarray(0, (first - 150) * sectorBytes), movie = bin.subarray(first * sectorBytes)
  if (first < 175) throw new Error('Unexpected VCD track start')
  const table = Buffer.alloc(48), end = Buffer.alloc(16)
  table.write('ETNF'); table.writeUInt32BE(40, 4)
  table.writeUInt32BE(volume.length, 12)
  table.writeUInt32BE(volume.length, 28); table.writeUInt32BE(movie.length, 32)
  table.writeUInt32BE(first - 150, 40)
  for (const at of [16, 36]) table.writeUInt32BE(sectorBytes === 2336 ? 3 : 6, at)
  end.write('END!'); end.write('NERO', 8); end.writeUInt32BE(volume.length + movie.length, 12)
  return { name: 'Chapter.nrg', mimeType: 'application/octet-stream', buffer: Buffer.concat([volume, movie, table, end]) }
}
