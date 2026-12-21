import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { decodePortableAudio } from '../../src/backends/audio/decode.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { binaryHeader } from '../helpers/binary-scripts.ts'
import { createHeadlessRuntime, headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { loadVorbisChain, vorbisChainFiles } from '../helpers/vorbis-chain.ts'

const variant = process.env.KRKR_WAVE_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected Wave test runtime')
const createRuntime = variant === 'jspi' ? await loadHeadlessRuntime(variant) : createHeadlessRuntime
const route = (at: number) => at < 168000 ? at : 24000 + at - 168000

for (const binary of [false, true]) for (const pausedSeek of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}/${pausedSeek ? 'paused' : 'playing'} seek: XP3 music crosses two format changes, cold-loads a saved cue and jumps back through SLI`,
  { timeout: 120000 }, async t => {
    const saveStore = new MemorySaveStore(), files = vorbisChainFiles(binary)
    const expected = await decodePortableAudio(loadVorbisChain().bytes, 'wave')
    assert(expected?.kind === 'pcm')
    const saved = pausedSeek ? 48480 : 95520
    for (const restore of [false, true]) {
      const clock = new AudioClock(), output: number[][] = [[], []], failures: unknown[] = []
      const audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
        (l, r) => { output[0]!.push(...l); output[1]!.push(...r) }, 48000)
      const { session, logs } = await headless(files, { audio, saveStore, createRuntime, now: () => clock.now, schedule: clock.schedule })
      let phase = 'start', checked = 0
      const take = async (position: number, ms = 20, map = route) => {
        phase = `play ${position} for ${ms} ms`
        await settleAudioPages(audio)
        output.forEach(plane => { plane.length = 0 })
        clock.advance(ms); await session.idle()
        const frames = ms * 48
        for (const [channel, plane] of expected.data.entries()) {
          const actual = output[channel]!
          assert.equal(actual.length, frames, `channel ${channel} length at ${position}`)
          const mismatch = actual.findIndex((value, i) => !Object.is(value, 0 + plane[map(position + i)]!))
          if (mismatch >= 0) {
            const at = map(position + mismatch)
            assert.equal(actual[mismatch], 0 + plane[at]!, `channel ${channel}, frame ${mismatch}, source ${at}`)
          }
        }
        checked += frames
        assert.equal(await session.evaluate('chainMusic.samplePosition'), String(map(position + frames)))
      }
      try {
        await session.start()
        if (binary) assert.equal(Buffer.from(session.exportSaves().find(file => file.path === 'savedata/opening.cjs')!.bytes)
          .toString('ascii', 0, 4), 'TJS2')
        phase = restore ? 'cold load' : 'open'
        if (restore) assert.equal(await session.evaluate('chainLoad()'), String(saved))
        else assert.equal(await session.evaluate('chainPlay()'), 'play')
        assert.equal(await session.evaluate('[chainMusic.frequency,chainMusic.channels,chainMusic.totalTime].join("|")'), '48000|2|4000')
        assert.equal(audio.mixer.inspectStreams().voices, 1)
        if (!restore) {
          await take(0)
          await session.evaluate('(chainMusic.samplePosition=47520,0)'); await take(47520)
          assert.equal(await session.evaluate('chainMusic.history.join(",")'), 'duet')
          phase = 'seek and save'
          await session.evaluate(pausedSeek ? '(chainMusic.paused=true,chainMusic.samplePosition=95520,0)'
            : '(chainMusic.samplePosition=95520,chainMusic.paused=true,0)')
          output.forEach(plane => { plane.length = 0 })
          clock.advance(100); await session.idle()
          // Conditional SLI now services its secondary decoder while the
          // device is paused. Its clock consumes 100 ms of *silence*.
          for (const channel of output) {
            assert.equal(channel.length, 4800)
            assert.equal(channel.findIndex(sample => sample !== 0), -1)
          }
          assert.equal(await session.evaluate('chainMusic.samplePosition'), String(saved))
          assert.equal(await session.evaluate('chainMusic.history.join(",")'), 'duet')
          assert.equal(await session.evaluate('chainSave()'), String(saved))
          const file = session.exportSaves().find(file => file.path === 'savedata/music.ksd')
          assert(file)
          const entry = Buffer.alloc(saved <= 65535 ? 4 : 6)
          entry[0] = 0x91
          entry[1] = saved <= 65535 ? 0xcd : 0xce
          entry.writeUIntLE(saved, 2, entry.length - 2)
          assert.deepEqual(Buffer.from(file.bytes), Buffer.concat([binaryHeader, entry]))
          assert.equal(await session.evaluate('(chainMusic.paused=false,chainMusic.samplePosition)'), String(saved))
          // No decoder reply can arrive during this single synthetic clock advance.
          // At 48 kHz, 23040 of the Web queue's 24000 old frames remain. A paused
          // seek changes the next Decode, an active seek replaces the queue.
          if (pausedSeek) await take(48480, 500, at => at < 71520 ? at : 95520 + at - 71520)
          else await take(95520)
          assert.equal(await session.evaluate('chainMusic.history.join(",")'), 'duet,hall')
        } else {
          assert.equal(await session.evaluate('chainMusic.history.count'), '0')
          if (pausedSeek) {
            for (let at = 48480; at < 95520; at += 960) await take(at)
            assert.equal(await session.evaluate('chainMusic.history.count'), '0')
          }
          await take(95520)
          assert.equal(await session.evaluate('chainMusic.history.join(",")'), 'hall')
          await session.evaluate('(chainMusic.samplePosition=167520,0)'); await take(167520)
          assert.equal(await session.evaluate('chainMusic.history.join(",")'), 'hall,return')
          await session.evaluate('(chainMusic.samplePosition=47520,0)'); await take(47520)
          assert.equal(await session.evaluate('chainMusic.history.join(",")'), 'hall,return,duet')
          await session.evaluate('(chainMusic.stop(),chainMusic.play(),0)'); await take(0)
          for (let at = 960; at < 168000; at += 4800) await take(at, 100)
          assert.equal(await session.evaluate('chainMusic.history.join(",")'), 'hall,return,duet,return,duet,hall,return')
          if (pausedSeek) {
            // Reopen the same bookmark. Let real Ogg pages arrive during
            // the first 100 ms, then consume the bridge and format change
            // in a single device tick with no possibility of a decoder reply.
            phase = 'reload before delayed Ogg delivery'
            assert.equal(await session.evaluate('chainLoad()'), '48480')
            await session.evaluate('(chainMusic.flags[0]=3,0)')
            for (let at = 48480; at < 53280; at += 960) await take(at)
            await take(53280, 960)
            const repeat = (at: number) => at < 139200 ? at : at - 38400
            for (let at = 99360; at < 104160; at += 960) await take(at)
            await take(104160, 800, repeat)
            assert.equal(await session.evaluate('chainMusic.history.join(",")'), 'hall,return,duet,return,duet,hall,return,hall')
          }
        }
        phase = 'invalidate'
        await session.evaluate('invalidate chainMusic')
        assert.equal(audio.inspect().voices, 0)
        assert.deepEqual(audio.mixer.inspectStreams(), { voices: 0, bytes: 0, pending: 0, reservedBytes: 0 })
      } catch (error) { failures.push(error) }
      t.diagnostic(JSON.stringify({ variant, binary, pausedSeek, restore, phase, checked, saved, logs: logs.slice(-12),
        streams: audio.mixer.inspectStreams() }))
      try {
        await session.stop(); assert.equal(clock.tasks.size, 0)
        assert(Object.values(session.inspectOwnership()).every(count => count === 0))
      } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, failures.map(String).join('\n'), { cause: failures[0] })
    }
  })
