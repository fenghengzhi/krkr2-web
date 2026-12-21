/**
 * Filtered PCM source adapted from KRKR2 2.32stable WaveLoopManager::Decode.
 * Copyright (C) 2000 W.Dee <dee@kikyou.info> and contributors.
 * Kirikiri original license: public/licenses/phase-vocoder/.
 * Request units freeze their link/crossfade boundary before evaluating labels.
 */
import type { LoopLink, PcmAccess, WaveAsset } from '../ports/audio.ts'
import type { AudioFilterBudget, FilterPcmSource } from './audio-filter-chain.ts'
import { WaveSegmentQueue } from './audio-segments.ts'
import { applySliExpression, matchesSliLink } from '../../formats/audio/sli.ts'
import { fillWaveCrossfade, waveRampFrames } from './wave-crossfade.ts'

const lowerBound = <T>(items: T[], position: number, key: (item: T) => number): number => {
  let left = 0,
    right = items.length
  while (left < right) {
    const mid = (left + right) >>> 1
    if (key(items[mid]!) < position) left = mid + 1
    else right = mid
  }
  return left
}
const crossfadeCapacity = (asset: WaveAsset) =>
  asset.loops.links.some((link) => link.smooth)
    ? Math.min(asset.sampleCount, waveRampFrames(asset.sampleRate) * 2)
    : 0
export const filteredWaveSourceMemoryBytes = (asset: WaveAsset): number =>
  crossfadeCapacity(asset) * asset.channels * 4

