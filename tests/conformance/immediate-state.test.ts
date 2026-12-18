import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { ExecutionControl } from '../../src/engine/scheduler/control.ts'
import { isScriptObject, type HostHandler, type ScriptRecord, type ScriptWeakObject } from '../../src/engine/script/runtime.ts'
import { loadHeadlessRuntime } from '../helpers/headless.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected text VM')
const create = await loadHeadlessRuntime(variant)

for (const binary of [false, true]) {
  const mode = variant + (binary ? '/bytecode' : '/source')
  test(mode + ': observed state respects writes, native receivers and token revocation', { timeout: 30000 }, async () => {
    const calls: string[] = [], control = new ExecutionControl()
    let state!: ScriptWeakObject, release!: () => void, started!: () => void
    const writing = new Promise<void>(resolve => { started = resolve }),
      pending = new Promise<void>(resolve => { release = resolve })
    const handler: HostHandler = async (operation, args) => {
      if (operation === 'bind') {
        assert(isScriptObject(args[0]) && isScriptObject(args[1]))
        state = vm.observe(args[0], () => calls.push('expired'))
        vm.registerNativeLifetime(args[1], 'Font.invalidate', 37)
        return { kind: 'value', value: undefined }
      }
      if (operation === 'Storage.validateTextWrite') return { kind: 'value', value: args[0] }
      if (operation === 'Storage.writeText') {
        calls.push('writing'); started(); await pending; calls.push('committed')
        return { kind: 'value', value: undefined }
      }
      calls.push('ordinary-' + operation)
      return { kind: 'value', value: -9n }
    }
    handler.immediateState = (operation, id) => {
      calls.push(operation + '/' + id)
      if (id === 2) return
      if (id === 3) throw new Error('unavailable')
      if (id === 4) return { ...state, runtime: -1 }
      if (id === 5) return { ...state, id: state.id + 2 ** 32 }
      return state
    }
    const vm = await create(handler, control, { debugMode: false })
    const source = String.raw`
class Box { var count=0; function Box(){} }
var state=new Box(),font=new Box();
__host("bind",state,font);
var rows=["live"];rows.save("state.txt");
var values=[__host("Layer.state",1)];
var a=__host("Layer.state",1),b=__host("Font.state",font);
a.count=17;
values.add(b.count);
values.add(state.count);
values.add(__host("Layer.state",2));
values.add(__host("Layer.state",3));
values.add(__host("Layer.state",4));
values.add(__host("Layer.state",5));
values.add(__host("Layer.state",0x100000001));
values.add(__host("Layer.state","1"));
values.add(__host("Layer.state",1,0));
values.add(__host("Font.state",%[__id:37]));
values.add(__host("Font.state",font incontextof state));
invalidate state;
values.add(__host("Layer.state",1));
invalidate font;
values.add(__host("Font.state",font));
`
    try {
      const input = binary ? await vm.compile(source, 'observed.tjs') : source
      const running = vm.execute(input, 'observed.tjs')
      try {
        await Promise.race([writing, running.then(() => { throw new Error('Write did not start') })])
        assert.deepEqual(calls, ['writing'])
        control.pause()
        release()
        await delay(5)
        assert.deepEqual(calls, ['writing', 'committed'])
      } finally {
        release(); control.resume(); await running
      }
      assert.equal(await vm.execute('values.join("|")', 'result.tjs', true),
        [-9, 17, 17, ...Array(11).fill(-9)].join('|'))
      const layer = 'ordinary-Layer.state', font = 'ordinary-Font.state'
      assert.deepEqual(calls, ['writing', 'committed', layer, 'Layer.state/1', 'Font.state/37',
        'Layer.state/2', layer, 'Layer.state/3', layer, 'Layer.state/4', layer, 'Layer.state/5', layer,
        layer, layer, layer, font, font, 'expired', 'Layer.state/1', layer, 'ordinary-Font.invalidate', font])
      await vm.collect()
      const { handles, pendingHandles, weakOwners } = vm.inspect()
      assert.deepEqual([handles, pendingHandles, weakOwners], [0, 0, 0])
    } finally { release(); control.resume(); vm.dispose() }
  })
}

