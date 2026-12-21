import type { FLACDecoder } from '@wasm-audio-decoders/flac'
import { emptyLoops } from '../../engine/ports/audio.ts'
import type { ByteSource } from '../../engine/ports/storage.ts'
import type { CueSheet } from './cue.ts'
import { flacCueTag, maxFlacCdSheet, parseFlacCdSheet, taggedFlacDisc } from './flac-cuesheet.ts'
import { flacSpeakerMask } from './flac-comments.ts'
import { audioTag, audioView, OwnedPcmSource, PcmSourceContext, pcmSourceLimits, type PcmSource, type PcmSourceOptions } from './pcm-source.ts'

interface Point { offset: number; position: number }
interface Layout {
  samples: number; rate: number; channels: number; bits: number
  maxBlock: number; frameBytes: number; prefix: Uint8Array; points: Point[]
  speakerMask?: number
  disc?: CueSheet
}
interface Header { position: number; samples: number; length: number }
interface Frame extends Header { offset: number; end: number; bytes: Uint8Array }
const maxFrameBytes = 65535 * 8, maxPoints = 8192
const crcTable = (bits: number, polynomial: number): Uint16Array => Uint16Array.from({ length: 256 }, (_, byte) => {
  let crc = byte << (bits - 8)
  for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ ((crc & (1 << (bits - 1))) ? polynomial : 0)
  return crc & ((1 << bits) - 1)
})
const crc8 = crcTable(8, 7), crc16 = crcTable(16, 0x8005)

/** RFC 9639 9.1: the coded number is an integer, not Unicode text. In
 * particular variable-block sample numbers retain all 36 bits on long discs. */
function header(bytes: Uint8Array, at: number, format: Layout): Header | undefined {
  const start = at
  if (bytes.length - at < 6 || bytes[at++] !== 255 || (bytes[at] !== 248 && bytes[at] !== 249)) return
  const variable = bytes[at++]! & 1, blockCode = bytes[at]! >>> 4, rateCode = bytes[at++]! & 15,
    assignment = bytes[at]! >>> 4, bitsCode = (bytes[at]! >>> 1) & 7
  if (bytes[at++]! & 1 || !blockCode || rateCode === 15 || assignment > 10 || bitsCode === 3) return
  const channels = assignment < 8 ? assignment + 1 : 2,
    bits = [format.bits, 8, 12, 0, 16, 20, 24, 32][bitsCode]!
  if (channels !== format.channels || bits !== format.bits) return
  const lead = bytes[at++]!
  let number = lead, length = 1
  if (lead >= 128) {
    let mask = 128
    while (lead & mask) { length++; mask >>>= 1 }
    length--
    if (length < 2 || length > (variable ? 7 : 6) || bytes.length - at < length) return
    number = lead & (127 >>> length)
    for (let i = 1; i < length; i++) {
      const byte = bytes[at++]!
      if ((byte & 192) !== 128) return
      number = number * 64 + (byte & 63)
    }
    if (number < (length === 2 ? 128 : 2 ** (5 * length - 4)) || number >= 2 ** (variable ? 36 : 31)) return
  }
  let samples = blockCode === 1 ? 192 : blockCode < 6 ? 576 * 2 ** (blockCode - 2) : 2 ** blockCode,
    rate = [format.rate, 88200, 176400, 192000, 8000, 16000, 22050, 24000, 32000, 44100, 48000, 96000][rateCode]
  if (blockCode === 6) samples = bytes[at++]! + 1
  else if (blockCode === 7) samples = bytes[at++]! * 256 + bytes[at++]! + 1
  if (rateCode === 12) rate = bytes[at++]! * 1000
  else if (rateCode >= 13) rate = (bytes[at++]! * 256 + bytes[at++]!) * (rateCode === 14 ? 10 : 1)
  if (at >= bytes.length || rate !== format.rate || samples > format.maxBlock) return
  let crc = 0
  for (let i = start; i < at; i++) crc = crc8[crc ^ bytes[i]!]!
  if (crc !== bytes[at++]) return
  const position = variable ? number : number * format.maxBlock
  if (!Number.isSafeInteger(position) || (format.samples && position + samples > format.samples)) return
  return { position, samples, length: at - start }
}

