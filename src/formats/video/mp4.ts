import type { VideoTimeline, VideoTrackTimeline } from '../../engine/ports/video.ts'
import { readAvcFrameDuration } from './avc-timing.ts'
import { Mp4Data, mp4Tag, mp4TimelineStarts, readMp4Blob, cooperateMp4, openFragmentEdit,
  type Mp4BlobSource, type Mp4MetadataOptions, type Mp4Metadata } from './mp4-source.ts'
export type { Mp4BlobSource, Mp4MetadataOptions } from './mp4-source.ts'
export interface Mp4TrackDescriptions { handler: string; entries: string[] }
export interface VideoTimelineOptions extends Mp4MetadataOptions {
  /** A caller that supplies its own decoder can decline the original timeline
   * before MP4Box expands sample tables. Entries come from each track's stsd. */
  acceptTracks?(tracks: readonly Mp4TrackDescriptions[]): boolean
  /** Retain only sparse metadata needed to prepare the decoder's Blob. */
  retainSelectionMetadata?(boxes: Mp4Metadata): void
}
const MAX_SAMPLES = 1000000
export function needsMp4Preparation(timeline: VideoTimeline): boolean {
  return timeline.videoStreams > 1 || timeline.audioStreams > 1 || timeline.inheritedFragmentOffsets === true ||
    timeline.openEndedFragmentEdit === true
}
/** Retain the original catalog while projecting one selected video timeline. */
export function selectVideoTimeline(original: VideoTimeline, index: number): VideoTimeline {
  if (!Number.isSafeInteger(index) || index < 0 || index >= original.videoStreams)
    throw new Error('Video stream index is outside the original track range')
  const catalog = original.videoTracks
  if (!catalog) {
    if (index === 0 && original.videoStreams === 1) return { ...original, selectedVideoStream: 0 }
    throw new Error('Video stream catalog is unavailable')
  }
  const selected = catalog[index]
  if (!Array.isArray(catalog) || catalog.length !== original.videoStreams || !selected)
    throw new Error('Video stream catalog disagrees with the original track count')
  if (catalog.length > 256) throw new Error('Video stream catalog track budget exceeded')
  let frames = 0
  const ids = new Set<number>()
  for (const track of catalog) {
    if (!track || !Number.isSafeInteger(track.id) || track.id <= 0 || ids.has(track.id) ||
        !Number.isInteger(track.width) || !Number.isInteger(track.height) ||
        track.width <= 0 || track.height <= 0 || track.width > 4096 || track.height > 4096 ||
        !Array.isArray(track.times) || !Number.isFinite(track.duration) || track.duration < 0 ||
        !Number.isFinite(track.frameDuration) || track.frameDuration < 0 || (track.times.length && !track.frameDuration))
      throw new Error('Invalid video stream catalog metadata')
    ids.add(track.id)
    if (track.times.length > MAX_SAMPLES || (frames += track.times.length) > MAX_SAMPLES * 2)
      throw new Error('Video stream catalog frame budget exceeded')
    if (track.fragmentStarts && (!Array.isArray(track.fragmentStarts) || track.fragmentStarts.length > track.times.length))
      throw new Error('Invalid video fragment start table')
  }
  for (const track of catalog) {
    let previous = -1
    for (const time of track.times) {
      if (!Number.isFinite(time) || time < 0 || time < previous || time > track.duration)
        throw new Error('Invalid video stream catalog presentation time')
      previous = time
    }
    let lastDecode = -1
    for (const { decodeTime, presentationTime } of track.fragmentStarts ?? []) {
      if (!Number.isFinite(decodeTime) || !Number.isFinite(presentationTime) || decodeTime <= lastDecode ||
          decodeTime < 0 || presentationTime <= decodeTime || presentationTime >= track.duration)
        throw new Error('Invalid video fragment clock')
      lastDecode = decodeTime
    }
  }
  return { ...original, times: selected.times, duration: selected.duration,
    frameDuration: selected.frameDuration, selectedVideoStream: index }
}
/** MP4Box supplies DTS/CTS and fragmented sample tables; this adapter applies
 * edit lists and exposes presentation order instead of decoding order. */
export async function readVideoTimeline(input: Uint8Array, options: VideoTimelineOptions = {}): Promise<VideoTimeline | undefined> {
  if (input.length < 8 || !mp4TimelineStarts.includes(mp4Tag(input, 4))) return
  // Own the complete source before the parser import can suspend. All video
  // catalogs refer to this same immutable observation, not a later caller view.
  return parseVideoTimeline(Mp4Data.owned(Uint8Array.from(input)), options)
}

