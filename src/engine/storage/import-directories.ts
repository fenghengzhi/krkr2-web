import { dropLimits } from '../ports/storage-drop.ts'
import { normalizeResourcePath } from './public-path.ts'

/** A joined archive or an installed external patch can also introduce a
 * filename that was not physically present when the folder was selected. */
export function checkImportDirectoryConflicts(directories: Iterable<string>, fileNames: ReadonlySet<string>): void {
  for (const path of directories) {
    if (fileNames.has(path)) throw new Error('Game directory collides with a file: ' + path)
    for (let at = path.indexOf('/'); at >= 0; at = path.indexOf('/', at + 1))
      if (fileNames.has(path.slice(0, at))) throw new Error('Game directory is inside a file: ' + path)
  }
}

/** Retain the imported folders that cannot already be inferred from files.
 * Paths are relative to the same import root and use their recorded spelling. */
export function copyImportDirectories(value: unknown, files: readonly { path: string }[]): string[] | undefined {
  if (value === undefined) return
  if (!Array.isArray(value) || value.length + files.length > dropLimits.entries)
    throw new Error('Invalid game directory inventory')
  if (!value.length) return
  const remaining = new Set<string>()
  let units = 0
  for (const path of value) {
    if (typeof path !== 'string' || path.length > dropLimits.pathUnits || path.includes('>') ||
        normalizeResourcePath(path) !== path || path.split('/').length > dropLimits.depth ||
        remaining.has(path) || (units += path.length) > dropLimits.batchNameUnits)
      throw new Error('Invalid or duplicate game directory')
    remaining.add(path)
  }
  const fileNames = new Set(files.map(file => normalizeResourcePath(file.path)))
  checkImportDirectoryConflicts(remaining, fileNames)
  for (const path of fileNames) {
    for (let at = path.indexOf('/'); at >= 0; at = path.indexOf('/', at + 1)) remaining.delete(path.slice(0, at))
  }
  return remaining.size ? [...remaining].sort() : undefined
}
