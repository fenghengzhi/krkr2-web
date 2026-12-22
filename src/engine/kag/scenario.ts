import { TvpError } from '../system/tvp-error.ts'
import type { DiscRevision } from '../ports/storage.ts'

export class Scenario {
  readonly lines: string[]
  private labels?: Map<string, number>
  private aliases: string[] = []
  private markers: number[] = []
  constructor(
    readonly name: string,
    source: string,
    fromCallback = false,
    private readonly media?: ReadonlySet<DiscRevision>,
  ) {
    // KAG consumes UTF-16 code units, strips leading tabs, and does not add a
    // phantom blank line for the final CR/LF. NUL terminates the native stream.
    const errorName = fromCallback ? source : name
    source = source.split('\0', 1)[0]!
    if (!source.length) throw new TvpError('TVPKAGNoLine', [errorName])
    this.lines = source.split(/\r\n|\r|\n/).map((line) => line.replace(/^\t+/, ''))
    if (this.lines.at(-1) === '') this.lines.pop()
  }
  /** Existing cursors can finish reading these immutable lines. A new
   * storage request must use the current disc's copy. */
  get current(): boolean {
    if (this.media) for (const revision of this.media) if (!revision.current) return false
    return true
  }
  ensureLabelCache(): void {
    if (this.labels) return
    const labels = new Map<string, number>(), counts = new Map<string, number>(), markers: number[] = []
    let previous = ''
    for (let i = 0; i < this.lines.length; i++) {
      const line = this.lines[i]!
      if (line[0] !== '*') continue
      // FindNearestLabel stops even at a bare asterisk. Such a line has
      // an empty alias and never becomes a GoToLabel destination.
      markers.push(i)
      if (line.length < 2) continue
      let label = line.split('|', 1)[0]!
      if (label === '*') {
        if (!previous) throw new TvpError('TVPKAGCannotOmmitFirstLabelName')
        label = previous
      }
      previous = label
      const count = (counts.get(label) ?? 0) + 1
      counts.set(label, count)
      if (count > 1) label += `:${count}`
      counts.set(label, 1)
      labels.set(label, i)
      this.aliases[i] = label
    }
    this.labels = labels
    this.markers = markers
  }
  /** An @call has already advanced. A label at the return line itself
   * belongs to the story still to be read, not to the caller's address. */
  returnAddress(line: number): { label: string; offset: number } {
    this.ensureLabelCache()
    let low = 0, high = this.markers.length
    while (low < high) {
      const index = low + Math.floor((high - low) / 2)
      if (this.markers[index]! < line) low = index + 1
      else high = index
    }
    if (!low) return { label: '', offset: line }
    const marker = this.markers[low - 1]!
    return { label: this.aliases[marker] ?? '', offset: line - marker }
  }
  label(line: number): string {
    this.ensureLabelCache()
    return this.aliases[line] ?? ''
  }
  find(label: string): number {
    this.ensureLabelCache()
    const line = this.labels!.get(label)
    if (line === undefined) throw new TvpError('TVPKAGLabelNotFound', [this.name, label])
    return line
  }
}
