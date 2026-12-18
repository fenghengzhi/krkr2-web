import { MAX_SAVE_BYTES, MAX_SAVE_FILES, type SaveFile } from '../engine/ports/saves.ts'
import { validateNativeSavePaths } from '../engine/storage/native-save-paths.ts'
import { BlobSource, inflateRaw } from '../backends/files/blob-source.ts'
import { joinArchiveVolumes } from '../backends/files/archive-volumes.ts'
import { checkedCrc32 } from '../formats/binary/crc32.ts'
import { readZip } from '../formats/zip/archive.ts'
import { zipNameCodecs } from '../backends/files/zip-names.ts'
import type { ZipNameEncoding } from '../formats/zip/names.ts'
import { isZipName } from '../formats/archive-names.ts'

export const maxNativeSaveArchiveBytes = 96 * 1024 * 1024
type Check = () => Promise<void>
export interface SaveDirectoryEntry { name: string; size: number; read(): Promise<Uint8Array> }

/** Already enumerated directory capabilities have relative paths rather than
 * webkitRelativePath. Use the same collision, byte and cancellation checks. */
export async function readNativeSaveBlobs(files: readonly { path: string; blob: Blob }[],
  active: () => void = () => {}): Promise<SaveFile[]> {
  return readEntries(files.map(({ path, blob }) => ({ name: path, size: blob.size,
    read: async () => new Uint8Array(await blob.arrayBuffer()) })), saveCheckpoint(active))
}

function validateEntries(entries: readonly { name: string; size: number }[]): void {
  if (!entries.length) throw new Error('没有存档文件')
  if (entries.length > MAX_SAVE_FILES) throw new Error('存档文件数量超过限制')
  let total = 0
  for (const { size } of entries) {
    total += size
    if (!Number.isSafeInteger(size) || size < 0 || total > MAX_SAVE_BYTES) throw new Error('存档总量超过 64 MiB')
  }
  validateNativeSavePaths(entries.map((entry) => entry.name))
}

export function saveCheckpoint(active: () => void): Check {
  let deadline = performance.now() + 8
  return async () => {
    active()
    if (performance.now() >= deadline) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      deadline = performance.now() + 8
      active()
    }
  }
}

async function readEntries(entries: SaveDirectoryEntry[], check: Check): Promise<SaveFile[]> {
  await check()
  validateEntries(entries)
  const result: SaveFile[] = []
  for (const entry of entries) {
    await check()
    const bytes = await entry.read()
    if (bytes.byteLength !== entry.size) throw new Error('存档文件大小与目录记录不符：' + entry.name)
    result.push({ path: entry.name, bytes })
  }
  await check()
  return result
}

// An item is identified by its ordinal in this one directory view. Matching
// by a folded filename here would silently select both SLOT.BMP and slot.bmp.
// The complete selected batch is still validated before the first read.
export function createSaveSelection<T extends { name: string; size: number; sourceName?: string }>(
  entries: T[], read: (selected: T[]) => Promise<SaveFile[]>) {
  const flags = new Uint8Array(entries.length)
  let count = 0, size = 0n
  const total = entries.reduce((sum, entry) => sum + BigInt(entry.size), 0n)
  const all = (include: boolean) => {
    flags.fill(Number(include))
    count = include ? entries.length : 0
    size = include ? total : 0n
  }
  return {
    files: entries.map(({ name, size, sourceName }, index) =>
      ({ name, size, index, ...(sourceName === undefined ? {} : { sourceName }) })),
    get count() { return count },
    get size() { return Number(size) },
    get fits() { return count > 0 && count <= MAX_SAVE_FILES && size <= BigInt(MAX_SAVE_BYTES) },
    all,
    has(index: number) { return flags[index] === 1 },
    set(index: number, include: boolean) {
      if (!Number.isInteger(index) || index < 0 || index >= entries.length) throw new Error('无效的存档文件选择')
      const delta = Number(include) - flags[index]!
      flags[index] = Number(include)
      count += delta
      size += BigInt(delta) * BigInt(entries[index]!.size)
    },
    read() {
      // Capture the set before any checkpoint can suspend for a UI event.
      return read(entries.filter((_, index) => flags[index]))
    },
  }
}

