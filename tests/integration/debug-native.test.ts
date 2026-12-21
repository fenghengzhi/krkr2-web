import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { NativeModule, WasmManifest } from '../../src/backends/script/tjs-wasm/module.ts'
import { ExecutionControl } from '../../src/engine/scheduler/control.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { nativeDebugCases, webNativeDebugSource as nativeDebugSource } from '../helpers/native-debug.ts'

const requested = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (requested !== 'asyncify' && requested !== 'jspi') throw new Error('Unexpected VM')
const variant = requested, createRuntime = await loadHeadlessRuntime(variant)
const launch = (binary: boolean) => binary
  ? 'Scripts.compileStorage("chapter.tjs","savedata/chapter.cjs",false,true,false);Scripts.execStorage("savedata/chapter.cjs");'
  : 'Scripts.execStorage("chapter.tjs");'

for (const binary of [false, true]) {
  const mode = variant + '/' + (binary ? 'bytecode' : 'source')
  test(mode + ' Debug static members preserve game call sites through handlers, script reads and collection', async () => {
    const chapter = nativeDebugSource + String.raw`
System.exitOnNoWindowStartup=false;
Debug.startLogToFile(true);
var snapshots=[],attached=Debug.console,logger=Debug.message,observations=[];
class Listener {
 var label;
 function Listener(text){label=text;}
 function observe(line){
  if(line.indexOf("checkpoint")<0)return;
  global.observations.add(label+":"+line.substr(9));
  Debug.removeLoggingHandler(observe);
  Scripts.execStorage("observer.tjs");
 }
}
var left=new Listener("left"),right=new Listener("right");
Debug.addLoggingHandler(left.observe);Debug.addLoggingHandler(left.observe);Debug.addLoggingHandler(right.observe);
var cleared=(logger("checkpoint",9,void)===void);
System.doCompact(clMinimize);
logger("checkpoint",10);
${nativeDebugCases.map(({ id }) => `snapshots.add(debugNativeObserve("${id}"));`).join('\n')}
Debug.notice("resumed");
`
    const { session, logs } = await headless({ 'startup.tjs': launch(binary), 'chapter.tjs': chapter,
      'observer.tjs': 'Debug.message("observer read");' }, { createRuntime })
    try {
      await session.start()
      assert.equal(await session.evaluate('snapshots.join(";")'), nativeDebugCases.map(row => row.expected).join(';'))
      assert.equal(await session.evaluate('attached===Debug.console && cleared'), '1')
      assert.equal(await session.evaluate('observations.join("|")'), 'left:checkpoint, 9, |right:checkpoint, 9, ')
      assert.deepEqual(logs.slice(0, 4), ['observer read', 'observer read', 'checkpoint, 9, ', 'checkpoint, 10'])
      assert.equal(logs.at(-1), 'resumed')
      const headers = logs.filter(row => row.startsWith('==== An exception'))
      assert.equal(headers.length, 5)
      const calls = ['getFullPath', 'message', 'notice', 'console', 'controller']
      for (const [i, header] of headers.entries()) {
        const where = /^==== An exception occured at (.+)\((\d+)\)\[\(function\) debugNativeObserve\], VM ip = (\d+) ====$/.exec(header)
        assert(where, header)
        assert.equal(where[1], binary ? 'chapter.cjs' : 'chapter.tjs')
        const line = nativeDebugSource.split('\n').findIndex(row => row.includes('.' + calls[i] + (i < 3 ? '();' : '=null;'))) + 1
        assert(line > 0)
        assert.equal(Number(where[2]), binary ? 1 : line)
        const start = logs.indexOf(header), dump = logs.indexOf('-- Register dump --', start)
        assert.equal(logs[start + 1], '-- Disassembled VM code --')
        assert(dump > start + 2)
        const instruction = logs[dump - 1]!
        assert(instruction.startsWith(where[3]!.padStart(8, '0') + (i < 3 ? ' calld ' : ' spde ')), instruction)
        assert(instruction.endsWith(' = (string)"' + calls[i] + '"'), instruction)
      }
      const bytes = session.exportSaves().find(file => file.path === 'savedata/krkr.console.log')!.bytes
      const text = new TextDecoder('utf-16le').decode(bytes)
      for (const header of headers) assert(text.includes(header))
      assert(!text.includes('krkr2-web/debug.tjs'))
      assert.equal(await session.evaluate('Debug.getLastLog(1).substr(9)'), 'resumed\r\n')
    } finally {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every(count => count === 0))
    }
  })
}

test(variant + ' Debug rejects missing or incompatible factories before publishing a partial class', async () => {
  const manifest = JSON.parse(readFileSync('.generated/wasm/manifest.json', 'utf8')) as WasmManifest
  assert.equal(manifest.capabilities?.nativeDebug, 1)
  let module!: NativeModule
  const altered = await loadHeadlessRuntime(variant, value => { module = value })
  const vm = await altered(operation => {
    if (operation === 'Runtime.console') return { kind: 'value', value: undefined }
    assert.equal(operation, 'Factory')
    return { kind: 'value', value: { type: 'class', namespace: 'Debug', className: 'Debug', id: 0, properties: [] } }
  }, new ExecutionControl(), { debugMode: false })
  const version = module._krkr_native_debug_version!
  try {
    assert.equal(version(), 1)
    const source = 'var D=__host("Factory");'
    assert(Reflect.deleteProperty(module, '_krkr_native_debug_version'))
    await assert.rejects(vm.execute(source), /missing native Debug support/)
    module._krkr_native_debug_version = () => 2
    await assert.rejects(vm.execute(source), /missing native Debug support/)
    module._krkr_native_debug_version = version
    await vm.execute(source)
    assert.equal(await vm.execute('D instanceof "Class" && D.console instanceof "Console"', '', true), 1n)
    // Rejected messages must never cross the host boundary. Only console
    // diagnostics and the factory are accepted by this VM's host above.
    await vm.execute(`var errors=[],many=[],text="x";
      many.count=4097;
      for(var i=0;i<16;i++)text+=text;
      try{D.message(many*);}catch(e){errors.add(e.message);}
      try{D.notice(text,text,text,text);}catch(e){errors.add(e.message);}`)
    assert.equal(await vm.execute('errors.join("|")', '', true),
      'Too many Debug arguments|Debug message exceeds 256 Ki UTF-16 units')
    await vm.collect()
    assert.equal(vm.inspect().handles, 0)
  } finally {
    module._krkr_native_debug_version = version
    vm.dispose()
  }
})
