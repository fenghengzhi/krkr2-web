// Temporary records are separate from the user's library and saves.
export const temporaryMovieDatabase = 'krkr2-web-temporary-movies-v1'
type Reclaim = (key: unknown, remove: (name: string) => Promise<void>) => Promise<void>

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(temporaryMovieDatabase, 1)
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(new Error('Temporary movie database upgrade blocked'))
    }
    request.onupgradeneeded = () => {
      request.result.createObjectStore('movies')
      request.result.createObjectStore('parts')
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      if (blocked) { db.close(); return }
      db.onversionchange = () => db.close()
      resolve(db)
    }
  })
}

// Wait for the transaction, including any quota failure after request success.
// Never keep one open across a source read, a Web Lock or a pause.
function commit<T>(db: IDBDatabase, stores: string[], mode: IDBTransactionMode,
  start: (transaction: IDBTransaction) => IDBRequest<T>, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const transaction = db.transaction(stores, mode)
    const cancel = () => {
      // A commit already in progress may no longer accept abort(). Still
      // wait for its outcome before removing the movie under the same lock.
      try { transaction.abort() } catch { /* commit already underway */ }
    }
    let failure: DOMException | null = null
    signal?.addEventListener('abort', cancel, { once: true })
    transaction.onabort = () => {
      signal?.removeEventListener('abort', cancel)
      reject(failure ?? transaction.error ?? new Error('Temporary movie transaction aborted'))
    }
    try {
      const request = start(transaction)
      request.onerror = () => { failure = request.error }
      transaction.oncomplete = () => {
        signal?.removeEventListener('abort', cancel)
        resolve(request.result)
      }
    } catch (error) {
      signal?.removeEventListener('abort', cancel)
      cancel()
      reject(error)
    }
  })
}

function remove(db: IDBDatabase, name: string) {
  return commit(db, ['movies', 'parts'], 'readwrite', (transaction) => {
    transaction.objectStore('parts').delete(IDBKeyRange.bound([name, 0], [name, Number.MAX_SAFE_INTEGER]))
    return transaction.objectStore('movies').delete(name)
  })
}

async function recover(db: IDBDatabase, reclaim: Reclaim) {
  const keys = await commit(db, ['movies'], 'readonly', (tx) => tx.objectStore('movies').getAllKeys())
  for (const key of keys) await reclaim(key, (name) => remove(db, name))
}

// OPFS may work again after a previous game crashed using the fallback.
// Avoid creating a database for users who have only ever needed OPFS.
export async function recoverIndexedMovies(reclaim: Reclaim) {
  if (typeof globalThis.indexedDB?.databases !== 'function') return
  if (!(await indexedDB.databases()).some((entry) => entry.name === temporaryMovieDatabase)) return
  const db = await openDatabase()
  try { await recover(db, reclaim) }
  finally { db.close() }
}

// An ephemeral store can accept ordinary records and still abort a Blob
// write. Exercise that representation on the marker before reading any
// source bytes. Never reinterpret a later data, quota or transaction error.
async function markMovie(db: IDBDatabase, name: string, reserveBinary: () => () => void) {
  try {
    await commit(db, ['movies'], 'readwrite', tx =>
      tx.objectStore('movies').add(new Blob([Uint8Array.of(1)]), name))
    return
  } catch (error) {
    if (!(error instanceof DOMException) ||
        !['UnknownError', 'DataCloneError', 'NotSupportedError'].includes(error.name)) throw error
    const release = reserveBinary()
    try {
      await commit(db, ['movies'], 'readwrite', tx => tx.objectStore('movies').add(true, name))
      return release
    } catch (fallback) {
      release()
      throw new AggregateError([error, fallback], 'Temporary movie marker failed: ' + String(fallback), { cause: error })
    }
  }
}

export async function createIndexedMovie(name: string, reclaim: Reclaim, reserveBinary: () => () => void) {
  const db = await openDatabase()
  let releaseBinary: (() => void) | undefined
  try {
    await recover(db, reclaim)
    // This committed marker survives a killed worker, even between part writes.
    releaseBinary = await markMovie(db, name, reserveBinary)
  } catch (error) {
    db.close()
    throw error
  }
  const parts: Blob[] = []
  let written = 0
  return {
    async write(bytes: Uint8Array, offset: number) {
      const key = [name, offset], length = bytes.length
      if (offset !== written) throw new Error('Non-contiguous temporary movie write')
      // A provider can reuse its buffer. Reopen each committed record before
      // releasing it. At most one binary block is copied into a Blob at a time.
      try {
        const copy = Uint8Array.from(bytes)
        await commit(db, ['parts'], 'readwrite', (tx) =>
          tx.objectStore('parts').add(releaseBinary ? copy.buffer : new Blob([copy]), key))
        const part: unknown = await commit(db, ['parts'], 'readonly', (tx) => tx.objectStore('parts').get(key))
        if (releaseBinary) {
          if (!(part instanceof ArrayBuffer) || part.byteLength !== length)
            throw new Error('Invalid temporary movie binary part')
          const saved = new Uint8Array(part)
          for (let i = 0; i < length; i++) if (saved[i] !== copy[i])
            throw new Error('Temporary movie binary part did not round-trip')
          parts.push(new Blob([part]))
        } else {
          if (!(part instanceof Blob) || part.size !== length) throw new Error('Invalid temporary movie part')
          parts.push(part)
        }
        written += length
        return length
      } catch (error) {
        throw new Error('大型影片分块存储失败，请检查本站存储权限和剩余空间。IndexedDB ' + String(error), { cause: error })
      }
    },
    async finish(size: number, signal: AbortSignal) {
      if (written !== size) throw new Error('Temporary movie size mismatch')
      const file = new File(parts, name)
      parts.length = 0
      if (releaseBinary || size === 0) return file
      // Do not send a tree of database-backed Blobs through the video port.
      // Each selected track URL still borrows the original media ranges.
      // Keep the marker and all parts recoverable until the final lease ends.
      try {
        await commit(db, ['movies'], 'readwrite', tx => tx.objectStore('movies').put(file, name), signal)
        const stored: unknown = await commit(db, ['movies'], 'readonly', tx => tx.objectStore('movies').get(name), signal)
        if (!(stored instanceof File) || stored.name !== name || stored.size !== size)
          throw new Error('Invalid consolidated temporary movie')
        return stored
      } catch (error) {
        signal.throwIfAborted()
        throw new Error('大型影片合并失败，请检查本站剩余空间。IndexedDB ' + String(error), { cause: error })
      }
    },
    async discard() {
      try { await remove(db, name) }
      finally { parts.length = 0; db.close(); releaseBinary?.() }
    },
  }
}