/** Sliding encoded window, grown only when a complete frame needs more data.
 * Unknown STREAMINFO frame sizes do not turn every short frame into a 1 MiB
 * read/copy. Consumed prefixes are moved only when reclaiming buffer space. */
class FlacInput {
  private buffer: Uint8Array
  private at = 0
  private length = 0
  private readonly capacity: number
  constructor(readonly context: PcmSourceContext, readonly layout: Layout) {
    this.capacity = layout.frameBytes * 2 + 16
    this.buffer = new Uint8Array(Math.min(16384, this.capacity))
  }
  private async window(offset: number, wanted: number): Promise<Uint8Array> {
    if (offset < this.at || offset > this.at + this.length) { this.at = offset; this.length = 0 }
    let skip = offset - this.at
    while (this.length - skip < wanted) {
      if (skip && this.buffer.length - this.length < Math.min(16384, wanted - (this.length - skip))) {
        this.buffer.copyWithin(0, skip, this.length)
        this.length -= skip; this.at = offset; skip = 0
      }
      if (this.buffer.length - skip < wanted) {
        const grown = new Uint8Array(Math.min(this.capacity, Math.max(wanted, this.buffer.length * 2)))
        grown.set(this.buffer.subarray(0, this.length)); this.buffer = grown
      }
      const take = Math.min(pcmSourceLimits.readBytes, this.buffer.length - this.length,
        this.context.source.size - this.at - this.length)
      if (!take) break
      const bytes = await this.context.read(this.at + this.length, take)
      this.buffer.set(bytes, this.length); this.length += bytes.length
    }
    return this.buffer.subarray(skip, this.length)
  }
  async frame(offset: number, search = false): Promise<Frame | undefined> {
    const maximum = Math.min(this.capacity, this.context.source.size - offset)
    let wanted = Math.min(16384, maximum)
    for (;;) {
      const bytes = await this.window(offset, wanted), count = bytes.length
      await this.context.checkpoint()
      for (let start = 0; start < (search ? count - 5 : Math.min(count, 1)); start++) {
        if ((start & 8191) === 0) await this.context.checkpoint()
        const found = header(bytes, start, this.layout)
        if (!found) continue
        let crc = 0
        const limit = Math.min(count, start + this.layout.frameBytes)
        for (let end = start; end < limit;) {
          crc = ((crc << 8) ^ crc16[(crc >>> 8) ^ bytes[end++]!]!) & 65535
          if (end < start + found.length + 2 || crc) continue
          const final = offset + end === this.context.source.size,
            next = final ? undefined : header(bytes, end, this.layout)
          if (final || (next && next.position === found.position + found.samples))
            return { ...found, offset: offset + start, end: offset + end, bytes: bytes.slice(start, end) }
        }
        if (!search) break
      }
      if (count >= maximum) break
      wanted = Math.min(maximum, Math.max(wanted * 2, count + 16384))
    }
    if (!search) throw new Error('FLAC frame does not match its header, checksum or following sample position')
  }
  clear(): void { this.buffer = new Uint8Array(); this.length = 0 }
}

/** RFC 9639 8: open reads STREAMINFO and optional sparse SEEKTABLE entries;
 * it never reads cover art, padding, or decodes a complete song to find length. */
