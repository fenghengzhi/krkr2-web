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

  test(mode + ': the VM can pause and cancel a tight loop of successful immediate reads', { timeout: 30000 }, async () => {
    const control = new ExecutionControl()
    let reads = 0, ordinary = 0
    const handler: HostHandler = () => { ordinary++; return { kind: 'value', value: 1n } }
    handler.immediateInteger = () => {
      reads++
      if (reads === 32) setTimeout(() => control.pause(), 0)
      return 1
    }
    const vm = await create(handler, control, { debugMode: false }),
      source = 'while(__host("KAG.get",1,"curPos")){}'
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
