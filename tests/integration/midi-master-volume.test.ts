import assert from 'node:assert/strict'
import test from 'node:test'
import { MidiSynth } from '../../src/engine/media/midi-synth.ts'
import { decodeMidi } from '../../src/formats/audio/midi.ts'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { AudioClock } from '../helpers/audio.ts'
import { headless } from '../helpers/headless.ts'
import { masterPlain, midiMasterFiles, midiMasterSource } from '../helpers/midi-master-volume.ts'

for (const binary of [false, true]) for (const rate of [44100, 48000])
  test(`${binary ? 'bytecode' : 'source'}: ordinary game music honors score and raw master fades without stopping its transport at ${rate} Hz`, { timeout: 60000 }, async () => {
    const clock = new AudioClock(), output: number[][] = [[], []], failures: unknown[] = [],
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
        (l, r) => { output[0]!.push(...l); output[1]!.push(...r) }, rate),
      { session } = await headless({ ...midiMasterFiles(), 'master.tjs': midiMasterSource,
        'startup.tjs': binary ? 'Scripts.compileStorage("master.tjs","savedata/master.cjs",false,true,false);Scripts.execStorage("savedata/master.cjs");'
          : 'Scripts.execStorage("master.tjs");' }, { audio, now: () => clock.now, schedule: clock.schedule }),
      take = async (ms: number, expected: number[]) => {
        output.forEach((plane) => { plane.length = 0 }); clock.advance(ms); await session.idle()
        for (const [channel, plane] of output.entries()) {
          assert.equal(plane.length, expected.length, `device ${rate}, channel ${channel} duration`)
          const first = plane.findIndex((value, frame) => !Object.is(value, expected[frame]))
          if (first >= 0) assert.equal(plane[first], expected[first], `device ${rate}, channel ${channel}, frame ${first} after ${clock.now - ms} ms`)
        }
      }
    let reference = new MidiSynth(decodeMidi(masterPlain())), at = 0
    const samples = (frames: number, gain: (frame: number) => number) => Array.from({ length: frames }, () => {
      reference.render(at / rate, 1 / rate)
      const level = gain(at++)
      return level === 0 ? 0 : Math.fround(reference.left * level)
    })
    try {
      await session.start()
      for (const split of [false, true]) {
        reference = new MidiSynth(decodeMidi(masterPlain())); at = 0
        assert.equal(await session.evaluate(`masterStart("master-${split ? 'split' : 'score'}.mid")`), 'play')
        await take(500, samples(rate / 2, (frame) => frame < (split ? rate * 3 / 20 : rate / 10) ? 1
          : frame < rate / 5 ? (8192 / 16383) ** 2 : frame < rate * 3 / 10 ? 0 : frame < rate * 2 / 5 ? (8193 / 16383) ** 2 : 1))
      }
      reference = new MidiSynth(decodeMidi(masterPlain())); at = 0
      await session.evaluate('masterStart("master-long.mid")')
      await take(100, samples(rate / 10, () => 1))
      await session.evaluate('masterQuiet()'); await take(100, samples(rate / 10, () => (8192 / 16383) ** 2))
      await session.evaluate('masterMute()'); await take(100, samples(rate / 10, () => 0))
      assert.equal(await session.evaluate('masterMusic.status+":"+masterMusic.position'), 'play:300')
      await session.evaluate('masterFine()'); await take(100, samples(rate / 10, () => (8193 / 16383) ** 2))
      // Saving/restoring a public source position rebuilds the score. The raw
      // module message is not a serialized script setting of the sound object.
      await session.evaluate('(masterSaved=masterMusic.samplePosition,masterMusic.stop(),masterMusic.samplePosition=masterSaved,masterMusic.play(),0)')
      assert.equal(await session.evaluate('masterSaved'), '17640')
      reference.seek(.4); at = rate * 2 / 5
      await take(100, samples(rate / 10, () => 1))
      assert.equal(await session.evaluate('masterMusic.status'), 'play')
      await session.evaluate('masterMusic.stop()'); await take(20, [])
      await session.evaluate('invalidate masterMusic'); assert.equal(audio.inspect().voices, 0)
    } catch (error) { failures.push(error) }
    try { await session.stop(); assert.equal(clock.tasks.size, 0)
      assert(Object.values(session.inspectOwnership()).every((count) => count === 0)) }
    catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Game MIDI master volume or cleanup failed', { cause: failures[0] })
  })

for (const binary of [false, true]) test(`${binary ? 'bytecode' : 'source'}: restore a muted chapter from a 44.1 kHz save on a 48 kHz output`, async () => {
  const saveStore = new MemorySaveStore(), chapter = midiMasterSource + String.raw`
var score="master-split.mid",musicSlot=System.dataPath+"chapter-music.kdt";
function musicSave(){
 var state=%["name"=>score,"cursor"=>masterMusic.samplePosition];
 (Dictionary.saveStruct incontextof state)(musicSlot);
}
function musicResume(){
 var state=Scripts.evalStorage(musicSlot);
 masterMusic.open(state.name);
 masterMusic.samplePosition=state.cursor;
 masterMusic.play();
 return [state.name,masterMusic.samplePosition,masterMusic.position,masterMusic.status].join("|");
}
`
  let saved: Uint8Array | undefined
  for (const device of [44100, 48000]) {
    const clock = new AudioClock(), samples: number[] = [],
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
        (left, right) => { assert.deepEqual(left, right); samples.push(...left) }, device),
      { session } = await headless({ ...midiMasterFiles(), 'chapter.tjs': chapter,
        'startup.tjs': binary ? 'Scripts.compileStorage("chapter.tjs","savedata/chapter.cjs",false,true,false);Scripts.execStorage("savedata/chapter.cjs");'
          : 'Scripts.execStorage("chapter.tjs");' }, { saveStore, audio, now: () => clock.now, schedule: clock.schedule })
    try {
      await session.start()
      const bookmark = () => session.exportSaves().find(entry => entry.path === 'savedata/chapter-music.kdt')?.bytes
      if (device === 44100) {
        assert.equal(await session.evaluate('masterStart(score)'), 'play')
        clock.advance(200); await session.idle()
        assert(samples.some(value => value !== 0))
        assert.equal(await session.evaluate('masterMusic.samplePosition'), '8820')
        await session.evaluate('musicSave()')
        saved = bookmark()?.slice()
        assert(saved?.length)
      } else {
        assert.deepEqual(bookmark(), saved)
        assert.equal(await session.evaluate('musicResume()'), 'master-split.mid|8820|200|play')
        clock.advance(160); await session.idle()
        assert.equal(samples.length, 7680)
        assert(samples.slice(0, 4800).every(value => value === 0))
        assert(samples.slice(4800).some(value => Math.abs(value) > .001))
        assert.equal(await session.evaluate('masterMusic.samplePosition+":"+masterMusic.position'), '15876:360')
        assert.deepEqual(bookmark(), saved)
      }
    } finally { await session.stop() }
    assert.equal(clock.tasks.size, 0)
    assert.equal(audio.inspect().voices, 0)
    assert(Object.values(session.inspectOwnership()).every(count => count === 0))
  }
})
