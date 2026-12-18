import { MAX_SAVE_BYTES, MAX_SAVE_FILES, type SaveFile } from '../engine/ports/saves.ts'
import { normalizeResourcePath } from '../engine/storage/public-path.ts'
import { createSaveDirectory, createSaveSelection, saveCheckpoint, type SaveDirectoryEntry } from './native-saves.ts'

// Use whole Base64 quanta between chunks. Only the last chunk of each
// file can require padding. Keep the version 1 document byte-compatible.
const blockBytes = 48 * 1024, blockChars = blockBytes / 3 * 4
type Check = () => Promise<void>
function* backupParts(gameId: string, files: SaveFile[]) {
  yield '{"format":"krkr2-web-saves","version":1,"gameId":' + JSON.stringify(gameId) + ',"files":['
  for (const [index, { path, bytes }] of files.entries()) {
    yield (index ? ',' : '') + '{"path":' + JSON.stringify(path) + ',"base64":"'
    for (let at = 0; at < bytes.length; at += blockBytes) {
      const end = Math.min(at + blockBytes, bytes.length)
      let binary = ''
      for (let i = at; i < end; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 8192, end)))
      yield btoa(binary)
    }
    yield '"}'
  }
  yield ']}'
}

export function encodeBackup(gameId: string, files: SaveFile[]): Blob {
  return new Blob([...backupParts(gameId, files)], { type: 'application/json' })
}

/** The caller owns the exported session snapshot. Keep the page responsive
 * and allow Stop to retire an in-flight download before it gets a URL. */
export async function writeBackup(gameId: string, files: SaveFile[], active: () => void): Promise<Blob> {
  const parts: string[] = [], check = saveCheckpoint(active)
  active()
  for (const part of backupParts(gameId, files)) {
    parts.push(part)
    await check()
  }
  return new Blob(parts, { type: 'application/json' })
}

async function readBackupDocument(blob: Blob, active: () => void) {
  if (blob.size > 96 * 1024 * 1024) throw new Error('存档备份超过大小限制')
  active()
  const text = await blob.text()
  active()
  const parsed: unknown = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object') throw new Error('无效的存档备份')
  const object = parsed as Record<string, unknown>
  if (object.format !== 'krkr2-web-saves' || object.version !== 1 || !Array.isArray(object.files))
    throw new Error('不支持的存档备份格式')
  return { gameId: object.gameId, files: object.files as unknown[] }
}

// atob accepts ASCII whitespace and unpadded Base64. Validate the entire
// alphabet and declared size, but decode only files the player requests.
async function indexEntry(file: unknown, check: Check): Promise<SaveDirectoryEntry> {
  if (!file || typeof file !== 'object') throw new Error('无效的存档条目')
  const entry = file as Record<string, unknown>
  if (typeof entry.path !== 'string' || typeof entry.base64 !== 'string')
    throw new Error('无效的存档条目')
  const name = normalizeResourcePath(entry.path)
  if (entry.path.includes('>') || /[\\/]$/.test(entry.path))
    throw new Error('无效的备份文件路径：' + entry.path)
  const bad = () => new Error('备份中有无效的文件编码：' + name)
  const pieces: string[] = []
  let length = 0, padding = 0
  for (let i = 0; i < entry.base64.length; i += blockChars) {
    const piece = entry.base64.slice(i, i + blockChars).replace(/[\t\n\f\r ]/g, '')
    if (piece) {
      if ((padding && /[^=]/.test(piece)) || !/^[A-Za-z0-9+/]*={0,2}$/.test(piece)) throw bad()
      padding += piece.endsWith('==') ? 2 : piece.endsWith('=') ? 1 : 0
      length += piece.length
      pieces.push(piece)
    }
    await check()
  }
  if (padding > 2 || length % 4 === 1 || (padding && length % 4 !== 0)) throw bad()
  const size = Math.floor(length * 3 / 4) - padding
  return { name, size, read: () => decodeEntry(pieces, size, check) }
}

async function decodeEntry(pieces: string[], size: number, check: Check) {
  await check()
  const bytes = new Uint8Array(size)
  let offset = 0, carry = ''
  for (const [i, piece] of pieces.entries()) {
    const encoded = carry + piece
    // Whitespace may split the last padded group between two chunks.
    const end = i === pieces.length - 1 ? encoded.length : encoded.length - encoded.length % 4
    const binary = atob(encoded.slice(0, end))
    carry = encoded.slice(end)
    for (let j = 0; j < binary.length; j++) bytes[offset++] = binary.charCodeAt(j)
    await check()
  }
  if (offset !== size) throw new Error('存档文件大小与备份记录不符')
  return bytes
}

async function indexFiles(files: unknown[], check: Check) {
  if (files.length > MAX_SAVE_FILES) throw new Error('存档文件数量超过限制')
  const entries: SaveDirectoryEntry[] = []
  for (const file of files) {
    entries.push(await indexEntry(file, check))
    await check()
  }
  return entries
}

/** A same-game backup can contain files outside System.dataPath, including
 * keys that differ only by case. Never rebase or fold these addresses. */
export async function openExactBackup(gameId: string, blob: Blob, active: () => void = () => {}) {
  const object = await readBackupDocument(blob, active)
  if (object.gameId !== gameId) throw new Error('这份存档属于另一组游戏文件，请先载入对应游戏')
  const check = saveCheckpoint(active), entries = await indexFiles(object.files, check)
  const paths = new Set<string>()
  for (const { name } of entries) {
    if (paths.has(name)) throw new Error('备份中的存档路径重复：' + name)
    paths.add(name)
  }
  active()
  return createSaveSelection(entries, async selected => {
    await check()
    if (selected.reduce((total, file) => total + file.size, 0) > MAX_SAVE_BYTES)
      throw new Error('存档总量超过 64 MiB')
    const result: SaveFile[] = []
    for (const file of selected) result.push({ path: file.name, bytes: await file.read() })
    await check()
    return result
  })
}

export async function decodeBackup(gameId: string, blob: Blob, active: () => void = () => {}): Promise<SaveFile[]> {
  const selection = await openExactBackup(gameId, blob, active)
  selection.all(true)
  return selection.read()
}

/** Explicit cross-version migration keeps the old identity visible and
 * requires a directory selection. The ordinary import above stays strict. */
export async function openSaveBackup(file: File, active: () => void = () => {}) {
  const object = await readBackupDocument(file, active)
  if (typeof object.gameId !== 'string' || !object.gameId) throw new Error('备份缺少来源游戏标识')
  const entries = await indexFiles(object.files, saveCheckpoint(active))
  for (const { name } of entries) if (name.length > 4096) throw new Error('无效的备份文件路径：' + name)
  active()
  return { ...createSaveDirectory(file.name, entries, active), gameId: object.gameId }
}
