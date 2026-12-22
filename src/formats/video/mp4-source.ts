/** Structural Blob interface: the format layer also builds without DOM libs. */
export interface Mp4BlobSource {
  readonly size: number
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> }
}
export interface Mp4MetadataOptions {
  checkpoint?(): void | Promise<void>
  yieldControl?(): void | Promise<void>
  /** Incremental temporary-buffer charge before each allocation/read. The
   * caller releases its accumulated reservation in finally, including failure.
   * Parser objects/sample tables are separately bounded by their existing caps. */
  reserveMetadata?(bytes: number): void
}
/** Top-level boxes in file order. Media data and padding contribute just
 * their original 8/16-byte headers. Ownership moves with the open request. */
export type Mp4Metadata = Uint8Array<ArrayBuffer>[]
export interface Mp4Patch { offset: number; bytes: Uint8Array<ArrayBuffer> }
export const mp4MetadataByteLimit = 64 * 1024 * 1024

export interface Mp4EditEntry {
  segment_duration: number | bigint
  media_time: number | bigint
  media_rate_integer: number
  media_rate_fraction: number
}
export interface OpenFragmentEdit {
  /** Time before the track starts, in movie ticks. */
  delay: number
  /** Decoder preroll to discard, in media ticks. */
  start: number
}

/** An offset-only edit spans all subsequent fragments of a finite file.
 * FFmpeg mov_write_edts_tag can precede it with one empty edit. Do not
 * infer the extent of a timed clip, dwell, repeat or other edit sequence. */
export function openFragmentEdit(edits?: readonly Mp4EditEntry[]): OpenFragmentEdit | undefined {
  if (!edits || !edits.length || edits.length > 2 ||
      edits.some(edit => edit.media_rate_integer !== 1 || edit.media_rate_fraction !== 0)) return
  const tail = edits[edits.length - 1]!, start = Number(tail.media_time)
  if (Number(tail.segment_duration) !== 0 || !Number.isSafeInteger(start) || start < 0) return
  if (edits.length === 1) return { start, delay: 0 }
  const lead = edits[0]!, delay = Number(lead.segment_duration)
  if (Number(lead.media_time) !== -1 || !Number.isSafeInteger(delay) || delay <= 0) return
  return { start, delay }
}
export const mp4TimelineStarts = ['ftyp', 'moov', 'free', 'skip', 'wide', 'mdat']
export const mp4SelectionStarts = ['ftyp', 'moov', 'mdat', 'styp', 'moof', 'mfra', 'sidx', 'pdin', 'pssh', 'uuid', 'free', 'skip', 'wide']
const padding = ['free', 'skip', 'wide']
interface Part { start: number; bytes: Uint8Array<ArrayBuffer>; view: DataView; padding: boolean }

export async function cooperateMp4(options: Mp4MetadataOptions): Promise<void> {
  await options.checkpoint?.()
  await options.yieldControl?.()
  await options.checkpoint?.()
}
export const mp4Tag = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))

/** Reuse the same immutable inventory for every track choice. The selector
 * can only read the available ranges and always gets private, writable bytes.
 * Validate the layout before retaining anything on the playback side. */
export function mp4MetadataSource(size: number, boxes: Mp4Metadata): Mp4BlobSource & { retainedBytes: number } {
  if (!Number.isSafeInteger(size) || size < 8 || !Array.isArray(boxes) || !boxes.length || boxes.length > 100000)
    throw new Error('Invalid MP4 metadata inventory')
  const parts = new Map<number, Uint8Array<ArrayBuffer>>()
  let start = 0, retainedBytes = 0
  for (const bytes of boxes) {
    if (!(bytes instanceof Uint8Array) || !(bytes.buffer instanceof ArrayBuffer) ||
        bytes.byteLength !== bytes.buffer.byteLength || bytes.length < 8 ||
        bytes.length > mp4MetadataByteLimit - retainedBytes)
      throw new Error('Invalid MP4 metadata buffer')
    const view = new DataView(bytes.buffer), kind = mp4Tag(bytes, 4), small = view.getUint32(0),
      header = small === 1 ? 16 : 8
    if (bytes.length < header) throw new Error('Truncated MP4 metadata header')
    const length = small === 1 ? Number(view.getBigUint64(8)) : small || size - start
    if (!Number.isSafeInteger(length) || length < header || length > size - start ||
        bytes.length !== (kind === 'mdat' || padding.includes(kind) ? header : length))
      throw new Error('Invalid MP4 metadata extent')
    parts.set(start, bytes)
    retainedBytes += bytes.length
    start += length
  }
  if (start !== size) throw new Error('Incomplete MP4 metadata inventory')
  return { size, retainedBytes,
    // readMp4Blob requests the header and then the whole box at the same
    // offset. Never synthesize or attempt to read missing media bytes.
    slice(at = 0, end = size) {
      const bytes = parts.get(at)
      if (!bytes || !Number.isSafeInteger(end) || end <= at || end - at > bytes.length)
        throw new Error('MP4 selection requested a missing range')
      return { async arrayBuffer() { return bytes.slice(0, end - at).buffer } }
    } }
}

