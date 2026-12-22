/** Track only JSPI starts for which the page never received a result.
 * The record does not contain the entry path, source files or save data.
 * A failed script, a normal Stop and a successful start all settle it. */
const storageKey = 'krkr2-web:script-startup:v1'
const limit = 8
type TabStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type RecordEntry = { game: string; token: string }
const live = new Set<string>()

function read(store: TabStore): RecordEntry[] {
  try {
    const raw = store.getItem(storageKey)
    if (!raw || raw.length > 2048) return []
    const items: unknown = JSON.parse(raw)
    if (!Array.isArray(items) || items.length > limit) return []
    return items.filter(item => item && typeof item.game === 'string' && /^[a-f0-9]{64}$/.test(item.game) &&
      typeof item.token === 'string' && /^[a-f0-9-]{36}$/.test(item.token))
      .map(({ game, token }) => ({ game, token }))
  } catch { return [] }
}

function write(store: TabStore, entries: RecordEntry[]) {
  try {
    if (entries.length) store.setItem(storageKey, JSON.stringify(entries.slice(-limit)))
    else store.removeItem(storageKey)
  } catch { /* Restricted storage must not prevent launching a game. */ }
}

export interface ScriptStartup {
  readonly interrupted: boolean
  linked(backend: 'asyncify' | 'jspi'): void
  finish(lostWorker?: boolean): void
}

export async function prepareScriptStartup(
  tab: { readonly sessionStorage: TabStore }, manifest: string, gameId: string, entry: string,
): Promise<ScriptStartup | undefined> {
  try {
    const store = tab.sessionStorage
    const data = new TextEncoder().encode(JSON.stringify([manifest, gameId, entry]))
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
    const game = [...hash].map(byte => byte.toString(16).padStart(2, '0')).join('')
    const token = crypto.randomUUID()
    const prior = read(store).filter(item => item.game === game && !live.has(item.token))
    let state: 'waiting' | 'started' | 'finished' = 'waiting'
    return {
      interrupted: prior.length > 0,
      linked(backend) {
        if (state !== 'waiting') return
        state = backend === 'jspi' ? 'started' : 'finished'
        if (backend === 'asyncify' && !prior.length) return
        // Consume only the observations this launch saw, after the chosen
        // module actually linked. Never clear a concurrent or newer start.
        const entries = read(store).filter(item =>
          !prior.some(old => old.game === item.game && old.token === item.token))
        if (backend === 'jspi') {
          entries.push({ game, token })
          live.add(token)
        }
        write(store, entries)
      },
      finish(lostWorker = false) {
        if (state === 'started') {
          live.delete(token)
          if (!lostWorker) write(store, read(store).filter(item => item.token !== token))
        }
        state = 'finished'
      },
    }
  } catch { return undefined }
}
