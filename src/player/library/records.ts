import type { LibraryDownload, LibraryGame, LibrarySettings } from '../../protocol/library.ts'
import { normalizePath } from '../../engine/storage/resolver.ts'
import { copyGameEncodings, copyGameProject, type GameProject } from '../../engine/storage/project.ts'
import { nativeDiscPath, storageFilePath, toPublicStoragePath } from '../../engine/storage/public-path.ts'
import { copyCddaDiscs } from '../../engine/ports/cdda.ts'
import { copyImportDirectories } from '../../engine/storage/import-directories.ts'

export const LIBRARY_DIRECTORY = 'krkr2-library-v1'
export const LIBRARY_DATABASE = 'krkr2-library'
export const LIBRARY_WRITE_LOCK = 'krkr2-library:v1:write'
export const LIBRARY_BLOCK_BYTES = 1024 * 1024
export const MAX_LIBRARY_GAMES = 256
export const MAX_LIBRARY_BYTES = 64 * 1024 ** 3
export interface LibraryDownloadRecord extends LibraryDownload {
  /** Binds numbered OPFS files to the exact source order and game version. */
  layout: string
}
export function validateDownload(value: unknown): LibraryDownloadRecord {
  if (!value || typeof value !== 'object') throw new Error('Invalid unfinished library download')
  const item = value as LibraryDownloadRecord
  libraryId(item.id)
  if (!/^game-[a-f0-9]{64}$/.test(item.gameId) || !/^[a-f0-9]{64}$/.test(item.layout) ||
      typeof item.title !== 'string' || !item.title.trim() || item.title.length > 200 ||
      !Number.isSafeInteger(item.size) || item.size < 0 || item.size > MAX_LIBRARY_BYTES ||
      typeof item.reopenable !== 'boolean') throw new Error('Invalid unfinished library download')
  return item
}
export interface LibraryFile {
  path: string
  size: number
  hashes: string[]
  remoteIdentity?: string
}
export interface LibraryRecord extends LibraryGame {
  version: 1
  files: LibraryFile[]
  /** Normalized relative directories from the original host import, not installed archive members. */
  directories?: readonly string[]
}
export function libraryId(id: string): string {
  if (!/^entry-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id))
    throw new Error('Invalid library entry identifier')
  return id
}
export function libraryReadLock(id: string): string {
  return 'krkr2-library:v1:' + libraryId(id)
}
export function gameSettings(
  value: LibrarySettings,
  project?: GameProject,
): LibrarySettings {
  if (typeof value.title !== 'string' || !value.title.trim() || value.title.length > 200)
    throw new Error('Game name must contain 1–200 characters')
  if (typeof value.entry !== 'string' || value.entry.length > 1024)
    throw new Error('Invalid game entry script')
  const validated = copyGameProject(project)
  const logicalEntry = storageFilePath((validated?.bootDisc && nativeDiscPath(value.entry)) || value.entry, validated?.directory)
  let entry = toPublicStoragePath(logicalEntry)
  if (!/^(?:game:|[\\/])/i.test(value.entry)) {
    // Retain ordinary relative startup settings. A parent reference that is
    // valid only in this frozen project is stored as its exact root address.
    try { entry = storageFilePath(value.entry) } catch { /* Context already validated above. */ }
  }
  if (!['auto', 'asyncify', 'jspi'].includes(value.backend))
    throw new Error('Invalid game startup settings')
  const cddaDiscs = copyCddaDiscs(value.cddaDiscs)
  // Older settings clients omit the disc fields. Only override a stored
  // binding or code page when the editor actually submits that setting.
  return { title: value.title.trim(), entry, backend: value.backend,
    ...(Object.hasOwn(value, 'cueEncoding') ? { cueEncoding: copyGameEncodings({ cueEncoding: value.cueEncoding }).cueEncoding } : {}),
    ...(Object.hasOwn(value, 'cddaDiscs') ? { cddaDiscs } : {}) }
}
export function validateRecord(value: unknown): LibraryRecord {
  if (!value || typeof value !== 'object') throw new Error('Invalid library record')
  const record = value as LibraryRecord
  libraryId(record.id)
  gameSettings(record, record.project)
  projectMetadata(record)
  if (
    record.version !== 1 ||
    !/^game-[a-f0-9]{64}$/.test(record.gameId) ||
    !Number.isSafeInteger(record.createdAt) ||
    record.createdAt < 0 ||
    !Array.isArray(record.files) ||
    !record.files.length ||
    record.files.length > 10000 ||
    record.fileCount !== record.files.length
  )
    throw new Error('Invalid library record metadata')
  let total = 0,
    hashes = 0
  for (const file of record.files) {
    if (
      !file ||
      typeof file.path !== 'string' ||
      file.path.length > 1024 ||
      normalizePath(file.path).includes('>') ||
      !Number.isSafeInteger(file.size) ||
      file.size < 0 ||
      !Array.isArray(file.hashes) ||
      file.hashes.length !== Math.ceil(file.size / LIBRARY_BLOCK_BYTES)
    )
      throw new Error('Invalid library file metadata')
    if (file.hashes.some((hash) => typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)))
      throw new Error('Invalid library file digest')
    if (
      file.remoteIdentity !== undefined &&
      (typeof file.remoteIdentity !== 'string' || file.remoteIdentity.length > 16384)
    )
      throw new Error('Invalid library remote identity')
    total += file.size
    hashes += file.hashes.length
    if (total > MAX_LIBRARY_BYTES || hashes > 65536)
      throw new Error('Library entry exceeds its storage or manifest budget')
  }
  const directories = copyImportDirectories(record.directories, record.files)
  if (JSON.stringify(directories) !== JSON.stringify(record.directories))
    throw new Error('Invalid library directory metadata')
  if (
    record.size !== total ||
    new TextEncoder().encode(JSON.stringify(record)).length > 8 * 1024 * 1024
  )
    throw new Error('Invalid library total size or manifest budget')
  return record
}
export function validateSummary(value: unknown): LibraryGame {
  if (!value || typeof value !== 'object') throw new Error('Invalid library catalog entry')
  const game = value as LibraryGame
  libraryId(game.id)
  gameSettings(game, game.project)
  projectMetadata(game)
  if (
    !/^game-[a-f0-9]{64}$/.test(game.gameId) ||
    !Number.isSafeInteger(game.createdAt) ||
    game.createdAt < 0 ||
    !Number.isSafeInteger(game.size) ||
    game.size < 0 ||
    game.size > MAX_LIBRARY_BYTES ||
    !Number.isInteger(game.fileCount) ||
    game.fileCount < 1 ||
    game.fileCount > 10000
  )
    throw new Error('Invalid library catalog metadata')
  return summary(game)
}
export function summary({
  id,
  gameId,
  title,
  entry,
  backend,
  createdAt,
  size,
  fileCount,
  project,
  sourceGameId,
  zipEncoding,
  scriptEncoding,
  cueEncoding,
  discNameEncoding,
  registryFile,
  cddaDiscs,
}: LibraryGame): LibraryGame {
  return { id, gameId, title, entry, backend, createdAt, size, fileCount,
    ...copyGameEncodings({ zipEncoding, scriptEncoding, cueEncoding, discNameEncoding, registryFile }),
    ...(cddaDiscs === undefined ? {} : { cddaDiscs: copyCddaDiscs(cddaDiscs) }),
    ...(project === undefined ? {} : { project: copyGameProject(project), sourceGameId }) }
}
function projectMetadata(game: LibraryGame): void {
  copyGameEncodings(game)
  const project = copyGameProject(game.project)
  if (project === undefined) {
    if (game.sourceGameId !== undefined) throw new Error('Unexpected library project identity')
    return
  }
  if (!/^game-[a-f0-9]{64}$/.test(game.sourceGameId ?? '') ||
      project.directory !== game.project!.directory ||
      project.executableDirectory !== game.project!.executableDirectory || project.distribution !== game.project!.distribution ||
      project.executable !== game.project!.executable || project.bootDisc !== game.project!.bootDisc ||
      JSON.stringify(project.externalPatches) !== JSON.stringify(game.project!.externalPatches))
    throw new Error('Invalid library project metadata')
}
