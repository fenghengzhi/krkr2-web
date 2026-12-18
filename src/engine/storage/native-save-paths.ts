import { MAX_SAVE_FILES } from '../ports/saves.ts'
import { normalizeResourcePath } from './public-path.ts'

/** A portable Windows save directory cannot contain two case variants of one
 * file, or a file where another path requires a directory. Check affected
 * paths so older, unrelated overlay entries can still be used. */
export function validateNativeSavePaths(paths: Iterable<string>, existing: Iterable<string> = []): void {
  const incoming = new Set<string>()
  for (const name of paths) {
    if (name.length > 4096 || name.includes('>') || normalizeResourcePath(name) !== name)
      throw new Error('无效的相对存档路径：' + name)
    const key = name.toLowerCase()
    if (incoming.has(key)) throw new Error('存档路径重复：' + name)
    incoming.add(key)
  }
  const files = new Set(incoming)
  for (const name of existing) files.add(name.toLowerCase())
  // Sorting with a separator makes descendants contiguous even when names
  // like "page-1" sort between "page" and "page/1" in a plain file list.
  const ordered = [...files].map((name) => name + '/').sort()
  for (let i = 0; i < ordered.length; i++) {
    const prefix = ordered[i]!, name = prefix.slice(0, -1)
    if (!incoming.has(name)) continue
    if (ordered[i + 1]?.startsWith(prefix)) throw new Error('存档文件与目录同名：' + name)
    for (let slash = name.indexOf('/'); slash >= 0; slash = name.indexOf('/', slash + 1))
      if (files.has(name.slice(0, slash))) throw new Error('存档文件与目录同名：' + name.slice(0, slash))
  }
}

/** Match legacy save directories using the same spelling rules as game
 * reads. A fold may change the number of UTF-16 code units in a name. */
export function versionSaveDirectory(directory: string) {
  if (directory !== '' && (typeof directory !== 'string' || directory.length > 4096 || directory.includes('>') ||
      normalizeResourcePath(directory) + '/' !== directory)) throw new Error('无效的存档目录')
  const lower = directory.toLowerCase(), depth = directory.split('/').length - 1
  return (path: string) => path.toLowerCase().startsWith(lower) ? path.split('/').slice(depth).join('/') : undefined
}

/** The picker supplies exact database keys. Check the destination spellings
 * together before opening any files. An empty choice never means "all". */
export function selectedVersionSaves(relative: ReturnType<typeof versionSaveDirectory>, selected: readonly string[]) {
  if (!Array.isArray(selected) || !selected.length) throw new Error('请选择要复制的存档文件')
  if (selected.length > MAX_SAVE_FILES) throw new Error('存档文件数量超过限制')
  const names: string[] = []
  for (const path of selected) {
    const name = typeof path === 'string' && relative(path)
    if (!name) throw new Error('所选文件不在来源存档目录中')
    names.push(name)
  }
  validateNativeSavePaths(names)
  return new Set<string>(selected)
}
