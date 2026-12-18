import { committedSaveSizes, MAX_SAVE_BYTES, MAX_SAVE_FILES, type SaveFile, type SaveProfile, type SaveStore, type SaveTransferSource } from '../../engine/ports/saves.ts'
import { selectedVersionSaves, versionSaveDirectory } from '../../engine/storage/native-save-paths.ts'
// Separate from every game-* index key. Older players still read exactly
// their original file rows from the v1 database.
const profileNamespace = 'krkr2-save-profiles-v1'
const gameIdentity = /^game-[a-f0-9]{64}$/
interface ProfileRecord {
  path: string
  profile: SaveProfile
  updatedAt: number
  saveRevision?: string
}
interface SaveRecord {
  gameId: string
  path: string
  bytes: Uint8Array
  updatedAt: number
}
interface SaveUsage { revision: string; sizes: Map<string, number> }
function saveSizes(files: SaveFile[]) {
  const sizes = new Map<string, number>()
  for (const { path, bytes } of files) {
    if (!Number.isSafeInteger(bytes?.byteLength) || bytes.byteLength < 0)
      throw new Error('无法读取存档文件的大小')
    sizes.set(path, bytes.byteLength)
  }
  return sizes
}

export class IndexedDbSaveStore implements SaveStore {
  private usage?: SaveUsage
  private database?: Promise<IDBDatabase>
  constructor(private readonly gameId: string, private readonly profile?: () => SaveProfile) {
    if (!gameId || gameId.length > 200) throw new Error('Invalid game identity')
  }
  private open(): Promise<IDBDatabase> {
    this.database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('krkr2-web', 1)
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('saves', { keyPath: ['gameId', 'path'] })
        store.createIndex('game', 'gameId')
      }
      request.onerror = () => reject(request.error)
      request.onblocked = () =>
        reject(new Error('Close other krkr2-web tabs to upgrade save storage'))
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close()
        resolve(request.result)
      }
    })
    return this.database
  }
  async load(): Promise<SaveFile[]> {
    const database = await this.open()
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('saves', 'readonly')
      const store = transaction.objectStore('saves')
      const request = store.index('game').getAll(this.gameId)
      const profile = store.get([profileNamespace, this.gameId])
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Save read transaction aborted'))
      transaction.onerror = () => reject(transaction.error)
      transaction.oncomplete = () => {
        try {
          const files = request.result as SaveRecord[], revision = (profile.result as ProfileRecord | undefined)?.saveRevision
          this.usage = revision ? { revision, sizes: saveSizes(files) } : undefined
          resolve(files.map(({ path, bytes }) => ({ path, bytes: new Uint8Array(bytes) })))
        } catch (error) { reject(error) }
      }
    })
  }
  async commit(files: SaveFile[]): Promise<void> {
    await this.write(() => files, false)
  }
  async update(plan: (stored: SaveFile[]) => SaveFile[]): Promise<void> {
    await this.write(plan, true)
  }
  private async write(plan: (stored: SaveFile[]) => SaveFile[], readCurrent: boolean): Promise<void> {
    const database = await this.open()
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('saves', 'readwrite')
      let next: SaveUsage | undefined
      transaction.oncomplete = () => {
        if (next) this.usage = next
        resolve()
      }
      transaction.onabort = () => reject(transaction.error ?? new Error('Save transaction aborted'))
      transaction.onerror = () => reject(transaction.error)
      const store = transaction.objectStore('saves'), index = store.index('game')
      const profile = store.get([profileNamespace, this.gameId])
      const apply = (stored: SaveFile[], cached?: SaveUsage) => {
        try {
          const files = plan(stored)
          if (!files.length) return
          const sizes = committedSaveSizes(cached?.sizes ?? saveSizes(stored), files)
          const updatedAt = Date.now()
          for (const { path, bytes } of files) {
            store.put({ gameId: this.gameId, path, bytes: Uint8Array.from(bytes), updatedAt } satisfies SaveRecord)
          }
          const details = this.profile?.() ?? (profile.result as ProfileRecord | undefined)?.profile
          if (details) {
            // Distinguish commits in the same millisecond, including those
            // made by a different tab. Publish the cache only on completion.
            const saveRevision = crypto.getRandomValues(new Uint32Array(4)).join('-')
            next = { revision: saveRevision, sizes }
            store.put({ gameId: profileNamespace, path: this.gameId, profile: details, updatedAt, saveRevision })
          }
        } catch (error) {
          transaction.abort()
          reject(error)
        }
      }
      const readFiles = () => {
        const request = readCurrent ? index.getAll(this.gameId, MAX_SAVE_FILES + 1) : index.getAll(this.gameId)
        request.onsuccess = () => apply(request.result as SaveRecord[])
      }
      // Restores always need the actual bytes. Ordinary game saves reuse
      // sizes from the same database revision, never an older tab's view.
      profile.onsuccess = () => {
        const cached = this.usage
        if (readCurrent || !cached || cached.revision !== (profile.result as ProfileRecord | undefined)?.saveRevision) {
          readFiles()
          return
        }
        const count = index.count(this.gameId)
        count.onsuccess = () => {
          if (count.result === cached.sizes.size) apply([], cached)
          else readFiles()
        }
      }
    })
  }
  async sources(): Promise<SaveTransferSource[]> {
    const database = await this.open()
    return new Promise((resolve, reject) => {
      const tx = database.transaction('saves', 'readonly')
      const index = tx.objectStore('saves').index('game')
      const ids: string[] = []
      const cursor = index.openKeyCursor(null, 'nextunique')
      const profiles = index.getAll(profileNamespace)
      cursor.onsuccess = () => {
        const item = cursor.result
        if (!item) return
        if (typeof item.key === 'string' && gameIdentity.test(item.key) && item.key !== this.gameId) ids.push(item.key)
        item.continue()
      }
      tx.onabort = () => reject(tx.error ?? new Error('无法读取其他版本的存档'))
      tx.oncomplete = () => {
        const byId = new Map((profiles.result as ProfileRecord[]).map((row) => [row.path, row]))
        const versions = ids.map((gameId) => {
          const row = byId.get(gameId)
          return { gameId, profile: row?.profile, updatedAt: row?.updatedAt }
        })
        resolve(versions.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)))
      }
    })
  }
  private checkSource(id: string) {
    if (id === this.gameId || !gameIdentity.test(id)) throw new Error('请选择另一个版本的存档')
  }
  async sourcePaths(id: string): Promise<string[]> {
    this.checkSource(id)
    const db = await this.open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('saves', 'readonly')
      const keys = tx.objectStore('saves').index('game').getAllKeys(id, MAX_SAVE_FILES + 1)
      tx.onabort = () => reject(tx.error ?? new Error('无法读取存档目录'))
      tx.oncomplete = () => {
        if (keys.result.length > MAX_SAVE_FILES) reject(new Error('存档文件数量超过限制'))
        else resolve(keys.result.map((key) => (key as [string, string])[1]))
      }
    })
  }
  async readDirectory(id: string, directory: string, selected?: readonly string[]): Promise<SaveFile[]> {
    this.checkSource(id)
    const relative = versionSaveDirectory(directory)
    const wanted = selected === undefined ? undefined : selectedVersionSaves(relative, selected)
    const db = await this.open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('saves', 'readonly'), store = tx.objectStore('saves')
      const files: SaveFile[] = []
      let total = 0
      const fail = (message: string) => {
        reject(new Error(message))
        tx.abort()
      }
      // Keep all gets in the same read-only transaction. Queue one at a
      // time to enforce the byte ceiling before cloning another record.
      const read = (path: string, name: string, next: () => void) => {
        const request = store.get([id, path])
        request.onsuccess = () => {
          const row = request.result as SaveRecord | undefined
          if (!row) { fail('来源存档已更改，请重新选择文件'); return }
          if (!(row.bytes instanceof Uint8Array) || (total += row.bytes.byteLength) > MAX_SAVE_BYTES) {
            fail('来源存档无效或超过大小限制')
            return
          }
          files.push({ path: name, bytes: row.bytes })
          next()
        }
      }
      if (wanted) {
        const keys = wanted.values()
        const next = () => {
          const key = keys.next()
          if (!key.done) read(key.value, relative(key.value)!, next)
        }
        next()
      } else {
        let count = 0
        const cursor = store.index('game').openKeyCursor(id)
        cursor.onsuccess = () => {
          const item = cursor.result
          if (!item) return
          if (++count > MAX_SAVE_FILES) { fail('存档文件数量超过限制'); return }
          const path = (item.primaryKey as [string, string])[1]
          if (typeof path !== 'string') { fail('来源存档路径无效'); return }
          const name = relative(path)
          if (name === undefined) item.continue()
          else read(path, name, () => item.continue())
        }
      }
      tx.onabort = () => reject(tx.error ?? new Error('读取旧版本存档失败'))
      tx.oncomplete = () => files.length ? resolve(files) : reject(new Error('所选目录中没有已保存的文件'))
    })
  }
  close(): void {
    void this.database?.then(
      (database) => database.close(),
      () => undefined,
    )
  }
}
