import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { CddaDiscs } from '../../src/engine/storage/cdda.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { discSessions } from '../helpers/disc-sessions.ts'
import { headless } from '../helpers/headless.ts'
import { neroAudioFrames, neroAudioSample } from '../helpers/nero-game.ts'

function resources(files: ReturnType<typeof discSessions>['files']): Resource[] {
  return files.map(({ name, buffer }) => ({ name, size: buffer.length,
    source: { size: buffer.length, async read(at, length) {
      if (!name.endsWith('.zip')) assert(length <= 65536, 'Expected a bounded track read')
      return buffer.subarray(at, at + length)
    } },
    async read() {
      assert(name.endsWith('.ccd'), 'Only the CCD text descriptor needs a complete read')
      return buffer
    },
  }))
}

for (const [binary, format, zipped] of [
  [false, 'CCD', false], [true, 'CCD', true], [false, 'DAOX', true], [true, 'ETNF', false],
] as const) test(`${format} ${binary ? 'enhanced CD' : 'appended disc'} selects the current game, plays the first session and survives failed replacement`,
  { timeout: 60000 }, async t => {
    const original = discSessions(binary, format, zipped), swap = discSessions(!binary, format),
      damaged = discSessions(!binary, 'ETN2').tracks,
      media = resources(original.files), outer = createSessionArchiveReader(), archives = createSessionArchiveReader(outer),
      clock = new AudioClock(), samples: number[][] = [[], []],
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
        (left, right) => { samples[0]!.push(...left); samples[1]!.push(...right) }, 44100)
    t.after(() => { archives.dispose(); outer.dispose() })
    const mount = await prepareProject(media, { mode: 'auto', executable: original.path }, outer, async () => {})
    assert(mount.project)
    assert.equal(mount.project.bootDisc, original.tracks[0]!.name)
    assert.equal(mount.project.directory, 'file://./d/discgame/data.xp3>')
    assert.equal(mount.project.distribution, zipped ? 'Sessions.zip' : undefined)
    const { session } = await headless({}, { project: mount.project, archives, audio, now: () => clock.now, schedule: clock.schedule })
    const inspect = async (enhanced: boolean, marker: string) => {
      const result = await session.evaluate(`[Storages.searchCD("KRKR_STORY"),Storages.searchCD("KRKR_ORIGINAL"),
        Scripts.evalStorage("D:/DiscGame/Press.tjs"),int(Storages.isExistentStorage("D:/DiscGame/Inherited.tjs")),
        int(Storages.isExistentStorage("D:/DiscGame/data.xp3>startup.tjs")),
        int(Storages.isExistentStorage("D:/DiscGame/patch.xp3>first.ks")),
        Scripts.evalStorage("D:/Routes/開幕.tjs"),Scripts.evalStorage("D:/Books/Scenes.zip>Bonus.tjs")].join("|")`)
      assert.equal(result, `D||${marker}|${enhanced ? 0 : 1}|1|1|42|81`)
      if (!enhanced) assert.equal(await session.evaluate('Scripts.evalStorage("D:/DiscGame/Inherited.tjs")'), 'first recording')
    }
    const play = async (enhanced: boolean) => {
      const state = await session.evaluate(`(function(){
        global.sessionMusic=new CDDASoundBuffer(null);
        sessionMusic.open("D:${enhanced ? 1 : 2}");sessionMusic.looping=true;sessionMusic.play();
        return [sessionMusic.status,sessionMusic.totalTime,sessionMusic.channels,sessionMusic.bits].join("|");
      })()`)
      assert.equal(state, 'play|4000|2|16')
      for (const start of [0, neroAudioFrames - 117]) {
        await session.evaluate('sessionMusic.samplePosition=' + start)
        await settleAudioPages(audio)
        samples.forEach(plane => { plane.length = 0 })
        clock.advance(20); await session.idle()
        for (const c of [0, 1]) assert.deepEqual(samples[c],
          Array.from({ length: 882 }, (_, i) => neroAudioSample((start + i) % neroAudioFrames, c) / 32768))
        assert.equal(await session.evaluate('sessionMusic.samplePosition'), String((start + 882) % neroAudioFrames))
      }
    }
    try {
      session.mount(mount.resources)
      await inspect(binary, original.marker)
      await session.evaluate('[Scripts.evalStorage("D:/DiscGame/Press.tjs")].save(System.dataPath+"recording.txt","utf-8")')
      await play(binary)
      // Keep valid earlier tracks and remove only the most recent ISO signature.
      const bytes = damaged[0]!.buffer
      bytes[Number(bytes.readBigUInt64BE(bytes.lastIndexOf('ETN2') + 8)) + 16 * 2048 + 1] = 0
      await assert.rejects(session.changeDisc({ kind: 'insert', drive: 'D', cue: damaged[0]!.name },
        async () => resources(damaged)), /无法读取光盘内容/)
      await inspect(binary, original.marker)
      assert.equal(await session.evaluate('sessionMusic.status'), 'play')
      await session.changeDisc({ kind: 'insert', drive: 'D', cue: swap.path }, async () => resources(swap.files))
      assert.equal(audio.mixer.inspectStreams().voices, 0)
      await inspect(!binary, swap.marker)
      await play(!binary)
      await session.changeDisc({ kind: 'eject', drive: 'D' })
      assert.equal(await session.evaluate('Storages.searchCD("KRKR_STORY")'), '')
      assert.equal(audio.mixer.inspectStreams().voices, 0)
      await session.changeDisc({ kind: 'reset', drive: 'D' })
      await session.evaluate('System.doCompact(clAll)')
      await inspect(binary, original.marker)
      assert.equal(await session.evaluate('[].load(System.dataPath+"recording.txt","utf-8")[0]'), original.marker)
      t.diagnostic(JSON.stringify({ format, zipped, path: original.path, disc: original.row, replacement: swap.marker }))
    } finally {
      await session.stop()
      assert.equal(clock.tasks.size, 0)
      assert.equal(audio.mixer.inspectStreams().voices, 0)
      assert(Object.values(session.inspectOwnership()).every(count => count === 0))
    }
  })

test('one byte-only Nero opening serves both sessions, volume recognition and repeated file lookups', async () => {
  const { name, buffer } = discSessions(false, 'DAOX').files[0]!
  let reads = 0
  const image: Resource = { name, size: buffer.length, async read() { reads++; return buffer } }
  const discs = new CddaDiscs({ currentDirectory: '', exact: async path => path === name ? image : undefined,
    exists: async path => path === name, cues: async () => [name], checkpoint: async () => {},
    read: file => file.read(), decodeText: () => { throw new Error('Nero does not need a CUE') } })
  try {
    assert.equal(await discs.searchVolume('KRKR_STORY'), 'D')
    const fs = await discs.filesystem('D')
    assert(fs)
    for (const [file, value] of [['Inherited.tjs', '"first recording"'], ['Press.tjs', '"appended chapter"']] as const) {
      const source = await fs.file('DiscGame/' + file)
      assert(source)
      assert.equal(Buffer.from(await source.read(0, source.size)).toString(), value)
    }
    assert.equal(await discs.filesystem('D'), fs)
    assert.equal(await discs.searchVolume('KRKR_ORIGINAL'), '')
    assert.equal(reads, 1)
  } finally { discs.dispose() }
})
