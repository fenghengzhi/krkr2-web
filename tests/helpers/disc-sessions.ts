import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { referenceCdMask } from './clone-cd-game.ts'
import { legacyZip } from './legacy-zip-names.ts'
import { neroAudioFrames, neroAudioSample } from './nero-game.ts'

interface Image {
  mode: 'source' | 'bytecode'; baseBytes: number; baseSha256: string; audioLba: number
  leadOut: number; lba: number; bytes: number; sha256: string; readback: Record<string, string>
}
interface Manifest {
  commit: string; run: string; complete: boolean; kernelComplete: boolean; isoinfoComplete: boolean
  original: Record<string, string>; images: Image[]
  directories: { lba: number; listing: string[]; isoinfo: Record<string, string>; kernel: Record<string, string>
    descriptorSectors: number; descriptorSha256: string; originalSha256: string; isoinfoImageSha256: string
    isoinfoComplete: boolean; kernelComplete: boolean }[]
}

const file = (name: string, buffer: Buffer) => ({ name, buffer, mimeType: 'application/octet-stream' })
const hash = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex')
const bcd = (n: number) => Math.floor(n / 10) * 16 + n % 10

function load(binary: boolean) {
  const root = new URL('../../out/verification/disc-volumes/sessions/', import.meta.url),
    manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8')) as Manifest,
    mode = binary ? 'bytecode' : 'source', row = manifest.images.find(image => image.mode === mode),
    base = binary ? Buffer.alloc(0) : readFileSync(new URL('base.iso', root)),
    update = readFileSync(new URL(mode + '.iso', root)),
    template = '5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644'
  // The independent reader comparison requires both sets below. Keep the
  // game tests runnable on kernel-verified images if isoinfo omits a name.
  if (!manifest.kernelComplete || manifest.directories.length !== 3 || !row || manifest.images.length !== 2 ||
      (process.env.GITHUB_SHA && process.env.GITHUB_SHA !== manifest.commit) ||
      base.length !== row.baseBytes || hash(base) !== row.baseSha256 || update.length !== row.bytes ||
      hash(update) !== row.sha256 || manifest.original['DiscGame/data.xp3'] !== template ||
      row.readback['DiscGame/data.xp3'] !== template || !row.readback['DiscGame/patch.xp3'] ||
      row.readback['DiscGame/Press.tjs'] === manifest.original['DiscGame/Press.tjs'] ||
      row.audioLba !== base.length / 2048 + (binary ? 0 : 150) || row.leadOut !== row.audioLba + 300 ||
      row.lba !== row.leadOut + 11400)
    throw new Error('Missing or inconsistent independent multi-session disc readback')
  return { manifest, row, base, update, audio: sessionAudio() }
}

function sessionAudio() {
  const audio = Buffer.alloc(neroAudioFrames * 4)
  for (let i = 0; i < neroAudioFrames; i++) for (const channel of [0, 1])
    audio.writeInt16LE(neroAudioSample(i, channel), i * 4 + channel * 2)
  return audio
}

export function sessionPositions(baseBlocks: number) {
  const audioLba = baseBlocks + (baseBlocks ? 150 : 0), leadOut = audioLba + 300
  return { audioLba, leadOut, lba: leadOut + 11400 }
}

type Input = { row: ReturnType<typeof sessionPositions>; base: Buffer; audio: Buffer; update: Buffer; xaStride?: 2352 | 2336 | 2448 }
function rawTrack(bytes: Buffer, lba: number, mode: 1 | 2) {
  const output = Buffer.alloc(bytes.length / 2048 * 2352)
  for (let i = 0; i < bytes.length / 2048; i++) {
    const at = i * 2352, address = lba + i + 150
    output.fill(255, at + 1, at + 11)
    output.set([bcd(Math.floor(address / 4500)), bcd(Math.floor(address / 75) % 60), bcd(address % 75), mode], at + 12)
    if (mode === 2) output.set([0, 0, 8, 0, 0, 0, 8, 0], at + 16)
    bytes.copy(output, at + (mode === 1 ? 16 : 24), i * 2048, i * 2048 + 2048)
  }
  return output
}