for (const binary of [false, true]) {
  test(variant + (binary ? '/bytecode' : '/source') + ': release drains and observer errors precede live state reads',
    { timeout: 30000 }, async () => {
      const calls: string[] = []
      let token!: ScriptWeakObject
      const handler: HostHandler = (operation, args) => {
        if (operation === 'bind') {
          assert(isScriptObject(args[0]) && isScriptObject(args[1]))
          token = vm.observe(args[0], () => {})
          vm.observe(args[1], () => { throw new Error('observer failed') })
          return { kind: 'value', value: undefined }
        }
        assert.equal(operation, 'Layer.state')
        calls.push(vm.inspect().drainingReleased ? 'draining' : 'ordinary')
        return { kind: 'value', value: token }
      }
      handler.immediateState = () => { calls.push('direct'); return token }
      const vm = await create(handler, new ExecutionControl(), { debugMode: false })
      const source = String.raw`
var box=%[count:0],victim=%[],failure="";
__host("bind",box,victim);
class Cleanup { function finalize(){__host("Layer.state",1).count++;} }
function readAfterFailure(){
 invalidate global.victim;
 try{__host("Layer.state",1).count++;}catch(e){global.failure=e.message;}
 __host("Layer.state",1).count++;
 return global.box.count;
}
`
      try {
        await vm.execute(binary ? await vm.compile(source, 'cleanup.tjs') : source, 'cleanup.tjs')
        const object = await vm.execute('new Cleanup()', 'owned.tjs', true)
        assert(isScriptObject(object))
        vm.release(object)
        await vm.collect()
        assert.deepEqual(calls, ['draining'])
        assert.equal(await vm.execute('readAfterFailure()', 'read.tjs', true), 2n)
        assert.match(String(await vm.execute('failure', 'error.tjs', true)), /observer failed/)
        assert.deepEqual(calls, ['draining', 'direct'])
        vm.unobserve(token)
        assert.equal(vm.inspect().weakOwners, 0)
        assert.equal(vm.inspect().handles, 0)
      } finally { vm.dispose() }
    })
}

const snapshots = String.raw`
var attrs=%[face:"明朝😀",height:-12,angle:2700,bold:true,empty:"",lo:-2147483648,hi:2147483647];
attrs["__proto__"]="kept";
__host("snapshot",attrs);
attrs.height=17;attrs.face="次";
__host("snapshot",attrs);
attrs.height=9007199254740993;
__host("snapshot",attrs);
attrs.height=0.25;
__host("snapshot",attrs);
attrs.height=%[child:-7];
__host("snapshot",attrs);
attrs.height=void;
__host("snapshot",attrs);
attrs.height=null;
__host("snapshot",attrs);
attrs.height=<%00 ff 40%>;
__host("snapshot",attrs);
var limits=%[];
for(var i=0;i<16;i++)limits["key"+i]=i;
__host("snapshot",limits);
limits.extra="more";
__host("snapshot",limits);
`

for (const binary of [false, true]) {
  test(variant + (binary ? '/bytecode' : '/source') + ': packed dictionaries preserve edits, key order and non-scalar fallbacks',
    { timeout: 30000 }, async () => {
      const observe = async (fast: boolean) => {
        const seen: ScriptRecord['entries'][] = []
        let accepted = 0
        const load = await loadHeadlessRuntime(variant, module => {
          const pack = module._krkr_data_scalar_words!
          assert.equal(typeof pack, 'function')
          if (!fast) { Reflect.deleteProperty(module, '_krkr_data_scalar_words'); return }
          module._krkr_data_scalar_words = (...args) => {
            const pointer = pack(...args)
            if (pointer) accepted++
            return pointer
          }
        })
        const vm = await load((operation, args, context) => {
          assert.equal(operation, 'snapshot')
          assert(isScriptObject(args[0]))
          const data = context.snapshot(args[0])
          assert(data.type === 'dictionary')
          seen.push(data.entries)
          return { kind: 'value', value: undefined }
        }, new ExecutionControl(), { debugMode: false })
        try {
          const input = binary ? await vm.compile(snapshots, 'data.tjs') : snapshots
          await vm.execute(input, 'data.tjs')
          // Two mutable dictionaries, one nested child and the 16-member limit.
          assert.equal(accepted, fast ? 4 : 0)
          await assert.rejects(vm.execute('attrs.height=attrs;__host("snapshot",attrs);', 'cycle.tjs'), /Cyclic data/)
          await vm.execute('attrs.height=1;', 'clear.tjs')
          await vm.collect()
          assert.equal(vm.inspect().handles, 0)
          assert.equal(vm.inspect().pendingHandles, 0)
          return seen
        } finally { vm.dispose() }
      }
      const ordinary = await observe(false), direct = await observe(true)
      assert.deepEqual(direct, ordinary)
      assert.deepEqual(direct.map(row => Object.keys(row)), ordinary.map(row => Object.keys(row)))
      assert.equal(Object.getPrototypeOf(direct[0]!), null)
      assert.deepEqual({ ...direct[0] }, { face: '明朝😀', height: -12n, angle: 2700n, bold: 1n, empty: '',
        lo: -2147483648n, hi: 2147483647n, ['__proto__']: 'kept' })
      assert.equal(direct[1]!.face, '次')
      assert.equal(direct[1]!.height, 17n)
      assert.equal(direct[2]!.height, 9007199254740993n)
      assert.equal(direct[3]!.height, .25)
      assert.equal(direct[5]!.height, undefined)
      assert.equal(direct[6]!.height, null)
      assert.deepEqual(direct[7]!.height, new Uint8Array([0, 255, 64]))
      assert.equal(direct[9]!.extra, 'more')
    })
}

