import { videoSourceLimits, type VideoCommand, type VideoTimeline } from '../../../engine/ports/video.ts'
import { mp4MetadataSource, type Mp4BlobSource, type Mp4Metadata } from '../../../formats/video/mp4-source.ts'
import { selectMp4Tracks, selectMp4TracksBlob, type CompletedFragmentDuration } from '../../../formats/video/mp4-audio.ts'
import { silentFragment, silentFragmentSize, type SilentAudioOpening, type SilentAudioTail } from '../../../formats/video/mp4-silence.ts'

type OpeningDecoder = Pick<HTMLVideoElement,
  'currentTime' | 'duration' | 'paused' | 'seeking' | 'ended' | 'readyState' | 'error' | 'seekable'>

export const videoEncodedLimits = Object.freeze({
  sourceBytes: videoSourceLimits.bufferedBytes,
  borrowedBytes: videoSourceLimits.borrowedBytes,
  ownedBytes: 256 * 1024 * 1024,
})
export interface VideoEncodedSource {
  readonly size: number
  readonly bytes?: Uint8Array
  readonly blob?: Blob
  readonly metadata?: Mp4BlobSource
  retain(): VideoEncodedSource
  release(): void
}
export interface VideoEncodedVariant {
  readonly url: string
  readonly size: number
  /** Only available when all durations were synthesized for this selection. */
  readonly fragments?: {
    /** The original zero movie duration has been restored. An individual
     * delayed audio header may subsequently need an absolute endpoint. */
    readonly original: boolean
    overstated(seconds: number): boolean
    presentationSeconds(seconds: number): number
    /** True only after real playback crosses a verified audio endpoint
     * on a decoder that still advertises a second copy of the movie. */
    reachedAudioEnd(duration: number, position: number): boolean
    missingDelay(seconds: number, start: number): boolean
    includeDelay(seconds: number, start: number): void
    needsOpening(video: OpeningDecoder, firstPictureMs: number): boolean
    includeOpening(video: OpeningDecoder, firstPictureMs: number): void
    tailIndex(video: Pick<HTMLVideoElement, 'duration' | 'seekable'>): 'ready' | 'pending' | 'short'
    extendTail(video: Pick<HTMLVideoElement, 'duration' | 'seekable'>): void
    readonly sampleEnd: number
    restore(): void
  }
  release(): void
}

/** A decoder may add the empty movie's completed duration or the initial
 * composition offset a second time. Allow one millisecond of rounding at
 * either observed boundary. */
function fragmentDurationAction(clock: CompletedFragmentDuration, seconds: number): 'keep' | 'restore' | 'audio' {
  const end = clock.seconds, header = clock.headerSeconds, offset = clock.repeatedOffsetEnd
  if (!Number.isFinite(seconds) || !Number.isFinite(header) || !(end > 0) || seconds <= header + .001001) return 'keep'
  if (offset !== undefined && offset > header + .002002 && Math.abs(seconds - offset) <= .001001) return 'restore'
  // The edited movie duration can be followed by the whole encoded
  // video duration, including preroll. The empty edit belongs to the
  // movie clock only. Do not add it a second time for delayed openings.
  if (clock.encodedVideoSeconds !== undefined &&
      Math.abs(seconds - header - clock.encodedVideoSeconds) <= .001001) return 'restore'
  if (Math.min(Math.abs(seconds - end * 2), Math.abs(seconds - end - header),
      Math.abs(seconds - header * 2)) > .001001) return 'keep'
  // The sum of the movie and raw video clocks can be indistinguishable
  // from a duplicated duration. Retain the completed headers when the
  // selected sound reaches that raw endpoint after the picture edit.
  return clock.audioTailMatchesVideo ? 'audio' : 'restore'
}

/** Whether the decoder needs to reopen with the original zero headers. */
export function overstatedFragmentDuration(clock: CompletedFragmentDuration, seconds: number): boolean {
  return fragmentDurationAction(clock, seconds) === 'restore'
}