/** Independent CCD writer. The IMG can contain the entire disc gap or
 * only the recorded sectors. No subchannels or error correction are made. */
function clone({ row, audio, base, update, xaStride }: Input, full: boolean, scrambled: boolean) {
  if (xaStride && xaStride !== 2352) throw new Error('Expected raw CCD sectors')
  const stride = xaStride ?? 2048, track = base.length ? 2 : 1, lead = row.lba + update.length / stride
  const data = (bytes: Buffer, lba: number, mode: 1 | 2) => {
    const output = xaStride ? Buffer.from(bytes) : rawTrack(bytes, lba, mode)
    if (scrambled) {
      const mask = referenceCdMask()
      for (let at = 12; at < output.length; at += 2352)
        for (let j = 0; j < mask.length; j++) output[at + j]! ^= mask[j]!
    }
    return output
  }
  const lines = ['[CloneCD]', 'Version=3', '[Disc]', 'Sessions=2', 'DataTracksScrambled=' + Number(scrambled)]
  let entry = 0
  const add = (session: number, point: number, control: number, lba: number) =>
    lines.push(`[Entry ${entry++}]`, 'Session=' + session, 'Point=' + point, 'Control=' + control, 'ADR=1', 'PLBA=' + lba)
  if (base.length) add(1, 1, 4, 0)
  add(1, track, 0, row.audioLba)
  add(1, 0xa2, 0, row.leadOut)
  add(2, track + 1, 4, row.lba)
  add(2, 0xa2, 4, lead)
  if (base.length) lines.push('[TRACK 1]', xaStride ? 'MODE=2' : 'MODE=1', 'INDEX 1=0')
  lines.push(`[TRACK ${track}]`, 'MODE=0')
  if (base.length) lines.push('INDEX 0=' + base.length / stride)
  lines.push('INDEX 1=' + row.audioLba, `[TRACK ${track + 1}]`, 'MODE=2',
    'INDEX 0=' + (full ? row.lba - 150 : 0), 'INDEX 1=' + (full ? row.lba : 150))
  const image = Buffer.concat([data(base, 0, 1), Buffer.alloc(base.length ? 150 * 2352 : 0), audio,
    Buffer.alloc((full ? row.lba - row.leadOut : 150) * 2352, 0xb3), data(update, row.lba, 2)])
  return [file('Append.ccd', Buffer.from(lines.join('\r\n') + '\r\n')), file('Append.img', image)]
}

