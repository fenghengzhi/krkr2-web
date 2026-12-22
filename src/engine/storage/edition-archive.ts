import type { ArchiveReader, Resource } from '../ports/storage.ts'
import { StorageSpellingIndex, storageLookupKey } from './spelling.ts'

// PKZIP has a final directory disk and possibly an executable first disk.
// Byte splits get their logical name from the first numbered part.
function volumeKey(name: string): string {
  return name.toLowerCase().replace(/(\.zipx?)\.\d{3,}$/, '$1')
    .replace(/\.(?:z\d{2,}|exe)$/, '.zip').replace(/\.zx\d{2,}$/, '.zipx')
}

/** Index requested ZIPs together, even when a player chose several updates
 * from a single large distribution. Never join an unrelated set of disks. */
export async function selectedEditions(entries: readonly Resource[], names: readonly string[], frozen: boolean,
  reader: ArchiveReader, checkpoint: () => Promise<void>): Promise<Map<string, Resource>> {
  // An equivalence is a way to choose a volume set. Never use it to
  // join a .001 from one spelling with a .002 from another edition.
  const wanted = new Set(names.map(storageLookupKey)), rootsByName = new StorageSpellingIndex()
  const parts = new Map<string, Resource[]>(), starts = new Set<string>()
  for (const [i, entry] of entries.entries()) {
    if (i % 256 === 0) await checkpoint()
    const key = volumeKey(entry.name)
    if (!wanted.has(key.normalize('NFC'))) continue
    const group = parts.get(key)
    if (group) group.push(entry)
    else parts.set(key, [entry])
    if (entry.name.toLowerCase().replace(/\.0{2,}1$/, '') === key) {
      starts.add(key)
      rootsByName.add(key)
    }
  }

  const result = new Map<string, Resource>()
  for (const name of names) {
    await checkpoint()
    const lower = name.toLowerCase()
    const key = frozen ? lower : rootsByName.find(lower, starts, 'ZIP edition') ?? lower
    const candidates = parts.get(key) ?? []
    // Byte splits can contain another edition differing only in case.
    // Preserve mixed-case numbering for an unambiguous single edition.
    const roots = new Set<string>()
    for (const file of candidates) {
      const root = file.name.replace(/\.0{2,}1$/, '')
      if (root.toLowerCase() === key) roots.add(root)
    }
    let selected = candidates
    if (roots.size > 1 || (candidates.some(file => file.name === name) &&
        candidates.some(file => /\.zipx?\.\d{3,}$/i.test(file.name)))) {
      if (!roots.has(name)) throw new Error('发行包内有多个同名游戏 ZIP，请填写完整路径并区分大小写：' + name)
      const stem = name.slice(0, name.lastIndexOf('.'))
      selected = candidates.filter(file => {
        const path = file.name.replace(/\.\d{3,}$/, '')
        return path === name || (/\.(?:zx?\d{2,}|exe)$/i.test(path) && path.slice(0, path.lastIndexOf('.')) === stem)
      })
    }
    const files = reader.joinVolumes ? await reader.joinVolumes(selected, checkpoint) : selected
    const exact = files.filter(file => file.name === name)
    const matches = frozen || exact.length ? exact : files.filter(file => file.name.toLowerCase() === key)
    if (!matches.length) throw new Error('未找到发行包内的游戏 ZIP：' + name)
    if (matches.length > 1) throw new Error('发行包内有多个同名游戏 ZIP，请填写完整路径并区分大小写：' + name)
    result.set(name, matches[0]!)
  }
  return result
}
