import type { Mp4Data } from './mp4-source.ts'

interface Extent { body: number; end: number }
interface Duration { offset: number; width: number; ticks: number }

/** Only use AAC-LC with an explicit stereo configuration, a 48 kHz
 * sample clock and ordinary 1024-sample frames. Unknown extensions,
 * SBR, a program configuration element or another profile stay native. */
export function stereoAac48k(view: Mp4Data, entry: Extent, esds: Extent): boolean {
  if (view.getUint16(entry.body + 16) !== 2 || view.getUint32(entry.body + 24) !== 48000 * 65536 ||
      esds.end - esds.body < 4 || view.getUint32(esds.body)) return false
  const descriptor = (start: number, end: number, tag: number) => {
    if (start >= end || view.getUint8(start++) !== tag) return
    let size = 0
    for (let i = 0; i < 4 && start < end; i++) {
      const value = view.getUint8(start++)
      size = size * 128 + (value & 127)
      if (!(value & 128)) return size <= end - start ? { body: start, end: start + size } : undefined
    }
  }
  const stream = descriptor(esds.body + 4, esds.end, 3)
  if (!stream || stream.end - stream.body < 3 || view.getUint8(stream.body + 2) & 0xe0) return false
  const config = descriptor(stream.body + 3, stream.end, 4)
  if (!config || config.end - config.body < 13 || view.getUint8(config.body) !== 0x40 ||
      view.getUint8(config.body + 1) !== 0x15) return false
  const specific = descriptor(config.body + 13, config.end, 5)
  if (!specific || specific.end - specific.body < 2 || view.getUint16(specific.body) !== 0x1190) return false
  return specific.end - specific.body === 2 || (specific.end - specific.body === 5 &&
    view.getUint16(specific.body + 2) === 0x56e5 && view.getUint8(specific.body + 4) === 0)
}

export interface SilentAudioTail {
  /** Decoder-only append before the original random access footer. */
  offset: number
  track: number
  sequence: number
  decodeTime: number
  samples: number
  audioEnd: number
  /** Raw audio endpoint in seconds, including the discarded first packet. */
  untrimmedAudioEnd: number
  pictureStart: number
  durations: Duration[]
}

interface BoxExtent extends Extent { start: number }
export interface AudioFragmentClock extends Duration { indexed?: number }
export interface SilentAudioOpening {
  track: number
  delay: number
  pictureStart: number
  samples: number
  skipEnd: number
  movieEnd: number
  untrimmedAudioEnd: number
  fields: Duration[]
}

/** Build a decoder-only opening for an AAC track which begins with an
 * empty edit. The movie clock rounds that edit down, so require an exact
 * origin from every first-sample seek entry and both track endpoints.
 * Keep the entire input packet graph at its original file offsets. */
export function silentAudioOpening(input: {
  track: number; movie: BoxExtent; spare: BoxExtent; edits: BoxExtent
  movieScale: number; delay: number; pictureDelay: number
  media: Duration; end: number; clocks: Iterable<AudioFragmentClock>
}): SilentAudioOpening | undefined {
  const { movie, spare, edits, media, end, delay, movieScale } = input
  const gap = media.ticks - end
  if (!Number.isSafeInteger(gap) || gap <= 0 || gap > 480000 || Math.floor(gap * movieScale / 48000) !== delay ||
      (gap + 1024) * movieScale !== input.pictureDelay * 48000) return
  // Use complete access units, then discard only their extra leading
  // samples. A short unit in the middle can overlap the original voice.
  const samples = Math.ceil(gap / 1024) * 1024, trim = samples - gap
  if (samples > 480000) return
  const size = silentFragmentSize(samples)
  if (movie.body !== movie.start + 8 || spare.body !== spare.start + 8 || edits.body !== edits.start + 8 ||
      spare.end - spare.body < size || edits.end - edits.start < 44) return
  const fits = (width: number, value: number) =>
    Number.isSafeInteger(value) && (width === 8 || (width === 4 && value < 0xffffffff))
  if (!fits(media.width, end + samples)) return
  const fields: Duration[] = []
  for (const clock of input.clocks) {
    if (clock.indexed !== clock.ticks + gap || !fits(clock.width, clock.ticks + samples)) return
    fields.push({ offset: clock.offset, width: clock.width, ticks: clock.ticks + samples })
  }
  if (!fields.length) return
  fields.push({ ...media, ticks: end + samples })
  const word = (offset: number, ticks: number) => fields.push({ offset, width: 4, ticks })
  // Shrink a discarded trak (already marked free) and moov by exactly
  // the new fragment's length. Original moof/mdat and tfra stay put.
  word(movie.start, movie.end - movie.start - size)
  word(spare.start, spare.end - spare.start - size)
  // Replace the two-entry edit with one open playback entry and a free
  // sibling, retaining exactly the original track box extent.
  const at = edits.start
  word(at, 36)
  word(at + 8, 28)
  word(at + 12, 0x656c7374) // elst
  word(at + 16, 0)
  word(at + 20, 1)
  word(at + 24, 0)
  word(at + 28, trim)
  word(at + 32, 0x10000)
  word(at + 36, edits.end - at - 36)
  word(at + 40, 0x66726565) // free
  fields.sort((a, b) => a.offset - b.offset)
  return { track: input.track, delay: delay / movieScale, pictureStart: input.pictureDelay / movieScale,
    samples, skipEnd: spare.end, movieEnd: movie.end, untrimmedAudioEnd: (end + samples) / 48000, fields }
}

export function silentFragmentSize(samples: number): number {
  if (!Number.isSafeInteger(samples) || samples < 1 || samples > 48000 * 10)
    throw new Error('Invalid MP4 silent fragment length')
  return 104 + 10 * Math.ceil(samples / 1024)
}

/** One raw AAC channel pair with a common long window, zero scale factor
 * bands on both channels, no spectral data, and the end element. Keep
 * all original access units, including the last short one, byte-exact. */
export function silentFragment(tail: Pick<SilentAudioTail, 'samples' | 'track' | 'sequence' | 'decodeTime'>): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(silentFragmentSize(tail.samples)), view = new DataView(bytes.buffer)
  const count = Math.ceil(tail.samples / 1024), moof = 96 + 4 * count
  let at = 0
  const word = (value: number) => { view.setUint32(at, value); at += 4 }
  const box = (size: number, name: string) => {
    word(size)
    for (const letter of name) bytes[at++] = letter.charCodeAt(0)
  }
  box(moof, 'moof')
  box(16, 'mfhd'); word(0); word(tail.sequence)
  box(moof - 24, 'traf')
  box(24, 'tfhd'); word(0x020030); word(tail.track); word(6); word(0x02000000)
  box(20, 'tfdt'); word(0x01000000); view.setBigUint64(at, BigInt(tail.decodeTime)); at += 8
  box(20 + 4 * count, 'trun'); word(0x101); word(count); word(moof + 8)
  for (let i = 0; i < count; i++) word(Math.min(1024, tail.samples - i * 1024))
  box(8 + 6 * count, 'mdat')
  for (let i = 0; i < count; i++, at += 6) bytes.set([0x21, 0x10, 0x04, 0x60, 0x8c, 0x1c], at)
  return bytes
}
