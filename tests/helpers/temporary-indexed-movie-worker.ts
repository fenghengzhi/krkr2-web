import { TemporaryMovieFiles, binaryMovieLimit } from '../../src/backends/files/temporary-movies.ts'

// Deny OPFS only. All connections, transactions, Blob copies, locks and
// cross-worker transfers below run in the hosted browser.
const storage = Object.getPrototypeOf(navigator.storage)
const originalDirectory = Object.getOwnPropertyDescriptor(storage, 'getDirectory')!
let denials = 0
Object.defineProperty(storage, 'getDirectory', { configurable: true, value: async () => {
  denials++
  throw new DOMException('No movie directory', 'NotAllowedError')
} })
const store = new TemporaryMovieFiles()
const control = { check() {}, async checkpoint() {}, onCancel: () => () => {} }
const block = 1024 * 1024, size = block * 2 + 3
let live: Awaited<ReturnType<TemporaryMovieFiles['stage']>> | undefined

async function failAfterFirstPart(mode: 'short' | 'abort' | 'cancel' | 'provider') {
  const cancel = new AbortController(), failure = new Error('Input checksum mismatch')
  const add = IDBObjectStore.prototype.add
  let reads = 0, aborted = 0, finish!: (bytes: Uint8Array) => void
  const late = new Promise<Uint8Array>((resolve) => { finish = resolve })
  if (mode === 'abort') {
    // Success of an individual request does not imply a committed transaction.
    IDBObjectStore.prototype.add = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      const request = add.call(this, value, key)
      if (this.name === 'parts' && Array.isArray(key) && key[1] === block)
        request.addEventListener('success', () => { aborted++; this.transaction.abort() })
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
    return { reads, aborted, errorText: mode === 'provider' && error === failure ? 'original failure' : String(error) }
  } finally {
    if (mode === 'abort') IDBObjectStore.prototype.add = add
    finish(new Uint8Array(block))
  }
}

// Only the Blob marker, a single part's submitted value or the final
// consolidation is intercepted. All commits and data reads are native.
async function binaryScenario() {
  const prototype = IDBObjectStore.prototype, add = prototype.add, put = prototype.put
  let mode = 'binary', deniedMarkers = 0, sealAborts = 0, damaged = 0
  const reads: number[][] = [], expected = new Uint8Array(block + 5)
  for (let i = 0; i < expected.length; i++) expected[i] = (i * 23 + 39) & 255
  const signal = new AbortController().signal, stop = new AbortController()
  let cancelledSeals = 0
  const stage = (length = expected.length) => store.stage({ size: length, async read(at, count) {
    reads.push([at, count])
    if (length !== expected.length) throw new Error('Reached provider')
    return expected.subarray(at, at + count)
  } }, control, mode === 'stop' ? stop.signal : signal)
  const failed = async (action: () => ReturnType<typeof stage>) => {
    const before = reads.length
    try {
      const file = await action()
      await file.release()
      throw new Error('Unexpected successful publication')
    } catch (error) { return { reads: reads.length - before, error: String(error) } }
  }
  prototype.add = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
    if (this.name === 'movies' && value instanceof Blob && mode !== 'seal' && mode !== 'stop') {
      deniedMarkers++
      throw new DOMException('Rejected temporary Blob', mode === 'quota' ? 'QuotaExceededError' : 'UnknownError')
    }
    if (mode === 'corrupt' && this.name === 'parts' && value instanceof ArrayBuffer &&
        Array.isArray(key) && key[1] === block) {
      damaged++
      const changed = value.slice(0)
      new Uint8Array(changed)[2] ^= 1
      return add.call(this, changed, key)
    }
    return add.call(this, value, key)
  }
  prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
    const request = put.call(this, value, key)
    if (mode === 'seal' && this.name === 'movies' && value instanceof File)
      request.addEventListener('success', () => { sealAborts++; this.transaction.abort() })
    if (mode === 'stop' && this.name === 'movies' && value instanceof File) {
      this.transaction.addEventListener('abort', () => { cancelledSeals++ })
      request.addEventListener('success', () => stop.abort())
    }
    return request
  }
  try {
    mode = 'quota'
    const quota = await failed(() => stage())
    mode = 'corrupt'
    const corrupt = await failed(() => stage())
    mode = 'seal'
    const seal = await failed(() => stage())
    mode = 'stop'
    const stopped = await failed(() => stage())
    mode = 'binary'
    const start = reads.length
    live = await stage()
    const input = reads.slice(start)
    const overflow = await failed(() => stage(binaryMovieLimit - expected.length + 1))
    const limit = await failed(() => stage(binaryMovieLimit - expected.length))
    const first = live.blob
    await live.release()
    await live.release()
    const restored = await failed(() => stage(binaryMovieLimit))
    live = await stage()
    expected.fill(0)
    return { file: live.blob, previous: first.name, input, deniedMarkers, sealAborts, damaged,
      quota, corrupt, seal, stopped, cancelledSeals, overflow, limit, restored }
  } finally { prototype.add = add; prototype.put = put }
}

self.onmessage = async ({ data }) => {
  try {
    if (data === 'binary') {
      self.postMessage(await binaryScenario())
    } else if (data === 'close') {
      await store.close()
      self.postMessage({ closed: true })
    } else if (data === 'release') {
      await live!.release()
      await live!.release()
      self.postMessage({ released: true })
    } else if (data === 'short' || data === 'provider' || data === 'abort' || data === 'cancel') {
      self.postMessage(await failAfterFirstPart(data))
    } else {
      if (data === 'restore') Object.defineProperty(storage, 'getDirectory', originalDirectory)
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
      self.postMessage({ file: live.blob, reads, denials })
    }
  } catch (error) { self.postMessage({ error: String(error), command: data }) }
}