export type SaveFileSelection = ReturnType<typeof createSaveSelection>

/** Both desktop archives and browser backups offer explicit, data-relative
 * subtree selection. No decoding or writes happen during directory browsing. */
export function createSaveDirectory(name: string, entries: readonly SaveDirectoryEntry[], active: () => void,
  windowsPaths = false) {
  const check = saveCheckpoint(active), key = (path: string) => windowsPaths ? path.toLowerCase() : path
  const relativeTo = (prefix: string): ((path: string) => string | undefined) => {
    if (!windowsPaths) return path => path.startsWith(prefix) ? path.slice(prefix.length) : undefined
    if (prefix && !prefix.endsWith('/')) throw new Error('请选择备份中的目录')
    const parts = prefix ? prefix.slice(0, -1).split('/').map(key) : []
    return path => {
      let at = 0
      for (const part of parts) {
        const end = path.indexOf('/', at)
        if (end < 0 || key(path.slice(at, end)) !== part) return
        at = end + 1
      }
      // Case mapping can change UTF-16 length. Cut at the member's actual
      // separator rather than the displayed directory's character offset.
      return path.slice(at)
    }
  }
  const contents = (prefix: string) => {
    active()
    if (prefix && !prefix.endsWith('/')) throw new Error('请选择备份中的目录')
    const relative = relativeTo(prefix), selected: SaveDirectoryEntry[] = []
    for (const entry of entries) {
      const name = relative(entry.name)
      if (name !== undefined) selected.push({ ...entry, name })
    }
    return selected
  }
  return {
    name,
    directory(prefix: string) {
      active()
      const children = new Map<string, string>(), relative = relativeTo(prefix)
      let count = 0, size = 0
      for (const entry of entries) {
        const path = relative(entry.name)
        if (path === undefined) continue
        count++; size += entry.size
        const slash = path.indexOf('/')
        if (slash !== -1) {
          const child = prefix + path.slice(0, slash + 1), folded = key(child)
          if (!children.has(folded)) children.set(folded, child)
        }
      }
      return { children: [...children.values()].sort(), count, size, fits: count > 0 && count <= MAX_SAVE_FILES && size <= MAX_SAVE_BYTES }
    },
    select(prefix: string) { return createSaveSelection(contents(prefix), files => readEntries(files, check)) },
    async read(prefix: string) { return readEntries(contents(prefix), check) },
  }
}

const bytePart = /\.zipx?\.\d{3,}$/i, diskPart = /\.zx?\d{2,}$/i

/** A partial backup must never be written to savedata as loose slots.
 * Folder imports bypass this detection and preserve every game-owned file. */
export function isNativeSaveZipSelection(names: readonly string[]): boolean {
  if (names.some(name => bytePart.test(name) || diskPart.test(name))) return true
  if (names.length === 1) return isZipName(names[0]!)
  // A two-disk PKZIP set can use an EXE as disk zero. Other loose
  // selections may include opaque, game-owned ZIPs alongside their slots.
  const programs = new Set(names.filter(name => /\.exe$/i.test(name)).map(name => name.slice(0, -4).toLowerCase()))
  return names.some(name => /\.zip$/i.test(name) && programs.has(name.slice(0, -4).toLowerCase()))
}

/** Index only. A desktop backup can contain a large game alongside its saves.
 * All volumes remain ranged. The save limits and full member CRCs apply to
 * the selected subtree, including members crossing physical disk boundaries. */
export async function openNativeSaveZip(input: File | readonly File[], active: () => void, zipEncoding?: ZipNameEncoding) {
  const check = saveCheckpoint(active)
  const files = 'name' in input ? [input] : [...input]
  if (!files.length || files.length > MAX_SAVE_FILES) throw new Error('请选择一套完整的存档 ZIP 分卷')
  const parts = files.map(file => {
    const source = new BlobSource(file)
    return { name: file.name, size: file.size, source, read: () => source.read(0, source.size) }
  })
  await check()
  const joined = await joinArchiveVolumes(parts, check), archive = joined[0]
  if (joined.length !== 1 || !archive?.source || (files.length > 1 && !isZipName(archive.name)) ||
      diskPart.test(archive.name)) throw new Error('请一次选择同一套存档 ZIP 的全部分卷，不要混入其他文件')
  const entries = await readZip(archive.source, { ...zipNameCodecs(zipEncoding),
    inflate: (bytes, size) => inflateRaw(bytes, size, check), checkpoint: check }, archive.zipDiskOffsets)
  await check()
  // A desktop ZIP can retain older directory casing when files are updated.
  // Select that Windows directory once, but preserve every member name and
  // let readEntries reject genuinely conflicting relative filenames.
  const name = files.length > 1 ? `${archive.name}（${files.length} 卷）` : archive.name
  return createSaveDirectory(name, entries.map((entry) => ({
    name: entry.name, size: entry.size, read: () => entry.read(),
  })), active, true)
}