export async function readVideoTimelineBlob(source: Mp4BlobSource,
  options: VideoTimelineOptions = {}): Promise<VideoTimeline | undefined> {
  const data = await readMp4Blob(source, mp4TimelineStarts, options)
  if (!data) return
  const timeline = await parseVideoTimeline(data, options)
  if (timeline && needsMp4Preparation(timeline))
    options.retainSelectionMetadata?.(data.metadata())
  return timeline
}

/** Only a recognized, bounded inventory opts into another decoder. Leave
 * unusual descriptions to the normal timeline parser and browser backend. */
function collectSampleEntries(view: Mp4Data, body: number, limit: number, entries: string[]): boolean {
  if (body + 8 > limit) return false
  const count = view.getUint32(body + 4)
  if (count > 256 - entries.length) return false
  let at = body + 8
  for (let i = 0; i < count; i++) {
    if (at + 8 > limit) return false
    let size = view.getUint32(at)
    if (size === 1) {
      if (at + 16 > limit) return false
      size = Number(view.getBigUint64(at + 8))
      if (!Number.isSafeInteger(size) || size < 16) return false
    } else if (!size) size = limit - at
    if (size < 8 || size > limit - at) return false
    entries.push(view.tag(at + 4))
    at += size
  }
  return at === limit
}

