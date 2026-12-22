import assert from 'node:assert/strict'
import test from 'node:test'
import { readText } from '../../src/backends/files/text-codecs.ts'
import { ExecutionControl } from '../../src/engine/scheduler/control.ts'
import { MemorySaveStore, type SaveFile } from '../../src/engine/ports/saves.ts'
import { isScriptObject, scriptList, scriptRecord, ScriptError } from '../../src/engine/script/runtime.ts'
import { createHeadlessSession, headless, loadHeadlessRuntime } from '../helpers/headless.ts'

const requested = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (requested !== 'asyncify' && requested !== 'jspi') throw new Error('Unexpected VM')
const variant = requested

// Keep real VM startup, imports, stream writes and reply production. Trip at
// the JS boundary and fail on any subsequent native entry, including cleanup.
async function injected() {
  const trap = new WebAssembly.RuntimeError('controlled native trap')
  const entries: string[] = []
  let target = '', failed = false
  const createRuntime = await loadHeadlessRuntime(variant, module => {
    const fail = (name: string): never => {
      if (failed) {
        entries.push(name)
        throw new Error('Re-entered trapped VM through ' + name)
      }
      failed = true
      throw trap
    }
    const ccall = module.ccall.bind(module)
    module.ccall = async (...args) => {
      if (failed) fail(args[0])
      const pointer = await ccall(...args)
      if (target === args[0]) fail(target)
      return pointer
    }
    for (const key of Object.keys(module)) {
      if (!/^_(krkr_|malloc$|free$)/.test(key)) continue
      const name = key as `_${string}`, original = module[name]
      if (typeof original !== 'function') continue
      module[name] = (...args) => {
        if (failed || target === name) fail(name)
        return original(...args)
      }
    }
  })
  return { createRuntime, entries, trap, arm(name = 'krkr_execute') { target = name } }
}

test(variant + ' binding trap preserves its entry and forbids native release, inspection and reuse', async () => {
  const fault = await injected()
  const vm = await fault.createRuntime(() => { throw new Error('Unexpected import') },
    new ExecutionControl(), { debugMode: false })
  try {
    await vm.execute('class Box { function Box(){} }')
    const owner = await vm.execute('new Box()', 'owner.tjs', true)
    assert(isScriptObject(owner))
    const weak = vm.observe(owner, () => assert.fail('Cannot run invalidation script after a trap'))
    const identity = vm.observeIdentity(owner)
    assert(identity)
    fault.arm()
    await assert.rejects(vm.execute('var boot=1;', 'krkr2-web/menus.tjs', false, 'binding'), error =>
      error instanceof Error && error.cause === fault.trap && error === vm.nativeFailure &&
      error.message.includes(variant + ' krkr_execute krkr2-web/menus.tjs'))
    const original = vm.nativeFailure
    assert(original)
    assert.throws(() => vm.inspect(), error => error === original)
    await assert.rejects(vm.execute('1', 'another.tjs', true), error => error === original)
    await assert.rejects(vm.collect(), error => error === original)
    assert.equal(vm.upgrade(weak), undefined)
    assert.equal(vm.identityAlive(identity), false)
    assert.equal(vm.upgradeIdentity(identity), undefined)
    vm.release(owner)
    vm.unobserve(weak)
    vm.unobserveIdentity(identity)
  } finally { vm.dispose() }
  vm.dispose()
  assert.deepEqual(fault.entries, [])
})

test(variant + ' the player can stop even if installing the first platform binding traps', async () => {
  const fault = await injected()
  const { session, events } = createHeadlessSession({ createRuntime: fault.createRuntime })
  fault.arm()
  try {
    await assert.rejects(session.initialize(), error => error instanceof Error && error.cause === fault.trap &&
      error.message.includes('krkr_execute krkr2-web/constants.tjs'))
    assert.equal(session.snapshot().backend, 'failed')
    assert(!events.some(event => event.type === 'state' && event.snapshot.state === 'ready'))
  } finally { await session.stop() }
  assert.equal(session.snapshot().state, 'stopped')
  assert.equal(session.snapshot().backend, 'failed')
  assert.deepEqual(fault.entries, [])
})

