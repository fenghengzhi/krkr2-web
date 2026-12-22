import type { ArchiveReader, Resource } from '../ports/storage.ts'
import { isZipName, isZipOrExecutableName } from '../../formats/archive-names.ts'
import { selectedEditions } from './edition-archive.ts'
import { extractStorageName } from './public-path.ts'
import { matchingSpellings, StorageSpellingIndex, storageLookupKey } from './spelling.ts'

export const isPatchName = (name: string) => /^patch(?:[2-9]|[1-9]\d+)?\.xp3$/i.test(name)

// Preserve exact spelling first. Never pick one translation by ZIP order.
function select(matches: ReadonlyMap<string, Resource[]>, path: string): Resource {
  const candidates = matches.get(storageLookupKey(path))
  if (!candidates?.length) throw new Error('未找到已导入的外置补丁：' + path)
  const found = matchingSpellings(candidates, path, file => file.name)
  if (found.length !== 1) throw new Error('外置补丁路径不唯一：' + path)
  return found[0]!
}
function add(matches: Map<string, Resource[]>, file: Resource) {
  const key = storageLookupKey(file.name), candidates = matches.get(key) ?? []
  candidates.push(file)
  matches.set(key, candidates)
}

async function packageMembers(source: Resource, wanted: (string | undefined)[], reader: ArchiveReader,
  checkpoint: () => Promise<void>, address = source.name): Promise<Resource[]> {
  if (wanted.includes(undefined) && wanted.length !== 1)
    throw new Error('请勿重复选择整个补丁包和包内的文件：' + address)
  const index = /\.exe$/i.test(source.name) && reader.openDistribution
    ? await reader.openDistribution(source, checkpoint) : await reader.open(source, checkpoint)
  await checkpoint()
  if (index?.kind !== 'zip') throw new Error('所选补丁包不是 ZIP：' + address)
  // Only descend into explicitly named update packages. Selecting a whole
  // package must never install translations bundled in sibling ZIPs.
  const direct: (string | undefined)[] = [], children = new Map<string, (string | undefined)[]>()
  for (const request of wanted) {
    if (request === undefined || (!request.includes('>') && !isZipName(request))) {
      direct.push(request)
      continue
    }
    const [name, ...rest] = request.split('>'), group = children.get(name!) ?? []
    group.push(rest.length ? rest.join('>') : undefined)
    children.set(name!, group)
  }
  const result = direct.length ? await patchFiles(index.entries, address, direct, reader, checkpoint) : []
  if (!children.size) return result
  const selected = await selectedEditions(index.entries, [...children.keys()], false, reader, checkpoint)
  for (const [name, child] of selected) {
    const patches = await packageMembers(child, children.get(name)!, reader, checkpoint, address + '>' + child.name)
    if (result.length + patches.length > 10000) throw new Error('外置补丁数量超出限制。')
    result.push(...patches)
  }
  return result
}

async function patchFiles(entries: readonly Resource[], address: string, wanted: (string | undefined)[],
  reader: ArchiveReader, checkpoint: () => Promise<void>): Promise<Resource[]> {
  const all = wanted.includes(undefined)
  const requested = new Set(wanted.map(name => name && storageLookupKey(name)))
  const starts = new Set<string>(), spellings = new StorageSpellingIndex()
  const parts: Resource[] = []
  for (const [i, file] of entries.entries()) {
    if (i % 256 === 0) await checkpoint()
    // Join only the selected patch's byte volumes. A broken split archive in
    // another edition must not prevent opening the selected translation.
    const path = file.name.replace(/\.\d{3,}$/, '')
    if (!isPatchName(extractStorageName(path)) || !all && !requested.has(storageLookupKey(path))) continue
    if (!all && (file.name === path || /\.0{2,}1$/.test(file.name))) {
      const key = path.toLowerCase()
      starts.add(key)
      spellings.add(key)
    }
    parts.push(file)
  }
  // Resolve from actual starts before joining anything. A missing part
  // cannot be supplied by the other spelling of the language directory.
  const paths = new Map<string, string>()
  for (const name of wanted) if (name !== undefined)
    paths.set(spellings.find(name.toLowerCase(), starts, 'patch edition') ?? name.toLowerCase(), name)
  const exactFiles = new Set<string>(), exactStarts = new Set<string>(), otherEditions = new Set<string>()
  if (!all) for (const file of parts) {
    const path = file.name.replace(/\.\d{3,}$/, ''), key = path.toLowerCase()
    if (file.name !== path && !/\.0{2,}1$/.test(file.name)) continue
    if (paths.get(key) !== path) otherEditions.add(key)
    else if (file.name === path) exactFiles.add(key)
    else exactStarts.add(key)
  }
  // Volume joining folds case. Isolate complete files from stray parts.
  // A lone split may mix casing, but two editions need exact paths.
  const selected = all ? parts : parts.filter(file => {
    const path = file.name.replace(/\.\d{3,}$/, ''), key = path.toLowerCase()
    return paths.has(key) && (paths.get(key) === path || !(exactFiles.has(key) || exactStarts.has(key) && otherEditions.has(key)))
  })
  const members = reader.joinVolumes ? await reader.joinVolumes(selected, checkpoint) : selected
  await checkpoint()
  if (all && members.length > 10000) throw new Error('外置补丁数量超出限制。')
  const matches = new Map<string, Resource[]>()
  for (const member of members) {
    if (!isPatchName(extractStorageName(member.name))) throw new Error('外置补丁分卷不完整：' + member.name)
    add(matches, member)
  }
  const chosen = wanted.flatMap(path => path === undefined ? members : [select(matches, path)])
  if (!chosen.length) throw new Error('补丁包中没有 patch.xp3、patch2.xp3 等文件：' + address)
  return chosen.map(member => ({ ...member, name: address + '>' + member.name }))
}

// Explicitly selected inputs are made available beside the program. KAG's
// original Initialize.tjs decides which patch numbers to register, and when.
export async function selectExternalPatches(resources: Resource[], paths: readonly string[],
  reader: ArchiveReader, checkpoint: () => Promise<void>) {
  const matches = new Map<string, Resource[]>()
  for (const [i, file] of resources.entries()) {
    if (i % 256 === 0) await checkpoint()
    if (file.aliasOf || file.name.includes('>')) continue
    add(matches, file)
  }
  const sources = new Map<Resource, (string | undefined)[]>()
  for (const path of paths) {
    const [outer, ...members] = path.split('>'), source = select(matches, outer!), requested = sources.get(source) ?? []
    requested.push(members.length ? members.join('>') : undefined)
    sources.set(source, requested)
  }
  const patches: Resource[] = [], installed = new Map<string, string>()
  for (const [source, requested] of sources) {
    await checkpoint()
    const entries = isZipOrExecutableName(source.name)
      ? await packageMembers(source, requested, reader, checkpoint) : [source]
    for (const patch of entries) {
      if (patches.length >= 10000 || patch.name.length > 4096) throw new Error('外置补丁数量或路径长度超出限制。')
      const name = extractStorageName(patch.name).toLowerCase(), prior = installed.get(name)
      if (prior) throw new Error('选中了同名外置补丁，请只指定其中一个完整路径：' + prior + '、' + patch.name)
      installed.set(name, patch.name)
      patches.push(patch)
    }
  }
  for (const patch of patches) {
    await checkpoint()
    if (!await reader.probeXp3(patch, checkpoint)) throw new Error('外置补丁不是 XP3 文件：' + patch.name)
  }
  await checkpoint()
  return { patches, sources: [...sources.keys()] }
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
