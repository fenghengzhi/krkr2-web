import test from 'node:test'
import assert from 'node:assert/strict'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import { createHeadlessRuntime, loadHeadlessRuntime } from '../helpers/headless.ts'
import { soundFixture, soundGate } from '../helpers/sound-lifetime.ts'

const variant = process.env.KRKR_WAVE_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected Wave test runtime')
const create = variant === 'jspi' ? await loadHeadlessRuntime(variant) : createHeadlessRuntime

for (const binary of [false, true]) test((binary ? 'bytecode' : 'source') +
  ' delivers a burst of Wave labels in order and still fences the callback which closes its voice',
{ timeout: 60000 }, async () => {
  const count = 512, gate = soundGate()
  let entered = 0, pumped = 0, settled = false
  const { audio, execute, restored, session } = await soundFixture(binary, `
class BurstSound extends WaveSoundBuffer {
 function BurstSound(){super.WaveSoundBuffer(null);}
 function onLabel(name){
  if(name=="finish"){invalidate this;global.completed++;return;}
  if(name!=string(global.calls))global.caught+="["+name+"]";
  global.calls++;
 }
 function finalize(){global.finalized++;}
}
function startBurst(){global.sound=new BurstSound();sound.open("tone.wav");sound.play();}
`, {
    createRuntime(handler, control, options) {
      const observe: HostHandler = (operation, args, context) => {
        if (operation === 'Checkpoint.enter') entered++
        if (operation === 'Checkpoint.cleanup') pumped++
        return handler(operation, args, context)
      }
      observe.immediateInteger = (operation, id, key) => {
        const value = handler.immediateInteger!(operation, id, key)
        if (operation === 'Checkpoint.enter' && value === 0) entered++
        return value
      }
      return create(observe, control, options)
    },
  })
  try {
    await execute('System.eventDisabled=true;startBurst();')
    const id = audio.onlyId()
    audio.nextClose = gate
    for (let i = 0; i < count; i++) audio.emit(audio.event(id, 'label', String(i)))
    audio.emit(audio.event(id, 'label', 'finish'))
    audio.emit(audio.event(id, 'label', 'retired'))
    entered = pumped = 0
    const work = execute('delete global.sound;System.eventDisabled=false;').finally(() => { settled = true })
    try {
      await Promise.race([gate.entered, work])
      assert(!settled)
      assert(entered >= count, 'Every delivered label keeps a native continuation')
      assert(pumped < count, 'Empty checkpoints should avoid the host cleanup pump')
      assert.equal(audio.onlyId(), id)
    } finally { gate.release(); await work }
    await session.idle()
    assert.equal(await session.evaluate('[calls,completed,finalized,caught].join("|")'), count + '|1|1|')
    assert.equal(audio.voices.size, 0)
    await restored()
  } finally { gate.release(); await session.stop() }
})

async function untilEntered(work: Promise<unknown>, gate: ReturnType<typeof soundGate>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([gate.entered, work.then(() => assert.fail('Operation finished before the gate')),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Missing label or track change')), 15000)
      })])
  } finally { clearTimeout(timer) }
}

