/** File pickers and archives can supply canonically decomposed names. Only
 * use NFC to find an existing spelling. Addresses, archive entries and save
 * keys retain their original code units. Never fold compatibility characters. */
export const storageLookupKey = (name: string) => name.toLowerCase().normalize('NFC')

/** One-off lookups during import, before the game has a mounted index.
 * Keep every tie (including duplicate archive records) so the caller can
 * report ambiguous choices. Never use the lookup key as an installed path. */
export function matchingSpellings<T>(entries: Iterable<T>, wanted: string, nameOf: (entry: T) => string): T[] {
  const lower = wanted.toLowerCase(), key = lower.normalize('NFC'), matches: T[] = []
  let best = 0
  for (const entry of entries) {
    const name = nameOf(entry)
    let rank = 3
    if (name !== wanted) {
      if (best === 3) continue
      const folded = name.toLowerCase()
      if (folded === lower) rank = 2
      else if (best < 2 && folded.normalize('NFC') === key) rank = 1
      else continue
    }
    if (best < rank) { matches.length = 0; best = rank }
    matches.push(entry)
  }
  return matches
}

function remember(table: Map<string, string | null>, key: string, spelling: string): void {
  const previous = table.get(key)
  if (previous === undefined) table.set(key, spelling)
  else if (previous !== spelling) table.set(key, null)
}

/** Sparse index for an append/replace namespace. The original map already
 * indexes lowercase and composed keys. Keep only exceptions, including an
 * ambiguity marker if more than one distinct spelling used the same key. */
export class StorageSpellingIndex {
  private readonly variants = new Map<string, string | null>()
  private readonly decomposed = new Map<string, string | null>()

  add(name: string): void {
    const lower = name.toLowerCase(), composed = lower.normalize('NFC')
    if (name !== lower) remember(this.variants, lower, name)
    if (lower !== composed) remember(this.decomposed, composed, lower)
  }

  find(name: string, keys: { has(key: string): boolean }, kind = 'resource name',
    options?: { prefix?: string; underlying?: (path: string) => string | undefined }): string | undefined {
    if (keys.has(name)) return name
    const ambiguous = (): never => { throw new Error(`Ambiguous ${kind}: ${options?.prefix ?? ''}${name}`) }
    const indexed = (key: string) => keys.has(key) || this.variants.has(key)
    let lower = name.toLowerCase()
    // Prefer the old case-insensitive match even if another normalization
    // exists. On a miss, every equivalent lowercase spelling must agree.
    if (!indexed(lower)) {
      const composed = lower.normalize('NFC'), alternate = this.decomposed.get(composed)
      if (alternate === undefined && !indexed(composed)) return undefined
      // An overlay of one spelling must not hide another original file.
      // Consult the lower layer only on a possible normalization fallback.
      const original = options?.underlying?.(name)?.toLowerCase()
      if (original === lower) return undefined
      if (alternate === null || (alternate !== undefined && indexed(composed))) return ambiguous()
      lower = alternate ?? composed
      if (original !== undefined && original !== lower) return ambiguous()
    }
    const variant = this.variants.get(lower)
    if (variant === null || (variant !== undefined && keys.has(lower))) return ambiguous()
    return variant ?? (keys.has(lower) ? lower : undefined)
  }

  clear(): void {
    this.variants.clear()
    this.decomposed.clear()
  }
}
