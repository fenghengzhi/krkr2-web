import assert from 'node:assert/strict'
import test from 'node:test'
import { MidiSynth } from '../../src/engine/media/midi-synth.ts'
import { decodeMidi } from '../../src/formats/audio/midi.ts'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { AudioClock } from '../helpers/audio.ts'
import { headless } from '../helpers/headless.ts'
import { midiSustainFile, midiSustainFiles, midiSustainSource } from '../helpers/midi-sustain.ts'

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: long MIDI passages retain the pedal across pause and positioning, then release and replay`, { timeout: 60000 }, async () => {
    const clock = new AudioClock(), output: number[][] = [[], []], failures: unknown[] = [],
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
        (l, r) => { output[0]!.push(...l); output[1]!.push(...r) }, 44100),
      { session } = await headless({ ...midiSustainFiles(), 'sustain.tjs': midiSustainSource,
        'startup.tjs': binary ? 'Scripts.compileStorage("sustain.tjs","savedata/sustain.cjs",false,true,false);Scripts.execStorage("savedata/sustain.cjs");'
          : 'Scripts.execStorage("sustain.tjs");' }, { audio, now: () => clock.now, schedule: clock.schedule }),
      reference = new MidiSynth(decodeMidi(midiSustainFile(true)))
    let at = 0
    const take = async (ms: number, active = true) => {
      output.forEach((plane) => { plane.length = 0 })
      clock.advance(ms); await session.idle()
      const expected = active ? Array.from({ length: ms * 44100 / 1000 }, () => {
        reference.render(at++ / 44100, 1 / 44100)
        return Math.fround(reference.left)
      }) : []
      assert.deepEqual(output, [expected, expected])
      return expected
    }
    try {
      await session.start()
      assert.equal(await session.evaluate('sustainStart()'), 'play')
      await take(200)
      await session.evaluate('sustainMusic.paused=true')
      await take(200, false)
      assert.equal(await session.evaluate('sustainMusic.status+"|"+sustainMusic.samplePosition'), 'play|8820')
      // Web's existing public positioning reconstructs the score, including
      // its key-up under pedal. Continuous thirty-second playback is covered
      // by the independent conformance timeline; no wall-clock sleep is used.
      await session.evaluate('(sustainLater(),sustainMusic.paused=false,0)')
      reference.seek(31); at = 1367100
      assert((await take(200)).some((sample) => sample !== 0))
      assert.equal(await session.evaluate('sustainMusic.samplePosition'), '1375920')
      await session.evaluate('sustainRelease()')
      reference.rawMessage({ status: 0x80, data: [69, 0] })
      const tail = await take(1000)
      assert(tail.slice(0, 4410).some((sample) => sample !== 0))
      assert(tail.slice(40000).every((sample) => sample === 0))
      assert.equal(await session.evaluate('sustainMusic.status'), 'play')
      await session.evaluate('(sustainMusic.stop(),sustainMusic.play(),0)')
      reference.rewind(0); at = 0
      assert((await take(200)).some((sample) => sample !== 0))
      await session.evaluate('sustainMusic.stop()'); await take(20, false)
      await session.evaluate('invalidate sustainMusic'); assert.equal(audio.inspect().voices, 0)
    } catch (error) { failures.push(error) }
    try { await session.stop(); assert.equal(clock.tasks.size, 0)
      assert(Object.values(session.inspectOwnership()).every((count) => count === 0)) }
    catch (error) { failures.push(error) }
    if (failures.length) throw new AggregateError(failures, 'Long MIDI sustain or cleanup failed', { cause: failures[0] })
  })
