import assert from 'node:assert/strict'
import test from 'node:test'
import type { NativeModule } from '../../src/backends/script/tjs-wasm/module.ts'
import { ExecutionControl } from '../../src/engine/scheduler/control.ts'
import { isScriptObject, type HostReply, type ScriptRuntime, type ScriptValue } from '../../src/engine/script/runtime.ts'
import { systemClass, systemClassValue } from '../../src/engine/tvp/system-class.ts'
import { loadHeadlessRuntime } from '../helpers/headless.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected System kernel')
const createRuntime = await loadHeadlessRuntime(variant)

for (const binary of [false, true]) {
  test(variant + (binary ? '/bytecode' : '/source') + ' native System keeps conversions and dialog recovery independent of global script helpers', { timeout: 60000 }, async () => {
    const calls: [string, ...ScriptValue[]][] = [], dialogs: string[] = [], handlers: string[] = []
    const application = new Map<string, ScriptValue>()
    let aborted = '', attached = false, vm: ScriptRuntime
    vm = await createRuntime(async (operation, args): Promise<HostReply> => {
      if (operation === 'Runtime.console' || operation === 'System.bindCompact')
        return { kind: 'value', value: undefined }
      if (operation === 'System.class') return { kind: 'value', value: systemClassValue(args) }
      await Promise.resolve()
      let value: ScriptValue = undefined
      if (operation === 'System.dialog' || operation === 'System.dialogAbort') {
        assert(isScriptObject(args[0]))
        const identity = vm.objectIdentity(args[0])
        calls.push([operation, ...args.slice(1)])
        if (operation === 'System.dialogAbort') aborted = identity
        else {
          dialogs.push(identity)
          if (args[2] === 'failed') throw new Error('Dialog unavailable')
          value = 'confirmed'
        }
      } else if (operation.endsWith('Continuous')) {
        assert(isScriptObject(args[0]))
        handlers.push(vm.objectIdentity(args[0]))
        calls.push([operation, ...args.slice(1)])
        if (operation === 'System.hasContinuous') value = BigInt(attached)
        else attached = operation === 'System.addContinuous'
      } else {
        calls.push([operation, ...args])
        if (operation === 'System.getArgument') value = args[0] === '-contfreq' ? '20.9' : application.get(String(args[0]))
        else if (operation === 'System.setArgument') application.set(String(args[0]), args[1])
        else if (operation === 'System.createAppLock' || operation === 'Input.get') value = 1n
        else if (operation === 'System.toActualColor') value = args[0]
        else if (operation === 'System.tick') value = 456n
        else if (args.length === 1) application.set(operation, args[0])
        else value = application.get(operation)
      }
      return { kind: 'value', value }
    }, new ExecutionControl(), { debugMode: false })
    const script = systemClass + String.raw`
var intercepts=0,results=[],failed="",nativeListener=function(){};
global.__host=function(){global.intercepts++;throw "Intercepted host call";};
System.setArgument("-route","harbor");results.add(System.getArgument("-route"));
System.getArgument(<% 00 %>);System.createAppLock(<% 00 %>);System.getTickCount();
results.add(System.createAppLock("main"));results.add(System.getTickCount());
System.title=123;results.add(System.title);
System.exitOnWindowClose=0.5;System.exitOnNoWindowStartup=4294967296;
System.graphicCacheLimit=0x20000000000001;System.eventDisabled=0.5;
results.add(System.getKeyState(0x20000000000041,void));
System.getKeyState(66);
System.toActualColor(<% 00 %>);results.add(System.toActualColor(4294967300));
System.addContinuousHandler(nativeListener);System.addContinuousHandler(nativeListener);
System.removeContinuousHandler(nativeListener);
try{System.inputString("failed","text","default");}catch(e){failed=e.message;}
results.add(System.inputString("pass",73,void));
results.add(int(System.inform(42)===void));
System.clearGraphicCache();
var conversionFailed=0;
try{System.system(<% 01 %>);}catch(e){conversionFailed++;}
results.add(System.system("unavailable-application"));System.system("discarded-result");
System.terminate();System.exit();
`
    try {
      await vm.execute(binary ? await vm.compile(script, 'launch.tjs') : script, binary ? 'launch.cjs' : 'launch.tjs')
      assert.equal(await vm.execute('results.join("|")', '', true), 'harbor|1|456|123|1|4|confirmed|1|-1')
      assert.equal(await vm.execute('intercepts', '', true), 0n)
      assert.equal(await vm.execute('conversionFailed', '', true), 1n)
      assert.match(String(await vm.execute('failed', '', true)), /Dialog unavailable/)
      assert.equal(aborted, dialogs[0])
      assert.equal(dialogs.length, 3)
      assert.equal(handlers.length, 4)
      assert.equal(new Set(handlers).size, 1)
      assert.equal(attached, false)
      assert.deepEqual(calls, [
        ['System.setArgument', '-route', 'harbor'], ['System.getArgument', '-route'], ['System.createAppLock', 'main'],
        ['System.tick'], ['System.title', '123'], ['System.title'],
        ['System.exitOnWindowClose', 0n], ['System.exitOnNoWindowStartup', 0n],
        ['System.cacheLimit', 1n], ['System.eventDisabled', 1n],
        ['Input.get', 65n, 'keyState', 0n], ['Input.get', 66n, 'keyState', 1n], ['System.toActualColor', 4n],
        ['System.hasContinuous'], ['System.getArgument', '-contfreq'], ['System.addContinuous', 20n],
        ['System.hasContinuous'], ['System.removeContinuous'],
        ['System.dialog', 'input-string', 'failed', 'text', 'default'], ['System.dialogAbort'],
        ['System.dialog', 'input-string', 'pass', '73', ''], ['System.dialog', 'inform', 'Information', '42', ''],
        ['System.clearGraphicCache'], ['System.doCompact', 100n, undefined], ['System.doCompact', 100n, undefined],
        ['System.terminate'], ['System.exit'],
      ])
      await vm.collect()
      assert.equal(vm.inspect().handles, 0)
    } finally { vm.dispose() }
  })
}

test(variant + ' the native System factory rejects missing and obsolete kernels before publication', async () => {
  let module!: NativeModule
  const altered = await loadHeadlessRuntime(variant, current => { module = current })
  const vm = await altered(operation => {
    if (operation === 'Runtime.console' || operation === 'System.bindCompact') return { kind: 'value', value: undefined }
    assert.equal(operation, 'System.class')
    return { kind: 'value', value: systemClassValue([]) }
  }, new ExecutionControl(), { debugMode: false })
  const version = module._krkr_native_system_version!
  try {
    assert.equal(version(), 9)
    assert(Reflect.deleteProperty(module, '_krkr_native_system_version'))
    await assert.rejects(vm.execute(systemClass), /missing native System support/)
    module._krkr_native_system_version = () => 8
    await assert.rejects(vm.execute(systemClass), /missing native System support/)
    module._krkr_native_system_version = version
    await vm.execute(systemClass)
    assert.equal(await vm.execute('System.inputString instanceof "Function" && (&System.title) instanceof "Property"', '', true), 1n)
    await vm.collect()
    assert.equal(vm.inspect().handles, 0)
  } finally {
    module._krkr_native_system_version = version
    vm.dispose()
  }
})
