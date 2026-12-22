import { Mp4Data, mp4Tag, mp4SelectionStarts, readMp4Blob, cooperateMp4, openFragmentEdit,
  type OpenFragmentEdit, type Mp4EditEntry,
  type Mp4BlobSource, type Mp4MetadataOptions, type Mp4Patch } from './mp4-source.ts'
import { checkChapterList, checkTimedTextEntry, checkTrackKind } from './mp4-text.ts'
import { silentAudioOpening, stereoAac48k, type AudioFragmentClock, type SilentAudioOpening, type SilentAudioTail } from './mp4-silence.ts'
export type { Mp4BlobSource, Mp4MetadataOptions, Mp4Patch } from './mp4-source.ts'

export interface SelectedMp4Audio {
  bytes: Uint8Array
  /** Original file counts; the returned file contains only the selected audio. */
  audioStreams: number
  videoStreams: number
  selectedTrackId: number
}
export interface Mp4AudioSelectionOptions extends Mp4MetadataOptions {
  /** Preserve authored track flags and alternate groups when correcting
   * fragment addresses or durations with no alternate track to enable. */
  preserveTrackHeaders?: boolean
  /** Complete finite-file fragment headers which declare duration zero.
   * Never changes packet timestamps, payloads or an existing nonzero duration. */
  completeFragmentDurations?: boolean
}
export interface Mp4TrackSelection {
  /** Omitted categories remain intact. Indices refer to the original file. */
  audio?: number
  video?: number
}
/** A finite, fragment-only selection for which every duration field was
 * originally zero. Offsets refer to the selected file, including Blob views. */
export interface CompletedFragmentDuration {
  readonly seconds: number
  readonly headerSeconds: number
  /** Video end plus a second copy of a confirmed opening composition delay. */
  readonly repeatedOffsetEnd?: number
  /** Unedited video media length, only for a verified preroll-only edit
   * whose video reaches the end of the entire selected presentation. */
  readonly encodedVideoSeconds?: number
  /** A longer soundtrack ends exactly at the unedited picture endpoint.
   * Restoring zero headers here can lose the only index for the audio tail. */
  readonly audioTailMatchesVideo?: true
  /** Encoded audio length when the edit removes exactly the first packet
   * and only that packet extends the apparent duration beyond the movie. */
  readonly untrimmedAudioEnd?: number
  /** Both selected tracks start late. A decoder whose duration is relative
   * to the first audio PTS can use an absolute end in its private mdhd. */
  readonly delayedAudio?: { readonly delay: number; readonly offset: number; readonly ticks: number }
  /** A decoder can limit seeking to the overlap of the selected tracks.
   * This plan is inert until the browser reports that exact interval. */
  readonly silentTail?: SilentAudioTail
  /** A delayed language may clamp an otherwise addressable paused zero.
   * Apply only to the private decoder for that particular handoff. */
  readonly silentOpening?: SilentAudioOpening
  /** Optional decoder view of the selected file. Applying this patch adds
   * a fragment duration inside unused mvex space without moving any box. */
  readonly fragmentHeader?: Mp4Patch
  readonly fields: readonly { offset: number; width: number }[]
}
export interface SelectedMp4Tracks {
  bytes: Uint8Array
  audioStreams: number
  videoStreams: number
  selectedAudioTrackId?: number
  selectedVideoTrackId?: number
  completedDuration?: CompletedFragmentDuration
}
export interface SelectedMp4BlobTracks extends Omit<SelectedMp4Tracks, 'bytes'> {
  size: number
  /** Original offsets, sorted/nonoverlapping; compose with source Blob.slice.
   * Views own only loaded metadata, never mdat payload. */
  patches: Mp4Patch[]
}
interface Box { kind: string; start: number; body: number; end: number }
interface Track {
  id: number; handler: string; box: Box; header: Box; alternate: number; descriptions: number; samples: number; regularSamples: number
  mediaHeader: Box; timescale: number; editDuration?: number; openEdit?: OpenFragmentEdit; editBox?: Box; durationComputable: boolean
  end: number; decodeEnd: number; firstPresentation: number; firstPacketDuration?: number
}
interface FragmentTrack { box: Box; id: number; runs: number[]; ordinal: number; firstTime?: number }
interface TrackDefaults { description: number; duration: number; size: number; flags: number }
interface Field { at: number; value: number; width: number }
interface Insertion extends Field { remove: number }
const MAX_BOXES = 100000, MAX_SAMPLES = 1000000, MAX_BYTES = 64 * 1024 * 1024
const padding = ['free', 'skip', 'wide']

function fragmentHeader(space: Box, ticks: bigint): Mp4Patch {
  // A 20-byte mehd v1 and a new free header. The remaining free payload
  // stays in place, as do all retained defaults and fragment addresses.
  const bytes = new Uint8Array(28), view = new DataView(bytes.buffer)
  view.setUint32(0, 20)
  bytes.set([109, 101, 104, 100, 1], 4) // mehd, version 1
  view.setBigUint64(12, ticks)
  view.setUint32(20, space.end - space.start - 20)
  bytes.set([102, 114, 101, 101], 24) // free
  return { offset: space.start, bytes }
}

/** FFmpeg stores the original, zero-clipped PTS in tfra, but normalizes
 * tfdt to the first DTS. Resolve a missing ordinal only when one clock
 * explains every recovered first-sample entry in the track's index. */
function indexClock(track: Track, movieTimescale: number) {
  const edit = track.openEdit
  let mediaClock = true, editedClock = !!edit, initialPts: bigint | undefined
  return (first: number, time: number) => {
    mediaClock &&= time === first
    if (edit && editedClock) {
      if (!edit.delay) editedClock = Math.max(0, first - edit.start) === time
      else {
        // A leading empty edit is rounded down in movie ticks. Derive
        // the exact media-tick shift from the index once and keep it
        // fixed. A per-entry rounding tolerance could hide a bad seek.
        const pts = BigInt(time) - BigInt(first) + BigInt(edit.start)
        initialPts ??= pts
        editedClock = pts === initialPts && pts > 0n &&
          pts * BigInt(movieTimescale) / BigInt(track.timescale) === BigInt(edit.delay)
      }
    }
    return mediaClock || editedClock
  }
}

/** The four optional words follow the track ID and optional absolute
 * base in flag order. Omit a word only if every sample keeps the
 * same effective value (including the first sample of each run). */
function fragmentDefaults(view: Mp4Data, tfhd: Box, defaults: TrackDefaults, needed: number) {
  const header = view.getUint32(tfhd.body)
  const fields: { bit: number; at: number; value: number; redundant: boolean }[] = []
  let at = tfhd.body + 8 + (header & 1 ? 8 : 0)
  for (const [bit, fallback] of [
    [2, defaults.description], [8, defaults.duration], [16, defaults.size], [32, defaults.flags],
  ] as const) {
    if (!(header & bit)) continue
    const value = view.getUint32(at)
    // An explicit size of zero establishes a known end. A zero trex size
    // alone cannot do that, even when the numeric values match.
    const identical = value === fallback && (bit !== 16 || value !== 0)
    fields.push({ bit, at, value, redundant: identical || !(needed & bit) })
    at += 4
  }
  return fields
}

function shortClock(view: Mp4Data, clock: Box) {
  return view.getUint8(clock.body) === 1 && view.getUint32(clock.body + 4) === 0
}

type PreviousSpace = { traf: Box; tfdt: Box } | { traf: Box; tfhd: Box; at: number; bit: number }

/** Resolve inherited addresses before dropping any traf. A shift can borrow
 * from the immediately preceding track only if it has no shifts of its own.
 * All moves are disjoint and keep moof, mdat and random access targets fixed. */
