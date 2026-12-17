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
  start: (transaction: IDBTransaction) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(stores, mode)
    transaction.onabort = () => reject(transaction.error ?? new Error('Temporary movie transaction aborted'))
    try {
      const request = start(transaction)
      transaction.oncomplete = () => resolve(request.result)
    } catch (error) {
      transaction.abort()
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

export async function createIndexedMovie(name: string, reclaim: Reclaim) {
  const db = await openDatabase()
  try {
    await recover(db, reclaim)
    // This committed marker survives a killed worker, even between part writes.
    await commit(db, ['movies'], 'readwrite', (tx) => tx.objectStore('movies').add(true, name))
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
      // A provider can reuse its buffer. Only retain handles read back from
      // committed records, never an array of the in-memory input chunks.
      try {
        await commit(db, ['parts'], 'readwrite', (tx) =>
          tx.objectStore('parts').add(new Blob([Uint8Array.from(bytes).buffer]), key))
        const part: unknown = await commit(db, ['parts'], 'readonly', (tx) => tx.objectStore('parts').get(key))
        if (!(part instanceof Blob) || part.size !== length) throw new Error('Invalid temporary movie part')
        parts.push(part)
        written += part.size
        return part.size
      } catch (error) {
        throw new Error('大型影片分块存储失败，请检查本站存储权限和剩余空间。IndexedDB ' + String(error), { cause: error })
      }
    },
    async finish(size: number) {
      if (written !== size) throw new Error('Temporary movie size mismatch')
      const file = new File(parts, name)
      parts.length = 0
      return file
    },
    async discard() {
      try { await remove(db, name) }
      finally { parts.length = 0; db.close() }
    },
  }
}