async function metadata(context: PcmSourceContext, discName?: string): Promise<Layout | undefined> {
  if (context.source.size < 4 || audioTag(await context.read(0, 4), 0) !== 'fLaC') return
  let at = 4, last = false, format: Layout | undefined, blocks = 0, sawPoints = false
  let cuesheet: Uint8Array | undefined, comments: { start: number; size: number } | undefined, duplicateComments = false
  while (!last) {
    if (++blocks > 4096 || context.source.size - at < 4) throw new Error('FLAC metadata is incomplete or exceeds its block budget')
    const block = await context.read(at, 4), type = block[0]! & 127,
      size = block[1]! * 65536 + block[2]! * 256 + block[3]!
    last = !!(block[0]! & 128); at += 4
    if (type === 127 || size > context.source.size - at || (!format && type !== 0)) throw new Error('Invalid FLAC metadata block')
    if (type === 0) {
      if (format || size !== 34) throw new Error('Invalid FLAC STREAMINFO')
      const bytes = await context.read(at, size), view = audioView(bytes),
        minBlock = view.getUint16(0), maxBlock = view.getUint16(2),
        maxFrame = bytes[7]! * 65536 + bytes[8]! * 256 + bytes[9]!,
        rate = bytes[10]! * 4096 + bytes[11]! * 16 + (bytes[12]! >>> 4),
        channels = ((bytes[12]! >>> 1) & 7) + 1, bits = ((bytes[12]! & 1) << 4) + (bytes[13]! >>> 4) + 1,
        samples = (bytes[13]! & 15) * 4294967296 + view.getUint32(14)
      if (minBlock < 16 || maxBlock < minBlock || maxFrame > maxFrameBytes || rate < 1000 || rate > 384000 ||
          ![8, 16, 24, 32].includes(bits)) throw new Error('Unsupported FLAC stream format or frame budget')
      const prefix = new Uint8Array(42)
      prefix.set([102, 76, 97, 67, 128, 0, 0, 34]); prefix.set(bytes, 8)
      format = { samples, rate, channels, bits, maxBlock, frameBytes: maxFrame || maxFrameBytes, prefix, points: [] }
    } else if (type === 4) {
      if (comments && discName !== undefined) throw new Error('Duplicate FLAC comment block')
      if (comments) duplicateComments = true
      comments = { start: at, size }
    } else if (type === 5 && discName !== undefined) {
      if (cuesheet || size > maxFlacCdSheet) throw new Error('Duplicate or oversized FLAC CD cuesheet')
      cuesheet = new Uint8Array(size)
      for (let part = 0; part < size; part += pcmSourceLimits.readBytes) {
        const length = Math.min(pcmSourceLimits.readBytes, size - part)
        cuesheet.set(await context.read(at + part, length), part)
      }
    } else if (type === 3) {
      if (sawPoints || size % 18) throw new Error('Invalid FLAC SEEKTABLE')
      sawPoints = true
      const total = size / 18, stride = Math.max(1, Math.ceil(total / (maxPoints - 1)))
      let previous = -1, previousOffset = -1, placeholder = false
      for (let part = 0; part < size; part += 65520) {
        const bytes = await context.read(at + part, Math.min(65520, size - part)), view = audioView(bytes)
        for (let i = 0; i < bytes.length; i += 18) {
          const sample = view.getBigUint64(i), offset = view.getBigUint64(i + 8), count = view.getUint16(i + 16)
          if (sample === 0xffffffffffffffffn) { placeholder = true; continue }
          if (placeholder || sample > BigInt(Number.MAX_SAFE_INTEGER) || offset > BigInt(Number.MAX_SAFE_INTEGER) ||
              Number(sample) <= previous || Number(offset) <= previousOffset || !count || count > format!.maxBlock ||
              (format!.samples && Number(sample) >= format!.samples)) throw new Error('Invalid FLAC seek point')
          previous = Number(sample); previousOffset = Number(offset)
          if (((part + i) / 18) % stride === 0) format!.points.push({ position: previous, offset: previousOffset })
        }
      }
    }
    at += size
  }
  // Prefer the actual binary table. Never reinterpret a broken table as
  // another pressing merely because a textual tag also happens to exist.
  const tag = discName !== undefined && !cuesheet && comments
    ? await flacCueTag(context, comments.start, comments.size) : undefined
  // Reading the disc table and opening a playable extent are independent.
  // An external CUE still honors the FLAC's speakers, never its track list.
  if (discName === undefined && comments && !duplicateComments)
    format!.speakerMask = await flacSpeakerMask(context, comments.start, comments.size)
  if (discName !== undefined && !cuesheet && tag === undefined)
    throw new Error('Expected a FLAC disc with an embedded CD cuesheet')
  if (cuesheet && (format!.rate !== 44100 || format!.channels !== 2 || format!.bits !== 16))
    throw new Error('Expected 44.1 kHz 16-bit stereo audio for a FLAC CD-DA cuesheet')
  for (const point of format!.points) {
    if (point.offset >= context.source.size - at) throw new Error('FLAC seek point is outside its audio frames')
    point.offset += at
  }
  if (!format!.points.length || format!.points[0]!.position !== 0) format!.points.unshift({ offset: at, position: 0 })
  if (!format!.samples && at < context.source.size) {
    const input = new FlacInput(context, format!)
    // With both sizes missing, the maximum legal frame is a poor estimate
    // of the actual final packet. Probe a short suffix first. If it begins
    // inside the final packet, expand backwards to the original search bound.
    const end = context.source.size, bound = Math.min(end - at, format!.frameBytes * 2 + 16)
    let span = Math.min(16384, bound), frame = await input.frame(end - span, true)
    while (!frame && span < bound) {
      span = Math.min(bound, span * 2)
      frame = await input.frame(end - span, true)
    }
    if (!frame) throw new Error('FLAC has no final audio frame')
    while (frame.end < context.source.size) frame = (await input.frame(frame.end))!
    format!.samples = frame.position + frame.samples
    input.clear()
  }
  if (format!.samples && at === context.source.size) throw new Error('FLAC has no audio frames')
  if (discName !== undefined && cuesheet) format!.disc = parseFlacCdSheet(cuesheet, format!.samples, discName)
  else if (discName !== undefined && tag !== undefined) format!.disc = taggedFlacDisc(tag, discName, format!.samples, format!.rate)
  return format
}

