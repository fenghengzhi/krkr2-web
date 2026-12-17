import test from 'node:test'
import assert from 'node:assert/strict'
import { createHeadlessRuntime } from '../helpers/headless.ts'
import { soundFixture, soundGate } from '../helpers/sound-lifetime.ts'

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
    createRuntime: (handler, control, options) => createHeadlessRuntime((operation, args, context) => {
      if (operation === 'Checkpoint.enter') entered++
      if (operation === 'Checkpoint.cleanup') pumped++
      return handler(operation, args, context)
    }, control, options),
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
