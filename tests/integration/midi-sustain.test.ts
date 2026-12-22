import assert from 'node:assert/strict'
import test from 'node:test'
import { MidiSynth } from '../../src/engine/media/midi-synth.ts'
import { decodeMidi } from '../../src/formats/audio/midi.ts'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { AudioClock } from '../helpers/audio.ts'
import { createHeadlessRuntime, headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { midiHeldUntilRelease, midiSustainFiles, midiSustainSource } from '../helpers/midi-sustain.ts'

const variant = process.env.KRKR_WAVE_VARIANT ?? 'asyncify'
if (variant !== 'jspi' && variant !== 'asyncify') throw new Error('Invalid MIDI test kernel')
const createRuntime = variant === 'jspi' ? await loadHeadlessRuntime(variant) : createHeadlessRuntime

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: long MIDI passages retain the pedal across pause and positioning, then release and replay`, { timeout: 60000 }, async () => {
    const clock = new AudioClock(), output: number[][] = [[], []], failures: unknown[] = [],
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
        (l, r) => { output[0]!.push(...l); output[1]!.push(...r) }, 44100),
      { session } = await headless({ ...midiSustainFiles(), 'sustain.tjs': midiSustainSource,
        'startup.tjs': binary ? 'Scripts.compileStorage("sustain.tjs","savedata/sustain.cjs",false,true,false);Scripts.execStorage("savedata/sustain.cjs");'
          : 'Scripts.execStorage("sustain.tjs");' }, { createRuntime, audio, now: () => clock.now, schedule: clock.schedule }),
      score = decodeMidi(midiHeldUntilRelease()), reference = new MidiSynth(score)
    let at = 0
    const take = async (ms: number, active = true) => {
      output.forEach((plane) => { plane.length = 0 })
      clock.advance(ms); await session.idle()
      const expected = active ? Array.from({ length: ms * 44100 / 1000 }, () => {
        reference.render(at++ / 44100, 1 / 44100)
        return Math.fround(reference.left)
      }) : []
      // Preserve an exact comparison, including signed zero. Report the
      // first differing sample without constructing a diff of 88200 values.
      for (const [channel, plane] of output.entries()) {
        assert.equal(plane.length, expected.length, `channel ${channel} at ${clock.now} ms`)
        const mismatch = plane.findIndex((value, i) => !Object.is(value, expected[i]))
        if (mismatch !== -1) assert.equal(plane[mismatch], expected[mismatch],
          `channel ${channel}, score sample ${at - expected.length + mismatch}`)
      }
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
      assert.equal(at, 1375920)
      assert.equal(score.events.find(event => event.status === 0x80)?.time, at / 44100)
      await session.evaluate('sustainRelease()')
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