/** Metadata at original file offsets. Missing ranges are deliberately not
 * readable: a parser regression must not silently replace media with zeroes. */
export class Mp4Data {
  private cached = 0
  private readonly writes: Array<{ start: number; end: number; part: Part }> = []
  constructor(readonly length: number, private readonly parts: Part[],
    readonly contiguous?: Uint8Array<ArrayBuffer>) {}
  static owned(bytes: Uint8Array<ArrayBuffer>): Mp4Data {
    return new Mp4Data(bytes.length, [{ start: 0, bytes, view: new DataView(bytes.buffer), padding: false }], bytes)
  }
  private part(at: number, length: number): Part {
    if (!Number.isSafeInteger(at) || !Number.isSafeInteger(length) || at < 0 || length < 0 ||
        at > this.length || length > this.length - at) throw new Error('MP4 metadata read is outside the file')
    let part = this.parts[this.cached]
    if (!part || at < part.start || at + length > part.start + part.bytes.length) {
      let low = 0, high = this.parts.length
      while (low < high) {
        const mid = (low + high) >>> 1
        if (this.parts[mid]!.start <= at) low = mid + 1
        else high = mid
      }
      this.cached = low - 1
      part = this.parts[this.cached]
    }
    if (!part || at < part.start || at + length > part.start + part.bytes.length)
      throw new Error('MP4 parser requested unloaded media or padding bytes')
    return part
  }
  getUint8(at: number): number { const p = this.part(at, 1); return p.view.getUint8(at - p.start) }
  getUint16(at: number): number { const p = this.part(at, 2); return p.view.getUint16(at - p.start) }
  getUint32(at: number): number { const p = this.part(at, 4); return p.view.getUint32(at - p.start) }
  getInt32(at: number): number { const p = this.part(at, 4); return p.view.getInt32(at - p.start) }
  getBigUint64(at: number): bigint { const p = this.part(at, 8); return p.view.getBigUint64(at - p.start) }
  tag(at: number): string { const p = this.part(at, 4); return mp4Tag(p.bytes, at - p.start) }
  set(bytes: readonly number[], at: number): void {
    const part = this.part(at, bytes.length)
    part.bytes.set(bytes, at - part.start)
    if (!this.contiguous) this.writes.push({ start: at, end: at + bytes.length, part })
  }
  setUint16(at: number, value: number): void { this.set([value >>> 8 & 255, value & 255], at) }
  /** Shift fields inside one loaded metadata box without allocating another
   * copy. Both the source and the destination must be in the same part. */
  move(start: number, end: number, to: number): void {
    if (end <= start) return
    const length = end - start, left = Math.min(start, to),
      part = this.part(left, Math.max(start, to) + length - left)
    part.bytes.copyWithin(to - part.start, start - part.start, end - part.start)
    if (!this.contiguous) this.writes.push({ start: to, end: to + length, part })
  }
  /** Called after timeline parsing has finished. The caller can transfer
   * these original buffers. Synthetic padding used for MP4Box is separate. */
  metadata(): Mp4Metadata {
    if (this.contiguous || this.writes.length) throw new Error('Expected unmodified sparse MP4 data')
    return this.parts.map(part => part.bytes)
  }
  patches(): Mp4Patch[] {
    const spans: Array<{ start: number; end: number; part: Part }> = []
    for (const write of this.writes.sort((a, b) => a.start - b.start)) {
      const previous = spans.at(-1)
      // Coalesce nearby fields, never span an unloaded mdat/padding extent.
      if (previous?.part === write.part && write.start - previous.end <= 4096)
        previous.end = Math.max(previous.end, write.end)
      else spans.push({ ...write })
    }
    return spans.map(({ start, end, part }) => ({ offset: start,
      bytes: part.bytes.subarray(start - part.start, end - part.start) }))
  }
  async appendTo(append: (buffer: ArrayBuffer & { fileStart: number; usedBytes: number }) => unknown,
    options: Mp4MetadataOptions): Promise<void> {
    let count = 0, work = 0
    for (const part of this.parts) {
      await options.checkpoint?.()
      work += part.bytes.length
      if (++count % 128 === 0 || work >= 1024 * 1024) {
        await options.yieldControl?.()
        await options.checkpoint?.()
        work = 0
      }
      let bytes = part.bytes
      if (part.padding) {
        // MP4Box 2.4.1 can skip sparse mdat but not incomplete free/skip/wide.
        // Present only this header as discardable media to its metadata parser;
        // actual source kind/extent and sample validation remain unchanged.
        bytes = Uint8Array.from(bytes)
        bytes.set([109, 100, 97, 116], 4)
      }
      append(Object.assign(bytes.buffer, { fileStart: part.start, usedBytes: 0 }))
    }
    await options.checkpoint?.()
  }
}