function patchFragmentFields(blob: Blob, fields: readonly { offset: number; width: number; ticks?: number }[]): Blob {
  const parts: BlobPart[] = []
  let at = 0
  for (const { offset, width, ticks } of fields) {
    if (!Number.isSafeInteger(offset) || offset < at || (width !== 4 && width !== 8) || offset > blob.size - width)
      throw new Error('Invalid MP4 duration field')
    const bytes = new Uint8Array(width)
    if (ticks !== undefined) {
      const view = new DataView(bytes.buffer)
      if (width === 8) view.setBigUint64(0, BigInt(ticks))
      else view.setUint32(0, ticks)
    }
    parts.push(blob.slice(at, offset), bytes)
    at = offset + width
  }
  parts.push(blob.slice(at))
  return new Blob(parts, { type: blob.type })
}
function originalDurationBlob(blob: Blob, timing: CompletedFragmentDuration, includeDelay: boolean): Blob {
  const audio = includeDelay ? timing.delayedAudio : undefined
  return patchFragmentFields(blob, audio ? timing.fields.map(field =>
    field.offset === audio.offset ? { ...field, ticks: audio.ticks } : field) : timing.fields)
}
function silentOpeningBlob(blob: Blob, opening: SilentAudioOpening): Blob {
  // Patch in the original coordinate system, then exchange unused header
  // space for the prefix. No original media data or seek index moves.
  const { skipEnd, movieEnd, track, samples } = opening
  const silence = silentFragment({ track, samples, sequence: 0, decodeTime: 0 })
  if (skipEnd < silence.length || skipEnd > movieEnd || movieEnd > blob.size)
    throw new Error('Invalid MP4 silent opening extent')
  return new Blob([blob.slice(0, skipEnd - silence.length), blob.slice(skipEnd, movieEnd),
    silence, blob.slice(movieEnd)], { type: blob.type })
}
function silentTailBlob(blob: Blob, tail: SilentAudioTail, updateDurations: boolean): Blob {
  // A decoder which needed zero duration fields must continue to derive
  // its end from the fragment samples, including the appended silence.
  if (tail.offset > blob.size || tail.durations.some(item => item.offset + item.width > tail.offset))
    throw new Error('Invalid MP4 silent tail offset')
  const body = updateDurations ? patchFragmentFields(blob, tail.durations) : blob
  return new Blob([body.slice(0, tail.offset), silentFragment(tail), body.slice(tail.offset)], { type: blob.type })
}

interface SourceRecord {
  data?: Blob | Uint8Array
  metadata?: Mp4BlobSource
  size: number
  references: number
}
type OpenBytes = Extract<VideoCommand, { op: 'open' }>['bytes']

/** Charge resident encoded copies separately from file views. Blob variants
 * lease the backing until their last URL is revoked. Decoder allocations and
 * delayed garbage collection are outside this accounting. */
