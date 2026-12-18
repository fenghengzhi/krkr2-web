import type { ArchiveReader, Resource } from '../ports/storage.ts'
import type { ProjectSelection } from './project.ts'
import { extractStorageName, extractStoragePath, normalizeResourcePath, parseStoragePath } from './public-path.ts'

// The stock KAG initializer opens these companions after the project starts.
// A replacement startup script inside a patch does not identify the base game.
const companion = /^(?:patch\d*|video|others|rule|sound|bgm|fgimage|bgimage|scenario|image|system)\.xp3$/i
type Selection = Exclude<ProjectSelection, { mode: 'collection' }>

/** Project selection and ZIP discovery can inspect the same immutable XP3.
 * Cache the presence of this launch's entry without retaining member data. */
export function namedXp3Lookup(entry: string, reader: ArchiveReader, checkpoint: () => Promise<void>) {
  const known = new WeakMap<Resource, boolean>()
  async function containsEntry(file: Resource) {
    await checkpoint()
    const cached = known.get(file)
    if (cached !== undefined) return cached
    let index: Awaited<ReturnType<ArchiveReader['open']>>
    try { index = await reader.open(file, checkpoint) }
    catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error
      await checkpoint()
      return false
    }
    let present = false
    if (index?.kind === 'xp3') {
      for (const [i, member] of index.entries.entries()) {
        if (i % 256 === 0) await checkpoint()
        let name: string
        try { name = normalizeResourcePath(member.name) } catch { return false }
        if (name.toLowerCase() === entry) { present = true; break }
      }
    }
    await checkpoint()
    known.set(file, present)
    return present
  }

  return async (files: readonly Resource[], choice: Selection, distribution?: string): Promise<Selection | undefined> => {
    const folder = choice.executableDirectory ?? '', wanted = choice.executable && parseStoragePath(choice.executable)
    if (wanted ? !/\.xp3$/i.test(wanted) : choice.mode === 'root' || !entry) return
    const candidates = files.filter(file => !file.aliasOf && !file.name.includes('>') && /\.xp3$/i.test(file.name))
    const root = (file: Resource): Selection => {
      let directory = file.name + '>'
      if (choice.mode === 'root' && choice.directory) {
        const [container, subdirectory] = choice.directory.split('>')
        if (subdirectory !== undefined && container!.toLowerCase() !== file.name.toLowerCase())
          throw new Error('项目目录与所选 XP3 游戏包不一致：' + choice.directory)
        directory += subdirectory ?? choice.directory
      }
      return { mode: 'root', directory, executableDirectory: folder || extractStoragePath(file.name) }
    }
    if (wanted) {
      let matches = candidates.filter(file => file.name.toLowerCase() === wanted.toLowerCase())
      const exact = matches.find(file => file.name === wanted)
      if (!matches.length && wanted === choice.executable && !wanted.includes('/'))
        matches = candidates.filter(file => extractStorageName(file.name).toLowerCase() === wanted.toLowerCase())
      if (!exact && matches.length > 1) throw new Error('有多个同名 XP3 游戏包，请填写包的完整导入路径。')
      const selected = exact ?? matches[0]
      if (!selected) return
      await checkpoint()
      if (!await reader.probeXp3(selected, checkpoint)) throw new Error('所选游戏包不是有效的 XP3：' + selected.name)
      await checkpoint()
      return root(selected)
    }
    let found: Resource | undefined
    for (const file of candidates) {
      if (folder && extractStoragePath(file.name).toLowerCase() !== folder.toLowerCase()) continue
      if (files.length > 1 && companion.test(extractStorageName(file.name))) continue
      if (!await containsEntry(file)) continue
      if (found) {
        const prefix = distribution ? distribution + '>' : ''
        throw new Error('多个 XP3 游戏包包含入口脚本，请在“游戏程序名或发行包”指定“' +
          prefix + found.name + '”或“' + prefix + file.name + '”。')
      }
      found = file
    }
    return found && root(found)
  }
}