async function parseVideoTimeline(bytes: Mp4Data, options: VideoTimelineOptions): Promise<VideoTimeline | undefined> {
  const view = bytes, text = (at: number) => bytes.tag(at)
  let boxes = 0,
    totalSamples = 0
  const tracks: Mp4TrackDescriptions[] = []
  let collectTracks = true
  const inspect = (start: number, end: number, depth = 0, parent = '', track?: Mp4TrackDescriptions, laterTraf = false): boolean => {
    if (depth > 16) throw new Error('MP4 nesting limit exceeded')
    let trafCount = 0, implicitBase = false, hasRun = false, inherited = false
    for (let at = start; at < end;) {
      if (++boxes > 100000 || at + 8 > end) throw new Error('Invalid MP4 box structure')
      let size = view.getUint32(at),
        header = 8
      const kind = text(at + 4)
      if (size === 1) {
        if (at + 16 > end) throw new Error('Truncated extended MP4 box')
        const value = view.getBigUint64(at + 8)
        if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('MP4 box size is too large')
        size = Number(value)
        header = 16
      }
      if (size === 0) size = end - at
      if (size < header || at + size > end) throw new Error('Truncated MP4 box')
      const body = at + header,
        limit = at + size
      let childTrack = track
      if (collectTracks && parent === 'moov' && depth === 1 && kind === 'trak') {
        if (tracks.length >= 256) collectTracks = false
        else { childTrack = { handler: '', entries: [] }; tracks.push(childTrack) }
      }
      if (collectTracks && track && parent === 'mdia' && kind === 'hdlr' && body + 12 <= limit)
        track.handler = text(body + 8)
      if (collectTracks && track && parent === 'stbl' && kind === 'stsd')
        collectTracks = collectSampleEntries(view, body, limit, track.entries)
      // The first traf already addresses its moof. Only subsequent trafs
      // without base-data-offset or default-base-is-moof inherit a media end.
      // An omitted first data_offset is a displacement of zero from that end.
      if (parent === 'traf' && body + 8 <= limit) {
        if (laterTraf && kind === 'tfhd') implicitBase = !(view.getUint32(body) & 0x020001)
        if (kind === 'trun') hasRun = true
      }
      if (['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'moof', 'traf', 'mvex'].includes(kind)) {
        // Keep inspecting later fragments for bounds and aggregate sample limits
        // even after one track has established that rebasing is necessary.
        const later = parent === 'moof' && kind === 'traf' && ++trafCount > 1
        if (inspect(body, limit, depth + 1, kind, childTrack, later)) inherited = true
      }
      if (['stts', 'ctts', 'stsc', 'stco', 'co64', 'stss', 'trun'].includes(kind)) {
        if (body + 8 > limit || view.getUint32(body + 4) > MAX_SAMPLES)
          throw new Error('MP4 sample table budget exceeded')
        if (kind === 'stts' || kind === 'ctts') {
          const count = view.getUint32(body + 4)
          if (body + 8 + count * 8 > limit) throw new Error('Truncated MP4 timing table')
          let samples = 0
          for (let i = 0; i < count; i++) samples += view.getUint32(body + 8 + i * 8)
          if (samples > MAX_SAMPLES) throw new Error('MP4 sample count budget exceeded')
          if (kind === 'stts') totalSamples += samples
        }
        if (kind === 'trun') totalSamples += view.getUint32(body + 4)
        if (totalSamples > MAX_SAMPLES * 2) throw new Error('MP4 aggregate sample budget exceeded')
      }
      if (kind === 'elst' && (body + 8 > limit || view.getUint32(body + 4) > 4096))
        throw new Error('MP4 edit list budget exceeded')
      if (kind === 'stsz' && (body + 12 > limit || view.getUint32(body + 8) > MAX_SAMPLES))
        throw new Error('MP4 sample count budget exceeded')
      at = limit
    }
    return inherited || (implicitBase && hasRun)
  }
  const inherited = inspect(0, bytes.length)
  await cooperateMp4(options)
  // Silent titles can put captions before the picture in the same moof.
  // Only opt recognized text layouts into the stricter track selector.
  // Other metadata and unknown sample descriptions stay with the decoder.
  const silentPicture = inherited && collectTracks && tracks.every(track =>
    track.handler === 'vide' || (['text', 'sbtl', 'subt'].includes(track.handler) &&
      track.entries.length > 0 && track.entries.every(entry => entry === 'tx3g' ||
        (track.handler === 'text' && entry === 'text'))))
  if (collectTracks && options.acceptTracks && !options.acceptTracks(tracks)) return
  const { createFile } = await import('mp4box')
  await options.checkpoint?.()
  const file = createFile(false)
  file.onError = (message) => {
    throw new Error(`MP4 metadata: ${message}`)
  }
  await bytes.appendTo((buffer) => file.appendBuffer(buffer), options)
  file.flush()
  const info = file.getInfo(), catalog: VideoTrackTimeline[] = [], ids = new Set<number>()
  if (!info.videoTracks.length) return
  if (info.videoTracks.length > 256) throw new Error('MP4 video track budget exceeded')
  let videoSamples = 0, editedSamples = 0, editWork = 0, openEndedFragmentEdit = false
  // A single AAC soundtrack may be the only track with an edit (e.g.
  // encoder delay). Its visible length contributes to the movie header.
  if (info.isFragmented && info.audioTracks.length === 1) {
    const sound = info.audioTracks[0]!
    if (openFragmentEdit(sound.edits))
      openEndedFragmentEdit = file.getTrackSamplesInfo(sound.id)?.some(sample => sample.moof_number !== undefined) ?? false
  }
  const avcBudget = { remaining: 1024 * 1024 }, descriptionDurations = new Map<unknown, number | undefined>()
  for (const track of info.videoTracks) {
    await cooperateMp4(options)
    const samples = file.getTrackSamplesInfo(track.id),
      width = track.video?.width ?? track.track_width, height = track.video?.height ?? track.track_height
    if (!Number.isSafeInteger(track.id) || track.id <= 0 || ids.has(track.id) ||
        !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width > 4096 || height > 4096)
      throw new Error('Invalid MP4 video track identity or dimensions')
    ids.add(track.id)
    if (samples.length > MAX_SAMPLES || (videoSamples += samples.length) > MAX_SAMPLES * 2 ||
        !Number.isSafeInteger(track.timescale) || track.timescale <= 0)
      throw new Error('Invalid MP4 video sample table')
    // Container timing may stretch the initial sample to account for mux/audio
    // priming. Codec nominal timing is separate from those real CTS intervals.
    // Use it only when every used description has one consistent AVC cadence;
    // other codecs/configuration changes retain the container-derived estimate.
    let sampleDuration = 0
    const descriptions = new Set<unknown>()
    let inspected = 0, fragments = false
    for (const sample of samples) {
      if (!(inspected++ % 4096)) await cooperateMp4(options)
      if (!Number.isSafeInteger(sample.duration) || sample.duration < 0 || !Number.isSafeInteger(sample.cts) ||
          !Number.isSafeInteger(sample.cts + sample.duration))
        throw new Error('Invalid MP4 video sample duration or timestamp')
      if (sample.moof_number !== undefined) fragments = true
      sampleDuration += sample.duration
      descriptions.add(sample.description)
      if (descriptions.size > 256) throw new Error('MP4 sample description budget exceeded')
    }
    if (!Number.isSafeInteger(sampleDuration) || (samples.length && sampleDuration <= 0))
      throw new Error('Invalid MP4 video sample duration')
    let codecDuration: number | undefined, codecAvailable = descriptions.size > 0
    for (const description of descriptions) {
      if (!descriptionDurations.has(description))
        descriptionDurations.set(description, readAvcFrameDuration(description, avcBudget))
      const value = descriptionDurations.get(description)
      if (value === undefined || (codecDuration !== undefined && value !== codecDuration)) codecAvailable = false
      codecDuration ??= value
    }
    const frameDuration = codecAvailable ? codecDuration! : samples.length ? (sampleDuration * 1000) / track.timescale / samples.length : 0
    const open = info.isFragmented && fragments ? openFragmentEdit(track.edits) : undefined
    if (open) openEndedFragmentEdit = true
    // Subtract before conversion to milliseconds so an exact sample cut
    // cannot accidentally retain the previous picture through rounding.
    const origin = open?.start ?? 0, delay = open?.delay ? open.delay * 1000 / info.timescale : 0
    const raw = samples
      .map((sample) => ({ time: ((sample.cts - origin) * 1000) / track.timescale,
        end: ((sample.cts + sample.duration - origin) * 1000) / track.timescale }))
      .sort((a, b) => a.time - b.time)
    const times: number[] = []
    const append = (time: number) => {
      if (times.length >= MAX_SAMPLES || ++editedSamples > MAX_SAMPLES * 2)
        throw new Error('MP4 edited frame count budget exceeded')
      times.push(time)
    }
    let duration = delay
    if (track.edits?.length && !open) {
      for (const edit of track.edits) {
        if (edit.media_rate_integer !== 1 || edit.media_rate_fraction !== 0)
          throw new Error('MP4 edit playback rates are not supported')
        const length = (edit.segment_duration * 1000) / info.timescale,
          start = (edit.media_time * 1000) / track.timescale
        if (start >= 0)
          for (const sample of raw) {
            if (++editWork > MAX_SAMPLES * 8) throw new Error('MP4 edit evaluation budget exceeded')
            if (sample.end > start && sample.time < start + length)
              append(duration + Math.max(0, sample.time - start))
          }
        duration += length
      }
    } else {
      for (const sample of raw) {
        if (open && sample.end <= 0) continue
        append(delay + Math.max(0, sample.time))
        duration = Math.max(duration, delay + sample.end)
      }
    }
    if (times.some((time) => !Number.isFinite(time)) || !Number.isFinite(duration) || duration < 0)
      throw new Error('Invalid MP4 presentation time')
    const entry: VideoTrackTimeline = { id: track.id, width, height, times, duration, frameDuration }
    // A paused decoder can enter a fragment at its first sync picture's
    // DTS and report that picture's later CTS. Only retain actual fragment
    // boundaries under a single constant offset. More complex edits do
    // not have an unambiguous mapping from the original fragment clock.
    if ((!track.edits?.length || open) && info.isFragmented) {
      const starts: NonNullable<VideoTrackTimeline['fragmentStarts']> = []
      let previous = -1
      for (let i = 0; i < samples.length; i++) {
        const sample = samples[i]!
        if (sample.moof_number === undefined || sample.moof_number === samples[i - 1]?.moof_number) continue
        if (!Number.isSafeInteger(sample.dts) || sample.dts <= previous) { starts.length = 0; break }
        previous = sample.dts
        if (!sample.is_sync || sample.cts <= sample.dts || !sample.duration || sample.cts < origin) continue
        const decodeTime = delay + (sample.dts - origin) * 1000 / track.timescale
        if (decodeTime < 0) continue
        starts.push({ decodeTime, presentationTime: delay + (sample.cts - origin) * 1000 / track.timescale })
      }
      if (starts.length) entry.fragmentStarts = starts
    }
    catalog.push(entry)
  }
  const first = catalog[0]!, channels = info.audioTracks[0]?.audio?.channel_count
  await options.checkpoint?.()
  return {
    times: first.times,
    duration: first.duration,
    frameDuration: first.frameDuration,
    audioStreams: info.audioTracks.length,
    ...(channels !== undefined && Number.isSafeInteger(channels) && channels > 0 && { firstAudioChannels: channels }),
    videoStreams: catalog.length,
    ...(openEndedFragmentEdit && { openEndedFragmentEdit: true as const }),
    ...(inherited && catalog.length === 1 &&
      (info.audioTracks.length === 1 || (!info.audioTracks.length && silentPicture)) &&
      { inheritedFragmentOffsets: true as const }),
    selectedVideoStream: 0,
    videoTracks: catalog,
  }
}
