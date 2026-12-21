import { decodeUtf8 } from '../text/utf8.ts'
import { cueLimits, parseCue, type CueSheet, type CueTrack } from './cue.ts'
import { audioView, pcmSourceLimits, type PcmSourceContext } from './pcm-source.ts'

// RFC 9639 §8.7, including the mandatory lead-out. The size bound is
// independent of album length, pictures and any adjacent metadata blocks.
const headerBytes = 396, trackBytes = 36, indexBytes = 12
export const maxFlacCdSheet = headerBytes + 100 * trackBytes + 99 * 100 * indexBytes
const invalid = (reason: string): never => { throw new Error('Invalid FLAC CD cuesheet: ' + reason) }

/** Track offsets count samples from the stream start. Index offsets are
 * relative to the first index of their own track. The physical lead-in
 * precedes the stored audio and must never be added to playback positions. */
export function parseFlacCdSheet(data: Uint8Array, samples: number, name: string): CueSheet {
  if (data.length < headerBytes || data.length > maxFlacCdSheet) return invalid('block size')
  if (!Number.isSafeInteger(samples) || samples <= 0 || samples % 588) return invalid('incomplete CD sector')
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const frame = (at: number) => {
    const value = view.getBigUint64(at)
    if (value > BigInt(samples) || value % 588n) return invalid('sample offset')
    return Number(value / 588n)
  }
  const leadIn = view.getBigUint64(128), count = data[395]!
  if (data[136] !== 0x80 || data.subarray(137, 395).some(byte => byte))
    return invalid('expected a CD-DA sheet with zero reserved bits')
  if (leadIn < 88200n || leadIn % 588n) return invalid('lead-in')
  if (count < 2 || count > 100) return invalid('track count')
  const tracks: CueTrack[] = [], numbers = new Set<number>()
  let at = headerBytes, previous = -1
  for (let trackIndex = 0; trackIndex < count; trackIndex++) {
    if (at + trackBytes > data.length) return invalid('truncated track')
    const start = frame(at), number = data[at + 8]!, flags = data[at + 21]!, points = data[at + 35]!
    if (flags & 63 || data.subarray(at + 22, at + 35).some(byte => byte)) return invalid('reserved track bits')
    if (start <= previous) return invalid('overlapping tracks')
    at += trackBytes
    if (trackIndex === count - 1) {
      if (number !== 170 || points || at !== data.length || start * 588 !== samples)
        return invalid('lead-out does not match the stream')
      return { files: [{ name, type: 'FLAC' }], tracks, leadOut: start }
    }
    if (number < 1 || number > 99 || numbers.has(number)) return invalid('track number')
    numbers.add(number)
    if (flags & 128) return invalid('non-audio track')
    if (points < 1 || points > 100 || at + points * indexBytes > data.length)
      return invalid('invalid index count or truncated indices')
    const indices = new Map<number, number>()
    const first = data[at + 8]!
    if (first > 1) return invalid('first index must be 00 or 01')
    for (let i = 0; i < points; i++, at += indexBytes) {
      const relative = frame(at), index = data[at + 8]!, position = start + relative
      if (index !== first + i || index > 99 || data[at + 9] || data[at + 10] || data[at + 11])
        return invalid('index numbering or reserved bits')
      if ((!i && relative !== 0) || position <= previous || position * 588 >= samples)
        return invalid('index outside its track')
      indices.set(index, position)
      previous = position
    }
    if (!indices.has(1)) return invalid('missing INDEX 01')
    tracks.push({ number, file: 0, mode: 'AUDIO', pregap: 0, postgap: 0, indices,
      flags: flags & 64 ? ['PRE'] : [] })
  }
  return invalid('missing lead-out')
}

// RFC 9639 §8.6 uses little-endian lengths, unlike the binary CD table.
// Retain only a small window over unrelated tags (which can include art).
export async function flacCueTag(context: PcmSourceContext, start: number, length: number): Promise<string | undefined> {
  const end = start + length
  let windowAt = start, bytes: Uint8Array = new Uint8Array(), at = start
  const peek = async (count: number) => {
    if (count > end - at) return invalid('truncated comment')
    if (at + count > windowAt + bytes.length) {
      windowAt = at
      bytes = await context.read(at, Math.min(end - at, 4096))
    }
    return bytes.subarray(at - windowAt, at - windowAt + count)
  }
  const integer = async () => {
    const size = audioView(await peek(4)).getUint32(0, true)
    at += 4
    return size
  }
  const vendor = await integer()
  at += vendor
  const fields = await integer()
  if (fields > 32768 || fields > (end - at) / 4) return invalid('comment count')
  let text: string | undefined
  for (let i = 0; i < fields; i++) {
    if (i && i % 256 === 0) await context.checkpoint()
    const size = await integer()
    if (size > end - at) return invalid('comment size')
    if (size >= 9 && String.fromCharCode(...await peek(9)).toUpperCase() === 'CUESHEET=') {
      if (text !== undefined || size - 9 > cueLimits.bytes) return invalid('duplicate or oversized CUESHEET tag')
      const data = new Uint8Array(size - 9)
      for (let pos = 0; pos < data.length; pos += pcmSourceLimits.readBytes) {
        const count = Math.min(data.length - pos, pcmSourceLimits.readBytes)
        data.set(await context.read(at + 9 + pos, count), pos)
      }
      const decoder = decodeUtf8(data, () => invalid('CUESHEET tag must be UTF-8'))
      let part = decoder.next()
      while (!part.done) {
        await context.checkpoint()
        part = decoder.next()
      }
      text = part.value.replace(/^\ufeff/, '')
    }
    at += size
  }
  if (at !== end) return invalid('unexpected comment trailer')
  return text
}

export function taggedFlacDisc(text: string, name: string, samples: number, rate: number): CueSheet {
  // Some rippers omit FILE entirely. A stored name often refers to the
  // original .wav; it is descriptive and never resolved as another resource.
  const sheet = parseCue(/^[ \t]*FILE\s/im.test(text) ? text : 'FILE "album.flac" FLAC\n' + text)
  if (sheet.files.length !== 1 || !['WAVE', 'FLAC'].includes(sheet.files[0]!.type))
    return invalid('expected one audio image in the CUESHEET tag')
  let previous = -1
  for (const track of sheet.tracks) {
    if (track.mode !== 'AUDIO' || track.flags.some(flag => !['PRE', 'DCP', 'SCMS'].includes(flag)))
      return invalid('unsupported track in the CUESHEET tag')
    for (const frame of track.indices.values()) {
      if (frame <= previous || Math.floor(frame * rate / 75) >= samples) return invalid('index outside tagged track')
      previous = frame
    }
  }
  return { files: [{ name, type: 'FLAC' }], tracks: sheet.tracks }
}
