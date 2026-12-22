import { copyProjectSelection, launcherConfigKey, projectExecutableResource, type GameProject, type ProjectSelection } from '../engine/storage/project.ts'
import { matchingSpellings } from '../engine/storage/spelling.ts'
import { chopStorageExt, extractStoragePath, normalizeResourcePath, parseStoragePath } from '../engine/storage/public-path.ts'
import { isZipName } from '../formats/archive-names.ts'
import type { LauncherConfig } from '../protocol/session.ts'

/** Use names from the actual local mount. A config is a hint for choosing
 * a launcher, never a reason to change the mount or save namespace on import.
 * A ZIP's installed files are separate from files beside the ZIP. */
export function localLauncherConfigs(
  files: readonly ({ path: string } | { name: string; aliasOf?: string })[],
  selection: ProjectSelection, project?: GameProject,
): LauncherConfig[] {
  if (project?.bootDisc || project?.executable || selection.mode === 'root') return []
  // Selecting an edition ZIP can still leave several programs inside it.
  if (selection.mode === 'auto' && (!project || (selection.executable &&
      !(project.distribution && isZipName(selection.executable))))) return []
  const folder = project?.executableDirectory.toLowerCase()
  const launchers = new Set<string>(), configs = new Map<string, Set<string>>()
  for (const file of files) {
    if ('aliasOf' in file && file.aliasOf) continue
    const path = 'name' in file ? file.name : file.path
    if (!/\.(?:exe|cf)$/i.test(path) || path.length > 4096 || /[>\r\n\0]/.test(path)) continue
    // A displayed filename must be usable verbatim in the program field.
    // Storage selectors give additional meaning to all-dot components.
    const name = path.replaceAll('\\', '/')
    try {
      if (name !== name.trim() || normalizeResourcePath(name) !== name || parseStoragePath(name) !== name) continue
    } catch { continue }
    if (folder !== undefined && extractStoragePath(name).toLowerCase() !== folder) continue
    if (/\.exe$/i.test(name)) launchers.add(name)
    else {
      const key = launcherConfigKey(name), group = configs.get(key)
      if (group) group.add(name)
      else configs.set(key, new Set([name]))
    }
  }
  // In automatic mode a sole launcher or the selected combined game
  // already supplies its own options. A collection has no launcher.
  if (project && projectExecutableResource(Array.from(launchers, name => ({ name })), project)) return []
  const pairs: LauncherConfig[] = []
  for (const executable of [...launchers].sort()) {
    const expected = chopStorageExt(executable) + '.cf'
    const matches = configs.get(launcherConfigKey(expected))
    if (!matches) continue
    const choices = matchingSpellings(matches, expected, name => name)
    if (choices.length !== 1) continue
    const config = choices[0]!
    const prefix = project?.distribution ? project.distribution + '>' : ''
    const selector = prefix + executable
    if (selector.trim() !== selector || /[\r\n\0]/.test(selector)) continue
    // Edition selectors can have several ZIP boundaries. Validate them
    // through the same parser as a typed choice, not a script VFS path.
    try {
      const choice = copyProjectSelection({ mode: 'auto', executable: selector })
      if (choice.mode !== 'auto' || choice.executable !== 'game://./' + selector) continue
    } catch { continue }
    pairs.push({ executable: selector, config: prefix + config })
  }
  return pairs
}
