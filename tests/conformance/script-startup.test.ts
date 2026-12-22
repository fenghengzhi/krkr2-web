import test from 'node:test'
import assert from 'node:assert/strict'
import { ExecutionCancelled, ExecutionControl } from '../../src/engine/scheduler/control.ts'
import type { WasmVariant } from '../../src/backends/script/tjs-wasm/module.ts'
import type { BackendPreference } from '../../src/protocol/session.ts'
import { createScriptBackend } from '../../src/player/script-backend.ts'
import { prepareScriptStartup } from '../../src/player/script-startup.ts'

function launches() {
  let stored: string | null = null
  const tab = { sessionStorage: {
    getItem: () => stored,
    setItem: (_key: string, value: string) => { stored = value },
    removeItem: () => { stored = null },
  } }
  const prepare = async (game = 'first', entry = 'Chapter A/序章.tjs', release = 'wasm/manifest.json') => {
    const launch = await prepareScriptStartup(tab, release, game, entry)
    assert(launch)
    return launch
  }
  return { tab, prepare, read: () => stored }
}

test('only an unfinished JSPI launch selects recovery for the same game, script and kernel', async () => {
  const { prepare, read } = launches()
  const pending = await prepare()
  assert.equal(pending.interrupted, false)
  assert.equal(read(), null)
  pending.linked('jspi')
  assert(read())
  assert.doesNotMatch(read()!, /first|Chapter|序章|manifest/)
  assert.equal((await prepare()).interrupted, false, 'another live player is not an interrupted launch')
  pending.finish(true)
  pending.finish()
  for (const other of [await prepare('second'), await prepare('first', 'start.tjs'),
    await prepare('first', undefined, 'wasm/new.json')]) {
    assert.equal(other.interrupted, false)
    other.linked('jspi')
    other.finish()
  }
  const incomplete = await prepare()
  assert.equal(incomplete.interrupted, true)
  incomplete.finish()
  incomplete.linked('jspi')
  const recovery = await prepare()
  assert.equal(recovery.interrupted, true, 'no usable module was linked on the preceding attempt')
  recovery.linked('asyncify')
  recovery.linked('jspi')
  recovery.finish(true)
  assert.equal(read(), null)
  assert.equal((await prepare()).interrupted, false)
})

test('late cleanup cannot remove a newer startup and old interrupted launches are bounded', async () => {
  const { prepare, read } = launches()
  const first = await prepare(), second = await prepare()
  first.linked('jspi')
  second.linked('jspi')
  first.finish()
  first.linked('jspi')
  assert.equal(JSON.parse(read()!).length, 1)
  second.finish(true)
  assert.equal((await prepare()).interrupted, true)
  for (let index = 0; index < 10; index++) {
    const game = await prepare(String(index))
    game.linked('jspi')
    game.finish(true)
  }
  assert.equal(JSON.parse(read()!).length, 8)
  assert.equal((await prepare('1')).interrupted, false)
  assert.equal((await prepare('2')).interrupted, true)
  const manual = await prepare('9')
  manual.linked('jspi')
  manual.finish()
  assert.equal((await prepare('9')).interrupted, false)
})

test('restricted, full or malformed tab storage never blocks script startup or settlement', async () => {
  const { prepare, tab } = launches()
  assert.equal(await prepareScriptStartup({
    get sessionStorage(): never { throw new Error('Denied') },
  }, 'manifest', 'first', 'start'), undefined)
  for (const raw of ['broken', '[null,{}]', '0', 'x'.repeat(2049)]) {
    tab.sessionStorage.setItem('', raw)
    const launch = await prepare()
    assert.equal(launch.interrupted, false)
    launch.linked('jspi')
    launch.finish()
  }
  tab.sessionStorage.getItem = () => { throw new Error('Unavailable') }
  tab.sessionStorage.setItem = () => { throw new Error('Quota') }
  tab.sessionStorage.removeItem = () => { throw new Error('Unavailable') }
  const launch = await prepare()
  assert.equal(launch.interrupted, false)
  launch.linked('jspi')
  launch.finish()
})

