import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { TjsWasmRuntime } from '../../src/backends/script/tjs-wasm/runtime.ts'
import type { ModuleFactory, NativeModule, WasmManifest, WasmVariant } from '../../src/backends/script/tjs-wasm/module.ts'
import { isScriptObject, scriptList, scriptRecord, type ScriptValue } from '../../src/engine/script/runtime.ts'

const variant = (process.env.KRKR_CONTAINER_VARIANT ?? 'asyncify') as WasmVariant
assert(['asyncify', 'jspi'].includes(variant))
const directory = resolve('.generated/wasm'),
  manifest = JSON.parse(readFileSync(resolve(directory, 'manifest.json'), 'utf8')) as WasmManifest,
  assets = manifest.variants[variant]!,
  { default: factory } = await import(pathToFileURL(resolve(directory, assets.mjs.file)).href) as { default: ModuleFactory },
  wasmBinary = new Uint8Array(readFileSync(resolve(directory, assets.wasm.file)))

const source = String.raw`
var anchorList=__host("Containers.list"),anchorRecord=__host("Containers.record");
var expected=anchorRecord.tag,generator=new Math.RandomGenerator(anchorRecord.seed);
var arrayMethod=anchorList.add incontextof global;
var dictionaryMethod=Dictionary.assign incontextof global;
var anchorState=generator.serialize();
function identities(){
  return (anchorList.add incontextof global)===global.arrayMethod &&
    (Dictionary.assign incontextof global)===global.dictionaryMethod &&
    anchorList instanceof "Array" && anchorRecord instanceof "Dictionary" &&
    anchorRecord.tag===global.expected && anchorState instanceof "Dictionary" &&
    anchorState.state.length==4992;
}
function allocateBatch(){
  for(var i=0;i<16;i++){
    var list=__host("Containers.list"),record=__host("Containers.record");
    if(!(list instanceof "Array") || !(record instanceof "Dictionary"))throw "host container type changed";
    if(list[0]!==global.expected || list[1].tag!==global.expected || record.tag!==global.expected)
      throw "container module mixed";
    // Closure identity also includes objThis. Rebind both closures to one
    // receiver before comparing their native method objects.
    if((list.add incontextof global)!==global.arrayMethod)throw "Array factory method identity changed";
    if((Dictionary.assign incontextof global)!==global.dictionaryMethod)throw "Dictionary method identity changed";
    list.add(71);if(list.count!=3 || list[2]!=71)throw "new Array method lost its own receiver";
    (Dictionary.assign incontextof record)(global.anchorRecord);
    if(record.tag!==global.expected || record.nested[0]!==global.expected)throw "Dictionary factory instance invalid";
    var state=generator.serialize();
    if(!(state instanceof "Dictionary") || state.state.length!=4992)throw "Random.serialize did not make a native Dictionary";
    var restored=new Math.RandomGenerator(state);
    if(generator.random64()!=restored.random64())throw "native serialized state changed";
  }
  return identities();
}
`

async function fixture(binary: boolean, tag: string, seed: bigint) {
  let module!: NativeModule
  const calls = { list: 0, record: 0 }, vm = await TjsWasmRuntime.create(async (options) => {
    module = await factory(options)
    return module
  }, (operation) => {
    if (operation === 'Containers.list') {
      calls.list++
      return { kind: 'value', value: scriptList([tag, scriptRecord({ tag })]) }
    }
    if (operation === 'Containers.record') {
      calls.record++
      return { kind: 'value', value: scriptRecord({ tag, seed, nested: scriptList([tag]) }) }
    }
    throw new Error('Unexpected container host operation: ' + operation)
  }, { wasmBinary, variant })
  let closed = false
  const close = () => {
    if (closed) return
    vm.dispose(); closed = true
    assert.equal(Number(module._krkr_native_lifetime_stat!(4)), 0,
      'No live native dispatch objects, including cached container factories, survive VM disposal')
  }
  try {
    await vm.execute(binary ? await vm.compile(source, 'container-factories.tjs') : source, 'container-factories.tjs')
    // Compile each call once. The live-object plateau must not be confused
    // with adding unrelated source strings to the script compilation cache.
    const batch = binary ? await vm.compile('allocateBatch()', 'container-call.tjs', true) : 'allocateBatch()',
      identity = binary ? await vm.compile('identities()', 'container-identity.tjs', true) : 'identities()'
    return { vm, module, calls, close,
      batch: () => vm.execute(batch, 'container-call.tjs', true),
      identity: () => vm.execute(identity, 'container-identity.tjs', true),
    }
  } catch (error) {
    try { close() }
    catch (cleanup) { throw new AggregateError([error, cleanup], 'Container setup and cleanup failed', { cause: error }) }
    throw error
  }
}
function settled(f: { module: NativeModule; vm: TjsWasmRuntime }) {
  const state = f.vm.inspect()
  assert.deepEqual([state.handles, state.pendingHandles, state.weakOwners, state.objectIdentities,
    state.dependents, state.pendingInvalidations], [0, 0, 0, 0, 0, 0])
  assert.equal(state.drainingReleased, false)
  assert.equal(Number(f.module._krkr_vm_execution_stat!(1)), 0, 'No temporary reply storage remains')
  assert.equal(Number(f.module._krkr_native_lifetime_stat!(0)), 0, 'No native destruction remains pending')
  assert.equal(Number(f.module._krkr_native_lifetime_stat!(1)), 0, 'No native destruction frame remains active')
  assert(state.scriptObjects > 0, 'The live VM still owns its classes')
  return state.scriptObjects
}