function chunk(name: string, payload: Buffer) {
  const head = Buffer.alloc(8)
  head.write(name, 0, 'ascii'); head.writeUInt32BE(payload.length, 4)
  return Buffer.concat([head, payload])
}
export type NeroFormat = 'DAOX' | 'DAOI' | 'ETNF' | 'ETN2'
function nero({ row, audio, base, update, xaStride }: Input, format: NeroFormat) {
  const dataMode = xaStride === 2448 ? 17 : xaStride === 2336 ? 3 : xaStride === 2352 ? 6 : 0
  const wide = format === 'DAOX' || format === 'ETN2', dao = format.startsWith('D'),
    width = wide ? 8 : 4, size = dao ? 18 + 3 * width : wide ? 32 : 20,
    payloads: Buffer[] = [], blocks: Buffer[] = [], music = base.length ? 2 : 1
  let offset = 0
  const track = (number: number, lba: number, mode: number, bytes: Buffer) => {
    const stride = mode === 7 ? 2352 : xaStride ?? 2048, sectors = bytes.length / stride, begin = offset
    if (dao) { payloads.push(Buffer.alloc(150 * stride, 0xea)); offset += 150 * stride }
    const start = offset
    payloads.push(bytes); offset += bytes.length
    return { number, lba, mode, stride, sectors, begin, start, end: offset }
  }
  const first = [...(base.length ? [track(1, 0, dataMode, base)] : []), track(music, row.audioLba, 7, audio)]
  const last = [track(music + 1, row.lba, dataMode, update)]
  for (const tracks of [first, last]) {
    const count = tracks.length, table = Buffer.alloc((dao ? 22 : 0) + size * count), sinf = Buffer.alloc(4)
    const put = (at: number, value: number) => wide ? table.writeBigUInt64BE(BigInt(value), at) : table.writeUInt32BE(value, at)
    if (dao) {
      table.writeUInt32BE(table.length, 0)
      table[20] = tracks[0]!.number; table[21] = tracks[count - 1]!.number
      const cue = Buffer.alloc((2 * count + 2) * 8)
      const add = (index: number, ctl: number, number: number, point: number, lba: number) => {
        const at = index * 8, address = lba + 150
        cue.set([ctl, number, point], at)
        if (wide) cue.writeInt32BE(lba, at + 4)
        else cue.set([Math.floor(address / 4500), Math.floor(address / 75) % 60, address % 75], at + 5)
      }
      add(0, 0x41, 0, 0, tracks[0]!.lba - 150)
      for (const [i, t] of tracks.entries()) {
        const ctl = t.mode === 7 ? 0x01 : 0x41
        add(i * 2 + 1, ctl, bcd(t.number), 0, t.lba - 150)
        add(i * 2 + 2, ctl, bcd(t.number), 1, t.lba)
      }
      const end = tracks[count - 1]!
      add(2 * count + 1, 0x41, 0xaa, 1, end.lba + end.sectors)
      blocks.push(chunk(wide ? 'CUEX' : 'CUES', cue))
    }
    for (const [i, t] of tracks.entries()) {
      if (dao) {
        const at = 22 + i * size
        table.writeUInt16BE(t.stride, at + 12); table[at + 14] = t.mode
        put(at + 18, t.begin); put(at + 18 + width, t.start); put(at + 18 + 2 * width, t.end)
      } else {
        const at = i * size
        put(at, t.start); put(at + width, t.end - t.start)
        table.writeUInt32BE(t.mode, at + 2 * width)
        table.writeUInt32BE(t.lba - i * 150, at + 2 * width + 4)
      }
    }
    sinf.writeUInt32BE(count)
    blocks.push(chunk(format, table), chunk('SINF', sinf))
  }
  const footer = Buffer.alloc(wide ? 12 : 8)
  footer.write(wide ? 'NER5' : 'NERO')
  if (wide) footer.writeBigUInt64BE(BigInt(offset), 4)
  else footer.writeUInt32BE(offset, 4)
  return [file('Append.nrg', Buffer.concat([...payloads, ...blocks, chunk('END!', Buffer.alloc(0)), footer]))]
}

export type SessionFormat = NeroFormat | 'CCD' | 'full CCD'
function pack(data: Input, format: SessionFormat, zipped: boolean) {
  const tracks = format === 'CCD' || format === 'full CCD'
    ? clone(data, format === 'full CCD', format === 'CCD') : nero(data, format)
  const files = zipped ? [file('Sessions.zip', legacyZip(tracks.map(f => ({ name: f.name, bytes: f.buffer }))))] : tracks
  return { files, tracks, path: (zipped ? 'Sessions.zip>' : '') + tracks[0]!.name }
}

export function sessionTracks(base: Buffer, update: Buffer, format: SessionFormat, zipped = false) {
  const row = sessionPositions(base.length / 2048)
  return { row, ...pack({ row, base, update, audio: sessionAudio() }, format, zipped) }
}

export function sessionMovieTracks(base: Buffer, update: Buffer, format: SessionFormat, xaStride: 2352 | 2336 | 2448) {
  const row = sessionPositions(base.length / xaStride)
  return { row, ...pack({ row, base, update, audio: sessionAudio(), xaStride }, format, false) }
}

export function discSessions(binary: boolean, format: SessionFormat, zipped = false) {
  const data = load(binary)
  return { ...pack(data, format, zipped), row: data.row, audio: data.audio, marker: binary ? 'enhanced edition' : 'appended chapter',
    manifest: { ...data.manifest, format, zipped, scope: 'Hosted genisoimage sessions with Linux Joliet readback and separate isoinfo evidence, test-authored tracks and TOC' } }
}