test(variant + ' a locationless engine registration failure identifies the binding and permits Stop', async () => {
  const create = await loadHeadlessRuntime(variant)
  const failure = new ScriptError('Specify an ID', '', 0, 'native trace')
  const { session, events } = createHeadlessSession({ createRuntime: async (...args) => {
    const runtime = await create(...args), execute = runtime.execute.bind(runtime)
    runtime.execute = async (source, name, expression, role) => {
      if (role === 'binding' && name === 'krkr2-web/menus.tjs') throw failure
      return execute(source, name, expression, role)
    }
    return runtime
  } })
  try {
    await assert.rejects(session.initialize(), error => error instanceof ScriptError &&
      error.message === 'krkr2-web/menus.tjs: Specify an ID' && error.cause === failure &&
      error.source === 'krkr2-web/menus.tjs' && error.line === 0 && error.trace === failure.trace)
    assert(!events.some(event => event.type === 'state' && event.snapshot.state === 'ready'))
  } finally { await session.stop() }
  assert.equal(session.snapshot().state, 'stopped')
})

test(variant + ' a trap reading a native reply cannot be overwritten by deleting the reply', async () => {
  const fault = await injected()
  const vm = await fault.createRuntime(() => { throw new Error('Unexpected import') },
    new ExecutionControl(), { debugMode: false })
  try {
    fault.arm('_krkr_value_integer')
    await assert.rejects(vm.execute('42', 'private-game-name.tjs', true), error =>
      error instanceof Error && error.cause === fault.trap && error.message.includes('krkr_value_integer') &&
      !error.message.includes('private-game-name'))
  } finally { vm.dispose() }
  assert.deepEqual(fault.entries, [])
})

test(variant + ' a callback trap retires the invocation arguments with the VM', async () => {
  const fault = await injected()
  const vm = await fault.createRuntime(() => { throw new Error('Unexpected import') },
    new ExecutionControl(), { debugMode: false })
  try {
    const callback = await vm.execute('(function(value){return value+1;})', 'callback.tjs', true)
    assert(isScriptObject(callback))
    fault.arm('krkr_invoke')
    await assert.rejects(vm.invoke(callback, [40n]), error => error instanceof Error &&
      error.cause === fault.trap && error.message.includes('krkr_invoke'))
    vm.release(callback)
  } finally { vm.dispose() }
  assert.deepEqual(fault.entries, [])
})

test(variant + ' a trap preparing a nested callback field never retries the legacy export or enters cleanup', async () => {
  const fault = await injected()
  const vm = await fault.createRuntime(() => { throw new Error('Unexpected host call') },
    new ExecutionControl(), { debugMode: false })
  try {
    const callback = await vm.execute('(function(value){return value;})', 'private-name.tjs', true)
    assert(isScriptObject(callback))
    fault.arm('_krkr_reply_field')
    await assert.rejects(vm.invoke(callback, [scriptRecord({ privateField: scriptList([42n]) })]), error =>
      error instanceof Error && error === vm.nativeFailure && error.cause === fault.trap &&
      error.message.includes('krkr_reply_field') && !error.message.includes('privateField'))
    vm.release(callback)
  } finally { vm.dispose() }
  assert.deepEqual(fault.entries, [])
})

test(variant + ' a resumed trap identifies the most recent host operation without recording game paths or field values', async () => {
  const fault = await injected()
  const vm = await fault.createRuntime(() => ({ kind: 'value', value: scriptRecord({ label: 'private-text' }) }),
    new ExecutionControl(), { debugMode: false })
  try {
    fault.arm()
    await assert.rejects(vm.execute('__host("Containers.load").label', 'private-name.tjs', true), error =>
      error instanceof Error && error === vm.nativeFailure && error.cause === fault.trap &&
      error.message.includes('[last host Containers.load]') && !error.message.includes('private-'))
  } finally { vm.dispose() }
  assert.deepEqual(fault.entries, [])
})

