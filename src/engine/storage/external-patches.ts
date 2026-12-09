import type { ArchiveReader, Resource } from '../ports/storage.ts'
import { extractStorageName } from './public-path.ts'

// Explicitly selected inputs are made available beside the program. KAG's
// original Initialize.tjs decides which patch numbers to register, and when.
export async function selectExternalPatches(resources: Resource[], paths: readonly string[],
  reader: ArchiveReader, checkpoint: () => Promise<void>) {
  const wanted = new Set(paths.map(path => path.toLowerCase())), matches = new Map<string, Resource[]>()
  for (const file of resources) {
    if (file.aliasOf || file.name.includes('>')) continue
    const key = file.name.toLowerCase()
    if (wanted.has(key)) {
      const candidates = matches.get(key) ?? []
      candidates.push(file)
      matches.set(key, candidates)
    }
  }
  const patches: Resource[] = []
  for (const path of paths) {
    await checkpoint()
    const candidates = matches.get(path.toLowerCase())
    if (!candidates?.length) throw new Error('未找到已导入的外置补丁：' + path)
    const exact = candidates.filter(file => file.name === path), found = exact.length ? exact : candidates
    if (found.length !== 1) throw new Error('外置补丁路径不唯一：' + path)
    const patch = found[0]!
    if (!await reader.probeXp3(patch, checkpoint)) throw new Error('外置补丁不是 XP3 文件：' + path)
    patches.push(patch)
  }
  await checkpoint()
  const selected = new Set(patches.map(patch => patch.name))
  return { patches, game: resources.filter(file => !selected.has((file.aliasOf ?? file.name).split('>', 1)[0]!)) }
}

export function mountExternalPatches(resources: Resource[], directory: string, patches: Resource[]): Resource[] {
  const mapped = new Map<string, { name: string; file: Resource }>()
  for (const file of patches) {
    const name = directory + extractStorageName(file.name)
    mapped.set(name.toLowerCase(), { name, file })
  }
  const applied = new Set<string>()
  const result: Resource[] = []
  for (const file of resources) {
    const owner = (file.aliasOf ?? file.name).split('>', 1)[0]!, key = owner.toLowerCase(), patch = mapped.get(key)
    if (!patch) { result.push(file); continue }
    if (file.aliasOf || file.name !== owner) continue
    if (applied.has(key)) throw new Error('游戏目录有多个同名补丁：' + owner)
    result.push({ ...patch.file, name: owner, archiveAliases: false })
    applied.add(key)
  }
  for (const [key, patch] of mapped) {
    if (!applied.has(key)) result.push({ ...patch.file, name: patch.name, archiveAliases: false })
  }
  return result
}