for (const binary of [false, true]) for (const direct of [false, true])
  test([variant, binary ? 'bytecode' : 'source', direct ? 'immediate' : 'suspended'].join('/') +
    ': clicking during a Wave burst keeps every eligible label, then cancels the retired song',
  { timeout: 60000 }, async t => {
    const count = 256, first = soundGate(), replacing = soundGate()
    let recording = false, fast = 0, entered = 0, cleanups = 0, labels = 0
    const beforeCalls: unknown[] = [], afterCalls: unknown[][] = []
    const f = await soundFixture(binary, `
class Music extends WaveSoundBuffer {
 function Music(){super.WaveSoundBuffer(null);}
 function onLabel(name){
  if(name=="new"){global.completed++;return;}
  if(name!=string(global.calls))global.caught+="["+name+"]";
  global.calls++;
 }
}
var clicked=-1;
function musicMenu(){
 global.song=new Music();song.open("tone.wav");song.play();
 global.menuWindow=new Window();menuWindow.setInnerSize(80,60);
 var root=new Layer(menuWindow,null);menuWindow.add(root);root.setSize(80,60);
 var button=new Layer(menuWindow,root);menuWindow.add(button);button.setPos(0,0,80,60);
 button.fillRect(0,0,80,60,0xff208060);button.visible=true;
 button.onClick=function(){
  global.clicked=global.calls;
  global.song.open("tone.wav");global.song.play();
  global.Debug.message("replaced:"+global.clicked);
 };
 menuWindow.visible=true;
}
`, {
      createRuntime(handler, control, options) {
        const observe: HostHandler = async (operation, args, context) => {
          if (operation === 'Session.windowUpdateCheckpoint') recording = false
          if (recording && operation === 'Checkpoint.enter') entered++
          if (recording && operation === 'Checkpoint.cleanup') cleanups++
          if (recording && operation === 'Session.eventCheckpoint') afterCalls.push([...args])
          const reply = await handler(operation, args, context)
          if (recording && operation === 'System.eventNext')
            beforeCalls.push(reply.kind === 'invoke' ? reply.args[1] : 'missing native checkpoint')
          if (operation === 'System.eventCall' && reply.kind === 'invoke' && reply.member === 'onLabel') {
            labels++
            if (labels === 1) await first.wait()
          }
          return reply
        }
        if (direct) observe.immediateInteger = (operation, id, key) => {
          const value = handler.immediateInteger!(operation, id, key)
          if (recording && operation === 'Checkpoint.enter' && value === 0) fast++
          return value
        }
        return create(observe, control, options)
      },
    })
    let pending: Promise<unknown> | undefined, clicks: Promise<unknown> | undefined, settled = false
    try {
      await f.execute('musicMenu();')
      await f.session.idle()
      const windowId = Number(await f.session.evaluate('menuWindow.__windowId')), id = f.audio.onlyId()
      await f.execute('System.eventDisabled=true;')
      for (let i = 0; i < count; i++) f.audio.emit(f.audio.event(id, 'label', String(i)))
      pending = f.execute('System.eventDisabled=false;')
      await untilEntered(pending, first)
      const point = { x: 38, y: 30 }
      const down = f.session.acceptInput({ type: 'down', windowId, ...point, button: 0, shift: 8, clicks: 0 })
      const up = f.session.acceptInput({ type: 'up', windowId, ...point, button: 0, shift: 0, clicks: 1, clickPaintBoxPoint: point })
      clicks = Promise.all([down.completion, up.completion]).finally(() => { settled = true })
      void clicks.catch(() => {})
      assert.equal(down.status, 'accepted')
      assert.equal(up.status, 'accepted')
      // Posted after the normal group started. The input runs first next
      // round and replacing the playing buffer must revoke this old label.
      f.audio.emit(f.audio.event(id, 'label', 'retired'))
      f.audio.nextOpen = replacing
      recording = true
      const start = performance.now()
      first.release()
      await untilEntered(clicks, replacing)
      t.diagnostic(JSON.stringify({ variant, binary, direct, count, fast, entered, cleanups, labels,
        beforeCalls: beforeCalls.length, afterCalls: afterCalls.length, msUntilOpen: performance.now() - start }))
      assert(!settled)
      assert.equal(labels, count)
      // Recording starts at the first callback and stops before the tail.
      // The last checkpoint must still return zero to end the native loop.
      assert(beforeCalls.length >= count)
      assert.equal(beforeCalls.at(-1), 0n)
      assert(beforeCalls.slice(0, -1).every(value => value === 1n))
      assert.equal(afterCalls.length, beforeCalls.length)
      assert(afterCalls.every(args => args.length === 1 && typeof args[0] === 'bigint'))
      assert.equal(cleanups, 0, 'Later input cannot require a cleanup for each earlier label')
      assert(fast + entered >= count)
      if (direct) assert(fast >= count)
      else assert.equal(fast, 0)
      replacing.release()
      await Promise.all([clicks, pending])
      assert.deepEqual(f.logs.filter(line => line.startsWith('replaced:')), ['replaced:' + count])
      f.audio.emit(f.audio.event(id, 'label', 'new'))
      await f.session.idle()
      assert.equal(await f.session.evaluate('[clicked,calls,completed,caught,song.status].join("|")'),
        [count, count, 1, '', 'play'].join('|'))
      assert.equal(labels, count + 1)
    } finally {
      first.release(); replacing.release()
      await f.stopped()
      await Promise.allSettled([pending, clicks])
    }
  })