test(variant + ' ordinary script errors and a host decoder RuntimeError leave the TJS instance usable', async () => {
  const create = await loadHeadlessRuntime(variant)
  const vm = await create(() => { throw new WebAssembly.RuntimeError('external decoder') },
    new ExecutionControl(), { debugMode: false })
  try {
    await assert.rejects(vm.execute('throw new Exception("story error");'), ScriptError)
    await assert.rejects(vm.execute('__host("decoder");'), /external decoder/)
    assert.equal(vm.nativeFailure, undefined)
    assert.equal(await vm.execute('9007199254740993', 'integer.tjs', true), 9007199254740993n)
    assert.equal(vm.inspect().handles, 0)
  } finally { vm.dispose() }
})

for (const binary of [false, true]) {
  const form = binary ? 'bytecode' : 'source'
  test(variant + '/' + form + ' a startup trap leaves game writes exportable until Stop can persist them', async () => {
    class Store extends MemorySaveStore {
      unavailable = true
      override async commit(files: SaveFile[]) {
        if (this.unavailable) throw new Error('test store unavailable')
        return super.commit(files)
      }
    }
    const source = String.raw`
System.exitOnWindowClose=false;
var win=new Window(), root=new Layer(win,null);
var tools=new MenuItem(win,"Tools");
win.menu.add(tools);
function observer(line){throw new Exception("observer should not run");}
Debug.addLoggingHandler(observer);
["chapter-three"].save("savedata/slot.txt");
`
    const fault = await injected(), saveStore = new Store()
    const fresh = await loadHeadlessRuntime(variant)
    let startup: string | Uint8Array = source
    if (binary) {
      const compiler = await fresh(() => { throw new Error('Unexpected import') },
        new ExecutionControl(), { debugMode: false })
      try { startup = await compiler.compile(source, 'private-name.tjs') }
      finally { compiler.dispose() }
    }
    const { session, logs, events } = await headless({ 'startup.tjs': startup },
      { createRuntime: fault.createRuntime, saveStore })
    try {
      fault.arm()
      await assert.rejects(session.start(), error => error instanceof Error && error.cause === fault.trap &&
        error.message.includes(variant + ' krkr_execute ' + form) && !error.message.includes('startup.tjs'))
      const snapshot = session.snapshot()
      assert.equal(snapshot.state, 'failed')
      assert.equal(snapshot.backend, 'failed')
      assert.equal(snapshot.handles, -1)
      assert.equal(snapshot.memoryBytes, -1)
      assert.equal(snapshot.pendingGameSaves, 1)
      assert(events.some(event => event.type === 'state' && event.snapshot.state === 'failed'))
      assert.equal(logs.filter(line => line.includes('controlled native trap')).length, 1)
      assert(logs.some(line => line.includes('test store unavailable')))
      assert(!logs.some(line => /observer should not run|日志回调或输出失败|Deferred cleanup failed/.test(line)))
      const slot = session.exportSaves().find(file => file.path === 'savedata/slot.txt')
      assert(slot)
      assert.equal((await readText(slot.bytes)).trim(), 'chapter-three')
      await assert.rejects(session.stop(), /test store unavailable/)
      assert.equal(session.snapshot().pendingGameSaves, 1)
      saveStore.unavailable = false
      await session.stop()
      assert.deepEqual((await saveStore.load()).find(file => file.path === slot.path), slot)
      assert.equal(session.snapshot().state, 'stopped')
      assert(Object.values(session.inspectOwnership()).every(count => count === 0))
    } finally {
      saveStore.unavailable = false
      await session.stop()
    }
    assert.deepEqual(fault.entries, [])
    const next = await headless({ 'startup.tjs': 'var chapter=[].load("savedata/slot.txt")[0];' },
      { createRuntime: fresh, saveStore })
    try {
      await next.session.start()
      assert.equal(await next.session.evaluate('chapter'), 'chapter-three')
    } finally { await next.session.stop() }
  })
}
