import assert from 'node:assert/strict'
import test from 'node:test'
import type { NativeModule } from '../../src/backends/script/tjs-wasm/module.ts'
import { ExecutionControl } from '../../src/engine/scheduler/control.ts'
import { loadHeadlessRuntime } from '../helpers/headless.ts'
import { lowMemoryChoices, lowMemorySource } from '../helpers/low-memory.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected low memory kernel')

// More names than the entire presence filter. The hot loop interleaves
// literal and computed properties, including misses through the same object.
const source = lowMemorySource + String.raw`
var slots=%[],retired=-1;
class SlotObserver {
 function SlotObserver(){}
 function finalize(){global.retired=global.slots.slot19;}
}
function fill(n){
 global.retired=-1;
 for(var i=0;i<n;i++)slots["slot"+i]=i;
 slots.watcher=new SlotObserver();
}
function playback(){
 var d=slots,sum=0;
 for(var i=0;i<2048;i++){
  sum+=d.slot19;
  if(d["absent"+(i%256)]!==void)throw "unexpected member";
  sum+=d["slot"+(i%29)];
 }
 return sum;
}
function rewrite(n){
 var d=slots;
 delete d.watcher;
 for(var i=0;i<n;i+=3)delete d["slot"+i];
 for(var i=n-1;i>=0;i--){
  var key="slot"+i;
  if(i%3==0){
   if(d[key]!==void)throw "retired entry";
   d[key]=-10000-i;
  }else if(d[key]!==i)throw "unrelated entry";
 }
 var out=[];
 for(var i=0;i<n;i++)out.add(d["slot"+i]);
 return out.join(",");
}
function drop(){(Dictionary.clear incontextof slots)();var a=[];a.assign(slots);return a.count;}
function shrink(n){
 for(var i=0;i<n-16;i++)delete slots["slot"+i];
 var a=[];a.assign(slots);return a.count;
}
`

for (const lowMemory of [false, true]) for (const binary of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}: large chapter dictionaries in ${lowMemory ? 'low' : 'normal'} memory keep their names and release their lookup hints`, { timeout: 60000 }, async t => {
    let module!: NativeModule
    const create = await loadHeadlessRuntime(variant, value => { module = value })
    const vm = await create(operation => {
      if (operation !== 'Runtime.console') throw new Error('Unexpected host operation ' + operation)
      return { kind: 'value', value: undefined }
    }, new ExecutionControl(), { debugMode: false, lowMemory })
    const observe = (field: number) => Number(module._krkr_native_lifetime_stat!(field))
    const evaluate = (code: string) => vm.execute(code, 'lookup.tjs', true)
    try {
      await vm.execute(binary ? await vm.compile(source, 'chapters.tjs') : source, 'chapters.tjs')
      if (lowMemory) assert.equal(await evaluate('memoryChoices()'), lowMemoryChoices)
      await vm.collect()
      for (const size of [128, 1089, 96]) {
        const before = observe(5)
        await evaluate(`fill(${size})`)
        const live = observe(5)
        assert.equal(live, before + Number(lowMemory))
        const hits = observe(6), skipped = observe(7)
        const sum = Array.from({ length: 2048 }, (_, i) => 19 + i % 29).reduce((a, b) => a + b)
        assert.equal(await evaluate('playback()'), BigInt(sum))
        const reused = observe(6) - hits, avoided = observe(7) - skipped
        t.diagnostic(JSON.stringify({ size, live, reused, avoided }))
        if (lowMemory) {
          assert(reused > 1024)
          assert(avoided > 0)
        } else assert.deepEqual([live, reused, avoided], [0, 0, 0])
        assert.equal(await evaluate(`rewrite(${size})`),
          Array.from({ length: size }, (_, i) => i % 3 === 0 ? -10000 - i : i).join(','))
        assert.equal(await evaluate('retired'), 19n)
        if (size === 1089) {
          assert.equal(await evaluate(`shrink(${size})`), 32n)
          assert.equal(observe(5), before)
        }
        assert.equal(await evaluate('drop()'), 0n)
        await vm.collect()
        assert.equal(observe(5), before)
      }
    } finally {
      vm.dispose()
      assert.equal(observe(5), 0)
    }
  })