/** No offline asset transformation: each read represents one upstream Decode request. */
export class FilteredWaveSource implements FilterPcmSource {
  private readonly crossfade: Float32Array[]
  private crossfadeLength = 0
  private crossfadePosition = 0
  private decoderPosition: number
  /** A short Decode can expose the endpoint label before its zero-frame retry.
   * That retry must not enqueue the same endpoint again. A real rewind/jump
   * starts a new traversal; ordinary labels keep their existing unit timing. */
  private eofLabelsQueued = false
  private pendingUnit?: { position: number; decoderPosition: number; eofLabelsQueued: boolean; frames: number; fade?: LoopLink }
  starved = false
  position: number
  constructor(
    readonly asset: WaveAsset,
    position: number,
    readonly flags: number[],
    private readonly looping: () => boolean,
    private readonly budget: () => AudioFilterBudget,
    private readonly access?: PcmAccess,
    private readonly freezeUnitOnStarvation = false,
  ) {
    if (asset.kind === 'stream' && !access) throw new Error('Streaming filtered source requires PCM access')
    this.position = Math.trunc(position)
    if (!Number.isSafeInteger(this.position) || position < 0 || position > asset.sampleCount)
      throw new Error('Filtered source position is outside the stream')
    this.decoderPosition = this.position
    const capacity = crossfadeCapacity(asset)
    this.crossfade = Array.from({ length: asset.channels }, () => new Float32Array(capacity))
  }
  private step(): void {
    if (--this.budget().sourceSteps < 0)
      throw new Error('Audio filter source-control budget exceeded')
  }
  /** WaveLoopManager::SetPosition changes future decoder reads, not PCM or
   * labels already held by the downstream playback/filter queues. */
  setPosition(position: number): void {
    this.position = this.decoderPosition = Math.trunc(position)
    this.crossfadeLength = this.crossfadePosition = 0
    this.eofLabelsQueued = false
    this.pendingUnit = undefined
    this.starved = false
  }
  /** A prepared ramp has already read past its target. Even if a later
   * flag cancels the logical jump, the next physical read starts here. */
  get nextReadPosition(): number { return this.decoderPosition }
  private reserveRead(frames: number): void {
    const budget = this.budget()
    if (frames > budget.sourceFrames) throw new Error('Audio filter source-read budget exceeded')
    budget.sourceFrames -= frames
  }
  private nearest(position: number, ignoreConditions = false): LoopLink | undefined {
    const links = this.asset.loops.links
    for (let i = lowerBound(links, position, (link) => link.from); i < links.length; i++) {
      this.step()
      const link = links[i]!
      if (ignoreConditions || matchesSliLink(link, this.flags, this.looping())) return link
    }
    return undefined
  }
  private expression(name: string): void {
    applySliExpression(this.flags, name)
  }
  private sample(channel: number, position: number): number {
    if (position < 0 || position >= this.asset.sampleCount) return 0
    if (this.access) return this.access.sample(channel, position)
    if (this.asset.kind !== 'pcm') throw new Error('Streaming filtered source requires PCM access')
    const data = this.asset.data[channel]!
    if (position < 0 || position >= data.length) return 0
    const index = Math.floor(position),
      fraction = position - index
    return data[index]! * (1 - fraction) + (data[index + 1] ?? data[index]!) * fraction
  }
  private ready(position: number, frames: number): boolean {
    const start = Math.max(0, position), end = Math.min(this.asset.sampleCount, position + frames)
    return end <= start || !this.access || this.access.ready(start, end - start)
  }
  private prepareCrossfade(link: LoopLink): boolean {
    const before = link.from - this.position,
      nearestTarget = this.nearest(link.to, true),
      after = Math.min(
        waveRampFrames(this.asset.sampleRate),
        this.asset.sampleCount - link.from,
        this.asset.sampleCount - link.to,
        nearestTarget ? nearestTarget.from - link.to : Infinity,
      ),
      count = before + after
    if (count > this.crossfade[0]!.length) throw new Error('Audio filter crossfade budget exceeded')
    const firstStart = this.decoderPosition,
      secondStart = link.to - before
    // Request both sides even if the first is missing. Neither decoder cursor
    // nor the crossfade workspace is committed until both ranges are present.
    const firstReady = this.ready(firstStart, count), secondReady = this.ready(secondStart, count)
    if (!firstReady || !secondReady) return false
    this.reserveRead(count * 2)
    fillWaveCrossfade(this.crossfade, firstStart, secondStart, before, after,
      this.asset.pcmEncoding, this.asset.bits, (channel, position) => this.sample(channel, position), () => this.step())
    // Native preparation leaves the real decoder after the target-side read.
    // A later flag change can cancel the logical jump without undoing this read.
    this.decoderPosition = Math.min(this.asset.sampleCount, secondStart + count)
    this.crossfadeLength = count
    this.crossfadePosition = 0
    return true
  }
  read(destination: readonly Float32Array[], frames: number, segments: WaveSegmentQueue): number {
    this.starved = false
    this.reserveRead(frames)
    const base = segments.length
    let written = 0,
      jumpsWithoutProgress = 0,
      committedPosition = this.position,
      committedDecoderPosition = this.decoderPosition,
      committedEofLabelsQueued = this.eofLabelsQueued
    const starve = () => {
      // Zero-length link traversal belongs to the next request unit. A target
      // page miss must not commit those jumps before any PCM can be read.
      this.position = committedPosition
      this.decoderPosition = committedDecoderPosition
      this.eofLabelsQueued = committedEofLabelsQueued
      this.starved = true
      return written
    }
    while (written < frames) {
      this.step()
      const pending = this.pendingUnit, link = pending ? undefined : this.nearest(this.position)
      let boundary: number | undefined
      if (pending) {
        // A decoder I/O wait does not run GetNearestEvent again. Script flag
        // changes apply to later units; seek/Stop rebuild this source instead.
        this.position = pending.position
        this.decoderPosition = pending.decoderPosition
        this.eofLabelsQueued = pending.eofLabelsQueued
        if (pending.fade && !this.prepareCrossfade(pending.fade)) return starve()
      }
      if (link) {
        if (link.from === this.position) {
          if (++jumpsWithoutProgress >= 10)
            throw new Error('Audio filter loop makes no forward progress')
          this.position = link.to
          this.eofLabelsQueued = false
          if (!this.crossfadeLength) this.decoderPosition = this.position
          continue
        }
        boundary = link.from
        if (link.smooth) {
          const before = Math.min(waveRampFrames(this.asset.sampleRate), link.from, link.to)
          if (link.from - before > this.position) boundary = link.from - before
          else if (!this.crossfadeLength && !this.prepareCrossfade(link)) {
            // GetNearestEvent has already selected the two sides of this
            // ramp. Preserve that read across page waits. The logical jump
            // at link.from still consults the then-current script flags.
            if (this.freezeUnitOnStarvation) this.pendingUnit = { position: this.position,
              decoderPosition: this.decoderPosition, eofLabelsQueued: this.eofLabelsQueued,
              frames: Math.min(frames - written, link.from - this.position), fade: link }
            return starve()
          }
        }
      }
      // Freeze this request unit before evaluating any flag expressions in it.
      // In particular a newly eligible link behind its end is not retroactive.
      let unit = pending?.frames ?? Math.min(
        frames - written,
        boundary === undefined ? Infinity : boundary - this.position,
      )
      if (this.crossfadeLength) unit = Math.min(unit, this.crossfadeLength - this.crossfadePosition)
      if (unit <= 0) throw new Error('Audio filter loop makes no forward progress')
      if (unit > frames - written) throw new Error('Pending Wave decode unit changed its destination extent')
      if (!this.crossfadeLength && !this.ready(this.decoderPosition, unit)) {
        if (this.freezeUnitOnStarvation) this.pendingUnit = { position: this.position,
          decoderPosition: this.decoderPosition, eofLabelsQueued: this.eofLabelsQueued, frames: unit }
        return starve()
      }
      this.pendingUnit = undefined
      jumpsWithoutProgress = 0
      const labels = this.asset.loops.labels,
        end = this.position + unit
      for (
        let i = lowerBound(labels, this.position, (label) => label.position);
        i < labels.length && labels[i]!.position < end;
        i++
      ) {
        this.step()
        const label = labels[i]!
        if (label.position === this.asset.sampleCount && this.eofLabelsQueued) continue
        this.expression(label.name)
        // Web normalization: locate the label in actual output once. The fixed
        // native source adds both per-request written and the growing queue
        // length, double-counting earlier units; that legacy quirk is excluded.
        segments.appendLabel(label.name, base + written + label.position - this.position)
      }
      if (end > this.asset.sampleCount) this.eofLabelsQueued = true
      // The native source records the requested unit before Decode reports an
      // EOF-short read. Real cursor/written progress below still uses decoded frames.
      segments.appendSegment({ start: this.position, length: unit, filteredLength: unit })
      if (this.crossfadeLength) {
        for (let channel = 0; channel < this.asset.channels; channel++)
          destination[channel]!.set(
            this.crossfade[channel]!.subarray(
              this.crossfadePosition,
              this.crossfadePosition + unit,
            ),
            written,
          )
        this.crossfadePosition += unit
        this.position += unit
        written += unit
        if (this.crossfadePosition === this.crossfadeLength) {
          this.crossfadeLength = 0
          this.crossfadePosition = 0
        }
      } else {
        const decoded = Math.max(0, Math.min(unit, this.asset.sampleCount - this.decoderPosition))
        for (let frame = 0; frame < decoded; frame++) {
          this.step()
          for (let channel = 0; channel < this.asset.channels; channel++)
            destination[channel]![written + frame] = this.sample(
              channel,
              this.decoderPosition + frame,
            )
        }
        this.position += decoded
        this.decoderPosition += decoded
        written += decoded
        if (decoded !== unit) {
          if (!this.looping() || this.position === 0) break
          this.position = 0
          this.decoderPosition = 0
          this.eofLabelsQueued = false
        }
      }
      committedPosition = this.position
      committedDecoderPosition = this.decoderPosition
      committedEofLabelsQueued = this.eofLabelsQueued
    }
    return written
  }
}
