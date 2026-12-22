import { checkSaveGrowth, MAX_SAVE_BYTES, MAX_SAVE_FILES, type SaveCopyResult, type SaveExportEntry, type SaveFile, type SaveStore } from '../ports/saves.ts'
import { findSaveDirectory, validateNativeSavePaths, versionSaveDirectory } from './native-save-paths.ts'
import { normalizePath } from './resolver.ts'
import { parseStoragePath, storageWritePath } from './public-path.ts'
import type { Resource } from '../ports/storage.ts'
import { resourceReadBounds } from './resource-source.ts'
import { StorageSpellingIndex } from './spelling.ts'

/** Use a uniquely equivalent physical folder for newly created slots too.
 * Do not start a second tree when a different OS supplied the directory.
 * Case-only variations already share one legacy directory. */
function saveRoot(directory: string, paths: Iterable<string>): string {
  const match = findSaveDirectory(directory, paths)
  if (match === null) throw new Error('存档目录有多个等价名称：' + directory)
  return match && match.toLowerCase() !== directory.toLowerCase() ? match : directory
}

/** Freeze the keys visible to one transaction. A full-path NFC fallback
 * must not redirect a scoped import into a separate sibling directory. */
function slotLookup(paths: Iterable<string>, underlying?: (name: string) => string | undefined, root = '') {
  const names = new Set<string>(), index = new StorageSpellingIndex(), prefix = root.toLowerCase()
  for (const path of paths) if (!prefix || path.toLowerCase().startsWith(prefix)) {
    names.add(path)
    index.add(path)
  }
  return (name: string) => index.find(name, names, 'save path', { underlying })
}

