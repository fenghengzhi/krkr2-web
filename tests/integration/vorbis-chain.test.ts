import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { decodePortableAudio } from '../../src/backends/audio/decode.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { headless } from '../helpers/headless.ts'
import { loadVorbisChain, vorbisChainFiles } from '../helpers/vorbis-chain.ts'

for (const binary of [false, true]) test(`${binary ? 'bytecode' : 'source'}: XP3 music crosses two format changes, cold-loads a saved cue and jumps back through SLI`,
  { timeout: 120000 }, async () => {
    const saveStore = new MemorySaveStore(), files = vorbisChainFiles(binary)
    const expected = await decodePortableAudio(loadVorbisChain().bytes, 'wave')
    assert(expected?.kind === 'pcm')
    for (const restore of [false, true]) {
      const clock = new AudioClock(), output: number[][] = [[], []], failures: unknown[] = []
      const audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
        (l, r) => { output[0]!.push(...l); output[1]!.push(...r) }, 48000)
      const { session } = await headless(files, { audio, saveStore, now: () => clock.now, schedule: clock.schedule })
      const take = async (position: number) => {
        await settleAudioPages(audio)
        output.forEach(plane => { plane.length = 0 })
        clock.advance(20); await session.idle()
        const map = (at: number) => at < 168000 ? at : 24000 + at - 168000
        for (const [channel, plane] of expected.data.entries()) {
          const block = Array.from({ length: 960 }, (_, i) => 0 + plane[map(position + i)]!)
          assert.deepEqual(output[channel], block, `game channel ${channel}, start ${position}`)
        }
        assert.equal(await session.evaluate('chainMusic.samplePosition'), String(map(position + 960)))
      }
      try {
        await session.start()
        if (restore) assert.equal(await session.evaluate('chainLoad()'), '95520')
        else assert.equal(await session.evaluate('chainPlay()'), 'play')
        assert.equal(await session.evaluate('[chainMusic.frequency,chainMusic.channels,chainMusic.totalTime].join("|")'), '48000|2|4000')
        assert.equal(audio.mixer.inspectStreams().voices, 1)
        if (!restore) {
          await take(0)
          await session.evaluate('(chainMusic.samplePosition=47520,0)'); await take(47520)
          assert.equal(await session.evaluate('chainMusic.history.join(",")'), 'duet')
          await session.evaluate('(chainMusic.paused=true,chainMusic.samplePosition=95520,0)')
          output.forEach(plane => { plane.length = 0 })
          clock.advance(100); await session.idle()
          assert.deepEqual(output, [[], []])
          assert.equal(await session.evaluate('chainSave()'), '95520')
          assert(session.exportSaves().some(file => file.path === 'savedata/music.ksd' && file.bytes.length > 0))
        } else {
          assert.equal(await session.evaluate('chainMusic.history.count'), '0')
          await take(95520)
          assert.equal(await session.evaluate('chainMusic.history.join(",")'), 'hall')
          await session.evaluate('(chainMusic.samplePosition=167520,0)'); await take(167520)
          assert.equal(await session.evaluate('chainMusic.history.join(",")'), 'hall,return')
          await session.evaluate('(chainMusic.samplePosition=47520,0)'); await take(47520)
          assert.equal(await session.evaluate('chainMusic.history.join(",")'), 'hall,return,duet')
          await session.evaluate('(chainMusic.stop(),chainMusic.play(),0)'); await take(0)
        }
        await session.evaluate('invalidate chainMusic')
        assert.equal(audio.inspect().voices, 0)
        assert.deepEqual(audio.mixer.inspectStreams(), { voices: 0, bytes: 0, pending: 0, reservedBytes: 0 })
      } catch (error) { failures.push(error) }
      try {
        await session.stop(); assert.equal(clock.tasks.size, 0)
        assert(Object.values(session.inspectOwnership()).every(count => count === 0))
      } catch (error) { failures.push(error) }
      if (failures.length) throw new AggregateError(failures, 'Chained Ogg playback or cleanup failed', { cause: failures[0] })
    }
  })