for (const binary of [false, true]) {
  test(variant + (binary ? '/bytecode' : '/source') + ': cell widths and zero waits preserve full dispatch on writes, mixed data and invalid receivers',
    { timeout: 30000 }, async () => {
      const control = new ExecutionControl(), calls: string[] = [], cells: unknown[] = [], timers: unknown[] = []
      let started!: () => void, release!: () => void
      const writing = new Promise<void>(resolve => { started = resolve })
      const barrier = new Promise<void>(resolve => { release = resolve })
      const handler: HostHandler = async (operation, args) => {
        if (operation === 'bind') {
          assert(isScriptObject(args[0]))
          vm.registerNativeLifetime(args[0], 'Font.invalidate', 17)
          return { kind: 'value', value: undefined }
        }
        if (operation === 'Storage.validateTextWrite') return { kind: 'value', value: args[0] }
        if (operation === 'Storage.writeText') {
          calls.push('writing'); started(); await barrier; calls.push('committed')
          return { kind: 'value', value: undefined }
        }
        calls.push(operation)
        return { kind: 'value', value: -9n }
      }
      handler.immediateInteger = (op, id, value) => {
        timers.push([op, id, value])
        return id === 3 ? 1 : undefined
      }
      handler.immediateWidth = (id, ch, data) => {
        cells.push([id, ch, data.entries.face, data.entries.height])
        if (ch === 'B') return
        if (ch === 'C') throw new Error('Unavailable')
        if (ch === 'D') return 0.125
        return 13
      }
      const vm = await create(handler, control, { debugMode: false })
      const source = String.raw`
class TestFace { function TestFace(){} }
var face=new TestFace(),data=%[face:"AB",height:17];
__host("bind",face);
function cell(ch,dict,owner){return __host("Font.width",ch,dict,owner,"getTextWidth");}
var rows=["wait"];rows.save("barrier.txt");
var widths=[cell("A",data,face),cell("A",data,face),cell("B",data,face),cell("C",data,face),cell("D",data,face)];
widths.add(cell("AB",data,face));widths.add(cell("",data,face));
widths.add(cell("A",data,%[]));widths.add(cell("A",data,face incontextof data));
widths.add(cell("A",%[height:17,child:%[]],face));
widths.add(cell("A",%[height:17.5],face));
widths.add(cell("A",%[height:0x100000001],face));
var wide=%[];for(var i=0;i<17;i++)wide["key"+i]=i;
widths.add(cell("A",wide,face));
var waits=[int(__host("Events.set",3,"interval",0.0)===void),
 __host("Events.set",4,"interval",0.0),__host("Events.set",3,"interval",1.5),
 __host("Events.set",3,"interval",0),__host("Events.set",3,"enabled",0.0)];
invalidate face;widths.add(cell("A",data,face));
`
      try {
        const input = binary ? await vm.compile(source, 'cells.tjs') : source
        const running = vm.execute(input, 'cells.tjs')
        try {
          await Promise.race([writing, running.then(() => { throw new Error('No write') })])
          assert.deepEqual(calls, ['writing'])
          control.pause()
          release()
          await delay(5)
          assert.deepEqual(calls, ['writing', 'committed'])
          assert.deepEqual(cells, [])
        } finally { release(); control.resume(); await running }
        assert.equal(await vm.execute('widths.join(",")', 'answer.tjs', true), [-9, 13, ...Array(12).fill(-9)].join(','))
        assert.equal(await vm.execute('waits.join(",")', 'answer.tjs', true), '1,-9,-9,-9,-9')
        assert.deepEqual(cells, ['A', 'B', 'C', 'D'].map(ch => [17, ch, 'AB', 17n]))
        assert.deepEqual(timers, [['Events.set', 3, 0], ['Events.set', 4, 0]])
        assert.equal(calls.filter(name => name === 'Font.width').length, 13)
        assert.equal(calls.filter(name => name === 'Events.set').length, 4)
        await vm.collect()
        assert.equal(vm.inspect().handles, 0)
        assert.equal(vm.inspect().pendingHandles, 0)
      } finally { release(); control.resume(); vm.dispose() }
    })
}