test(variant + ': an ABI 5 kernel missing a reply export keeps the original value and invocation paths', async () => {
  let legacy = 0, staged = 0
  const vm = await TjsWasmRuntime.create(async options => {
    const module = await factory(options)
    const make = module._krkr_value_set_container!, prepare = module._krkr_reply_prepare_args!
    module._krkr_value_set_container = (...args) => { legacy++; return make(...args) }
    module._krkr_reply_prepare_args = (...args) => { staged++; return prepare(...args) }
    Reflect.deleteProperty(module, '_krkr_reply_field')
    return module
  }, () => ({ kind: 'value', value: scriptRecord({ items: scriptList([31n]) }) }), { wasmBinary, variant })
  try {
    const callback = await vm.execute('(function(data){return data[0]+__host("Containers.value").items[0];})', 'legacy.tjs', true)
    assert(isScriptObject(callback))
    try { assert.equal(await vm.invoke(callback, [scriptList([11n])]), 42n) }
    finally { vm.release(callback) }
    assert.equal(legacy, 3)
    assert.equal(staged, 0)
  } finally { vm.dispose() }
})

for (const binary of [false, true]) {
  const mode = `${variant}/${binary ? 'bytecode' : 'source'}`
  test(`${mode}: host containers become TJS objects only after resumption, including callback arguments`, { timeout: 60000 }, async () => {
    assert.equal(manifest.capabilities?.deferredHostContainers, 1)
    const samples: { operation: string; objects: number; temporary: number }[] = []
    let module!: NativeModule, operation = '', legacyWrites = 0
    const objects = () => Number(module._krkr_native_lifetime_stat!(4))
    const temporary = () => Number(module._krkr_vm_execution_stat!(1))
    const shared = scriptRecord({ score: -9n })
    const parameters = (owner?: ScriptValue) => Array.from({ length: 33 }, (_, i) =>
      scriptList([BigInt(i), shared, scriptRecord({ owner, weight: 0.5 })]))
    const vm = await TjsWasmRuntime.create(async options => {
      module = await factory({ ...options, hostCall: async (...args) => {
        const live = objects(), bytes = temporary()
        const result = await options.hostCall(...args)
        samples.push({ operation, objects: objects() - live, temporary: temporary() - bytes })
        return result
      } })
      for (const key of ['_krkr_value_set_container', '_krkr_data_put'] as const) {
        const original = module[key]!
        module[key] = (...args) => { legacyWrites++; return original(...args) }
      }
      return module
    }, (name, args) => {
      operation = name
      if (name === 'Containers.tree') {
        let nested: ScriptValue = '栞'
        for (let i = 0; i < 2048; ++i) nested = scriptList([nested])
        return { kind: 'value', value: scriptRecord({
          '記録': nested, empty: scriptList([]), data: scriptList([null, undefined, new Uint8Array([0, 255])]),
        }) }
      }
      if (name === 'Containers.callback' && isScriptObject(args[0]) && isScriptObject(args[1]))
        return { kind: 'invoke', callback: args[0], args: parameters(args[1]) }
      if (name === 'Containers.cycle') {
        const cycle = scriptList([shared, args[0]])
        cycle.items.push(scriptRecord({ back: cycle }))
        return { kind: 'value', value: cycle }
      }
      if (name === 'Containers.large')
        return { kind: 'value', value: scriptRecord({ first: shared, huge: scriptList(new Array<ScriptValue>(2 ** 21)) }) }
      throw new Error('Unexpected operation ' + name)
    }, { wasmBinary, variant })
    const execute = async (text: string, expression = true) => {
      const name = 'resumed-containers.tjs'
      return vm.execute(binary ? await vm.compile(text, name, expression) : text, name, expression)
    }
    try {
      await execute(String.raw`
        var containerOwner=%[score:1];
        function inspectTree(){
          var tree=__host("Containers.tree"),node=tree["記録"];
          for(var i=0;i<2048;i++)node=node[0];
          if(node!=="栞" || tree.empty.count!=0 || tree.data.count!=3 ||
             tree.data[0]!==null || tree.data[1]!==void)throw "corrupt host data";
          return tree.data[2];
        }
        function acceptContainers(args*){
          if(args.count!=33)throw "lost callback argument";
          for(var i=0;i<args.count;i++){
            if(args[i][0]!==i || args[i][1].score!==-9 || args[i][2].weight!==0.5)throw "wrong callback slot";
          }
          args[0][1].score=88;
          if(args[32][1].score!==-9)throw "plain records shared by reference";
          if(args[0][2].owner===void)return args.count;
          args[0][2].owner.score=42;
          return args[32][2].owner.score;
        }
      `, false)
      assert.deepEqual(await execute('inspectTree()'), new Uint8Array([0, 255]))
      assert.equal(await execute('__host("Containers.callback",acceptContainers,containerOwner)'), 42n)
      assert.equal(await execute('containerOwner.score'), 42n)
      const callback = await execute('acceptContainers')
      assert(isScriptObject(callback))
      try {
        await assert.rejects(vm.invoke(callback, new Array<ScriptValue>(1_000_001)), /VM call exceeds 1000000 arguments/)
        assert.equal(temporary(), 0)
        assert.equal(await vm.invoke(callback, parameters()), 33n)
      } finally { vm.release(callback) }
      await vm.collect()
      settled({ vm, module })
      await assert.rejects(execute('__host("Containers.cycle",containerOwner)'), /Cyclic host reply container/)
      await assert.rejects(execute('__host("Containers.large")'), /VM temporary budget/)
      assert.deepEqual(await execute('inspectTree()'), new Uint8Array([0, 255]))
      await vm.collect()
      settled({ vm, module })
      assert.deepEqual(samples.map(s => s.operation), ['Containers.tree', 'Containers.callback',
        'Containers.cycle', 'Containers.large', 'Containers.tree'])
      for (const sample of samples) {
        assert.equal(sample.objects, 0, 'No native dispatch objects created inside ' + sample.operation)
        if (sample.operation === 'Containers.tree' || sample.operation === 'Containers.callback')
          assert(sample.temporary > 0, 'Successful replies own field storage while still suspended')
        else assert.equal(sample.temporary, 0, 'Partial trees are released before returning an error')
      }
      assert.equal(legacyWrites, 0)
    } finally { vm.dispose() }
    assert.equal(objects(), 0)
    assert.equal(temporary(), 0)
  })

  test(`${mode}: real ScriptList/ScriptRecord and Random.serialize factories retain active method identity and retire to zero`, { timeout: 60000 }, async () => {
    const f = await fixture(binary, 'single', 1234n), failures: unknown[] = []
    try {
      assert.deepEqual(f.calls, { list: 1, record: 1 })
      assert.equal(await f.identity(), 1n)
      assert.equal(await f.batch(), 1n)
      await f.vm.collect()
      const baseline = settled(f)
      for (let iteration = 0; iteration < 8; iteration++) {
        assert.equal(await f.batch(), 1n)
        assert.equal(await f.identity(), 1n)
        await f.vm.collect()
        assert.equal(settled(f), baseline, 'Repeated factory allocation does not retain another class or container per round')
      }
      assert.deepEqual(f.calls, { list: 145, record: 145 })
    } catch (error) { failures.push(error) }
    try { f.close() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Container lifetime or disposal failed', { cause: failures[0] })
  })

  test(`${mode}: two simultaneous modules keep independent native container factories after one VM retires`, { timeout: 60000 }, async () => {
    const first = await fixture(binary, 'first', 17n), failures: unknown[] = []
    let second: Awaited<ReturnType<typeof fixture>> | undefined
    try {
      second = await fixture(binary, 'second', 29n)
      assert.notEqual(first.module, second.module)
      assert.notEqual(first.module.HEAPU8.buffer, second.module.HEAPU8.buffer)
      assert.deepEqual(await Promise.all([first.identity(), second.identity()]), [1n, 1n])
      assert.deepEqual(await Promise.all([first.batch(), second.batch()]), [1n, 1n])
      await Promise.all([first.vm.collect(), second.vm.collect()])
      const firstBaseline = settled(first), secondBaseline = settled(second)
      for (let iteration = 0; iteration < 3; iteration++) {
        assert.equal(await second.batch(), 1n)
        assert.equal(await first.batch(), 1n)
        await Promise.all([first.vm.collect(), second.vm.collect()])
        assert.equal(settled(first), firstBaseline)
        assert.equal(settled(second), secondBaseline)
      }
      first.close()
      assert.deepEqual(first.calls, { list: 65, record: 65 })
      assert.equal(await second.batch(), 1n)
      assert.equal(await second.identity(), 1n)
      await second.vm.collect()
      assert.equal(settled(second), secondBaseline, 'The survivor keeps exactly its own previously live object set')
      assert.deepEqual(second.calls, { list: 81, record: 81 })
      assert.equal(Number(first.module._krkr_native_lifetime_stat!(4)), 0, 'Using the survivor cannot resurrect another module factory')
    } catch (error) { failures.push(error) }
    try { first.close() } catch (error) { failures.push(error) }
    try { second?.close() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Independent container modules or cleanup failed', { cause: failures[0] })
  })
}