function rebaseFragment(view: Mp4Data, writes: Field[], insertions: Insertion[], layout: {
  moof: Box; traf: Box; tfhd: Box; tfdt: Box; first: Box; items: Box[]; discarded?: Box
  defaults: TrackDefaults; needed: number; repeatedFlags?: { box: Box; bit: number; at: number }
  previousSpace?: PreviousSpace; following?: Box
  base: number; retainedBase?: number; offsets: { field: number; position: number }[]
}): void {
  const { moof, traf, tfhd, tfdt, first, items, discarded, base, retainedBase, offsets } = layout
  const fits = (offset: number) => offset >= -0x80000000 && offset <= 0x7fffffff
  const implicit = !(view.getUint32(first.body) & 1)
  const relative = (!implicit || fits(base - moof.start)) && offsets.every(run => fits(run.position - moof.start))
  let header = view.getUint32(tfhd.body)
  const resize = (box: Box, delta: number) => {
    const extended = box.body - box.start === 16
    writes.push({ at: box.start + (extended ? 8 : 0), width: extended ? 8 : 4, value: box.end - box.start + delta })
  }
  if (!relative || implicit) {
    const width = relative ? 4 : 8, target = relative ? first : tfhd
    const spare = items.find(box => padding.includes(box.kind) && box.end - box.body >= width)
    let remove: number, firstFlags = view.getUint8(first.body + 3)
    const shorten = (clock: Box) => {
      // A 64-bit tfdt with a zero high word has an exact version-0 encoding.
      resize(clock, -4)
      writes.push({ at: clock.body, width: 1, value: 0 })
      return clock.body + 4
    }
    if (spare) {
      resize(spare, -width)
      remove = spare.end - width
    } else if (width === 4 && shortClock(view, tfdt)) {
      remove = shorten(tfdt)
    } else if (discarded) {
      // This box will become free. Its payload can shrink even for a long
      // presentation whose decode time still needs all 64 bits.
      resize(discarded, -width)
      resize(traf, width)
      remove = discarded.end - width
    } else {
      const fields = fragmentDefaults(view, tfhd, layout.defaults, layout.needed)
      const spareWords = fields.filter(field => field.redundant)
      // A distant packet cannot be reached by a signed 32-bit displacement.
      // Two optional words (even nonadjacent) can be repacked into one
      // absolute base. Read all original values before planning the writes.
      if (!relative && spareWords.length >= 2) {
        const mask = spareWords[0]!.bit | spareWords[1]!.bit
        writes.push({ at: tfhd.body, width: 4, value: (header ^ mask) | 1 },
          { at: tfhd.body + 8, width: 8, value: base })
        let at = tfhd.body + 16
        for (const field of fields) if (!(mask & field.bit)) {
          writes.push({ at, width: 4, value: field.value })
          at += 4
        }
        return
      }
      const redundant = !relative ? undefined : spareWords.length
        ? { box: tfhd, ...spareWords[0]! } : layout.repeatedFlags
      if (redundant) {
        remove = redundant.at
        if (redundant.box === first) {
          // Replace first_sample_flags directly with the offset.
          firstFlags ^= redundant.bit
        } else {
          resize(redundant.box, -4)
          if (redundant.box === tfhd) header ^= redundant.bit
          else {
            const at = redundant.box.body + 3
            writes.push({ at, width: 1, value: view.getUint8(at) ^ redundant.bit })
          }
        }
      } else if (relative && layout.previousSpace) {
        const donor = layout.previousSpace
        if ('tfdt' in donor) remove = shorten(donor.tfdt)
        else {
          // Keep any moof-relative base flag written for the preceding
          // picture. This write changes only the low optional-field byte.
          const at = donor.tfhd.body + 3
          writes.push({ at, width: 1, value: view.getUint8(at) ^ donor.bit })
          resize(donor.tfhd, -4)
          remove = donor.at
        }
        resize(donor.traf, -4)
        resize(traf, 4)
      } else if (layout.following && padding.includes(layout.following.kind) &&
          layout.following.end - layout.following.body >= width) {
        // Grow into the next moof child, leaving its header and any other
        // tracks intact. A padding box is used only by its left neighbour.
        resize(layout.following, -width)
        resize(traf, width)
        remove = layout.following.end - width
      } else {
        if (base !== retainedBase) throw new Error('Cannot preserve MP4 inherited fragment base')
        return // No room. The retained chain is still valid.
      }
    }
    const field = { at: target.body + 8, width, value: relative ? base - moof.start : base }
    if (field.at === remove) writes.push(field)
    else {
      resize(target, width)
      insertions.push({ remove, ...field })
    }
    if (!relative) {
      writes.push({ at: tfhd.body, width: 4, value: header | 1 })
      return
    }
    writes.push({ at: first.body + 3, width: 1, value: firstFlags | 1 })
  }
  writes.push({ at: tfhd.body, width: 4, value: header | 0x020000 })
  if (moof.start !== base) for (const { field, position } of offsets)
    writes.push({ at: field, value: position - moof.start, width: 4 })
}

/** Select self-contained MP4 audio/video tracks without relocating media bytes.
 * Field layouts: gpac/mp4box.js v2.4.1 src/boxes/{tkhd,tfhd,trun,trex,tfra,sidx}.ts.
 * Fragment addressing follows ISO BMFF and FFmpeg 5.1.9 mov_read_tfhd/trun.
 * Inherited bases are resolved before removing tracks; retained run offsets
 * are rebased without moving payloads or changing sample clocks.
 */
export async function selectMp4Tracks(input: Uint8Array, selection: Mp4TrackSelection,
  options: Mp4AudioSelectionOptions = {}): Promise<SelectedMp4Tracks | undefined> {
  const choice = { audio: selection.audio, video: selection.video }
  validateSelection(choice)
  if (input.length < 8 || !mp4SelectionStarts.includes(mp4Tag(input, 4))) return
  if (input.length > MAX_BYTES) throw new Error('MP4 track selection exceeds the 64 MiB input budget')
  // Snapshot before the dynamic parser import can yield to the caller.
  const data = Mp4Data.owned(Uint8Array.from(input)), selected = await selectTracks(data, choice, options)
  return { bytes: data.contiguous!, ...selected }
}

export async function selectMp4TracksBlob(source: Mp4BlobSource, selection: Mp4TrackSelection,
  options: Mp4AudioSelectionOptions = {}): Promise<SelectedMp4BlobTracks | undefined> {
  // Capture caller-owned choice fields before any range read can suspend.
  const choice = { audio: selection.audio, video: selection.video }
  validateSelection(choice)
  const data = await readMp4Blob(source, mp4SelectionStarts, options)
  if (!data) return
  const selected = await selectTracks(data, choice, options)
  await options.checkpoint?.()
  return { size: data.length, patches: data.patches(), ...selected }
}

function validateSelection(selection: Mp4TrackSelection): void {
  const audioIndex = selection.audio, videoIndex = selection.video
  for (const [kind, index] of [['audio', audioIndex], ['video', videoIndex]] as const)
    if (index !== undefined && (!Number.isSafeInteger(index) || index < 0))
      throw new Error(`MP4 ${kind} index must be a non-negative safe integer`)
}