export class VideoEncodedResources {
  private sourceBytes = 0
  private borrowedBytes = 0
  private ownedBytes = 0
  private sources = 0
  private readonly limits: typeof videoEncodedLimits
  constructor(limits: Partial<typeof videoEncodedLimits> = {}) {
    this.limits = { ...videoEncodedLimits, ...limits }
    for (const key of ['sourceBytes', 'borrowedBytes', 'ownedBytes'] as const)
      if (!Number.isSafeInteger(this.limits[key]) || this.limits[key] < 0 || this.limits[key] > videoEncodedLimits[key])
        throw new Error('Invalid video encoded resource limit')
  }
  private charge(bytes: number): void {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > this.limits.ownedBytes - this.ownedBytes)
      throw new Error('Video owned encoded resource budget exceeded')
    this.ownedBytes += bytes
  }
  source(input: OpenBytes, takeRelease?: () => (() => void) | undefined, boxes?: Mp4Metadata): VideoEncodedSource {
    let data: Uint8Array | Blob, borrowed = false
    if (input instanceof Uint8Array) data = input
    else {
      if (!(input.blob instanceof Blob) || typeof input.buffered !== 'boolean')
        throw new Error('Invalid video Blob source')
      data = input.blob
      borrowed = !input.buffered
    }
    const size = data instanceof Uint8Array ? data.byteLength : data.size,
      pool = borrowed ? 'borrowedBytes' : 'sourceBytes'
    if (!Number.isSafeInteger(size) || size < 0 || size > this.limits[pool] - this[pool])
      throw new Error('Video source resource budget exceeded')
    if (boxes && !(data instanceof Blob)) throw new Error('MP4 metadata requires a Blob source')
    const metadata = boxes && mp4MetadataSource(size, boxes),
      owned = (borrowed ? 0 : size) + (metadata?.retainedBytes ?? 0)
    this.charge(owned)
    this[pool] += size
    this.sources++
    const record: SourceRecord = { data, metadata, size, references: 0 }, onRelease = takeRelease?.()
    const lease = (): VideoEncodedSource => {
      record.references++
      let live = true
      const current = () => {
        if (!live || !record.data) throw new Error('Video encoded source is closed')
        return record.data
      }
      return {
        size: record.size,
        get bytes() { const value = current(); return value instanceof Uint8Array ? value : undefined },
        get blob() { const value = current(); return value instanceof Blob ? value : undefined },
        get metadata() { current(); return record.metadata },
        retain() { current(); return lease() },
        release: () => {
          if (!live) return
          live = false
          if (--record.references) return
          record.data = record.metadata = undefined
          this[pool] -= record.size
          this.ownedBytes -= owned
          this.sources--
          onRelease?.()
        },
      }
    }
    return lease()
  }
  private publish(create: () => Blob, release: () => void, timing?: CompletedFragmentDuration,
    preferOriginal = false): VideoEncodedVariant {
    let url: string, size: number, completed: Blob | undefined, delayed: Blob | undefined, extra = 0, live = true
    let extendable: Blob | undefined, extended: SilentAudioTail | undefined
    let openingBase: Blob | undefined, prefixed: SilentAudioOpening | undefined
    const needsOpening = (video: OpeningDecoder, firstPictureMs: number) => {
      const opening = timing?.silentOpening
      if (!live || !openingBase || !timing || !opening || !video.paused || video.seeking ||
          video.error || video.ended || video.readyState < 2) return false
      const ranges = video.seekable
      return ranges.length === 1 && ranges.start(0) === 0 &&
        Math.abs(video.currentTime - opening.delay) <= .000001 &&
        Math.abs(firstPictureMs / 1000 - opening.pictureStart) <= .000001 &&
        Math.abs(video.duration - timing.seconds) <= .000001 && Math.abs(ranges.end(0) - timing.seconds) <= .000001
    }
    const tailIndex = (video: Pick<HTMLVideoElement, 'duration' | 'seekable'>): 'ready' | 'pending' | 'short' => {
      const tail = timing?.silentTail
      if (!live || !extendable || !timing || !tail || !Number.isFinite(video.duration) ||
          Math.abs(video.duration - timing.seconds) > .000001) return 'ready'
      const ranges = video.seekable
      if (ranges.length !== 1) return 'ready'
      const start = ranges.start(0), end = ranges.end(0)
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start ||
          Math.abs(start - tail.pictureStart) > .000001) return 'ready'
      if (end < tail.audioEnd - .000001) return 'pending'
      return Math.abs(end - tail.audioEnd) <= .000001 ? 'short' : 'ready'
    }
    const missingDelay = (seconds: number, start: number) => {
      const audio = timing?.delayedAudio
      return !!(live && delayed && timing && audio && seconds > 0 && seconds < timing.seconds - .001001 &&
        Math.abs(start - audio.delay) <= .000001 && Math.abs(seconds + audio.delay - timing.seconds) <= .001001)
    }
    const restore = (blob: Blob, clock: CompletedFragmentDuration, includeDelay = false) => {
      // Header rollback and a clipped audio seek range are independent.
      // Keep an already confirmed silent end across rollback, and let the
      // replacement decoder report a clipped range if it is the first to do so.
      const cost = clock.fields.reduce((sum, field) => sum + field.width, 0) +
        (extended ? silentFragmentSize(extended.samples) : 0)
      this.charge(cost)
      try {
        const original = originalDurationBlob(blob, clock, includeDelay)
        const restored = extended ? silentTailBlob(original, extended, false) : original
        const next = URL.createObjectURL(restored)
        // Always rebuild from the selected bytes so views never form a
        // chain of superseded headers. Keep only one optional retry.
        delayed = !includeDelay && clock.delayedAudio ? blob : undefined
        extendable = !extended && clock.silentTail ? restored : undefined
        size = restored.size
        this.ownedBytes -= extra
        extra = cost
        return next
      } catch (error) { this.ownedBytes -= cost; throw error }
    }
    try {
      const blob = create()
      size = blob.size
      if (timing?.silentOpening) openingBase = blob
      if (timing && preferOriginal) url = restore(blob, timing)
      else {
        const header = timing?.fragmentHeader
        let published = blob
        if (header) {
          // Keep the selected Blob for a byte-exact duration rollback. Only
          // the published URL sees the additional movie fragment header.
          const { offset, bytes } = header
          if (!Number.isSafeInteger(offset) || offset < 0 || offset > size - bytes.length)
            throw new Error('Invalid MP4 fragment duration patch')
          this.charge(bytes.length)
          extra = bytes.length
          published = new Blob([blob.slice(0, offset), bytes, blob.slice(offset + bytes.length)], { type: blob.type })
        }
        // A single-language movie may have its own mehd or no spare trex
        // slot for one. Neither affects the address of the final mfra.
        if (timing?.silentTail) extendable = published
        url = URL.createObjectURL(published)
        if (timing) completed = blob
      }
    } catch (error) { this.ownedBytes -= extra; release(); throw error }
    return {
      get url() { return url }, get size() { return size },
      fragments: timing && {
        get original() { return !completed },
        sampleEnd: timing.seconds,
        overstated: seconds => overstatedFragmentDuration(timing, seconds),
        presentationSeconds: seconds => {
          // Some demuxers include the priming packet removed by elst.
          // A short voice can only expose the later raw end once its
          // decoder copy actually includes the silent fragment.
          const rawEnd = prefixed?.untrimmedAudioEnd ?? extended?.untrimmedAudioEnd ?? timing.untrimmedAudioEnd
          if (rawEnd !== undefined && Math.abs(seconds - rawEnd) <= .000001) return timing.seconds
          // The rounded-up movie tick may also be exposed directly.
          if (timing.audioTailMatchesVideo && seconds > timing.seconds &&
              ((seconds - timing.seconds <= .001001 && Math.abs(seconds - timing.headerSeconds) <= .000001) ||
               fragmentDurationAction(timing, seconds) === 'audio')) return timing.seconds
          return seconds
        },
        // Allow a DOM clock truncated to whole microseconds.
        reachedAudioEnd: (duration, position) => Number.isFinite(position) && position >= timing.seconds - .000001 &&
          fragmentDurationAction(timing, duration) === 'audio',
        missingDelay,
        needsOpening,
        includeOpening: (video, firstPictureMs) => {
          const opening = timing.silentOpening
          if (!openingBase || !opening || !needsOpening(video, firstPictureMs))
            throw new Error('MP4 silent opening correction is not available')
          // Keep zero movie headers. Only the audio media duration becomes
          // the new packet end, before trimming the excess at the front.
          const fields = [...timing.fields.filter(field => field.offset !== timing.delayedAudio?.offset),
            ...opening.fields].sort((a, b) => a.offset - b.offset)
          const cost = fields.reduce((sum, field) => sum + field.width, silentFragmentSize(opening.samples))
          this.charge(cost)
          const old = url
          try {
            const next = silentOpeningBlob(patchFragmentFields(openingBase, fields), opening)
            url = URL.createObjectURL(next)
            this.ownedBytes -= extra
            extra = cost
            prefixed = opening
            completed = delayed = openingBase = undefined
          } catch (error) { this.ownedBytes -= cost; throw error }
          URL.revokeObjectURL(old)
        },
        tailIndex,
        extendTail: video => {
          const tail = timing.silentTail
          if (!extendable || !tail || tailIndex(video) !== 'short')
            throw new Error('MP4 silent tail correction is not available')
          const cost = silentFragmentSize(tail.samples) +
            (completed ? tail.durations.reduce((sum, item) => sum + item.width, 0) : 0)
          this.charge(cost)
          const old = url
          try {
            const next = silentTailBlob(extendable, tail, !!completed)
            url = URL.createObjectURL(next)
            size = next.size
            extra += cost
            extended = tail
            extendable = undefined
          } catch (error) { this.ownedBytes -= cost; throw error }
          URL.revokeObjectURL(old)
        },
        includeDelay: (seconds, start) => {
          if (!delayed || !missingDelay(seconds, start)) throw new Error('MP4 delayed audio correction is not available')
          const old = url
          url = restore(delayed, timing, true)
          URL.revokeObjectURL(old)
        },
        restore: () => {
          if (!live || !completed) throw new Error('MP4 duration fallback is not available')
          const old = url
          url = restore(completed, timing)
          completed = undefined
          URL.revokeObjectURL(old)
        },
      },
      release: () => {
        if (!live) return
        live = false
        completed = delayed = extendable = openingBase = undefined
        this.ownedBytes -= extra
        try { URL.revokeObjectURL(url) } finally { release() }
      },
    }
  }
  private copy(bytes: Uint8Array, mime: string, timing?: CompletedFragmentDuration,
    preferOriginal = false): VideoEncodedVariant {
    const size = bytes.byteLength
    this.charge(size)
    return this.publish(() => new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }),
      () => { this.ownedBytes -= size }, timing, preferOriginal)
  }
  original(source: VideoEncodedSource, mime: string): VideoEncodedVariant {
    const blob = source.blob
    if (!blob) return this.copy(source.bytes!, mime)
    const backing = source.retain()
    return this.publish(() => blob.slice(0, blob.size, mime), () => backing.release())
  }
  private patched(source: VideoEncodedSource, blob: Blob, patches: readonly { offset: number; bytes: Uint8Array }[],
    mime: string, timing?: CompletedFragmentDuration, preferOriginal = false): VideoEncodedVariant {
    const parts: BlobPart[] = []
    let end = 0, patchBytes = 0
    for (const patch of patches) {
      if (!Number.isSafeInteger(patch.offset) || patch.offset < end || !patch.bytes.length ||
          patch.bytes.length > blob.size - patch.offset)
        throw new Error('Invalid MP4 selection patch extent')
      if (patch.offset > end) parts.push(blob.slice(end, patch.offset))
      parts.push(patch.bytes as Uint8Array<ArrayBuffer>)
      end = patch.offset + patch.bytes.length
      patchBytes += patch.bytes.length
    }
    if (end < blob.size) parts.push(blob.slice(end))
    this.charge(patchBytes)
    const backing = source.retain()
    return this.publish(() => new Blob(parts, { type: mime }), () => {
      this.ownedBytes -= patchBytes
      backing.release()
    }, timing, preferOriginal)
  }
  async select(source: VideoEncodedSource, index: number, timeline: VideoTimeline,
    mime: string, valid: () => void, preferOriginal = false): Promise<VideoEncodedVariant> {
    valid()
    // With no alternative streams, keep the authored enable flags and
    // alternate groups. Address-only repairs still leave durations alone.
    const retained = source.retain(), video = timeline.selectedVideoStream ?? 0,
      single = timeline.videoStreams === 1 && timeline.audioStreams <= 1 &&
        !!(timeline.inheritedFragmentOffsets || timeline.openEndedFragmentEdit),
      addressOnly = single && timeline.inheritedFragmentOffsets === true && !timeline.openEndedFragmentEdit,
      selection = { video, ...(timeline.audioStreams ? { audio: index } : {}) }
    let temporary = 0
    const reserveMetadata = (bytes: number) => { this.charge(bytes); temporary += bytes }
    const options = { checkpoint: valid, yieldControl: () => new Promise<void>((resolve) => setTimeout(resolve, 0)), reserveMetadata,
      completeFragmentDurations: !addressOnly, preserveTrackHeaders: single }
    try {
      const blob = retained.blob
      if (!blob) reserveMetadata(retained.size)
      const selected = blob ? await selectMp4TracksBlob(retained.metadata ?? blob, selection, options)
        : await selectMp4Tracks(retained.bytes!, selection, options)
      valid()
      if (!selected) throw new Error('Alternate stream selection requires a supported MP4 container')
      const size = 'patches' in selected ? selected.size : selected.bytes.length
      if (size !== retained.size || selected.audioStreams !== timeline.audioStreams ||
          selected.videoStreams !== timeline.videoStreams ||
          (timeline.videoTracks && selected.selectedVideoTrackId !== timeline.videoTracks[video]?.id))
        throw new Error('MP4 stream selection disagrees with the original video timeline')
      return 'patches' in selected
        ? this.patched(retained, blob!, selected.patches, mime, selected.completedDuration, preferOriginal)
        : this.copy(selected.bytes, mime, selected.completedDuration, preferOriginal)
    } finally {
      this.ownedBytes -= temporary
      retained.release()
    }
  }
  inspect(): { sources: number; sourceBytes: number; ownedBytes: number } {
    return { sources: this.sources, sourceBytes: this.sourceBytes + this.borrowedBytes, ownedBytes: this.ownedBytes }
  }
}