/** Data-directory-relative files, containing their original bytes. */
export async function readNativeSaves(files: readonly File[], folder: boolean,
  active: () => void = () => {}, zipEncoding?: ZipNameEncoding): Promise<SaveFile[]> {
  const check = saveCheckpoint(active)
  await check()
  if (!folder && isNativeSaveZipSelection(files.map(file => file.name))) {
    if (files.reduce((size, file) => size + file.size, 0) > maxNativeSaveArchiveBytes)
      throw new Error('存档 ZIP 超过大小限制')
    return (await openNativeSaveZip(files, active, zipEncoding)).read('')
  }
  let root: string | undefined
  const entries = files.map((file) => {
    let name = file.name
    if (folder) {
      const path = file.webkitRelativePath, slash = path.indexOf('/')
      if (slash <= 0 || (root !== undefined && path.slice(0, slash) !== root))
        throw new Error('请选择一个完整的存档目录')
      root = path.slice(0, slash)
      name = path.slice(slash + 1)
    }
    return { name, size: file.size, read: async () => new Uint8Array(await file.arrayBuffer()) }
  })
  return readEntries(entries, check)
}

/** Single-disk UTF-8 stored ZIP. Slot thumbnails and trailing bookmark data
 * remain one member and the archive can be extracted by desktop utilities. */
export async function writeNativeSaves(files: readonly SaveFile[], active: () => void = () => {}): Promise<Blob> {
  validateEntries(files.map((file) => ({ name: file.path, size: file.bytes.length })))
  active()
  const snapshot = files.map(({ path, bytes }) => ({ path, bytes: Uint8Array.from(bytes) }))
  const check = saveCheckpoint(active), encoder = new TextEncoder()
  const contents: BlobPart[] = [], directory: BlobPart[] = []
  let offset = 0, directoryBytes = 0
  for (const { path, bytes } of snapshot) {
    await check()
    const name = encoder.encode(path)
    const local = new Uint8Array(30 + name.length), header = new DataView(local.buffer)
    header.setUint32(0, 0x04034b50, true)
    header.setUint16(4, 20, true)
    header.setUint16(6, 0x800, true)
    header.setUint16(12, 33, true) // January 1, 1980 in the DOS date field.
    header.setUint32(14, await checkedCrc32(bytes, check), true)
    header.setUint32(18, bytes.length, true)
    header.setUint32(22, bytes.length, true)
    header.setUint16(26, name.length, true)
    local.set(name, 30)
    const central = new Uint8Array(46 + name.length), record = new DataView(central.buffer)
    record.setUint32(0, 0x02014b50, true)
    record.setUint16(4, 20, true)
    central.set(local.subarray(4, 30), 6)
    record.setUint32(42, offset, true)
    central.set(name, 46)
    contents.push(local, bytes)
    directory.push(central)
    offset += local.length + bytes.length
    directoryBytes += central.length
    if (offset + directoryBytes + 22 > maxNativeSaveArchiveBytes) throw new Error('存档 ZIP 超过大小限制')
  }
  const end = new Uint8Array(22), trailer = new DataView(end.buffer)
  trailer.setUint32(0, 0x06054b50, true)
  trailer.setUint16(8, snapshot.length, true)
  trailer.setUint16(10, snapshot.length, true)
  trailer.setUint32(12, directoryBytes, true)
  trailer.setUint32(16, offset, true)
  await check()
  return new Blob([...contents, ...directory, end], { type: 'application/zip' })
}
