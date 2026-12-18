export const MAX_SAVE_BYTES = 64 * 1024 * 1024
export const MAX_SAVE_FILES = 10000
export type SaveScope = 'all' | 'data-directory'
export interface SaveFile {
  path: string
  bytes: Uint8Array
}
/** Only the session owning these revisions can export their bytes. The
 * stored key and the data-directory-relative output name may differ. */
export interface SaveExportEntry {
  path: string
  name: string
  size: number
  revision: number
}
export interface SaveProfile {
  title: string
  directory: string
}
export interface SaveTransferSource {
  gameId: string
  profile?: SaveProfile
  updatedAt?: number
}
export interface SaveCopyResult {
  copied: number
  kept: number
}
export interface SaveStore {
  load(): Promise<SaveFile[]>
  /** Commit the entire batch atomically, or reject and retain the previous files. */
  commit(files: SaveFile[]): Promise<void>
  /** Read this namespace and apply synchronous conflict decisions in the
   * same write transaction, including against commits from another tab. */
  update?(plan: (stored: SaveFile[]) => SaveFile[]): Promise<void>
  close(): void
}
/** Old profiles may already exceed a limit. Permit a recovery rewrite
 * that does not grow the excess, while keeping new profiles restorable. */
export function checkSaveGrowth(previousCount: number, previousBytes: number, count: number, bytes: number) {
  if (count > MAX_SAVE_FILES && count > previousCount) throw new Error('存档文件数量超过限制')
  if (bytes > MAX_SAVE_BYTES && bytes > previousBytes) throw new Error('Save files exceed 64 MiB budget')
}

export function committedSaveSizes(current: ReadonlyMap<string, number>, files: readonly SaveFile[]) {
  const next = new Map(current)
  let previous = 0
  for (const bytes of current.values()) previous += bytes
  let total = previous
  for (const { path, bytes } of files) {
    total += bytes.byteLength - (next.get(path) ?? 0)
    next.set(path, bytes.byteLength)
  }
  checkSaveGrowth(current.size, previous, next.size, total)
  return next
}

export class MemorySaveStore implements SaveStore {
  private files = new Map<string, Uint8Array>()
  async load(): Promise<SaveFile[]> {
    return [...this.files].map(([path, bytes]) => ({ path, bytes: bytes.slice() }))
  }
  async commit(files: SaveFile[]): Promise<void> {
    const current = new Map<string, number>()
    for (const [path, bytes] of this.files) current.set(path, bytes.byteLength)
    committedSaveSizes(current, files)
    const owned = files.map(({ path, bytes }) => ({ path, bytes: Uint8Array.from(bytes) }))
    for (const file of owned) this.files.set(file.path, file.bytes)
  }
  async update(plan: (stored: SaveFile[]) => SaveFile[]): Promise<void> {
    const changes = plan([...this.files].map(([path, bytes]) => ({ path, bytes: bytes.slice() })))
    await this.commit(changes)
  }
  close(): void {}
}
