import type { CapturedPhaseAudio, PhaseWindow } from './phase-capture-page.ts'

type Events = CapturedPhaseAudio['events']
type Message = Events[number]['message']

/** Serialized alone into the page. Short loops often repeat an identical
 * snapshot hundreds of times. Send the full objects once per block plus
 * a time and an index for EVERY observation, including coincident ones.
 * Playwright still transports the actual values, including undefined. */
export function installEventWriter() {
  const root = globalThis as PhaseWindow & {
    __phaseWriteBlock(offset: number, times: string, messages: Message[]): Promise<void>
  }
  root.__phaseWriteEvents = (offset, events) => {
    const messages: Message[] = [], keys = new Map<string, number>(), pairs: number[] = []
    for (const { contextTime, message } of events) {
      if (!Number.isFinite(contextTime) || contextTime < 0) throw new Error('Invalid mixer timestamp')
      // Only intern labels. All fields in a label are scalars or numeric
      // arrays. Distinguish absent properties, undefined and signed zero.
      const key = message.type === 'event' && message.event.type === 'label'
        ? JSON.stringify(message, (_, value) => {
          if (value === undefined) return { missing: true }
          if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Nonfinite label field')
          return Object.is(value, -0) ? { negativeZero: true } : value
        }) : undefined
      let index = key === undefined ? undefined : keys.get(key)
      if (index === undefined) {
        index = messages.push(message) - 1
        if (key !== undefined) keys.set(key, index)
      }
      pairs.push(contextTime, index)
    }
    return root.__phaseWriteBlock(offset, JSON.stringify(pairs), messages)
  }
}

/** The audio thread continues while the driver is receiving PCM. A 256-event
 * transfer may span the start of a recording, but never its reply barrier. */
export class PhaseEventBlocks {
  private readonly blocks = new Map<number, Events>()
  private consumed = 0
  readonly transfers: { start: number; end: number; messages: number }[] = []

  receive(start: number, times: string, messages: Message[]): void {
    const pairs: unknown = JSON.parse(times)
    if (!Array.isArray(pairs) || pairs.length !== 512 || !messages.length || messages.length > 256)
      throw new Error('Invalid phase event block')
    const rows: Events = []
    let next = 0
    for (let i = 0; i < pairs.length; i += 2) {
      const contextTime = pairs[i], index = pairs[i + 1]
      if (!Number.isFinite(contextTime) || contextTime < 0 || !Number.isInteger(index) ||
          index < 0 || index > next || !messages[index]) throw new Error('Invalid phase event index')
      const message = messages[index]!
      if (index === next) next++
      else if (message.type !== 'event' || message.event.type !== 'label')
        throw new Error('Unexpected repeated mixer message')
      rows.push({ contextTime, message: structuredClone(message) })
    }
    if (next !== messages.length) throw new Error('Unused phase event message')
    this.accept(start, rows, messages.length)
  }

  accept(start: number, events: Events, messages = events.length): void {
    const next = Math.max(this.consumed, this.transfers.at(-1)?.end ?? 0)
    if (!Number.isSafeInteger(start) || start < next || events.length !== 256 || this.blocks.size >= 256)
      throw new Error('Invalid or unconsumed phase event transfer')
    this.blocks.set(start, events)
    this.transfers.push({ start, end: start + events.length, messages })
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