function selection() {
  const calls: WasmVariant[] = [], logs: string[] = [], control = new ExecutionControl()
  const file = { file: 'kernel', bytes: 1, sha256: 'fixture' }
  const assets = { mjs: file, wasm: file }
  const load = (preference: BackendPreference, interrupted: boolean,
    attempt?: (variant: WasmVariant, linked: () => void) => void,
    supports = true, variants: Partial<Record<WasmVariant, typeof assets>> = { jspi: assets, asyncify: assets }) =>
    createScriptBackend(preference, variants, supports, interrupted, control, text => logs.push(text),
      async (variant, selected, linked) => {
        calls.push(variant)
        assert.equal(selected, assets)
        if (attempt) attempt(variant, linked)
        else linked()
        return variant
      })
  return { calls, logs, control, load, assets }
}

test('automatic launch honors the actual manifest, host capabilities and explicit backend choices', async () => {
  const { load, calls, logs, assets } = selection()
  assert.equal(await load('auto', false), 'jspi')
  assert.equal(await load('auto', true), 'asyncify')
  assert.equal(await load('jspi', true), 'jspi')
  assert.equal(await load('asyncify', false), 'asyncify')
  assert.equal(await load('auto', false, undefined, false), 'asyncify')
  assert.equal(await load('auto', true, undefined, true, { jspi: assets }), 'jspi')
  assert.equal(await load('auto', false, undefined, true, { asyncify: assets }), 'asyncify')
  await assert.rejects(load('jspi', true, undefined, false), /does not support JSPI/)
  await assert.rejects(load('asyncify', true, undefined, true, { jspi: assets }), /Build the asyncify/)
  assert.deepEqual(calls, ['jspi', 'asyncify', 'jspi', 'asyncify', 'asyncify', 'jspi', 'asyncify'])
  assert.equal(logs.length, 1)
  assert.match(logs[0]!, /上次 JSPI/)
})

test('only a JSPI compile or link failure before VM creation can switch an automatic launch in place', async () => {
  for (const error of [new WebAssembly.CompileError('compile'), new WebAssembly.LinkError('imports')]) {
    const { load, calls, logs } = selection()
    assert.equal(await load('auto', false, (variant, linked) => {
      if (variant === 'jspi') throw error
      linked()
    }), 'asyncify')
    assert.deepEqual(calls, ['jspi', 'asyncify'])
    assert.equal(logs.length, 1)
    assert(logs[0]!.includes(error.name))
  }
  for (const reason of ['after-link', 'explicit', 'single', 'trap', 'fetch'] as const) {
    const { load, calls, logs, assets } = selection()
    const failure = reason === 'trap' ? new WebAssembly.RuntimeError('trap')
      : reason === 'fetch' ? new TypeError('fetch') : new WebAssembly.LinkError(reason)
    await assert.rejects(load(reason === 'explicit' ? 'jspi' : 'auto', false, (_, linked) => {
      if (reason === 'after-link') linked()
      throw failure
    }, true, reason === 'single' ? { jspi: assets } : undefined), error => error === failure)
    assert.deepEqual(calls, ['jspi'])
    assert.deepEqual(logs, [])
  }
})

test('cancellation during startup prevents fallback and a double failure keeps both causes', async () => {
  const first = new WebAssembly.LinkError('unavailable'), second = new Error('missing')
  const { load, calls, logs, control } = selection()
  await assert.rejects(load('auto', false, () => {
    control.cancel()
    throw first
  }), ExecutionCancelled)
  assert.deepEqual(calls, ['jspi'])
  assert.deepEqual(logs, [])
  const next = selection()
  await assert.rejects(next.load('auto', false, variant => {
    throw variant === 'jspi' ? first : second
  }), error => {
    assert(error instanceof AggregateError)
    assert.equal(error.cause, first)
    assert.deepEqual(error.errors, [first, second])
    return true
  })
  assert.deepEqual(next.calls, ['jspi', 'asyncify'])
})