export class SaveOverlay {
  private files = new Map<string, Uint8Array>()
  private readonly spellings = new StorageSpellingIndex()
  private resources = new Map<string, Resource>()
  private dirty = new Map<string, number>()
  private gameWrites = new Set<string>()
  private revision = 0
  private published = 0
  private readonly versions = new Map<string, number>()
  private totalBytes = 0
  private readonly lastWrite = new Map<string, number>()
  private persistence?: Promise<void>
  private flushing?: Promise<void>
  private staged?: Map<string, Uint8Array>
  private nativeTarget?: (name: string) => string | undefined
  private dataFolder?: { requested: string; root: string }
  constructor(
    private readonly store: SaveStore,
    private readonly changed?: (path: string) => void,
    private readonly assertWritable?: (path: string) => void,
    private readonly underlying?: (path: string) => string | undefined,
  ) {}
  private publish(path: string, owned: Uint8Array): void {
    this.totalBytes += owned.byteLength - (this.files.get(path)?.byteLength ?? 0)
    if (!this.files.has(path)) {
      this.spellings.add(path)
      if (this.dataFolder && !path.startsWith(this.dataFolder.root)) this.dataFolder = undefined
    }
    this.files.set(path, owned)
    this.versions.set(path, ++this.published)
    this.resources.set(path, {
      name: path,
      size: owned.length,
      cacheToken: {},
      source: {
        size: owned.length,
        read: async (offset, length) => {
          resourceReadBounds(owned.length, offset, length)
          return owned.slice(offset, offset + length)
        },
      },
      read: async () => owned.slice(),
    })
  }
  async initialize(): Promise<void> {
    const files = await this.store.load()
    for (const { path, bytes } of files) this.publish(normalizePath(path), Uint8Array.from(bytes))
  }
  get(path: string): Uint8Array | undefined {
    const found = this.locate(path)
    return found ? this.files.get(found)!.slice() : undefined
  }
  resource(path: string): Resource | undefined {
    const found = this.locate(path)
    return found ? this.resources.get(found) : undefined
  }
  locate(path: string): string | undefined {
    const name = parseStoragePath(path)
    if (!name || name.includes('>') || name.endsWith('/')) return undefined
    return this.spellings.find(name, this.files, 'save path', { underlying: this.underlying })
  }
  /** Only for a new game file after both the overlay and the original
   * resources missed. Existing slots retain their full physical key. */
  newFilePath(path: string, directory: string): string {
    if (!directory || !path.toLowerCase().startsWith(directory.toLowerCase())) return path
    if (this.dataFolder?.requested !== directory)
      this.dataFolder = { requested: directory, root: saveRoot(directory, this.files.keys()) }
    const { root } = this.dataFolder
    if (root === directory) return path
    const suffix = versionSaveDirectory(directory)(path)!
    const target = root + suffix
    this.assertWritable?.(target)
    return target
  }
  write(path: string, bytes: Uint8Array): void {
    this.writeFile(path, bytes, true)
  }
  writeDiagnostic(path: string, bytes: Uint8Array): void {
    this.writeFile(path, bytes, false)
  }
  private writeFile(path: string, bytes: Uint8Array, gameWrite: boolean): void {
    const requested = storageWritePath(path)
    const name = this.files.has(requested) ? requested : this.nativeTarget?.(requested) ?? requested
    this.assertWritable?.(name)
    this.checkBudget(new Map([[name, bytes]]))
    if (this.staged) {
      if (this.nativeTarget && !this.staged.has(name)) validateNativeSavePaths([name], this.staged.keys())
      const next = new Map(this.staged)
      next.set(name, bytes)
      this.checkBudget(next)
      // A game write during the store transaction takes precedence in memory.
      this.staged.delete(name)
    }
    this.publish(name, Uint8Array.from(bytes))
    this.lastWrite.set(name, ++this.revision)
    this.dirty.set(name, this.revision)
    // A later diagnostic append must not demote an uncommitted game write.
    if (gameWrite) this.gameWrites.add(name)
    this.changed?.(name)
  }
  private checkBudget(overrides: ReadonlyMap<string, Uint8Array>): void {
    let count = this.files.size, total = this.totalBytes
    for (const [name, bytes] of overrides) {
      const previous = this.files.get(name)
      if (!previous) count++
      total += bytes.byteLength - (previous?.byteLength ?? 0)
    }
    checkSaveGrowth(this.files.size, this.totalBytes, count, total)
  }
  private committed(versions: Map<string, number>): void {
    for (const [path, version] of versions) if (this.dirty.get(path) === version) {
      this.dirty.delete(path)
      this.gameWrites.delete(path)
    }
  }
  private async persist(work: () => Promise<void>): Promise<void> {
    // Reserve before calling into a store, including a synchronous/reentrant
    // embedding. An idle flush starts its transaction in the caller's turn.
    const previous = this.persistence
    let release!: () => void
    const done = new Promise<void>((resolve) => { release = resolve })
    this.persistence = done
    try {
      if (previous) await previous
      await work()
    } finally {
      if (this.persistence === done) this.persistence = undefined
      release()
    }
  }
  flush(): Promise<void> {
    if (this.flushing) return this.flushing
    if (!this.dirty.size) return this.persistence ?? Promise.resolve()
    const flush = this.persist(async () => {
      while (this.dirty.size) {
        const versions = new Map(this.dirty)
        await this.store.commit([...versions.keys()].map((path) => ({ path, bytes: this.files.get(path)!.slice() })))
        this.committed(versions)
      }
    })
    this.flushing = flush
    const completed = () => { if (this.flushing === flush) this.flushing = undefined }
    void flush.then(completed, completed)
    return flush
  }
  exportIndex(directory = ''): SaveExportEntry[] {
    const files: SaveExportEntry[] = [], relative = versionSaveDirectory(saveRoot(directory, this.files.keys()))
    for (const [path, bytes] of this.files) {
      const name = relative(path)
      if (name !== undefined) files.push({ path, name, size: bytes.byteLength, revision: this.versions.get(path)! })
    }
    return files
  }
  export(directory = '', selected?: readonly SaveExportEntry[]): SaveFile[] {
    const entries = this.exportIndex(directory)
    if (selected === undefined)
      return entries.map(({ path, name }) => ({ path: name, bytes: this.files.get(path)!.slice() }))
    if (!Array.isArray(selected) || !selected.length || selected.length > MAX_SAVE_FILES)
      throw new Error('请选择要导出的存档文件')
    const current = new Map(entries.map(entry => [entry.path, entry]))
    let size = 0
    // Validate the whole selection before copying any bytes. Never resolve
    // a stale key by case folding or trust a caller-provided output path.
    const wanted = Array.from(selected, request => {
      const entry = current.get(request?.path)
      if (!entry || request.name !== entry.name || request.size !== entry.size || request.revision !== entry.revision)
        throw new Error('存档已更改，请重新选择要导出的文件')
      current.delete(entry.path)
      size += entry.size
      return entry
    })
    if (size > MAX_SAVE_BYTES) throw new Error('存档总量超过 64 MiB')
    if (directory) validateNativeSavePaths(wanted.map(entry => entry.name))
    return wanted.map(({ path, name }) => ({ path: name, bytes: this.files.get(path)!.slice() }))
  }
  /** Directory UIs must not copy the save byte buffers to enumerate names. */
  list(): { name: string; size: number }[] {
    return [...this.files].map(([name, bytes]) => ({ name, size: bytes.length }))
  }
  async import(files: SaveFile[], directory?: string): Promise<void> {
    await this.merge(files, directory)
  }
  copy(files: SaveFile[], directory: string, replace: boolean, check: () => void,
    originalExists?: (path: string) => boolean): Promise<SaveCopyResult> {
    return this.merge(files, directory, replace, check, originalExists)
  }
  private async merge(files: SaveFile[], directory?: string, replace = true, check?: () => void,
    originalExists?: (path: string) => boolean): Promise<SaveCopyResult> {
    if (!Array.isArray(files) || files.length > MAX_SAVE_FILES) throw new Error('Save import exceeds file count limit')
    const entries: SaveFile[] = [], seen = new Set<string>()
    let total = 0
    for (const { path, bytes } of files) {
      if (path.includes('>')) throw new Error('Archive storage is read-only')
      const name = normalizePath(path), key = directory === undefined ? name : name.toLowerCase()
      if (directory !== undefined && name !== path) throw new Error('Invalid relative save path: ' + path)
      if (seen.has(key)) throw new Error('Duplicate file in save backup')
      if (!(bytes instanceof Uint8Array)) throw new Error('Invalid save bytes')
      if ((total += bytes.length) > MAX_SAVE_BYTES) throw new Error('Save import exceeds budget')
      seen.add(key)
      entries.push({ path: (directory ?? '') + name, bytes: Uint8Array.from(bytes) })
    }
    const submitted = this.revision, result = { copied: 0, kept: 0 }
    this.flushing = undefined // A subsequent flush must wait for this import as well.
    await this.persist(async () => {
      const staged = new Map<string, Uint8Array>(), versions = new Map<string, number>()
      const plan = (stored?: SaveFile[]): SaveFile[] => {
        check?.()
        const current = new Map(this.files)
        // Another tab may have saved since this game started. A still-dirty
        // local write takes precedence over that persisted snapshot.
        if (stored) for (const file of stored) {
          if (!this.dirty.has(file.path)) current.set(file.path, file.bytes)
        }
        const batch = new Map<string, Uint8Array>()
        for (const [path, revision] of this.dirty) {
          versions.set(path, revision)
          batch.set(path, this.files.get(path)!)
        }
        // Resolve against the same persisted snapshot used for the write.
        // Full browser backups always restore their exact database keys.
        const root = directory === undefined ? '' : saveRoot(directory, current.keys())
        const existing = directory === undefined ? undefined : slotLookup(current.keys(), this.underlying, root)
        const destinations = new Set<string>()
        for (const entry of entries) {
          let path = existing?.(entry.path) ?? entry.path
          if (directory !== undefined && root !== directory && !current.has(path) &&
              this.underlying?.(path)?.toLowerCase() !== path.toLowerCase())
            path = root + entry.path.slice(directory.length)
          // Two distinct input names can both resolve to the same existing
          // slot. Reject the batch before either one overwrites the other.
          if (destinations.has(path)) throw new Error('存档路径重复：' + path)
          destinations.add(path)
          if (path !== entry.path) this.assertWritable?.(entry.path)
          this.assertWritable?.(path)
          if ((this.lastWrite.get(path) ?? 0) > submitted) {
            result.kept++
            continue
          }
          if (replace === false && current.has(path)) {
            staged.set(path, current.get(path)!)
            result.kept++
          } else if (replace === false && originalExists?.(path)) {
            // A desktop release may already contain the player's slot. Keep
            // reading its immutable resource without copying it into saves.
            result.kept++
          } else {
            staged.set(path, entry.bytes)
            batch.set(path, entry.bytes)
            result.copied++
          }
        }
        if (directory !== undefined) validateNativeSavePaths(staged.keys(), current.keys())
        // A restore can fit this tab and overflow the persisted game, or
        // vice versa. Neither check should publish another tab's files.
        for (const [path, bytes] of staged) current.set(path, bytes)
        if (current.size > MAX_SAVE_FILES) throw new Error('合并后存档超过文件数量限制')
        let bytes = 0
        for (const file of current.values()) bytes += file.byteLength
        if (bytes > MAX_SAVE_BYTES) throw new Error('合并后存档超过 64 MiB 大小限制')
        if (stored) this.checkBudget(staged)
        this.staged = staged
        if (directory !== undefined) {
          const target = slotLookup(staged.keys(), this.underlying)
          const requested = directory.toLowerCase(), actual = root.toLowerCase()
          this.nativeTarget = name => {
            const lower = name.toLowerCase()
            return lower.startsWith(requested) || lower.startsWith(actual) ? target(name) : undefined
          }
        }
        return [...batch].map(([path, bytes]) => ({ path, bytes: bytes.slice() }))
      }
      try {
        // IndexedDB commits all slots in one transaction. Only publish to the
        // running game after success; keep later ordinary writes dirty.
        // Resolve native filename spelling and the total size of every
        // restore in the same transaction as the actual slot updates.
        if (this.store.update) await this.store.update(plan)
        else {
          const batch = plan()
          if (batch.length) await this.store.commit(batch)
        }
        for (const [path, bytes] of staged) this.publish(path, bytes)
        this.committed(versions)
        for (const path of staged.keys()) this.changed?.(path)
      } finally {
        this.staged = undefined
        this.nativeTarget = undefined
      }
    })
    return result
  }
  get pending(): number {
    return this.dirty.size
  }
  get pendingGameWrites(): number {
    return this.gameWrites.size
  }
  get hasPendingGameWrites(): boolean {
    return this.pendingGameWrites > 0
  }
  get count(): number {
    return this.files.size
  }
  size(path: string): number {
    return this.files.get(path)?.length ?? 0
  }
  close(): void {
    this.store.close()
  }
}
