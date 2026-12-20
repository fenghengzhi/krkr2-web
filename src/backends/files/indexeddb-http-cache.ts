import { HTTP_BLOCK_BYTES, type HttpBlockStore } from './http-range.ts'
import { IndexedDbConnection } from './indexeddb-connection.ts'

// Keep this disposable data separate from the library and user saves.
const STORES = ['state', 'blocks']
const LIMIT = 512
interface Index {
  generation: string
  keys: string[]
}
interface Block {
  bytes: Uint8Array
  digest: string
}

function emptyIndex(): Index {
  return { generation: crypto.randomUUID(), keys: [] }
}
function validIndex(index: Index | undefined): index is Index {
  return typeof index?.generation === 'string' && Array.isArray(index.keys) &&
    index.keys.length <= LIMIT && index.keys.every((key) => typeof key === 'string' && /^[a-f0-9]{64}:\d+$/.test(key))
}

// No URL, access token or validator is written to the index. Bind the checksum
// to the block key so an accidental swap of two same-size records is a miss.
async function digest(key: string, bytes?: Uint8Array): Promise<string> {
  const prefix = new TextEncoder().encode(key)
  const input = new Uint8Array(prefix.length + (bytes?.length ?? 0))
  input.set(prefix)
  if (bytes) input.set(bytes, prefix.length)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', input))
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export class IndexedDbHttpCache implements HttpBlockStore {
  private readonly connection = new IndexedDbConnection({
    name: 'krkr2-web-remote-cache',
    version: 1,
    blocked: 'Remote cache database is blocked',
    upgrade({ result }) {
      for (const name of STORES) result.createObjectStore(name)
    },
  })
  private generation?: string
  private closed = false

  async read(id: string, first: number, lengths: readonly number[], signal: AbortSignal) {
    const prefix = await digest(id)
    const keys = lengths.map((_, i) => `${prefix}:${first + i}`)
    const found = await this.update(keys, signal)
    return Promise.all(keys.map(async (key, i) => {
      const block = found[i]
      if (!(block?.bytes instanceof Uint8Array) || block.bytes.length !== lengths[i]) return
      if (await digest(key, block.bytes) === block.digest) return block.bytes
    }))
  }

  async write(id: string, first: number, blocks: readonly Uint8Array[], signal: AbortSignal) {
    const prefix = await digest(id)
    const keys = blocks.map((_, i) => `${prefix}:${first + i}`)
    const records = await Promise.all(blocks.map(async (bytes, i) => {
      if (!bytes.length || bytes.length > HTTP_BLOCK_BYTES) throw new Error('Invalid remote cache block')
      return { bytes, digest: await digest(keys[i]!, bytes) }
    }))
    await this.update(keys, signal, records)
  }

  // Serialize LRU touches, payloads, eviction and clear across tabs. Only the
  // small ordered list of keys needs rewriting on a hit. Do all hashing
  // outside the transaction so that WebKit cannot auto-commit between awaits.
  private update(keys: string[], signal: AbortSignal, writes?: Block[]) {
    if (this.closed) throw new Error('Remote cache closed')
    return this.connection.transaction(STORES, 'readwrite', (tx, abort) => {
      const state = tx.objectStore('state')
      const blocks = tx.objectStore('blocks')
      const result: (Block | undefined)[] = []
      const count = blocks.count()
      const request = state.get('index')
      request.onsuccess = () => {
        try {
          const saved: Index | undefined = request.result
          const reset = !validIndex(saved) || saved.keys.length !== count.result ||
            new Set(saved.keys).size !== saved.keys.length
          const index = reset ? emptyIndex() : saved!
          if (reset) blocks.clear()
          // A clear from another tab invalidates all old writers, including
          // requests that were still downloading when the user cleared it.
          this.generation ??= index.generation
          if (this.closed || this.generation !== index.generation) throw new Error('Remote cache cleared')
          const order = new Set(index.keys)
          let changed = reset
          keys.forEach((key, i) => {
            const existing = order.delete(key)
            if (writes) blocks.put(writes[i], key)
            else if (existing) {
              const read = blocks.get(key)
              read.onsuccess = () => { result[i] = read.result }
            } else return
            order.add(key)
            changed = true
          })
          while (order.size > LIMIT) {
            const oldest = order.values().next().value!
            order.delete(oldest)
            blocks.delete(oldest)
          }
          if (changed) state.put({ generation: index.generation, keys: [...order] }, 'index')
        } catch (error) { abort(error) }
      }
      return () => result
    }, signal)
  }

  clear(signal?: AbortSignal): Promise<void> {
    return this.connection.transaction(STORES, 'readwrite', (tx) => {
      tx.objectStore('blocks').clear()
      tx.objectStore('state').put(emptyIndex(), 'index')
      return () => {}
    }, signal)
  }

  close(): void {
    this.closed = true
    this.connection.close()
  }
}