/** Read top-level metadata only, including tail moov and 64-bit box extents.
 * mdat and known padding retain just their 8/16-byte headers. */
export async function readMp4Blob(source: Mp4BlobSource, starts: readonly string[],
  options: Mp4MetadataOptions = {}): Promise<Mp4Data | undefined> {
  const length = source.size
  if (!Number.isSafeInteger(length) || length < 0) throw new Error('Invalid MP4 Blob size')
  await options.checkpoint?.()
  if (length < 8) return
  let charged = 0, reads = 0, work = 0
  const reserve = (bytes: number) => {
    if (bytes > mp4MetadataByteLimit - charged) throw new Error('MP4 metadata exceeds the 64 MiB budget')
    options.reserveMetadata?.(bytes)
    charged += bytes
  }, read = async (at: number, length: number): Promise<Uint8Array<ArrayBuffer>> => {
    await options.checkpoint?.()
    work += length
    if (++reads % 128 === 0 || work >= 1024 * 1024) {
      await options.yieldControl?.()
      await options.checkpoint?.()
      work = 0
    }
    reserve(length)
    const buffer = await source.slice(at, at + length).arrayBuffer()
    await options.checkpoint?.()
    if (buffer.byteLength !== length) throw new Error('Truncated MP4 Blob range')
    return new Uint8Array(buffer)
  }
  const parts: Part[] = []
  let boxes = 0
  for (let at = 0; at < length;) {
    if (++boxes > 100000) throw new Error('MP4 box budget exceeded')
    if (length - at < 8) throw new Error('Truncated MP4 box header')
    let bytes = await read(at, 8), view = new DataView(bytes.buffer), size = view.getUint32(0), header = 8
    const kind = mp4Tag(bytes, 4)
    if (at === 0 && !starts.includes(kind)) return
    if (size === 1) {
      if (length - at < 16) throw new Error('Truncated extended MP4 box')
      bytes = await read(at, 16); view = new DataView(bytes.buffer)
      const extended = view.getBigUint64(8)
      if (extended > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('MP4 box size exceeds safe integer range')
      size = Number(extended); header = 16
    } else if (size === 0) size = length - at
    if (size < header || size > length - at) throw new Error('Truncated MP4 box extent')
    const skip = kind === 'mdat' || padding.includes(kind)
    if (!skip && size > header) { bytes = await read(at, size); view = new DataView(bytes.buffer) }
    // Synthetic padding headers used by appendTo are included before any
    // parser work so they cannot bypass the total metadata buffer budget.
    if (padding.includes(kind)) reserve(header)
    parts.push({ start: at, bytes, view, padding: padding.includes(kind) })
    at += size
  }
  // Header conversion has already been charged; avoid charging it a second
  // time when appendTo actually makes its private 8/16-byte copy.
  return new Mp4Data(length, parts)
}