for (const binary of [false, true]) {
  const mode = variant + (binary ? '/bytecode' : '/source')
  test(mode + ': single-cell draws preserve integer colors, order writes and never replay a throwing painter',
    { timeout: 30000 }, async () => {
      const control = new ExecutionControl(), ordinary: string[] = [], direct: unknown[] = []
      let started!: () => void, release!: () => void
      const startedWriting = new Promise<void>(resolve => { started = resolve })
      const written = new Promise<void>(resolve => { release = resolve })
      const handler: HostHandler = async (operation, args) => {
        if (operation === 'Storage.validateTextWrite') return { kind: 'value', value: args[0] }
        if (operation === 'Storage.writeText') {
          started()
          await written
          ordinary.push('saved')
          return { kind: 'value', value: undefined }
        }
        assert.equal(operation, 'Layer.text')
        ordinary.push(String(args[3]))
        return { kind: 'value', value: -9n }
      }
      handler.immediateText = (id, x, y, ch, color, data, opacity, options) => {
        direct.push([id, x, y, ch, color, data.entries.height, opacity, options])
        if (ch === 'E') throw new Error('already drew')
        return ch !== 'B'
      }
      const vm = await create(handler, control, { debugMode: false })
      const script = String.raw`
var dict=%[face:"明朝",height:18], values=[];
function paint(ch,fields,aa=1) {
 return __host("Layer.text",7,0x20000000000001,-21,ch,0x200000ff123456,fields,-47,aa,512,0xff445566,2,-4,3);
}
var barrier=["write"];barrier.save("ordered.txt");
values.add(paint("W",dict));
values.add(int(paint("月",dict)===void));
values.add(paint("B",dict));
values.add(paint("AB",dict));
values.add(paint("",dict));
values.add(paint("C",%[extra:%[]]));
values.add(paint("D",%[height:17.5]));
values.add(paint("F",dict,2));
try{paint("E",dict);values.add(0);}catch(e){values.add(int(e.message.indexOf("Cached Layer.drawText failed")>=0));}
dict.height=23;values.add(int(paint("Z",dict)===void));
`
      try {
        const input = binary ? await vm.compile(script, 'draw.tjs') : script
        const running = vm.execute(input, 'draw.tjs')
        try {
          await Promise.race([startedWriting, running.then(() => { throw new Error('Missing write') })])
          control.pause()
          release()
          await delay(5)
          assert.deepEqual(ordinary, ['saved'])
          assert.deepEqual(direct, [])
        } finally { release(); control.resume(); await running }
        assert.equal(await vm.execute('values.join(",")', 'values.tjs', true), '-9,1,-9,-9,-9,-9,-9,-9,1,1')
        assert.deepEqual(ordinary, ['saved', 'W', 'B', 'AB', '', 'C', 'D', 'F'])
        assert.deepEqual(direct, ['月', 'B', 'E', 'Z'].map(ch => [
          7, 1, -21, ch, 0xff123456 | 0, ch === 'Z' ? 23n : 18n, -47,
          { antialiased: true, shadowLevel: 512, shadowColor: 0xff445566, shadowWidth: 2, shadowX: -4, shadowY: 3 },
        ]))
        await vm.collect()
        assert.equal(vm.inspect().handles, 0)
        assert.equal(vm.inspect().pendingHandles, 0)
      } finally { release(); control.resume(); vm.dispose() }
    })

  test(mode + ': a continuous run of cached paints yields for pause and cancellation', { timeout: 30000 }, async () => {
    const control = new ExecutionControl()
    let paints = 0, ordinary = 0
    const handler: HostHandler = () => { ordinary++; return { kind: 'value', value: undefined } }
    handler.immediateText = () => {
      if (++paints === 32) setTimeout(() => control.pause(), 0)
      return true
    }
    const vm = await create(handler, control, { debugMode: false })
    const script = 'var f=%[height:17];while(true)__host("Layer.text",1,0,0,"X",0,f,255,1,0,0,0,0,0);'
    try {
      const input = binary ? await vm.compile(script, 'draw-loop.tjs') : script
      const watchdog = setTimeout(() => control.cancel(), 10000)
      const pending = assert.rejects(vm.execute(input, 'draw-loop.tjs'), /cancelled/)
      try {
        while (!control.paused && !control.cancelled) await delay(2)
        assert(control.paused)
        const paused = paints
        assert(paused >= 32)
        await delay(10)
        assert.equal(paints, paused)
        assert.equal(ordinary, 0)
      } finally { clearTimeout(watchdog); control.cancel(); await pending }
    } finally { vm.dispose() }
  })
}
