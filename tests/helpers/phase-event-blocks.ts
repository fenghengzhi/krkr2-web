import type { CapturedPhaseAudio } from './phase-capture-page.ts'

type Events = CapturedPhaseAudio['events']

/** The audio thread continues while the driver is receiving PCM. A 256-event
 * transfer may span the start of a recording, but never its reply barrier. */
export class PhaseEventBlocks {
  private readonly blocks = new Map<number, Events>()
  private consumed = 0
  readonly transfers: { start: number; end: number }[] = []

  accept(start: number, events: Events): void {
    const next = Math.max(this.consumed, this.transfers.at(-1)?.end ?? 0)
    if (!Number.isSafeInteger(start) || start < next || events.length !== 256 || this.blocks.size >= 256)
      throw new Error('Invalid or unconsumed phase event transfer')
    this.blocks.set(start, events)
    this.transfers.push({ start, end: start + events.length })
  }

  complete(capture: CapturedPhaseAudio): CapturedPhaseAudio {
    const range = capture.eventRange, tail = capture.gapEvents
    if (!range || !tail || range.gapStart !== this.consumed || !Number.isSafeInteger(range.start) ||
        !Number.isSafeInteger(range.end) || range.start < range.gapStart || range.end < range.start)
      throw new Error('Missing or unordered phase event range')
    const base = range.end - tail.length - capture.events.length
    if (base < this.consumed || tail.length !== Math.max(0, range.start - base))
      throw new Error('Phase event suffix crossed its recording boundary')
    const prefix: Events = []
    for (let offset = this.consumed; offset < base; offset += 256) {
      const chunk = this.blocks.get(offset)
      if (!chunk) throw new Error('Missing phase event transfer at ' + offset)
      prefix.push(...chunk)
    }
    if (this.consumed + prefix.length !== base ||
        [...this.blocks.keys()].some(offset => offset >= base && offset < range.end))
      throw new Error('Overlapping phase event ranges')
    for (let offset = this.consumed; offset < base; offset += 256) this.blocks.delete(offset)
    const complete = prefix.concat(tail, capture.events)
    const split = range.start - this.consumed
    this.consumed = range.end
    return { ...capture, gapEvents: complete.slice(0, split), events: complete.slice(split) }
  }
}
