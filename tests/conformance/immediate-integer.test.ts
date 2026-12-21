import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { ExecutionControl } from '../../src/engine/scheduler/control.ts'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import { loadHeadlessRuntime } from '../helpers/headless.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected text VM')
const create = await loadHeadlessRuntime(variant)
for (const binary of [false, true]) {
  const mode = variant + (binary ? '/bytecode' : '/source')
  test(mode + ': local Layer writes preserve the storage barrier, original variants and single delivery', async () => {
    const calls: string[] = []
    const handler: HostHandler = (operation, args) => {
      if (operation === 'Storage.validateTextWrite') return { kind: 'value', value: args[0] }
      if (operation === 'Storage.writeText') {
        calls.push('saved')
        return { kind: 'value', value: undefined }
      }
      assert.equal(operation, 'Layer.set')
      calls.push(['ordinary', ...args].join('/'))
      return { kind: 'value', value: 9n }
    }
    handler.immediateLayerSet = (id, key, value) => {
      calls.push(['local', id, key, value].join('/'))
      if (id === 7) throw new Error('Do not repeat this setting')
      return key === 'hitThreshold'
    }
    const vm = await create(handler, new ExecutionControl(), { debugMode: false })
    const source = String.raw`
var rows=["card"];rows.save("choice.txt");
var first=__host("Layer.set",1,"hitThreshold",5);
var direct=__host("Layer.set",2,"hitThreshold",0x20000000000051);
__host("Layer.set",3,"hitThreshold",0xffffffff);
var normal=__host("Layer.set",4,"order",0x100000002);
__host("Layer.set",0x100000001,"hitThreshold",7);
__host("Layer.set",5,"hitThreshold","8");
__host("Layer.set",6,"hitThreshold",0.5);
var failed=false;
try{__host("Layer.set",7,"hitThreshold",33);}catch(e){failed=true;}
`
    try {
      const input = binary ? await vm.compile(source, 'write.tjs') : source
      await vm.execute(input, 'write.tjs')
      assert.equal(await vm.execute('[first,int(direct===void),normal,int(failed)].join("|")', 'result.tjs', true), '9|1|9|1')
      assert.deepEqual(calls, ['saved', 'ordinary/1/hitThreshold/5', 'local/2/hitThreshold/81',
        'local/3/hitThreshold/-1', 'local/4/order/2', 'ordinary/4/order/4294967298',
        'ordinary/4294967297/hitThreshold/7', 'ordinary/5/hitThreshold/8', 'ordinary/6/hitThreshold/0.5',
        'local/7/hitThreshold/33'])
    } finally { vm.dispose() }
  })

  test(mode + ': only an empty issued checkpoint can return synchronously, and only after deferred writes', async () => {
    const trace: string[] = []
    const handler: HostHandler = (operation, args) => {
      if (operation === 'Storage.validateTextWrite') return { kind: 'value', value: args[0] }
      if (operation === 'Storage.writeText') {
        trace.push('write')
        return { kind: 'value', value: undefined }
      }
      assert.equal(operation, 'Checkpoint.enter')
      trace.push('ordinary-' + args[0])
      return { kind: 'value', value: 1n }
    }
    handler.immediateInteger = (operation, id, key) => {
      trace.push([operation, id, key].join('/'))
      if (id === 3) return
      if (id === 4) throw new Error('Decline before consuming the token')
      return id === 5 ? 1 : 0
    }
    const vm = await create(handler, new ExecutionControl(), { debugMode: false })
    const source = `
var list=["one"];list.save("checkpoint.txt");
var values=[__host("Checkpoint.enter",1),__host("Checkpoint.enter",2),
 __host("Checkpoint.enter",3),__host("Checkpoint.enter",4),__host("Checkpoint.enter",5),
 __host("Checkpoint.enter",0),__host("Checkpoint.enter",-1),__host("Checkpoint.enter","6"),
 __host("Checkpoint.enter",0x100000001),__host("Checkpoint.enter",7,0)];
`
    try {
      const input = binary ? await vm.compile(source, 'checkpoint.tjs') : source
      await vm.execute(input, 'checkpoint.tjs')
      assert.equal(await vm.execute('values.join("|")', 'result.tjs', true), '1|0|1|1|1|1|1|1|1|1')
      assert.deepEqual(trace, ['write', 'ordinary-1', 'Checkpoint.enter/2/0', 'Checkpoint.enter/3/0', 'ordinary-3',
        'Checkpoint.enter/4/0', 'ordinary-4', 'Checkpoint.enter/5/0', 'ordinary-5', 'ordinary-0', 'ordinary--1',
        'ordinary-6', 'ordinary-4294967297', 'ordinary-7'])
    } finally { vm.dispose() }
  })

  test(mode + ': integer reads never cross an unsettled write or an object conversion', async () => {
    const calls: string[] = [], control = new ExecutionControl()
    let release!: () => void, started!: () => void
    const writing = new Promise<void>(resolve => { started = resolve }),
      pending = new Promise<void>(resolve => { release = resolve })
    const handler: HostHandler = async (op, args) => {
      if (op === 'Storage.validateTextWrite') return { kind: 'value', value: args[0] }
      if (op === 'Storage.writeText') {
        assert.equal(args[0], 'unit.txt')
        assert.equal(args[2], 'live\r\n')
        calls.push('writing'); started(); await pending; calls.push('committed')
        return { kind: 'value', value: undefined }
      }
      assert.equal(op, 'Layer.get')
      calls.push('ordinary-' + args[1])
      return { kind: 'value', value: -9n }
    }
    handler.immediateInteger = (op, id, key) => {
      calls.push([op, id, key].join('/'))
      if (key === 'declined') return
      if (key === 'error') throw new Error('Cannot resolve this read synchronously')
      if (key === 'real') return .25
      if (key === 'large') return 2 ** 53
      if (key === 'low') return -2147483648
      return 0xffffffff
    }
    const vm = await create(handler, control, { debugMode: false })
    const source = String.raw`
var rows=["live"];rows.save("unit.txt");
var first=__host("Layer.get",1,"first");
var next=__host("Layer.get",1,"next");
var low=__host("Layer.get",1,"low");
var values=[first,next,low,typeof next,typeof low];
values.add(__host("Layer.get",1,"declined"));
values.add(__host("Layer.get",1,"error"));
values.add(__host("Layer.get",1,"real"));
values.add(__host("Layer.get",1,"large"));
values.add(__host("Layer.get",0x100000001,"wide-id"));
values.add(__host("Layer.get",%[],"object"));
values.add(__host("Layer.get",1,"extra",0));
`
    try {
      const input = binary ? await vm.compile(source, 'integer-entry.tjs') : source
      const running = vm.execute(input, 'integer-entry.tjs')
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
        '-9|4294967295|-2147483648|Integer|Integer|-9|-9|-9|-9|-9|-9|-9')
      assert.deepEqual(calls, ['writing', 'committed', 'ordinary-first', 'Layer.get/1/next', 'Layer.get/1/low',
        'Layer.get/1/declined', 'ordinary-declined', 'Layer.get/1/error', 'ordinary-error',
        'Layer.get/1/real', 'ordinary-real', 'Layer.get/1/large', 'ordinary-large',
        'ordinary-wide-id', 'ordinary-object', 'ordinary-extra'])
      await vm.collect()
      assert.equal(vm.inspect().handles, 0)
      assert.equal(vm.inspect().pendingHandles, 0)
    } finally { release(); control.resume(); vm.dispose() }
  })

  test(mode + ': pixel reads require a clean write boundary, signed coordinates and an exact plane', async () => {
    const calls: string[] = [], reads: string[] = []
    const handler: HostHandler = (op, args) => {
      if (op === 'Storage.validateTextWrite') return { kind: 'value', value: args[0] }
      if (op === 'Storage.writeText') {
        calls.push('write')
        return { kind: 'value', value: undefined }
      }
      assert.equal(op, 'Layer.pixelGet')
      calls.push('ordinary-' + args[0])
      return { kind: 'value', value: -7n }
    }
    handler.immediatePixel = (id, x, y, plane) => {
      reads.push([id, x, y, plane].join('/'))
      if (id === 2) return 0xffffff
      if (id === 3) return 255
      if (id === 4) return 0
      if (id === 5) return
      if (id === 6) throw new Error('Use the suspendable read')
      if (id === 7) return 256
      if (id === 8) return 0x1000000
      if (id === 9) return .5
      return -1
    }
    const vm = await create(handler, new ExecutionControl(), { debugMode: false })
    const source = `
var file=["before"];file.save("pixels.txt");
var first=__host("Layer.pixelGet",1,0,0,"main");
var values=[first,__host("Layer.pixelGet",2,0x20000000000001,-0xffffffff,"main"),
 __host("Layer.pixelGet",3,0xffffffff,0x80000000,"mask"),__host("Layer.pixelGet",4,0,0,"province"),
 __host("Layer.pixelGet",5,0,0,"main"),__host("Layer.pixelGet",6,1,2,"mask"),
 __host("Layer.pixelGet",7,1,2,"province"),__host("Layer.pixelGet",8,0,0,"main"),
 __host("Layer.pixelGet",9,0,0,"main"),__host("Layer.pixelGet",10,0,0,"main"),
 __host("Layer.pixelGet",11,0,0,"Main"),__host("Layer.pixelGet",12,0,0,"mask",0),
 __host("Layer.pixelGet",13,0.5,0,"mask"),__host("Layer.pixelGet",14,0,"1","mask"),
 __host("Layer.pixelGet",0x100000001,0,0,"main")];
`
    try {
      const input = binary ? await vm.compile(source, 'pixels.tjs') : source
      await vm.execute(input, 'pixels.tjs')
      assert.equal(await vm.execute('values.join("|")', 'result.tjs', true),
        [-7, 0xffffff, 255, 0, ...Array(11).fill(-7)].join('|'))
      assert.deepEqual(calls, ['write', 'ordinary-1', ...[5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 4294967297].map(id => 'ordinary-' + id)])
      assert.deepEqual(reads, ['2/1/1/main', '3/-1/-2147483648/mask', '4/0/0/province',
        '5/0/0/main', '6/1/2/mask', '7/1/2/province', '8/0/0/main', '9/0/0/main', '10/0/0/main'])
    } finally { vm.dispose() }
  })

  for (const pixels of [false, true]) test(mode + ': the VM can pause and cancel a tight loop of successful immediate ' +
    (pixels ? 'pixel reads' : 'reads'), { timeout: 30000 }, async () => {
    const control = new ExecutionControl()
    let reads = 0, ordinary = 0
    const handler: HostHandler = () => { ordinary++; return { kind: 'value', value: 1n } }
    const hit = () => {
      reads++
      if (reads === 32) setTimeout(() => control.pause(), 0)
      return 1
    }
    if (pixels) handler.immediatePixel = hit
    else handler.immediateInteger = hit
    const vm = await create(handler, control, { debugMode: false }),
      source = pixels ? 'while(__host("Layer.pixelGet",1,0,0,"mask")){}' : 'while(__host("KAG.get",1,"curPos")){}'
    try {
      const input = binary ? await vm.compile(source, 'text-loop.tjs') : source
      const watchdog = setTimeout(() => control.cancel(), 10000)
      const pending = assert.rejects(vm.execute(input, 'text-loop.tjs'), /cancelled/)
      try {
        while (!control.paused && !control.cancelled) await delay(2)
        assert.equal(control.paused, true)
        const paused = reads
        assert(paused >= 32)
        await delay(10)
        assert.equal(reads, paused)
        assert.equal(ordinary, 0)
      } finally {
        clearTimeout(watchdog); control.cancel(); await pending
      }
    } finally { vm.dispose() }
  })
}
