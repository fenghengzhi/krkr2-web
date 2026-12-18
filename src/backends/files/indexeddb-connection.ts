import { retryStorageAccess, transientStorageError } from './storage-access.ts'

interface DatabaseOptions {
  name: string
  version: number
  factory?: IDBFactory
  blocked: string
  upgrade(request: IDBOpenDBRequest): void
  disconnected?(): void
}

// Issue requests without yielding the transaction. Read results or publish
// caches only from the returned completion callback, after the commit.
type Start<T> = (tx: IDBTransaction, abort: (error: unknown) => void) => () => T

function execute<T>(tx: IDBTransaction, start: Start<T>, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let failure: unknown
    const abort = (error: unknown) => {
      failure ??= error
      try { tx.abort() } catch { /* The transaction may already have committed. */ }
    }
    const cancel = () => abort(signal!.reason)
    signal?.addEventListener('abort', cancel, { once: true })
    const clear = () => signal?.removeEventListener('abort', cancel)
    tx.onabort = () => {
      clear()
      reject(failure ?? tx.error ?? new Error('Storage transaction aborted'))
    }
    if (signal?.aborted) {
      cancel()
      return
    }
    try {
      const complete = start(tx, abort)
      tx.oncomplete = () => {
        clear()
        try { resolve(complete()) } catch (error) { reject(error) }
      }
    } catch (error) {
      abort(error)
    }
  })
}

/** One shared open per database owner. An old request cannot evict a replacement. */
export class IndexedDbConnection {
  private opening?: Promise<IDBDatabase>
  private retire?: () => void
  private generation = 0
  constructor(private readonly options: DatabaseOptions) {}

  private open(): Promise<IDBDatabase> {
    if (this.opening) return this.opening
    const { factory = indexedDB, name, version, upgrade, blocked } = this.options
    const request = factory.open(name, version)
    const opening: Promise<IDBDatabase> = new Promise((resolve, reject) => {
      const current = () => this.opening === opening
      const forget = () => {
        if (!current()) return
        this.opening = undefined
        this.retire = undefined
        this.options.disconnected?.()
      }
      const fail = (error: unknown) => {
        forget()
        reject(error)
      }
      this.retire = () => fail(new DOMException('Storage closed during open', 'AbortError'))
      request.onblocked = () => fail(new Error(blocked))
      request.onerror = () => fail(request.error)
      request.onupgradeneeded = () => {
        if (!current()) {
          request.transaction!.abort()
          return
        }
        try { upgrade(request) } catch (error) {
          request.transaction!.abort()
          fail(error)
        }
      }
      request.onsuccess = () => {
        const db = request.result
        if (!current()) {
          db.close()
          return
        }
        const retire = () => {
          forget()
          db.close()
        }
        this.retire = retire
        db.onversionchange = retire
        db.onclose = forget
        resolve(db)
      }
    })
    this.opening = opening
    return opening
  }

  transaction<T>(
    stores: string | string[],
    mode: 'readonly' | 'readwrite',
    start: Start<T>,
    signal?: AbortSignal,
    options?: IDBTransactionOptions,
  ): Promise<T> {
    const generation = this.generation
    const check = () => {
      signal?.throwIfAborted()
      if (generation !== this.generation) throw new DOMException('Storage closed', 'AbortError')
    }
    let writeStarted = false
    return retryStorageAccess(async () => {
      check()
      const opening = this.open()
      const db = await opening
      check()
      try {
        const tx = db.transaction(stores, mode, options)
        // An import plan may have modified staged state even if its writes
        // were rolled back. Never replay it, or any accepted write.
        writeStarted = mode === 'readwrite'
        return await execute(tx, start, signal)
      } catch (error) {
        if (!signal?.aborted && transientStorageError(error) && opening === this.opening) this.retire?.()
        throw error
      }
    }, () => !writeStarted && !signal?.aborted && generation === this.generation)
  }

  close(): void {
    this.generation++
    this.retire?.()
  }
}
