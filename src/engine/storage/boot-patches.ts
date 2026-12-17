import type { DiscEntry, DiscFilesystem } from '../../formats/disc/filesystem.ts'
import { discPathParts, foldDiscName } from '../../formats/disc/path.ts'
import type { ByteSource, Resource } from '../ports/storage.ts'
import type { GameProject } from './project.ts'
import { discAddress, extractStorageName } from './public-path.ts'
import { openResourceSource } from './resource-source.ts'

/** A per-launch view of the program directory. The physical filesystem can
 * also back another drive or a later insertion and must stay untouched. */
export function bootDiscPatches(project?: GameProject, files?: readonly Resource[]) {
  if (!project?.bootDisc || !project.externalPatches) {
    if (files?.length) throw new Error('未选择启动光盘的外置补丁。')
    return
  }
  const expected = project.externalPatches, names = files?.map(file => file.name).sort()
  if (!files || !names || names.length !== expected.length || expected.some((path, i) => path !== names[i]))
    throw new Error('启动光盘的外置补丁与所选文件不一致。')
  const { drive, path } = discAddress(project.executableDirectory)!
  const directory = foldDiscName(discPathParts(path).join('/'))
  const selected = new Map(files.map(file => [foldDiscName(extractStorageName(file.name)), file]))
  const views = new WeakMap<DiscFilesystem, DiscFilesystem>()
  return {
    drive, medium: project.bootDisc,
    async view(fs: DiscFilesystem, checkpoint: () => Promise<void>): Promise<DiscFilesystem> {
      const cached = views.get(fs)
      if (cached) return cached
      const recorded = await fs.list(path)
      if (!recorded) throw new Error('找不到启动光盘的游戏程序目录：' + path)
      const entries: DiscEntry[] = [], remaining = new Map(selected)
      for (const item of recorded) {
        if (entries.length % 256 === 0) await checkpoint()
        const key = foldDiscName(item.name), replacement = selected.get(key)
        if (!replacement) entries.push(item)
        else {
          if (item.directory || !remaining.delete(key)) throw new Error('启动光盘上的补丁路径有冲突：' + item.name)
          entries.push({ name: item.name, size: replacement.size, directory: false })
        }
      }
      for (const file of remaining.values()) {
        if (entries.length % 256 === 0) await checkpoint()
        entries.push({ name: extractStorageName(file.name), size: file.size, directory: false })
      }
      // The source object doubles as the archive cache token. Avoid reading
      // XP3 bodies just to enumerate files or to check a library import.
      const sources = new Map<Resource, ByteSource>()
      const overlay: DiscFilesystem = {
        async file(name) {
          const parts = discPathParts(name), leaf = parts.pop()
          const file = leaf && foldDiscName(parts.join('/')) === directory && selected.get(foldDiscName(leaf))
          if (!file) return fs.file(name)
          const existing = sources.get(file)
          if (existing) return existing
          const { source } = await openResourceSource(file, { checkpoint })
          if (!sources.has(file)) sources.set(file, source)
          return sources.get(file)
        },
        async list(name = '') {
          return foldDiscName(discPathParts(name).join('/')) === directory ? entries : fs.list(name)
        },
      }
      if (!views.has(fs)) views.set(fs, overlay)
      return views.get(fs)!
    },
  }
}
export type BootDiscPatches = NonNullable<ReturnType<typeof bootDiscPatches>>
