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

export function silentFragmentSize(samples: number): number {
  if (!Number.isSafeInteger(samples) || samples < 1 || samples > 48000 * 10)
    throw new Error('Invalid MP4 silent tail length')
  return 104 + 10 * Math.ceil(samples / 1024)
}

/** One raw AAC channel pair with a common long window, zero scale factor
 * bands on both channels, no spectral data, and the end element. Keep
 * all original access units, including the last short one, byte-exact. */
export function silentFragment(tail: SilentAudioTail): Uint8Array<ArrayBuffer> {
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
