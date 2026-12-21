import type { LoopLink, PcmAccess, PcmReadRequest, StreamingPcmAsset } from '../ports/audio.ts'
import { matchesSliLink } from '../../formats/audio/sli.ts'
import { waveRampFrames } from './wave-crossfade.ts'

export const streamPageFrames = 4096
export const streamPagesPerVoice = 16
export const streamRequestsPerVoice = 4
export const streamPcmReservation = (channels: number) => streamPageFrames * streamPagesPerVoice * channels * 4

/** Only the realtime consumer owns this cache. The decoder sees copied page
 * requests; stale replies cannot select a new voice or advance its position. */
export class StreamPcm implements PcmAccess {
  readonly asset: StreamingPcmAsset
  /** Physical reads can follow these links without executing script flags,
   * moving the decoder's logical cursor, or guessing either side of a fade. */
  readonly fixedRoute: boolean
  private readonly orderedLinks: boolean
  private readonly rampFrames: number
  private readonly nonLoopingLinks: readonly LoopLink[]
  // Reuse scratch storage on the worklet's rolling path. Only a pending
  // live seek keeps a separate page list between mixer commands.
  private readonly planned: number[] = []
  private readonly visited = new Set<number>()
  private readonly pages = new Map<number, Float32Array[]>()
  private readonly pending = new Map<number, PcmReadRequest>()
  private readonly previewOnly = new Set<number>()
  private readonly failedPreviews = new Set<number>()
  private readonly requests: PcmReadRequest[] = []
  private readonly released = new Set<number>()
  private playbackSeek?: {
    preparation?: number
    until: number
    pages: number[]
    cursor: number
    looping: boolean
  }
  private serial = 1
  private failure?: Error
  private preflightPages?: Set<number>
  constructor(readonly id: number, asset: StreamingPcmAsset) {
    if (!Number.isSafeInteger(asset.streamId) || asset.streamId < 1 ||
        !Number.isSafeInteger(asset.sampleCount) || asset.sampleCount < 1 ||
        !Number.isInteger(asset.channels) || asset.channels < 1 || asset.channels > 8 ||
        asset.initial.length > streamPagesPerVoice) throw new Error('Invalid PCM stream metadata')
    this.asset = { ...asset, initial: [] }
    const links = asset.loops.links
    this.orderedLinks = links.every((link, i) =>
      Number.isSafeInteger(link.from) && Number.isSafeInteger(link.to) &&
      link.from >= 0 && link.from <= asset.sampleCount && link.to >= 0 && link.to < asset.sampleCount &&
      (i === 0 || links[i - 1]!.from <= link.from))
    this.rampFrames = links.some(link => link.smooth) ? waveRampFrames(asset.sampleRate) : 0
    this.fixedRoute = this.orderedLinks && links.every(link => !link.smooth && (link.condition === 'no' || link.variable === -1))
    this.nonLoopingLinks = this.fixedRoute && links.some(link => link.whenLooping)
      ? links.filter(link => !link.whenLooping) : links
    for (const block of asset.initial) this.store(block.position, block.data)
  }
  private store(position: number, data: Float32Array[]): void {
    const frames = Math.min(streamPageFrames, this.asset.sampleCount - position)
    if (!Number.isSafeInteger(position) || position < 0 || position % streamPageFrames || frames <= 0 ||
        data.length !== this.asset.channels || data.some((channel) => !(channel instanceof Float32Array) ||
          channel.length !== frames || channel.byteLength !== channel.buffer.byteLength))
      throw new Error('Invalid PCM stream page')
    for (const channel of data)
      for (const value of channel) if (!Number.isFinite(value)) throw new Error('Non-finite streamed PCM')
    this.pages.delete(position)
    this.pages.set(position, data)
    if (this.pages.size > streamPagesPerVoice) this.evict()
  }
  private evict(): void {
    const seek = this.playbackSeek
    let victim = this.pages.keys().next().value!
    if (seek) {
      // Normal rolling prefetch touched the far end of the old queue last.
      // Ordinary LRU would drop the *next* old page just as the destination
      // arrives, making one serial MP3 decoder seek back and forth. Protect
      // the staged range and keep the nearest remaining playback pages.
      const live = this.playbackPages(seek.cursor, streamPageFrames * streamPagesPerVoice, seek.looping)
      let farthest = -1
      for (const page of this.pages.keys()) {
        if (seek.pages.includes(page)) continue
        const index = live.indexOf(page), distance = index < 0 ? Infinity : index
        if (distance > farthest) { victim = page; farthest = distance }
      }
    }
    this.pages.delete(victim)
  }
  accept(request: PcmReadRequest, data?: Float32Array[], error?: string): void {
    const pending = this.pending.get(request.position)
    if (request.id !== this.id || request.streamId !== this.asset.streamId ||
        !pending || pending.serial !== request.serial || pending.frames !== request.frames) return
    this.pending.delete(request.position)
    const preview = this.previewOnly.delete(request.position)
    if (this.released.delete(request.serial)) return
    if (preview && error !== undefined) {
      // A superseded branch can fail without affecting the song. Suppress
      // repeated previews of that page. If Decode really needs it, request
      // it once as a normal read with the usual stream-wide error handling.
      if (this.failedPreviews.size >= streamPagesPerVoice)
        this.failedPreviews.delete(this.failedPreviews.values().next().value!)
      this.failedPreviews.add(request.position)
      return
    }
    if (error !== undefined) { this.finishPlaybackSeek(); this.failure = new Error(error); return }
    try {
      if (!data) throw new Error('PCM stream reply has no samples')
      this.store(request.position, data)
    } catch (error) { this.finishPlaybackSeek(); this.failure = error instanceof Error ? error : new Error(String(error)) }
  }
  /** Count the union of pages needed by one atomic output step. Overlapping
   * ranges share pages; separate steps can reuse the same bounded cache. */
  beginPreflight(): void {
    if (this.preflightPages) throw new Error('PCM stream preflight is already active')
    this.preflightPages = new Set()
  }
  endPreflight(): void { this.preflightPages = undefined }
  preparingPlaybackSeek(clock: number, cursor?: number, looping?: boolean): boolean {
    const seek = this.playbackSeek
    if (!seek) return false
    if (clock >= seek.until) { this.finishPlaybackSeek(); return false }
    if (cursor !== undefined) seek.cursor = cursor
    if (looping !== undefined) seek.looping = looping
    return true
  }
  private planRange(start: number, end: number, limit: number): boolean {
    for (let page = Math.floor(start / streamPageFrames) * streamPageFrames; page < end; page += streamPageFrames) {
      if (!this.planned.includes(page)) this.planned.push(page)
      if (this.planned.length >= limit) return false
    }
    return true
  }
  /** Collect distinct pages in playback order. A second visit to the same
   * jump target cannot expose another page on a fixed route. Only preview
   * bounded work even for malformed chains of zero-length jumps. */
  private playbackPages(position: number, frames: number, looping: boolean, limit = streamPagesPerVoice,
    flags?: readonly number[]): number[] {
    if (!this.fixedRoute && !flags) throw new Error('PCM playback route requires a decoder decision')
    if (!Number.isFinite(position) || position < 0 || position > this.asset.sampleCount ||
        !Number.isSafeInteger(frames) || frames < 0) throw new Error('Invalid PCM playback extent')
    const links = looping || flags ? this.asset.loops.links : this.nonLoopingLinks, pages = this.planned
    pages.length = 0
    this.visited.clear()
    // Honor the mixer's 4096-jump guard to find the first audible span.
    // Once we have PCM, limit speculative work on dense short phrases.
    let checks = 64
    for (let hops = 0; frames > 0 && hops < (flags || pages.length ? 64 : 4096); hops++) {
      let low = 0, high = links.length
      while (low < high) {
        const middle = (low + high) >>> 1
        if (links[middle]!.from < position) low = middle + 1
        else high = middle
      }
      // Flags are a hint for physical I/O only. Bound the search even if
      // thousands of disabled choices share the same sample. At the limit,
      // warm the unambiguous prefix and leave the decision to Decode.
      if (flags) {
        while (low < links.length && links[low]!.from < position + frames + this.rampFrames && checks > 0) {
          checks--
          if (matchesSliLink(links[low]!, flags, looping)) break
          low++
        }
      }
      const link = links[low], boundary = link?.from ?? this.asset.sampleCount,
        start = Math.floor(position), end = Math.min(start + frames, boundary)
      if (!this.planRange(start, end, limit)) return pages
      if (flags && checks && link?.smooth && boundary > start) {
        // As soon as Decode enters the pre-ramp it needs BOTH sides,
        // including the source beyond the cut and the target before it.
        // These pages are speculative. Only the decoder knows whether a
        // nearer event or a game flag will shorten or replace this ramp.
        const before = Math.min(this.rampFrames, boundary - start, link.to)
        if (end > boundary - before) {
          const after = Math.min(this.rampFrames, this.asset.sampleCount - boundary, this.asset.sampleCount - link.to)
          if (!this.planRange(boundary, boundary + after, limit) ||
              !this.planRange(link.to - before, link.to + after, limit)) return pages
        }
      }
      frames -= end - start
      if (!frames || !checks || (!link && !looping)) break
      position = link?.to ?? 0
      if (this.visited.has(position)) break
      this.visited.add(position)
    }
    return pages
  }
  private pagesReady(pages: readonly number[], preview = false, requestLimit = streamRequestsPerVoice): boolean {
    if (this.failure) throw this.failure
    let ready = true
    // Touch resident pages even after a miss. Issue up to four reads now
    // and let actual deliveries wake the host for the remaining pages.
    for (const page of pages) if (!this.requestPages(page, 1, preview, requestLimit)) ready = false
    return ready
  }
  readyForPlayback(position: number, frames: number, looping: boolean): boolean {
    return this.pagesReady(this.playbackPages(position, frames, looping))
  }
  /** Never use a preview for play/seek readiness. The actual Decode may
   * choose different pages after script edits or intervening flag labels. */
  prefetchConditional(position: number, frames: number, looping: boolean, flags: readonly number[], rolling = false): void {
    if (!this.orderedLinks) return this.prefetch(position)
    // During playback leave one read for a real Decode or seek after a
    // script changes the route. Allow the old previews to land without
    // evicting the nearest pages of the new route from the same cache.
    const requestLimit = rolling ? streamRequestsPerVoice - 1 : streamRequestsPerVoice
    const pageLimit = rolling ? streamPagesPerVoice - requestLimit : streamPagesPerVoice
    this.pagesReady(this.playbackPages(position, frames, looping, pageLimit, flags), true, requestLimit)
  }
  /** Keep both playheads within the same 16-page cache during a live seek. */
  readyForPlaybackSeek(position: number, frames: number, clock: number,
    cursor = 0, looping = false, preparation?: number): boolean {
    // SourceSeeks bounds a host operation to 20 seconds. This advisory horizon
    // also expires if a timed-out caller never makes another mixer request.
    // A newer attempt owns its own deadline; no delayed callback clears it.
    try {
      // The target may span several unrelated physical extents. Leave two
      // live interpolation pages and room for all previous decoder replies.
      const pages = this.playbackPages(position, frames, looping, streamPagesPerVoice - streamRequestsPerVoice - 2).slice()
      this.playbackSeek = { until: clock + 20, preparation, looping, cursor, pages }
      const ready = this.pagesReady(pages)
      if (ready) this.finishPlaybackSeek()
      return ready
    } catch (error) { this.finishPlaybackSeek(); throw error }
  }
  cancelPlaybackSeek(preparation: number | undefined): void {
    if (this.playbackSeek?.preparation === preparation) this.finishPlaybackSeek()
  }
  continuesPlaybackSeek(preparation: number | undefined): boolean {
    return !!this.playbackSeek && this.playbackSeek.preparation === preparation
  }
  finishPlaybackSeek(): void {
    this.playbackSeek = undefined
  }
  ready(position: number, frames: number): boolean {
    return this.requestPages(position, frames, false)
  }
  private requestPages(position: number, frames: number, preview: boolean, requestLimit = streamRequestsPerVoice): boolean {
    if (this.failure) throw this.failure
    if (!Number.isSafeInteger(position) || !Number.isSafeInteger(frames) || frames < 0)
      throw new Error('Invalid PCM stream read extent')
    const start = Math.max(0, position), end = Math.min(this.asset.sampleCount, position + frames)
    if (end <= start) return true
    if (end - start > streamPageFrames * (streamPagesPerVoice - 1))
      throw new Error('PCM stream read exceeds the page working set')
    let available = true
    for (let page = Math.floor(start / streamPageFrames) * streamPageFrames; page < end; page += streamPageFrames) {
      if (this.preflightPages) {
        this.preflightPages.add(page)
        if (this.preflightPages.size > streamPagesPerVoice)
          throw new Error('PCM stream output-step page budget exceeds 16 distinct pages')
      }
      const data = this.pages.get(page)
      if (data) {
        this.pages.delete(page)
        this.pages.set(page, data)
      } else {
        available = false
        if (preview && this.failedPreviews.has(page)) continue
        if (!preview) {
          // An in-flight preview is now required by the decoder or a seek.
          this.previewOnly.delete(page)
          this.failedPreviews.delete(page)
        }
        if (!this.pending.has(page) && this.pending.size < requestLimit) {
          const request = { id: this.id, streamId: this.asset.streamId, serial: this.serial++,
            position: page, frames: Math.min(streamPageFrames, this.asset.sampleCount - page) }
          this.pending.set(page, request)
          if (preview) this.previewOnly.add(page)
          this.requests.push(request)
        }
      }
    }
    return available
  }
  /** A visualization may see only pages already on the device. A read
   * must not promote a preview, touch playback LRU order or issue I/O. */
  copyResident(position: number, frames: number, dest: Float32Array[], offset: number): number {
    let copied = 0
    while (copied < frames) {
      const source = position + copied, start = Math.floor(source / streamPageFrames) * streamPageFrames
      const page = this.pages.get(start)
      if (!page) break
      const at = source - start, take = Math.min(frames - copied, page[0]!.length - at)
      if (take <= 0) break
      for (let c = 0; c < dest.length; c++)
        dest[c]!.set(page[c]!.subarray(at, at + take), offset + copied)
      copied += take
    }
    return copied
  }
  sample(channel: number, position: number): number {
    if (position < 0 || position >= this.asset.sampleCount) return 0
    const index = Math.floor(position), next = Math.min(index + 1, this.asset.sampleCount - 1), fraction = position - index
    const at = (frame: number) => {
      const page = Math.floor(frame / streamPageFrames) * streamPageFrames, data = this.pages.get(page)?.[channel]
      if (!data) throw new Error('Streamed PCM was sampled without reserving its pages')
      return data[frame - page]!
    }
    const first = at(index)
    return fraction ? first * (1 - fraction) + at(next) * fraction : first
  }
  takeRequests(): PcmReadRequest[] { return this.requests.splice(0) }
  releaseBuffer(): void {
    this.pages.clear()
    this.previewOnly.clear()
    this.failedPreviews.clear()
    this.finishPlaybackSeek()
    // Locally queued requests have not acquired a decoder permit yet.
    for (const request of this.requests) this.pending.delete(request.position)
    this.requests.length = 0
    // Keep outstanding reads in the same four-slot budget until their actual
    // replies arrive. A rapid replay must not create another four requests
    // while the decoder is still completing the previous buffer's work.
    for (const request of this.pending.values()) this.released.add(request.serial)
    this.failure = undefined
    // Keep serial monotonic: a decoder reply issued before release must not
    // satisfy a newly requested page after the same sound starts again.
  }
  prefetch(position: number): void {
    const first = Math.floor(Math.max(0, position) / streamPageFrames) * streamPageFrames
    this.ready(first, streamPageFrames * 3)
  }
  inspect(): { pages: number; pending: number; bytes: number } {
    return { pages: this.pages.size, pending: this.pending.size,
      bytes: [...this.pages.values()].reduce((sum, data) => sum + data.reduce((bytes, channel) => bytes + channel.byteLength, 0), 0) }
  }
}