/** Read only the table of contents for an explicitly selected FLAC disc.
 * An external CUE continues to supply its own indices for the same audio. */
export async function readFlacDisc(source: ByteSource, name: string, options: PcmSourceOptions = {}): Promise<CueSheet> {
  const context = new PcmSourceContext(source, options)
  try {
    const layout = await metadata(context, name)
    context.assertOpen()
    if (!layout?.disc) throw new Error('Expected a FLAC disc with an embedded CD cuesheet')
    return layout.disc
  } finally { context.close() }
}

export async function openFlacPcmSource(context: PcmSourceContext): Promise<PcmSource | undefined> {
  const layout = await metadata(context)
  return layout && new FlacPcmSource(context, layout)
}

class FlacPcmSource extends OwnedPcmSource {
  private readonly input: FlacInput
  private decoder?: FLACDecoder
  private decoderEnd = -1
  private block?: { frame: Frame; data: Float32Array[] }
  constructor(context: PcmSourceContext, private readonly layout: Layout) {
    const speakerMask = layout.speakerMask ??
      (layout.channels > 2 ? [0, 0, 0, 7, 0x33, 0x37, 0x3f, 0x70f, 0x63f][layout.channels] : undefined)
    super({ sampleRate: layout.rate, sampleCount: layout.samples, channels: layout.channels,
      bits: 32, pcmEncoding: 'f32', loops: emptyLoops(),
      ...(speakerMask === undefined ? {} : { speakerMask }),
    }, context)
    this.input = new FlacInput(context, layout)
  }
  private async find(position: number): Promise<Frame> {
    const { points } = this.layout
    let index = 0
    while (index + 1 < points.length && points[index + 1]!.position <= position) index++
    let low = points[index]!.offset, high = points[index + 1]?.offset ?? this.context.source.size
    const first = (await this.input.frame(low))!
    if (first.position !== points[index]!.position) throw new Error('FLAC seek table disagrees with its audio frame')
    if (position < first.position + first.samples) return first
    low = first.end
    // Frame sample numbers make a bytewise binary search independent of bitrate
    // and of an optional seek table. Only complete CRC-checked frames are used.
    while (high - low > this.layout.frameBytes * 2 + 16) {
      const middle = low + Math.floor((high - low) / 2), frame = await this.input.frame(middle, true)
      if (!frame || frame.position > position) high = middle
      else if (position < frame.position + frame.samples) return frame
      else low = frame.end
    }
    for (;;) {
      const frame = (await this.input.frame(low))!
      if (frame.position > position) throw new Error('FLAC seek point skipped the requested sample')
      if (position < frame.position + frame.samples) return frame
      low = frame.end
    }
  }
  private async decode(frame: Frame): Promise<Float32Array[]> {
    if (!this.decoder) {
      const { FLACDecoder: Decoder } = await import('@wasm-audio-decoders/flac')
      this.context.assertOpen()
      const decoder = new Decoder()
      await decoder.ready
      this.decoder = decoder
      this.context.assertOpen()
    }
    if (this.decoderEnd !== frame.offset) {
      if (this.decoderEnd >= 0) await this.decoder.reset()
      this.context.assertOpen()
      const metadata = await this.decoder.decodeFrames([this.layout.prefix])
      this.context.assertOpen()
      if (metadata.errors.length || metadata.samplesDecoded) throw new Error('FLAC decoder rejected STREAMINFO')
    }
    this.context.assertOpen()
    const decoded = await this.decoder.decodeFrames([frame.bytes])
    this.context.assertOpen()
    if (decoded.errors.length) throw new Error('FLAC decode failed: ' + decoded.errors[0]!.message)
    if (decoded.samplesDecoded !== frame.samples || decoded.sampleRate !== this.layout.rate || decoded.bitDepth !== this.layout.bits ||
        decoded.channelData.length !== this.layout.channels || decoded.channelData.some((plane) => plane.length !== frame.samples))
      throw new Error('FLAC decoder output disagrees with its frame header')
    // This pinned wrapper divides integer PCM by 2^(bits-1)-1 (C write_cb).
    // Recover the exact 8/16/24-bit integer before the repository's power-of-two
    // normalization; its 32-bit divisor already rounds to 2^31 as float32.
    if (this.layout.bits < 32) {
      const scale = 2 ** (this.layout.bits - 1)
      for (const plane of decoded.channelData) for (let i = 0; i < plane.length; i++)
        plane[i] = Math.round(plane[i]! * (scale - 1)) / scale
    }
    this.decoderEnd = frame.end
    return decoded.channelData
  }
  protected async readFrames(position: number, frames: number): Promise<Float32Array[]> {
    const output = Array.from({ length: this.info.channels }, () => new Float32Array(frames))
    for (let written = 0; written < frames;) {
      await this.context.checkpoint()
      const wanted = position + written
      if (!this.block || wanted < this.block.frame.position || wanted >= this.block.frame.position + this.block.frame.samples) {
        const frame = this.block && wanted === this.block.frame.position + this.block.frame.samples
          ? (await this.input.frame(this.block.frame.end))! : await this.find(wanted)
        this.block = { frame, data: await this.decode(frame) }
      }
      const skip = wanted - this.block.frame.position, count = Math.min(frames - written, this.block.frame.samples - skip)
      for (let channel = 0; channel < output.length; channel++)
        output[channel]!.set(this.block.data[channel]!.subarray(skip, skip + count), written)
      written += count
    }
    return output
  }
  protected async dispose(): Promise<void> { this.decoder?.free(); this.decoder = undefined; this.block = undefined; this.input.clear() }
}