async function selectTracks(bytes: Mp4Data, selection: Mp4TrackSelection,
  options: Mp4AudioSelectionOptions): Promise<Omit<SelectedMp4Tracks, 'bytes'>> {
  const audioIndex = selection.audio, videoIndex = selection.video,
    tag = (source: Mp4Data, at: number) => source.tag(at), view = bytes,
    cooperate = () => cooperateMp4(options)
  let boxCount = 0, tableSamples = 0
  const need = (box: Box, at: number, length: number) => {
    if (!Number.isSafeInteger(length) || length < 0 || at < box.body || at > box.end || length > box.end - at)
      throw new Error(`Truncated MP4 ${box.kind} box`)
  }
  const exact = (box: Box, at: number) => {
    if (at !== box.end) throw new Error(`Invalid MP4 ${box.kind} box length`)
  }
  const list = (start: number, end: number): Box[] => {
    const result: Box[] = []
    for (let at = start; at < end;) {
      if (++boxCount > MAX_BOXES) throw new Error('MP4 box budget exceeded')
      if (end - at < 8) throw new Error('Truncated MP4 box header')
      let size = view.getUint32(at), header = 8
      if (size === 1) {
        if (end - at < 16) throw new Error('Truncated extended MP4 box')
        const extended = view.getBigUint64(at + 8)
        if (extended > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('MP4 box size exceeds safe integer range')
        size = Number(extended); header = 16
      } else if (size === 0) size = end - at
      if (size < header || size > end - at) throw new Error('Truncated MP4 box extent')
      result.push({ kind: tag(bytes, at + 4), start: at, body: at + header, end: at + size })
      at += size
    }
    return result
  }
  const children = (box: Box, allowed: string[]) => {
    const items = list(box.body, box.end)
    for (const item of items)
      if (![...allowed, ...padding].includes(item.kind))
        throw new Error(`Unsupported MP4 ${item.kind} box in ${box.kind}`)
    return items
  }
  const one = (items: Box[], kind: string, required = true): Box | undefined => {
    const found = items.filter((item) => item.kind === kind)
    if (found.length > 1 || (required && found.length !== 1)) throw new Error(`Invalid MP4 ${kind} box count`)
    return found[0]
  }
  const full = (box: Box, versions = [0], mask = 0) => {
    need(box, box.body, 4)
    const version = bytes.getUint8(box.body), flags = view.getUint32(box.body) & 0xffffff
    if (!versions.includes(version) || (flags & ~mask)) throw new Error(`Unsupported MP4 ${box.kind} version or flags`)
    return { version, flags }
  }
  const count = (box: Box, at: number, width: number, limit = MAX_SAMPLES) => {
    need(box, at, 4)
    const entries = view.getUint32(at)
    if (entries > limit) throw new Error(`MP4 ${box.kind} entry budget exceeded`)
    need(box, at + 4, entries * width)
    exact(box, at + 4 + entries * width)
    return entries
  }
  const u64 = (box: Box, at: number) => {
    need(box, at, 8)
    const value = view.getBigUint64(at)
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`MP4 ${box.kind} offset exceeds safe integer range`)
    return Number(value)
  }
  const metadata = (box: Box, track = false) => {
    const items = children(box, track ? ['meta', 'name', 'kind'] : ['meta', 'chpl'])
    if (!track) one(items, 'chpl', false)
    for (const meta of items) {
      if (padding.includes(meta.kind)) continue
      if (meta.kind === 'chpl') {
        checkChapterList(bytes, meta, full(meta, [0, 1]).version)
        continue
      }
      // FFmpeg writes the literal UTF-8 track title without a box header
      // inside name. It does not participate in selecting a stream.
      if (meta.kind === 'name') continue
      full(meta)
      if (meta.kind === 'kind') { checkTrackKind(bytes, meta); continue }
      for (const item of list(meta.body + 4, meta.end)) {
        if (padding.includes(item.kind)) continue
        if (item.kind === 'hdlr') { full(item); need(item, item.body, 24); continue }
        if (item.kind !== 'ilst') throw new Error(`Unsupported MP4 metadata box ${item.kind}`)
        for (const tag of list(item.body, item.end)) for (const field of children(tag, ['data', 'mean', 'name'])) {
          if (padding.includes(field.kind)) continue
          full(field, [0], field.kind === 'data' ? 0xffffff : 0)
          need(field, field.body, field.kind === 'data' ? 8 : 4)
        }
      }
    }
  }
  const free: Box[] = [], writes: Field[] = [], insertions: Insertion[] = []
  await cooperate()
  const top = list(0, bytes.length)
  const topStarts = new Set(top.map((box) => box.start)), topEnds = new Set(top.map((box) => box.end))
  const media = top.filter((box) => box.kind === 'mdat')
  const validateSample = (offset: number, size: number, dts: number, cts: number, duration: number) => {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(size) || size < 0 ||
        !Number.isSafeInteger(cts) || !Number.isSafeInteger(dts) || !Number.isSafeInteger(duration) || duration < 0 ||
        !Number.isSafeInteger(dts + duration) || !Number.isSafeInteger(cts + duration))
      throw new Error('Invalid MP4 sample extent or timestamp')
    let low = 0, high = media.length
    while (low < high) { const mid = (low + high) >>> 1; if (media[mid]!.body <= offset) low = mid + 1; else high = mid }
    const data = media[low - 1]
    if (!data || offset > data.end || size > data.end - offset) throw new Error('MP4 sample is outside media data')
  }
  for (const box of top)
    if (!['ftyp', 'styp', 'moov', 'mdat', 'moof', 'mfra', 'sidx', ...padding].includes(box.kind))
      throw new Error(`Unsupported MP4 top-level ${box.kind} box`)
  const ftyp = one(top, 'ftyp')!, moov = one(top, 'moov')!
  for (const box of top.filter((item) => item.kind === 'ftyp' || item.kind === 'styp')) {
    need(box, box.body, 8)
    if ((box.end - box.body) % 4) throw new Error('Invalid MP4 brand table')
    if (box.end - box.body > 8 + 256 * 4) throw new Error('MP4 compatible brand budget exceeded')
  }
  const brands = [tag(bytes, ftyp.body)]
  for (let at = ftyp.body + 8; at < ftyp.end; at += 4) brands.push(tag(bytes, at))
  if (!brands.some((brand) => ['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'M4A ', 'dash', 'cmfc'].includes(brand)))
    throw new Error('Unsupported MP4 file brand')
  const movie = children(moov, ['mvhd', 'trak', 'mvex', 'udta'])
  for (const box of movie.filter((item) => item.kind === 'udta')) metadata(box)
  const mvhd = one(movie, 'mvhd')!, mvhdVersion = full(mvhd, [0, 1]).version
  need(mvhd, mvhd.body, mvhdVersion ? 112 : 100)
  exact(mvhd, mvhd.body + (mvhdVersion ? 112 : 100))
  const movieTimescale = view.getUint32(mvhd.body + (mvhdVersion ? 20 : 12))
  if (!movieTimescale) throw new Error('MP4 movie timescale must be positive')
  const tracks: Track[] = [], ids = new Set<number>()
  const chapterTracks = new Set<number>(), chapterReferences = new Set<number>(), stereo48 = new Set<number>()
  for (const box of movie.filter((item) => item.kind === 'trak')) {
    await cooperate()
    if (tracks.length >= 256) throw new Error('MP4 track budget exceeded')
    const track = children(box, ['tkhd', 'mdia', 'edts', 'udta', 'tref']), header = one(track, 'tkhd')!, version = full(header, [0, 1], 0xf).version
    for (const box of track.filter((item) => item.kind === 'udta')) metadata(box, true)
    need(header, header.body, version ? 96 : 84)
    exact(header, header.body + (version ? 96 : 84))
    const id = view.getUint32(header.body + (version ? 20 : 12))
    if (!id || ids.has(id)) throw new Error('MP4 track IDs must be nonzero and unique')
    ids.add(id)
    const mdia = children(one(track, 'mdia')!, ['mdhd', 'hdlr', 'minf'])
    const mdhd = one(mdia, 'mdhd')!, mediaVersion = full(mdhd, [0, 1]).version
    need(mdhd, mdhd.body, mediaVersion ? 36 : 24)
    exact(mdhd, mdhd.body + (mediaVersion ? 36 : 24))
    const timescale = view.getUint32(mdhd.body + (mediaVersion ? 20 : 12))
    if (!timescale) throw new Error('MP4 media timescale must be positive')
    const hdlr = one(mdia, 'hdlr')!
    full(hdlr); need(hdlr, hdlr.body, 24)
    const handler = tag(bytes, hdlr.body + 8), text = ['sbtl', 'subt', 'text'].includes(handler)
    if (handler !== 'soun' && handler !== 'vide' && !text) throw new Error(`Unsupported MP4 track handler ${handler}`)
    const edit = one(track, 'edts', false)
    let editDuration: number | undefined, openEdit: OpenFragmentEdit | undefined, durationComputable = true
    if (edit) {
      const elst = one(children(edit, ['elst']), 'elst')!, editVersion = full(elst, [0, 1]).version
      const edits = count(elst, elst.body + 4, editVersion ? 20 : 12, 4096)
      const entries: Mp4EditEntry[] = []
      let unspecified = false
      if (edits) editDuration = 0
      for (let i = 0; i < edits; i++) {
        const at = elst.body + 8 + i * (editVersion ? 20 : 12),
          duration = editVersion ? view.getBigUint64(at) : BigInt(view.getUint32(at)),
          rawTime = editVersion ? view.getBigUint64(at + 8) : BigInt(view.getInt32(at + 4)),
          mediaTime = editVersion ? BigInt.asIntN(64, rawTime) : rawTime,
          rate = view.getUint32(at + (editVersion ? 16 : 8))
        if (edits <= 2) entries.push({ segment_duration: duration, media_time: mediaTime,
          media_rate_integer: rate >> 16, media_rate_fraction: rate & 0xffff })
        if (duration === 0n) unspecified = true
        if (duration > BigInt(Number.MAX_SAFE_INTEGER) ||
            mediaTime < -1n || mediaTime > BigInt(Number.MAX_SAFE_INTEGER) || rate !== 0x10000)
          durationComputable = false
        editDuration = (editDuration ?? 0) + Number(duration)
        if (!Number.isSafeInteger(editDuration)) durationComputable = false
      }
      openEdit = openFragmentEdit(entries)
      // Other zero durations and non-unit playback have no inferred end.
      if (unspecified && !openEdit) durationComputable = false
    }
    const minf = children(one(mdia, 'minf')!, ['smhd', 'vmhd', 'nmhd', 'gmhd', 'dinf', 'stbl'])
    const generic = one(minf, 'gmhd', false)
    const expectedHeader = handler === 'soun' ? 'smhd' : handler === 'vide' ? 'vmhd' : generic ? 'gmhd' : 'nmhd'
    const mediaHeaders = minf.filter(item => ['smhd', 'vmhd', 'nmhd', 'gmhd'].includes(item.kind))
    if (mediaHeaders.length !== 1 || mediaHeaders[0]!.kind !== expectedHeader)
      throw new Error(`MP4 media header disagrees with track handler ${handler}`)
    if (generic) {
      if (handler !== 'text') throw new Error('Unsupported MP4 generic media handler')
      const parts = children(generic, ['gmin', 'text']), gmin = one(parts, 'gmin')!, style = one(parts, 'text')!
      full(gmin); exact(gmin, gmin.body + 16); exact(style, style.body + 36)
      chapterTracks.add(id)
    }
    for (const header of minf.filter((item) => ['smhd', 'vmhd', 'nmhd'].includes(item.kind))) {
      full(header, [0], header.kind === 'vmhd' ? 1 : 0)
      exact(header, header.body + (header.kind === 'vmhd' ? 12 : header.kind === 'smhd' ? 8 : 4))
    }
    // Only chapter references can cross tracks. Resolve after all stsd
    // entries are checked, including forward references and removed tracks.
    const tref = one(track, 'tref', false)
    if (tref) {
      const chap = one(children(tref, ['chap']), 'chap')!, size = chap.end - chap.body
      if (generic || !size || size % 4 || size > 256 * 4) throw new Error('Invalid MP4 chapter reference list')
      const targets = new Set<number>()
      for (let at = chap.body; at < chap.end; at += 4) {
        const target = view.getUint32(at)
        if (!target || target === id || targets.has(target)) throw new Error('Invalid MP4 chapter reference')
        targets.add(target)
        chapterReferences.add(target)
      }
    }
    const data = children(one(minf, 'dinf')!, ['dref']), dref = one(data, 'dref')!
    full(dref); need(dref, dref.body, 8)
    const refs = list(dref.body + 8, dref.end)
    if (!refs.length || refs.length > 256 || view.getUint32(dref.body + 4) !== refs.length) throw new Error('Invalid MP4 data reference count')
    for (const ref of refs) {
      if (ref.kind !== 'url ' || full(ref, [0], 1).flags !== 1 || ref.end !== ref.body + 4)
        throw new Error('External MP4 data references are unsupported')
    }
    const tables = children(one(minf, 'stbl')!, ['stsd', 'stts', 'ctts', 'stsc', 'stsz', 'stz2', 'stco', 'co64', 'stss', 'sdtp', 'sgpd', 'sbgp', 'cslg'])
    const stsd = one(tables, 'stsd')!
    full(stsd); need(stsd, stsd.body, 8)
    const entries = list(stsd.body + 8, stsd.end)
    if (!entries.length || entries.length > 256 || entries.length !== view.getUint32(stsd.body + 4)) throw new Error('Invalid MP4 sample description count')
    for (const entry of entries) {
      need(entry, entry.body, 8)
      const reference = view.getUint16(entry.body + 6)
      if (!reference || reference > refs.length) throw new Error('Invalid MP4 sample data reference')
      if (text) {
        if (entry.kind !== (generic ? 'text' : 'tx3g'))
          throw new Error(`Unsupported or encrypted MP4 sample entry ${entry.kind} for handler ${handler}`)
        checkTimedTextEntry(bytes, entry, list)
        continue
      }
      const audio = handler === 'soun', supported = audio ? ['mp4a', 'Opus', 'fLaC', 'ac-3', 'ec-3', 'alac'] : ['avc1', 'avc2', 'avc3', 'avc4', 'hvc1', 'hev1', 'av01', 'vp08', 'vp09']
      if (!supported.includes(entry.kind)) throw new Error(`Unsupported or encrypted MP4 sample entry ${entry.kind}`)
      need(entry, entry.body, audio ? 28 : 78)
      if (audio && view.getUint16(entry.body + 8)) throw new Error('Unsupported MP4 audio sample entry version')
      const properties = list(entry.body + (audio ? 28 : 78), entry.end)
      for (const child of properties)
        if (!['esds', 'dOps', 'dfLa', 'dac3', 'dec3', 'alac', 'avcC', 'hvcC', 'av1C', 'vpcC', 'btrt', 'pasp', 'colr', 'clap', 'fiel', 'mdcv', 'clli', ...padding].includes(child.kind))
          throw new Error(`Unsupported or encrypted MP4 sample property ${child.kind}`)
      if (audio && timescale === 48000 && entries.length === 1 && entry.kind === 'mp4a') {
        const configs = properties.filter(child => child.kind === 'esds')
        if (configs.length === 1 && stereoAac48k(view, entry, configs[0]!)) stereo48.add(id)
      }
    }
    one(tables, 'stts'); one(tables, 'stsc')
    if (tables.filter((item) => ['stsz', 'stz2'].includes(item.kind)).length !== 1 ||
        tables.filter((item) => ['stco', 'co64'].includes(item.kind)).length !== 1)
      throw new Error('Invalid MP4 sample size or chunk offset table count')
    for (const kind of new Set(tables.map((item) => item.kind))) if (!padding.includes(kind)) one(tables, kind)
    let timingSamples = 0, sizeSamples = 0, compositionSamples: number | undefined, chunks = 0
    for (const table of tables) {
      if (table.kind === 'stsd' || padding.includes(table.kind)) continue
      const version = full(table, ['ctts', 'sgpd', 'sbgp', 'cslg'].includes(table.kind) ? [0, 1, ...(table.kind === 'sgpd' ? [2] : [])] : [0]).version
      if (['stts', 'ctts', 'stsc', 'stco', 'co64', 'stss'].includes(table.kind)) {
        const width = table.kind === 'stsc' ? 12 : ['stts', 'ctts', 'co64'].includes(table.kind) ? 8 : 4
        const entries = count(table, table.body + 4, width)
        if (table.kind === 'stts' || table.kind === 'ctts') {
          let samples = 0
          for (let i = 0; i < entries; i++) {
            if (!(i % 4096)) await cooperate()
            samples += view.getUint32(table.body + 8 + i * 8)
          }
          if (samples > MAX_SAMPLES) throw new Error('MP4 timing sample budget exceeded')
          if (table.kind === 'stts') { tableSamples += samples; timingSamples = samples }
          else compositionSamples = samples
        }
        if (table.kind === 'stco' || table.kind === 'co64') chunks = entries
      } else if (table.kind === 'stsz' || table.kind === 'stz2') {
        need(table, table.body, 12)
        const samples = view.getUint32(table.body + 8)
        if (samples > MAX_SAMPLES) throw new Error('MP4 size sample budget exceeded')
        sizeSamples = samples
        const width = table.kind === 'stsz' ? (view.getUint32(table.body + 4) ? 0 : 32) : bytes.getUint8(table.body + 7)
        if (table.kind === 'stz2' && ![4, 8, 16].includes(width)) throw new Error('Unsupported MP4 compact sample width')
        exact(table, table.body + 12 + Math.ceil(samples * width / 8))
      } else if (table.kind === 'sdtp') {
        if (table.end - table.body - 4 > MAX_SAMPLES) throw new Error('MP4 dependency sample budget exceeded')
      } else if (table.kind === 'cslg') exact(table, table.body + (version ? 44 : 24))
      else {
        need(table, table.body, 8)
        if (!['roll', 'prol'].includes(tag(bytes, table.body + 4))) throw new Error('Unsupported or encrypted MP4 sample grouping')
        if (table.kind === 'sbgp') count(table, table.body + (version ? 12 : 8), 8)
        else {
          const at = table.body + (version === 2 ? 16 : version === 1 ? 12 : 8)
          if (version) {
            need(table, table.body + 8, 4)
            if (view.getUint32(table.body + 8) !== 2) throw new Error('Unsupported MP4 group description length')
          }
          count(table, at, 2)
        }
      }
    }
    if (timingSamples !== sizeSamples || (compositionSamples !== undefined && compositionSamples !== sizeSamples))
      throw new Error('MP4 timing and size sample counts disagree')
    const stsc = one(tables, 'stsc')!, chunkEntries = view.getUint32(stsc.body + 4)
    if (sizeSamples ? !chunks || !chunkEntries : chunks || chunkEntries) throw new Error('Invalid MP4 empty chunk table')
    let chunkSamples = 0
    for (let i = 0; i < chunkEntries; i++) {
      if (!(i % 4096)) await cooperate()
      const at = stsc.body + 8 + i * 12, first = view.getUint32(at), samples = view.getUint32(at + 4), description = view.getUint32(at + 8),
        next = i + 1 === chunkEntries ? chunks + 1 : view.getUint32(at + 12)
      if ((!i && first !== 1) || first > chunks || next <= first || !samples || !description || description > entries.length)
        throw new Error('Invalid MP4 chunk sample mapping')
      chunkSamples += (next - first) * samples
      if (chunkSamples > MAX_SAMPLES) throw new Error('MP4 chunk sample budget exceeded')
    }
    if (chunkSamples !== sizeSamples) throw new Error('MP4 chunk and size sample counts disagree')
    tracks.push({ id, handler, box, header, alternate: header.body + (version ? 46 : 34), descriptions: entries.length,
      samples: sizeSamples, regularSamples: sizeSamples, mediaHeader: mdhd, timescale, editDuration, openEdit, editBox: edit, durationComputable,
      end: 0, decodeEnd: 0, firstPresentation: Infinity })
  }
  for (const target of chapterReferences)
    if (!chapterTracks.has(target)) throw new Error('MP4 chapter reference does not point to a chapter track')
  if (tableSamples > MAX_SAMPLES * 2) throw new Error('MP4 aggregate sample budget exceeded')
  // Timed text keeps its IDs, enabled state, edits, fragments and payload.
  // VideoOverlay numbers the two selectable categories independently.
  const audio = tracks.filter((track) => track.handler === 'soun'),
    video = tracks.filter((track) => track.handler === 'vide'),
    selectedAudio = audioIndex === undefined ? undefined : audio[audioIndex],
    selectedVideo = videoIndex === undefined ? undefined : video[videoIndex]
  if (audioIndex !== undefined && !selectedAudio) throw new Error('MP4 audio index is outside the original track range')
  if (videoIndex !== undefined && !selectedVideo) throw new Error('MP4 video index is outside the original track range')
  const removed = new Set<number>()
  for (const [category, selected] of [[audio, selectedAudio], [video, selectedVideo]] as const)
    if (selected) for (const track of category) if (track !== selected) {
      removed.add(track.id)
      free.push(track.box)
    }
  const byId = new Map(tracks.map((track) => [track.id, track]))
  const mvex = one(movie, 'mvex', false), defaults = new Map<number, TrackDefaults>()
  let durationSpace: Box | undefined
  if (mvex) for (const box of children(mvex, ['trex', 'mehd'])) {
    if (box.kind === 'free' && box.end - box.start >= 28 && box.end - box.start <= 0xffffffff)
      durationSpace ??= box
    if (padding.includes(box.kind)) continue
    if (box.kind === 'mehd') { exact(box, box.body + (full(box, [0, 1]).version ? 12 : 8)); continue }
    full(box); need(box, box.body, 24); exact(box, box.body + 24)
    const id = view.getUint32(box.body + 4), description = view.getUint32(box.body + 8)
    if (!byId.has(id) || defaults.has(id) || !description || description > byId.get(id)!.descriptions) throw new Error('Invalid MP4 trex track or description')
    defaults.set(id, { description, duration: view.getUint32(box.body + 12), size: view.getUint32(box.body + 16),
      flags: view.getUint32(box.body + 20) })
    if (removed.has(id)) {
      free.push(box)
      durationSpace ??= box
    }
  }
  const fragments = new Map<number, { tracks: FragmentTrack[]; unique: Map<number, FragmentTrack | null> }>()
  // Keep only the selected delayed voice's original decode clocks. They
  // must have one independent first-sample index per fragment. Any layout
  // that repacks headers during selection is ineligible for these offsets.
  const clocks = new Map<number, AudioFragmentClock>()
  let canAddOpening = !!(options.completeFragmentDurations && selectedAudio?.openEdit?.delay &&
    stereo48.has(selectedAudio.id) && selectedVideo?.openEdit?.delay &&
    top.at(-1)?.kind === 'mfra' && !top.some(box => box.kind === 'sidx' ||
      ((box.kind === 'moof' || box.kind === 'mdat') && box.start < moov.end)))
  let fragmentCount = 0, inspectedFragments = 0, contiguous = true, lastSequence = 0
  for (const moof of top.filter((box) => box.kind === 'moof')) {
    if (!(fragmentCount++ % 128)) await cooperate()
    if (!mvex) throw new Error('MP4 fragments require movie defaults')
    const parts = children(moof, ['mfhd', 'traf']), mfhd = one(parts, 'mfhd')!
    full(mfhd); exact(mfhd, mfhd.body + 8)
    if (!view.getUint32(mfhd.body + 4)) canAddOpening = false
    lastSequence = Math.max(lastSequence, view.getUint32(mfhd.body + 4))
    const trafs: FragmentTrack[] = [],
      unique = new Map<number, FragmentTrack | null>()
    if (!parts.some(box => box.kind === 'traf')) throw new Error('MP4 fragment contains no tracks')
    let ordinal = 0, inheritedBase: number | undefined = moof.start, retainedBase: number | undefined = moof.start,
      discarded: Box | undefined, previousSpace: PreviousSpace | undefined
    for (const [part, box] of parts.entries()) {
      if (box.kind !== 'traf') continue
      const items = children(box, ['tfhd', 'tfdt', 'trun']), tfhd = one(items, 'tfhd')!, flags = full(tfhd, [0], 0x03003b).flags
      need(tfhd, tfhd.body, 8)
      const id = view.getUint32(tfhd.body + 4)
      const empty = !!(flags & 0x010000)
      const standard = defaults.get(id)
      if (!byId.has(id) || !standard) throw new Error('Unknown MP4 fragment track')
      if ((flags & 1) && (flags & 0x020000)) throw new Error('Conflicting MP4 fragment bases')
      const inherited = !(flags & 0x020001), keep = !removed.has(id)
      if (inherited && inheritedBase === undefined)
        throw new Error('MP4 inherited fragment base requires known preceding sample sizes')
      let at = tfhd.body + 8, base: number = inherited ? inheritedBase! : moof.start,
        defaultSize = standard.size, defaultDuration = standard.duration, defaultFlags = standard.flags,
        defaultSizeKnown = defaultSize > 0
      if (flags & 1) {
        base = u64(tfhd, at)
        if (base > bytes.length) throw new Error('MP4 fragment base is outside file')
        at += 8
      }
      const inheritedOffsets: { field: number; position: number }[] = []
      for (const bit of [2, 8, 16, 32]) if (flags & bit) {
        need(tfhd, at, 4)
        if (bit === 2 && (!view.getUint32(at) || view.getUint32(at) > byId.get(id)!.descriptions)) throw new Error('Invalid MP4 fragment sample description')
        if (bit === 8) defaultDuration = view.getUint32(at)
        if (bit === 16) { defaultSize = view.getUint32(at); defaultSizeKnown = true }
        if (bit === 32) defaultFlags = view.getUint32(at)
        at += 4
      }
      exact(tfhd, at)
      const tfdt = one(items, 'tfdt')!, decodeVersion = full(tfdt, [0, 1]).version
      exact(tfdt, tfdt.body + (decodeVersion ? 12 : 8))
      let decodeTime = decodeVersion ? u64(tfdt, tfdt.body + 4) : view.getUint32(tfdt.body + 4), previousEnd = base,
        firstTime: number | undefined, knownEnd = true
      if (canAddOpening && id === selectedAudio?.id) {
        // Bound the number of patches in a single synchronous Blob rebuild.
        if (empty || clocks.has(moof.start) || clocks.size >= 4096) canAddOpening = false
        else clocks.set(moof.start, { offset: tfdt.body + 4, width: decodeVersion ? 8 : 4, ticks: decodeTime })
      }
      const runs = items.filter((item) => item.kind === 'trun'), counts: number[] = []
      if (!runs.length) throw new Error('MP4 fragment has no sample runs')
      // Record dependencies during the validated pass. A description is
      // always needed. A first-sample override does not cover a second sample.
      let needed = 2, repeatedFlags: { box: Box; bit: number; at: number } | undefined
      for (let i = 0; i < runs.length; i++) {
        const run = runs[i]!, { flags, version } = full(run, [0, 1], 0xf05)
        need(run, run.body, 8)
        if ((flags & 4) && (flags & 0x400)) throw new Error('Conflicting MP4 sample flag fields')
        const samples = view.getUint32(run.body + 4), width = [0x100, 0x200, 0x400, 0x800].filter((bit) => flags & bit).length * 4
        if (!i && samples && !(flags & 1) && base === moof.start)
          throw new Error('MP4 first fragment run at moof requires an explicit data offset')
        if (!(flags & 1) && !knownEnd && samples)
          throw new Error('MP4 implicit run offset requires known preceding sample sizes')
        if (empty && samples) throw new Error('MP4 empty fragment contains samples')
        if (samples > MAX_SAMPLES || (tableSamples += samples) > MAX_SAMPLES * 2) throw new Error('MP4 fragment sample budget exceeded')
        if ((byId.get(id)!.samples += samples) > MAX_SAMPLES) throw new Error('MP4 track sample budget exceeded')
        exact(run, run.body + 8 + (flags & 1 ? 4 : 0) + (flags & 4 ? 4 : 0) + samples * width)
        let field = run.body + 8, position = previousEnd
        if (flags & 1) {
          position = base + view.getInt32(field)
          knownEnd = true
          if (keep && inherited) inheritedOffsets.push({ field, position })
          field += 4
        }
        if (samples) {
          if (!(flags & 0x100)) needed |= 8
          if (!(flags & 0x200)) needed |= 16
          if (!(flags & 0x400) && (!(flags & 4) || samples > 1)) needed |= 32
        }
        if (flags & 4) {
          if (!repeatedFlags && view.getUint32(field) === defaultFlags) repeatedFlags = { box: run, bit: 4, at: field }
          field += 4
        }
        if (!Number.isSafeInteger(position) || position < 0 || position > bytes.length)
          throw new Error('MP4 fragment run offset is outside the file')
        // Each explicit offset uses this traf's fixed base, even after the
        // first run. An omitted offset starts at the base for the first run
        // and continues the previous run's end for all subsequent runs.
        // Validate directly, without allocating a second per-sample table.
        for (let sample = 0; sample < samples; sample++) {
          if (!(inspectedFragments++ % 4096)) await cooperate()
          let duration = defaultDuration, size = defaultSize, composition = 0
          if (flags & 0x100) { duration = view.getUint32(field); field += 4 }
          if (flags & 0x200) { size = view.getUint32(field); field += 4 }
          if (flags & 0x400) field += 4
          if (flags & 0x800) { composition = version ? view.getInt32(field) : view.getUint32(field); field += 4 }
          if (canAddOpening && id === selectedAudio?.id && composition) canAddOpening = false
          validateSample(position, size, decodeTime, decodeTime + composition, duration)
          // Explicit zero sizes consume no data. An absent default (trex 0),
          // with neither tfhd nor trun size metadata, cannot establish an end.
          if (!(flags & 0x200) && !defaultSizeKnown) knownEnd = false
          const track = byId.get(id)!
          if (keep && (!duration || decodeTime !== track.decodeEnd)) contiguous = false
          if (!decodeTime && !composition) track.firstPacketDuration = duration
          track.firstPresentation = Math.min(track.firstPresentation, decodeTime + composition)
          track.end = Math.max(track.end, decodeTime + composition + duration)
          track.decodeEnd = Math.max(track.decodeEnd, decodeTime + duration)
          if (decodeTime + composition < 0) track.durationComputable = false
          if (i === 0 && sample === 0) firstTime = decodeTime + composition
          position += size
          decodeTime += duration
        }
        previousEnd = position
        counts.push(samples)
      }
      const priorShifts = insertions.length
      if (keep && inherited) rebaseFragment(view, writes, insertions, {
        moof, traf: box, tfhd, tfdt, first: runs[0]!, items, discarded, previousSpace, defaults: standard, needed, repeatedFlags,
        following: parts[part + 1], base, retainedBase, offsets: inheritedOffsets,
      })
      previousSpace = undefined
      if (keep && priorShifts === insertions.length) {
        if (shortClock(view, tfdt)) previousSpace = { traf: box, tfdt }
        else if (!inherited || (base === moof.start && (view.getUint32(runs[0]!.body) & 1))) {
          // An inherited first track already based at moof only gained
          // the base flag. Never reuse a header repacked for a distant
          // address or shift any track twice in the same fragment.
          const spare = fragmentDefaults(view, tfhd, standard, needed).find(field => field.redundant)
          if (spare) previousSpace = { traf: box, tfhd, at: spare.at, bit: spare.bit }
        }
      }
      // FFmpeg mov_read_moof initializes the implicit offset to moof start;
      // mov_read_trun advances it to the final run's actual data end. Keep a
      // separate chain for the selected file, including explicit-base tracks.
      inheritedBase = knownEnd ? previousEnd : undefined
      if (keep) retainedBase = inheritedBase
      discarded = keep ? undefined : box
      const traf: FragmentTrack = { box, id, runs: counts, ordinal: keep ? ++ordinal : 0, firstTime }
      trafs.push(traf)
      unique.set(id, unique.has(id) ? null : traf)
    }
    // A separate per-track fragment may belong entirely to a removed media
    // track. Its whole moof can become free without moving the following mdat.
    // Keep the original map until every tfra entry has still been validated.
    if (!ordinal) free.push(moof)
    else for (const traf of trafs) if (!traf.ordinal) free.push(traf.box)
    fragments.set(moof.start, { tracks: trafs, unique })
  }
  let indexEntries = 0
  for (const mfra of top.filter((box) => box.kind === 'mfra')) {
    const items = children(mfra, ['tfra', 'mfro']), mfro = one(items, 'mfro')!
    full(mfro); need(mfro, mfro.body, 8); exact(mfro, mfro.body + 8)
    if (view.getUint32(mfro.body + 4) !== mfra.end - mfra.start) throw new Error('Invalid MP4 random access footer size')
    for (const box of items.filter((item) => item.kind === 'tfra')) {
      const version = full(box, [0, 1]).version
      need(box, box.body, 16)
      const id = view.getUint32(box.body + 4), lengths = view.getUint32(box.body + 8), entries = view.getUint32(box.body + 12)
      if (!byId.has(id) || (lengths >>> 6) || entries > MAX_SAMPLES) throw new Error('Invalid MP4 random access index')
      if ((indexEntries += entries) > MAX_SAMPLES * 2) throw new Error('MP4 aggregate index entry budget exceeded')
      const widths = [(lengths >>> 4 & 3) + 1, (lengths >>> 2 & 3) + 1, (lengths & 3) + 1]
      const matchesClock = indexClock(byId.get(id)!, movieTimescale)
      let at = box.body + 16
      const unsigned = (width: number) => {
        need(box, at, width)
        let value = 0
        for (let i = 0; i < width; i++) value = value * 256 + bytes.getUint8(at++)
        return value
      }
      for (let i = 0; i < entries; i++) {
        if (!(i % 4096)) await cooperate()
        need(box, at, version ? 16 : 8)
        const time = version ? u64(box, at) : view.getUint32(at),
          offset = version ? u64(box, at + 8) : view.getUint32(at + 4)
        at += version ? 16 : 8
        const ordinalAt = at, oldOrdinal = unsigned(widths[0]!), run = unsigned(widths[1]!), sample = unsigned(widths[2]!)
        const fragment = fragments.get(offset)
        let traf = fragment?.tracks[oldOrdinal - 1]
        if (traf?.id !== id && oldOrdinal === 1 && run === 1 && sample === 1) {
          // FFmpeg 6.1.1 mov_write_tfra_tag writes traf/trun/sample = 1 even
          // when the track is a later traf in a shared moof. Recover only that
          // first-sample form, with one matching track and an exact timestamp.
          const matching = fragment?.unique.get(id)
          if (matching?.firstTime !== undefined && matchesClock(matching.firstTime, time)) traf = matching
        }
        if (!traf || traf.id !== id || run < 1 || run > traf.runs.length || sample < 1 || sample > traf.runs[run - 1]!) throw new Error('MP4 random access entry references an invalid fragment')
        if (canAddOpening && id === selectedAudio?.id) {
          const clock = clocks.get(offset)
          if (!clock || run !== 1 || sample !== 1 || clock.indexed !== undefined || traf.firstTime !== clock.ticks)
            canAddOpening = false
          else clock.indexed = time
        }
        if (!removed.has(id)) {
          if (traf.ordinal >= 256 ** widths[0]!) throw new Error('MP4 random access ordinal exceeds its field width')
          writes.push({ at: ordinalAt, value: traf.ordinal, width: widths[0]! })
        }
      }
      exact(box, at)
      if (removed.has(id)) free.push(box)
    }
  }
  for (const box of top.filter((item) => item.kind === 'sidx')) {
    const version = full(box, [0, 1]).version
    need(box, box.body, version ? 32 : 24)
    const id = view.getUint32(box.body + 4), offset = version ? u64(box, box.body + 20) : view.getUint32(box.body + 16), at = box.body + (version ? 32 : 24)
    if (!byId.has(id) || !view.getUint32(box.body + 8)) throw new Error('Unsupported MP4 segment index reference')
    const entries = view.getUint16(at - 2)
    if ((indexEntries += entries) > MAX_SAMPLES * 2) throw new Error('MP4 aggregate index entry budget exceeded')
    exact(box, at + entries * 12)
    let position = box.end + offset
    for (let i = 0; i < entries; i++) {
      if (!(i % 4096)) await cooperate()
      const value = view.getUint32(at + i * 12), size = value & 0x7fffffff
      if ((value >>> 31) || !size || !topStarts.has(position) || size > bytes.length - position)
        throw new Error('Unsupported hierarchical or invalid MP4 segment index')
      position += size
    }
    if (entries && !topEnds.has(position)) throw new Error('MP4 segment index ends inside a box')
    if (removed.has(id)) free.push(box)
  }
  // MP4Box still validates regular tables and total sample counts. Its pinned
  // 2.4.1 fragment offsets ignore later explicit trun offsets, so fragment
  // addresses/times were validated independently above and are not reused here.
  await cooperate()
  const { createFile } = await import('mp4box'), file = createFile(false)
  file.onError = (message) => { throw new Error(`MP4 track metadata: ${message}`) }
  // Each metadata box is contiguous, but mdat/padding payload need not be in
  // memory. MP4Box receives original fileStart offsets, with extraction off.
  await bytes.appendTo((buffer) => file.appendBuffer(buffer), options); file.flush()
  await cooperate()
  let total = 0, inspected = 0
  for (const track of tracks) {
    const samples = file.getTrackSamplesInfo(track.id)
    if (!samples || samples.length > MAX_SAMPLES || (total += samples.length) > MAX_SAMPLES * 2) throw new Error('MP4 decoded sample table budget exceeded')
    if (samples.length !== track.samples) throw new Error('MP4 expanded sample count does not match its source tables')
    for (let i = 0; i < track.regularSamples; i++) {
      const sample = samples[i]!
      if (!(inspected++ % 4096)) await cooperate()
      validateSample(sample.offset, sample.size, sample.dts, sample.cts, sample.duration)
      track.end = Math.max(track.end, sample.cts + sample.duration)
      track.decodeEnd = Math.max(track.decodeEnd, sample.dts + sample.duration)
      if (sample.cts < 0) track.durationComputable = false
    }
  }
  let completedDuration: CompletedFragmentDuration | undefined
  if (options.completeFragmentDurations && fragments.size) {
    // A finite empty-moov file can advertise zero for every duration. Gecko
    // then estimates duration from decoded packets and limits seekable to that
    // estimate (Mozilla bug 1365148; MediaDecoder::GetSeekableImpl). Complete
    // only missing headers using the independently validated full sample table.
    // Keep all media bytes, edit lists, CTS/DTS and fragment offsets unchanged.
    const durationWrites: typeof writes = []
    const field = (box: Box, trackHeader = false) => {
      const version = bytes.getUint8(box.body), width = version ? 8 : 4,
        at = box.body + (trackHeader ? (version ? 28 : 20) : (version ? 24 : 16)),
        value = width === 8 ? view.getBigUint64(at) : BigInt(view.getUint32(at))
      return { at, width, value }
    }
    const fill = (target: ReturnType<typeof field>, value: bigint): boolean => {
      if (target.value !== 0n) return true
      if (value <= 0n || value >= (1n << BigInt(target.width * 8)) - 1n || value > BigInt(Number.MAX_SAFE_INTEGER)) return false
      durationWrites.push({ at: target.at, width: target.width, value: Number(value) })
      return true
    }
    let complete = true, movieEnd = 0n, seconds = 0, repeatedOffsetEnd = 0, emptyMovie = contiguous
    let editedVideoEnd = 0, encodedVideoSeconds = 0
    for (const track of tracks) if (!removed.has(track.id)) {
      if (!track.durationComputable || !track.samples || track.end <= 0 || track.end < track.decodeEnd) { complete = false; break }
      if (track.openEdit &&
          (track.samples === track.regularSamples || track.openEdit.start >= track.end)) { complete = false; break }
      const mediaEnd = BigInt(track.end), scale = BigInt(track.timescale),
        // mdhd covers the encoded media. tkhd and mvhd cover the portion
        // remaining on the movie clock after any decoder preroll.
        visible = mediaEnd - BigInt(track.openEdit?.start ?? 0), delay = track.openEdit?.delay ?? 0,
        // Round upward only in the coarser movie timescale: the final partial
        // tick still contains media, and must not make its final frame unseekable.
        presentationEnd = track.editDuration === undefined || track.openEdit
          ? BigInt(delay) + (visible * BigInt(movieTimescale) + scale - 1n) / scale : BigInt(track.editDuration),
        header = field(track.header, true)
      if (!fill(field(track.mediaHeader), mediaEnd) || !fill(header, presentationEnd)) { complete = false; break }
      const end = header.value || presentationEnd
      if (end > movieEnd) movieEnd = end
      // An offset-only edit declares no duration. Keep a reversible
      // header set only when every selected duration was really zero.
      if (track.regularSamples || (track.editDuration !== undefined && !track.openEdit)) emptyMovie = false
      const trackSeconds = delay / movieTimescale + Number(visible) / track.timescale
      seconds = Math.max(seconds, trackSeconds)
      // A decoder may count the B-frame delay twice, even when an open
      // edit has removed it from every displayed PTS. Require the same
      // lead at both ends of the encoded track. For an edited opening the
      // cut must remove precisely that lead, without dropping any picture.
      // A leading empty edit contributes movie time once in either clock.
      const lead = track.end - track.decodeEnd, start = track.openEdit?.start ?? 0
      if (track.handler === 'vide' && lead > 0 && track.firstPresentation === lead &&
          ((!start && !delay) || start === lead)) {
        repeatedOffsetEnd = Math.max(repeatedOffsetEnd, delay / movieTimescale + (Number(visible) + lead) / track.timescale)
        if (start === lead && trackSeconds > editedVideoEnd) {
          editedVideoEnd = trackSeconds
          encodedVideoSeconds = track.end / track.timescale
        }
      }
    }
    if (complete && fill(field(mvhd), movieEnd)) {
      // mehd is also in movie timescale, when the original file supplies it.
      // Its duration field follows the full-box header rather than mvhd layout.
      const mehd = mvex && one(list(mvex.body, mvex.end), 'mehd', false)
      if (mehd) {
        const width = bytes.getUint8(mehd.body) ? 8 : 4, at = mehd.body + 4,
          value = width === 8 ? view.getBigUint64(at) : BigInt(view.getUint32(at))
        complete = fill({ at, width, value }, movieEnd)
      }
      if (complete) {
        writes.push(...durationWrites)
        // Only an entirely empty initial movie can be retried with zero
        // durations. Never erase an authored media, track or movie length.
        const fields = 1 + (tracks.length - removed.size) * 2 + Number(!!mehd)
        if (emptyMovie && durationWrites.length === fields) {
          // Gecko takes a zero-length elst playback entry in preference to
          // mdhd, then consults mehd. Keep the authored edit (including any
          // leading empty time) and supply the validated movie end once.
          const open = tracks.some(track => !removed.has(track.id) && track.openEdit)
          const sound = selectedAudio, picture = selectedVideo?.openEdit
          // A video edit can remove the composition delay while a selected
          // language continues to the original end. Compare actual track
          // ticks, before either duration is rounded to the movie timescale.
          const audioTailMatchesVideo = tracks.length - removed.size === 2 && selectedVideo && picture &&
            !picture.delay && editedVideoEnd > 0 && editedVideoEnd < seconds && sound && !sound.openEdit?.delay &&
            sound.firstPresentation === 0 && sound.end === sound.decodeEnd &&
            BigInt(sound.end - (sound.openEdit?.start ?? 0)) * BigInt(selectedVideo.timescale) ===
              BigInt(selectedVideo.end) * BigInt(sound.timescale)
          let untrimmedAudioEnd: number | undefined, delayedAudio: CompletedFragmentDuration['delayedAudio']
          let silentTail: SilentAudioTail | undefined, silentOpening: SilentAudioOpening | undefined
          // Only a verified two-track clock can attribute an extra packet
          // or a common gap to this particular language. In particular a
          // longer soundtrack must never be truncated to the picture end.
          if (tracks.length - removed.size === 2 && picture && (editedVideoEnd === seconds || audioTailMatchesVideo) &&
              sound?.openEdit && sound.firstPresentation === 0 && sound.end === sound.decodeEnd) {
            const { start, delay } = sound.openEdit
            if (!delay && start > 0 && start === sound.firstPacketDuration && sound.end / sound.timescale > seconds)
              untrimmedAudioEnd = sound.end / sound.timescale
            // The picture starts after a leading empty edit, while the
            // first language starts immediately and lasts exactly as long
            // as the visible pictures. Check equality in integer ticks.
            if (!delay && start === 1024 && sound.firstPacketDuration === start && stereo48.has(sound.id) &&
                picture.delay > 0 && selectedVideo && editedVideoEnd === seconds && lastSequence < 0xffffffff &&
                !top.some(box => box.kind === 'sidx') && top.at(-1)?.kind === 'mfra' && top.at(-2)?.kind === 'mdat') {
              const audioTicks = sound.end - start, scale = BigInt(movieTimescale)
              const gap = BigInt(picture.delay) * 48000n
              const mdhd = field(sound.mediaHeader), tkhd = field(sound.header, true)
              if (gap % scale === 0n && gap <= 480000n * scale && audioTicks > 0 &&
                  BigInt(audioTicks) * scale + gap === movieEnd * 48000n &&
                  BigInt(audioTicks) * BigInt(selectedVideo.timescale) ===
                    BigInt(selectedVideo.end - picture.start) * 48000n &&
                  BigInt(sound.end) + gap / scale < (1n << BigInt(mdhd.width * 8)) - 1n &&
                  Number.isSafeInteger(sound.end + Number(gap / scale)) &&
                  movieEnd < (1n << BigInt(tkhd.width * 8)) - 1n) {
                const samples = Number(gap / scale)
                silentTail = { offset: top.at(-1)!.start, track: sound.id, sequence: lastSequence + 1,
                  decodeTime: sound.end, samples, audioEnd: audioTicks / 48000, pictureStart: picture.delay / movieTimescale,
                  untrimmedAudioEnd: (sound.end + samples) / sound.timescale,
                  durations: [{ offset: tkhd.at, width: tkhd.width, ticks: Number(movieEnd) },
                    { offset: mdhd.at, width: mdhd.width, ticks: sound.end + samples }].sort((a, b) => a.offset - b.offset) }
              }
            }
            if (!start && delay > 0 && delay <= picture.delay) {
              const target = field(sound.mediaHeader), scale = BigInt(movieTimescale),
                ticks = movieEnd * BigInt(sound.timescale)
              // Do not round an endpoint a second time, use an all-ones
              // sentinel, or extend a short soundtrack across a silent tail.
              if (ticks % scale === 0n && ticks / scale < (1n << BigInt(target.width * 8)) - 1n &&
                  ticks / scale <= BigInt(Number.MAX_SAFE_INTEGER) &&
                  BigInt(delay) + (BigInt(sound.end) * scale + BigInt(sound.timescale - 1)) / BigInt(sound.timescale) === movieEnd) {
                delayedAudio = { delay: delay / movieTimescale, offset: target.at, ticks: Number(ticks / scale) }
                if (canAddOpening && !insertions.length && sound.firstPacketDuration === 1024 && sound.editBox) {
                  const spare = audio.find(track => removed.has(track.id))?.box
                  if (spare) silentOpening = silentAudioOpening({
                    track: sound.id, movie: moov, spare, edits: sound.editBox, movieScale: movieTimescale,
                    delay, pictureDelay: picture.delay, end: sound.end, clocks: clocks.values(),
                    media: { offset: target.at, width: target.width, ticks: delayedAudio.ticks },
                  })
                }
              }
            }
          }
          completedDuration = { seconds, headerSeconds: Number(movieEnd) / movieTimescale,
            ...(audioTailMatchesVideo && { audioTailMatchesVideo: true as const }),
            ...(untrimmedAudioEnd !== undefined && { untrimmedAudioEnd }),
            ...(delayedAudio && { delayedAudio }),
            ...(silentTail && { silentTail }),
            ...(silentOpening && { silentOpening }),
            ...(open && !mehd && durationSpace && { fragmentHeader: fragmentHeader(durationSpace, movieEnd) }),
            ...(editedVideoEnd === seconds && encodedVideoSeconds > 0 && { encodedVideoSeconds }),
            ...(repeatedOffsetEnd > seconds && { repeatedOffsetEnd }),
            fields: durationWrites.map(({ at, width }) => ({ offset: at, width })).sort((a, b) => a.offset - b.offset) }
        }
      }
    }
  }
  await cooperate()
  let committed = 0
  for (const box of free) {
    if (!(committed++ % 4096)) await cooperate()
    bytes.set([102, 114, 101, 101], box.start + 4)
  }
  for (const selected of [selectedAudio, selectedVideo]) if (selected && !options.preserveTrackHeaders) {
    bytes.set([bytes.getUint8(selected.header.body + 3) | 3], selected.header.body + 3) // enabled and in-movie
    view.setUint16(selected.alternate, 0)
  }
  const setField = (write: Field) => {
    let value = write.value
    const encoded = Array<number>(write.width)
    for (let i = write.width - 1; i >= 0; i--) { encoded[i] = value & 255; value = Math.floor(value / 256) }
    bytes.set(encoded, write.at)
  }
  for (const write of writes) {
    if (!(committed++ % 4096)) await cooperate()
    setField(write)
  }
  // All field addresses above are in the original layout. Shift only after
  // applying them, so later truns and extended size fields move together.
  for (const { remove, at, width, value } of insertions) {
    if (!(committed++ % 128)) await cooperate()
    if (remove < at) bytes.move(remove + width, at, remove)
    else bytes.move(at, remove, at + width)
    setField({ at: remove < at ? at - width : at, width, value })
  }
  await options.checkpoint?.()
  return { audioStreams: audio.length, videoStreams: video.length,
    ...(completedDuration && { completedDuration }),
    ...(selectedAudio ? { selectedAudioTrackId: selectedAudio.id } : {}),
    ...(selectedVideo ? { selectedVideoTrackId: selectedVideo.id } : {}) }
}

/** Compatibility entry point: selecting audio alone preserves all videos. */
export async function selectMp4AudioTrack(input: Uint8Array, index: number,
  options: Mp4AudioSelectionOptions = {}): Promise<SelectedMp4Audio | undefined> {
  const selected = await selectMp4Tracks(input, { audio: index }, options)
  return selected && { bytes: selected.bytes, audioStreams: selected.audioStreams,
    videoStreams: selected.videoStreams, selectedTrackId: selected.selectedAudioTrackId! }
}
