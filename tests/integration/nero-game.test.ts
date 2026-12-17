import assert from 'node:assert/strict'
import test from 'node:test'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { headless } from '../helpers/headless.ts'
import { neroGameInput, neroAudioFrames, neroAudioSample } from '../helpers/nero-game.ts'

const source = String.raw`
System.exitOnNoWindowStartup=false;
var music=new CDDASoundBuffer(null);
function neroChapter(){return [Storages.searchCD("KRKR_STORY"),Scripts.evalStorage("D:/Routes/開幕.tjs"),
 Scripts.evalStorage("D:/Books/Scenes.zip>Bonus.tjs")].join("|");}
function neroPlay(){music.open("D:2");music.looping=true;music.play();
 return [music.status,music.totalTime,music.channels,music.bits].join("|");}
`

function resource(name: string, buffer: Buffer): Resource {
  return { name, size: buffer.length, source: { size: buffer.length, async read(at, length) {
    if (name.endsWith('.nrg')) assert(length <= 65536, 'NRG game and music use bounded source ranges')
    assert(at >= 0 && length >= 0 && at + length <= buffer.length)
    return buffer.subarray(at, at + length)
  } }, async read() {
    assert(!name.endsWith('.nrg'), 'NRG must not materialize the whole disc')
    return buffer
  } }
}

for (const binary of [false, true])
  test(`${binary ? 'ETNF bytecode inside ZIP' : 'DAOX source'}: a Nero game disc supplies its original chapter and exact stereo CD audio through live disc changes`, { timeout: 60000 }, async (t) => {
    const input = neroGameInput(binary), resources = input.files.map(({ name, buffer }) => resource(name, buffer)),
      path = binary ? 'release.zip>Story.nrg' : 'Story.nrg',
      reader = createSessionArchiveReader(), clock = new AudioClock(), output: number[][] = [[], []],
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (left, right) => {
        output[0]!.push(...left); output[1]!.push(...right)
      }, 44100), failures: unknown[] = []
    t.after(() => reader.dispose())
    t.diagnostic('Selecting the boot project from ' + path)
    const prepared = await prepareProject(resources, { mode: 'auto', ...(binary ? { executable: path } : {}) }, reader, async () => {})
    assert.equal(prepared.project?.bootDisc, 'Story.nrg')
    assert.equal(prepared.project?.directory, 'file://./d/discgame/data.xp3>')
    assert.equal(prepared.project?.executableDirectory, 'file://./d/discgame/')
    assert.equal(prepared.project?.distribution, binary ? 'release.zip' : undefined)
    const { session } = await headless({ 'nero.tjs': source, 'startup.tjs': binary
      ? 'Scripts.compileStorage("nero.tjs",System.dataPath+"nero.cjs",false,true,false);Scripts.execStorage(System.dataPath+"nero.cjs");'
      : 'Scripts.execStorage("nero.tjs");' }, { audio, now: () => clock.now, schedule: clock.schedule,
      cddaDiscs: [{ drive: 'D', cue: path }] })
    session.mount(resources)
    const take = async (start: number) => {
      await session.evaluate(`music.samplePosition=${start}`)
      await settleAudioPages(audio)
      output.forEach(plane => { plane.length = 0 })
      clock.advance(20); await session.idle()
      for (const channel of [0, 1]) assert.deepEqual(output[channel], Array.from({ length: 882 }, (_, i) =>
        neroAudioSample((start + i) % neroAudioFrames, channel) / 32768))
      assert.equal(await session.evaluate('music.samplePosition'), String((start + 882) % neroAudioFrames))
    }
    try {
      t.diagnostic('Starting the game with the imported disc bound to D')
      await session.start()
      t.diagnostic('Reading the chapter and compressed bonus from the imported disc')
      assert.equal(await session.evaluate('neroChapter()'), 'D|42|81')
      t.diagnostic('Playing and seeking track 2')
      assert.equal(await session.evaluate('neroPlay()'), 'play|4000|2|16')
      await take(0); await take(88200); await take(neroAudioFrames - 100)
      await session.evaluate('music.paused=true')
      const paused = await session.evaluate('music.samplePosition')
      output.forEach(plane => { plane.length = 0 }); clock.advance(20); await session.idle()
      assert.deepEqual(output, [[], []]); assert.equal(await session.evaluate('music.samplePosition'), paused)
      await session.evaluate('music.paused=false'); await take(0)
      t.diagnostic('Ejecting the imported disc and inserting a loose image')
      await session.changeDisc({ kind: 'eject', drive: 'D' })
      assert.equal(await session.evaluate('Storages.searchCD("KRKR_STORY")'), '')
      assert.equal(audio.mixer.inspectStreams().voices, 0)
      await session.changeDisc({ kind: 'insert', drive: 'D', cue: 'Story.nrg' }, async () => [resource('Story.nrg', input.image)])
      assert.equal(await session.evaluate('neroChapter()'), 'D|42|81')
      assert.equal(await session.evaluate('neroPlay()'), 'play|4000|2|16'); await take(88200)
      await session.evaluate('music.stop()')
      t.diagnostic('Restoring the original disc and rereading the chapter and track')
      await session.changeDisc({ kind: 'reset', drive: 'D' })
      assert.equal(await session.evaluate('neroChapter()'), 'D|42|81')
      assert.equal(await session.evaluate('neroPlay()'), 'play|4000|2|16'); await take(0)
      await session.evaluate('music.stop()')
      output.forEach(plane => { plane.length = 0 }); clock.advance(20); await session.idle()
      assert.deepEqual(output, [[], []])
      if (binary) {
        const compiled = session.exportSaves().find(file => file.path === 'savedata/nero.cjs')
        assert(compiled); assert.equal(Buffer.from(compiled.bytes).toString('ascii', 0, 4), 'TJS2')
      }
    } catch (error) { failures.push(error) }
    try {
      await session.stop(); assert.equal(clock.tasks.size, 0)
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
      assert.equal(audio.mixer.inspectStreams().voices, 0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Nero game, CD playback or cleanup failed', { cause: failures[0] })
  })
