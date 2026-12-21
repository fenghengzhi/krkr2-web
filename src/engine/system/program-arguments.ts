// SysInitImpl compares a requested name with the start of each option
// string. It accepts either '=' or end of string at the next character.
// Ordinary engine reads use the first value directly, including after a
// script has edited an option through a longer name such as "-route=west".
function terminated(text: string): string {
  const end = text.indexOf('\0')
  return end < 0 ? text : text.slice(0, end)
}

function matches(value: string, prefix: string): boolean {
  return value.startsWith(prefix) && (value.length === prefix.length || value[prefix.length] === '=')
}

export class ProgramArguments {
  private readonly first = new Map<string, string>()
  private readonly remaining = new Map<string, string[]>()

  constructor(host?: ReadonlyMap<string, string>) {
    if (host) this.append(host)
  }

  get options(): ReadonlyMap<string, string> { return this.first }

  /** Layers are appended in lookup order. Preserve repeated rows for
   * qualified requests without allocating a list for every ordinary key. */
  append(layer: ReadonlyMap<string, string>, repeats?: ReadonlyMap<string, readonly string[]>): void {
    for (const [key, raw] of layer) {
      const name = terminated(key), split = name.indexOf('=')
      const base = split < 0 ? name : name.slice(0, split)
      const insert = (value: string) => {
        const text = terminated(split < 0 ? value : name.slice(split + 1) + '=' + value)
        if (!this.first.has(base)) this.first.set(base, text)
        else {
          let rest = this.remaining.get(base)
          if (!rest) this.remaining.set(base, rest = [])
          rest.push(text)
        }
      }
      insert(raw)
      const extra = repeats?.get(key)
      if (extra) for (const value of extra) insert(value)
    }
  }

  get(request: string): string | undefined {
    const name = terminated(request), split = name.indexOf('=')
    if (split < 0) return this.first.get(name)
    const base = name.slice(0, split), prefix = name.slice(split + 1), first = this.first.get(base)
    if (first === undefined) return
    const value = matches(first, prefix) ? first : this.remaining.get(base)?.find(row => matches(row, prefix))
    if (value === undefined) return
    return value.length === prefix.length ? 'yes' : value.slice(prefix.length + 1)
  }

  /** Update the first matching row in place, or insert a new highest
   * priority row. Only a changed effective value affects live subsystems. */
  set(request: string, raw: string) {
    const name = terminated(request), split = name.indexOf('='), value = terminated(raw)
    const key = split < 0 ? name : name.slice(0, split), previous = this.first.get(key)
    if (split < 0) this.first.set(key, value)
    else {
      const prefix = name.slice(split + 1), next = prefix + '=' + value
      if (previous === undefined || matches(previous, prefix)) this.first.set(key, next)
      else {
        const rest = this.remaining.get(key) ?? [], index = rest.findIndex(row => matches(row, prefix))
        if (index >= 0) rest[index] = next
        else {
          rest.unshift(previous)
          this.remaining.set(key, rest)
          this.first.set(key, next)
        }
      }
    }
    return { key, previous, current: this.first.get(key)! }
  }
}
