import { TemporaryMovieFiles } from '../../src/backends/files/temporary-movies.ts'

// Deny OPFS only. All connections, transactions, Blob copies, locks and
// cross-worker transfers below run in the hosted browser.
Object.defineProperty(navigator.storage, 'getDirectory', { configurable: true, value: async () => {
  throw new DOMException('No movie directory', 'NotAllowedError')
} })
const store = new TemporaryMovieFiles()
const control = { check() {}, async checkpoint() {}, onCancel: () => () => {} }
const block = 1024 * 1024, size = block * 2 + 3
let live: Awaited<ReturnType<TemporaryMovieFiles['stage']>> | undefined

async function failAfterFirstPart(mode: 'short' | 'abort' | 'cancel' | 'provider') {
  const cancel = new AbortController(), failure = new Error('Input checksum mismatch')
  const add = IDBObjectStore.prototype.add
  let reads = 0, finish!: (bytes: Uint8Array) => void
  const late = new Promise<Uint8Array>((resolve) => { finish = resolve })
  if (mode === 'abort') {
    // Success of an individual request does not imply a committed transaction.
    IDBObjectStore.prototype.add = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      const request = add.call(this, value, key)
      if (this.name === 'parts' && Array.isArray(key) && key[1] === block)
        request.onsuccess = () => this.transaction.abort()
      return request
    }
  }
  try {
    const movie = await store.stage({ size, read: async (at, length) => {
      reads++
      if (at === block) {
        if (mode === 'short') return new Uint8Array(length - 1)
        if (mode === 'provider') throw failure
        if (mode === 'cancel') { cancel.abort(); return late }
      }
      return new Uint8Array(length)
    } }, control, cancel.signal)
    await movie.release()
    throw new Error('Unexpected published movie')
  } catch (error) {
    return { reads, errorText: mode === 'provider' && error === failure ? 'original failure' : String(error) }
  } finally {
    if (mode === 'abort') IDBObjectStore.prototype.add = add
    finish(new Uint8Array(block))
  }
}

self.onmessage = async ({ data }) => {
  try {
    if (data === 'close') {
      await store.close()
      self.postMessage({ closed: true })
    } else if (data === 'release') {
      await live!.release()
      await live!.release()
      self.postMessage({ released: true })
    } else if (data === 'short' || data === 'provider' || data === 'abort' || data === 'cancel') {
      self.postMessage(await failAfterFirstPart(data))
    } else {
      if (data === 'restore') Reflect.deleteProperty(navigator.storage, 'getDirectory')
      const reads: number[][] = [], scratch = new Uint8Array(block + 11)
      live = await store.stage({ size, read: async (at, length) => {
        reads.push([at, length])
        if (data === 'partial' && at === block) {
          self.postMessage({ writing: true })
          return new Promise<Uint8Array>(() => {})
        }
        scratch.fill(19 + reads.length)
        return scratch.subarray(7, 7 + length)
      } }, control, new AbortController().signal)
      scratch.fill(255)
      self.postMessage({ file: live.blob, reads })
    }
  } catch (error) { self.postMessage({ error: String(error), command: data }) }
}
