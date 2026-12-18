import assert from 'node:assert/strict'
import test from 'node:test'
import { IndexedDbConnection } from '../../src/backends/files/indexeddb-connection.ts'

const unavailable = () => new DOMException('Storage interrupted', 'UnknownError')

/** A controllable open and transaction boundary. Browser tests use the real stores. */
class Transaction {
  error?: DOMException
  onabort?: () => void
  oncomplete?: () => void
  cancelled = false
  abort() { this.cancelled = true }
  finish() {
    if (this.cancelled || this.error) this.onabort?.()
    else this.oncomplete?.()
  }
}
class Database {
  onversionchange?: () => void
  onclose?: () => void
  closed = false
  attempts = 0
  transactions: Transaction[] = []
  close() { this.closed = true }
  transaction() {
    this.attempts++
    if (this.closed) throw new DOMException('Closed', 'InvalidStateError')
    const tx = new Transaction()
    this.transactions.push(tx)
    queueMicrotask(() => tx.finish())
    return tx
  }
}
class Open {
  result = new Database()
  transaction = new Transaction()
  error?: DOMException
  onsuccess?: () => void
  onerror?: () => void
  onblocked?: () => void
  onupgradeneeded?: () => void
}
function owner(prepare?: (request: Open, index: number) => void) {
  const opens: Open[] = []
  const state = { upgrades: 0, releases: 0 }
  const connection = new IndexedDbConnection({
    name: 'storage-test', version: 1, blocked: 'Upgrade blocked',
    factory: {
      open() {
        const request = new Open()
        opens.push(request)
        if (prepare) prepare(request, opens.length)
        else queueMicrotask(() => request.onsuccess!())
        return request
      },
    } as unknown as IDBFactory,
    upgrade() { state.upgrades++ },
    disconnected() { state.releases++ },
  })
  const read = (signal?: AbortSignal) =>
    connection.transaction('test', 'readonly', () => () => 'stored', signal)
  return { connection, opens, state, read }
}

test('concurrent reads share an open, both lifecycle events retire it and stale events are harmless', async () => {
  const { read, opens, state, connection } = owner()
  assert.deepEqual(await Promise.all([read(), read()]), ['stored', 'stored'])
  assert.equal(opens.length, 1)
  const first = opens[0]!.result
  first.onversionchange!()
  assert.ok(first.closed)
  await read()
  first.onclose!()
  await read()
  assert.equal(opens[1]!.result.attempts, 2)
  opens[1]!.result.onclose!()
  await read()
  assert.equal(opens.length, 3)
  assert.equal(state.releases, 2)
  connection.close()
  assert.ok(opens[2]!.result.closed)
})

test('failed opens are retryable once per operation and the next operation can reconnect', async () => {
  const { read, opens } = owner((request, index) => {
    if (index === 1) throw unavailable()
    queueMicrotask(() => {
      if (index === 2) {
        request.error = unavailable()
        request.onerror!()
      } else request.onsuccess!()
    })
  })
  await assert.rejects(read(), { name: 'UnknownError' })
  assert.equal(opens.length, 2)
  assert.equal(await read(), 'stored')
  assert.equal(opens.length, 3)
})

test('blocked upgrades and closed pending requests cannot upgrade, leak or displace a new connection', async () => {
  const { read, opens, state, connection } = owner(() => {})
  const blocked = read()
  opens[0]!.onblocked!()
  await assert.rejects(blocked, /Upgrade blocked/)
  const pending = read()
  connection.close()
  await assert.rejects(pending, { name: 'AbortError' })
  const replacement = read()
  opens[2]!.onupgradeneeded!()
  opens[2]!.onsuccess!()
  assert.equal(await replacement, 'stored')
  for (const stale of opens.slice(0, 2)) {
    stale.onupgradeneeded!()
    assert.equal(stale.transaction.cancelled, true)
    stale.onsuccess!()
    assert.equal(stale.result.closed, true)
    stale.onerror!()
  }
  assert.equal(await read(), 'stored')
  assert.equal(opens.length, 3)
  assert.equal(state.upgrades, 1)
})

test('a closed connection is replaced before writing, a failed write plan is never run twice', async () => {
  const { read, opens, connection } = owner()
  await read()
  opens[0]!.result.close()
  let plans = 0, published = 0
  const write = (fail: boolean) => connection.transaction('test', 'readwrite', (_, abort) => {
    plans++
    if (fail) abort(unavailable())
    return () => { published++ }
  })
  await assert.rejects(write(true), { name: 'UnknownError' })
  assert.equal(opens.length, 2)
  assert.equal(plans, 1)
  assert.equal(published, 0)
  await write(false)
  assert.equal(plans, 2)
  assert.equal(published, 1)
  assert.equal(opens.length, 3)
})

test('a transient read abort restarts the whole read and publishes only the completed snapshot', async () => {
  const { connection, opens } = owner()
  let issued = 0, published = 0
  const result = await connection.transaction('test', 'readonly', (tx) => {
    const revision = ++issued
    if (revision === 1) (tx as unknown as Transaction).error = unavailable()
    return () => { published++; return revision }
  })
  assert.equal(result, 2)
  assert.equal(published, 1)
  assert.equal(opens.length, 2)
  assert.ok(opens[0]!.result.closed)
})

test('permissions, incompatible versions, quotas and explicit cancellation do not retry', async () => {
  for (const name of ['SecurityError', 'NotAllowedError', 'VersionError', 'QuotaExceededError', 'AbortError']) {
    const { read, opens } = owner((request) => {
      request.error = new DOMException('Denied', name)
      queueMicrotask(() => request.onerror!())
    })
    await assert.rejects(read(), { name })
    assert.equal(opens.length, 1)
  }
  const { read, connection, opens } = owner()
  const controller = new AbortController()
  await assert.rejects(connection.transaction('test', 'readwrite', () => {
    controller.abort(unavailable())
    return () => assert.fail('Published a cancelled write')
  }, controller.signal), { name: 'UnknownError' })
  assert.equal(opens[0]!.result.transactions[0]!.cancelled, true)
  await assert.rejects(read(controller.signal), { name: 'UnknownError' })
  assert.equal(opens.length, 1)
})

test('closing the store or cancelling a read while reconnecting prevents a later open', async () => {
  for (const stop of ['close', 'abort']) {
    const { connection, opens } = owner()
    const controller = new AbortController()
    const pending = connection.transaction('test', 'readonly', (tx) => {
      ;(tx as unknown as Transaction).error = unavailable()
      setTimeout(() => stop === 'close' ? connection.close() : controller.abort(), 0)
      return () => assert.fail('Published a failed read')
    }, controller.signal)
    await assert.rejects(pending, { name: 'AbortError' })
    assert.equal(opens.length, 1)
  }
})
