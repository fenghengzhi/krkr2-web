import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { decodePortableAudio } from '../../src/backends/audio/decode.ts'
import { openPortablePcmSource } from '../../src/backends/audio/pcm-source.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { headless } from '../helpers/headless.ts'
import { longVorbisBytes, longVorbisFiles, longVorbisSource, longVorbisRate as rate,
  longVorbisLoopStart as loopStart, longVorbisLoopEnd as loopEnd } from '../helpers/long-vorbis.ts'

for (const binary of [false, true]) test(`${binary ? 'bytecode' : 'source'}: long Ogg music seeks, pauses and repeats a distant SLI phrase with the exact sequential PCM and audible labels`, { timeout: 120000 }, async t => {
  const expected = await decodePortableAudio(longVorbisBytes(), 'wave'); assert(expected?.kind === 'pcm')
  // Run 50180692968 / WebKit: the next read began at 4042752 and
  // playback ran out at 4042750. Hold that exact decoder page, leaving
  // the first three destination pages available to the real mixer.
  let armed = false, enter!: () => void, release!: () => void, seeking: Promise<string> | undefined
  const entered = new Promise<void>(resolve => { enter = resolve }),
    held = new Promise<void>(resolve => { release = resolve }), delivered: number[] = []
  t.signal.addEventListener('abort', () => release(), { once: true })
  const clock = new AudioClock(), output: number[][] = [[], []], failures: unknown[] = [],
    audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (l, r) => {
      output[0]!.push(...l); output[1]!.push(...r)
    }, rate, decodePortableAudio, async (source, options) => {
      const decoder = await openPortablePcmSource(source, options)
      assert(decoder)
      return { info: decoder.info, close: () => decoder.close(), async read(position, frames) {
        const data = await decoder.read(position, frames)
        if (armed && position >= 4030464) {
          if (position === 4042752) { enter(); await held }
          delivered.push(position)
        }
        return data
      } }
    }), { session } = await headless({ ...longVorbisFiles(), 'music.tjs': longVorbisSource,
      'startup.tjs': binary ? 'Scripts.compileStorage("music.tjs","savedata/music.cjs",false,true,false);Scripts.execStorage("savedata/music.cjs");'
        : 'Scripts.execStorage("music.tjs");' }, { audio, now: () => clock.now, schedule: clock.schedule })
  const take = async (at: number, blocks: number, loop = false) => {
    for (let block = 0; block < blocks; block++) {
      await settleAudioPages(audio); output.forEach((channel) => { channel.length = 0 })
      clock.advance(20); await session.idle()
      for (let channel = 0; channel < 2; channel++) {
        const reference: number[] = []
        for (let i = 0; i < 960; i++) {
          let position = at + block * 960 + i
          if (loop && position >= loopEnd) position = loopStart + (position - loopStart) % (loopEnd - loopStart)
          reference.push(0 + expected.data[channel]![position]!)
        }
        assert.deepEqual(output[channel], reference, `PCM channel ${channel}, seek ${at}, block ${block}, loop ${loop}`)
      }
    }
  }
  try {
    await session.start(); assert.equal(await session.evaluate('longStart()'), 'play')
    assert.equal(await session.evaluate('longMusic.totalTime'), '96000')
    for (const frame of [85 * rate + 17, 48 * rate + 31, 4 * rate + 7]) {
      assert.equal(await session.evaluate(`longSeek(${frame})`), String(frame)); await take(frame, 4)
      assert.equal(await session.evaluate('longMusic.samplePosition'), String(frame + 3840))
    }
    await session.evaluate('(longMusic.paused=true,0)'); output.forEach((channel) => { channel.length = 0 })
    clock.advance(100); await session.idle(); assert.deepEqual(output, [[], []])
    await session.evaluate('(longSeek(4080000),longMusic.paused=false,0)'); await take(85 * rate, 4)
    await session.evaluate('(longStart(true),longMusic.labels.clear(),0)')
    await settleAudioPages(audio)
    armed = true
    seeking = session.evaluate('longSeek(4032000)')
    await Promise.race([entered, seeking.then(() => { throw new Error('Seek committed before the fourth page') })])
    assert.deepEqual(delivered, [4030464, 4034560, 4038656])
    output.forEach(channel => { channel.length = 0 })
    clock.advance(174)
    for (let channel = 0; channel < 2; channel++)
      assert.deepEqual(output[channel], Array.from(expected.data[channel]!.slice(0, 8352), value => 0 + value))
    release()
    assert.equal(await seeking, String(loopStart))
    armed = false
    assert.deepEqual(delivered.slice(0, 7), [4030464, 4034560, 4038656, 4042752, 4046848, 4050944, 4055040])
    t.diagnostic(JSON.stringify({ held: 4042752, previousFrames: 8352, delivered }))
    assert.equal(await session.evaluate('longMusic.lateCount'), '0')
    await take(loopStart, 210, true)
    assert.equal(await session.evaluate('longMusic.status+":"+longMusic.looping'), 'play:0')
    assert.equal(await session.evaluate('longMusic.labels.join(",")'), 'late,late,late')
    assert.equal(await session.evaluate('longMusic.lateCount'), '3', 'Only the exact authored name advances the story hook')
    await session.evaluate('(longMusic.stop(),longMusic.play(),longSeek(2304000),0)'); await take(48 * rate, 4)
    assert.equal(await session.evaluate('longMusic.lateCount'), '3', 'Stop and seeking before the phrase do not deliver future labels')
    // Cold decoder, only 37 frames before the cut. No page settlement
    // helper or timer turn between the public seek and the entire burst.
    assert.equal(await session.evaluate('(longStart(true),longSeek(4127963))'), String(loopEnd - 37))
    output.forEach(channel => { channel.length = 0 })
    clock.advance(475); await session.idle()
    for (let channel = 0; channel < 2; channel++) {
      const reference: Float32Array = expected.data[channel]!
      assert.deepEqual(output[channel], Array.from({ length: 22800 }, (_, i) =>
        0 + reference[i < 37 ? loopEnd - 37 + i : loopStart + i - 37]!))
    }
    assert.equal(await session.evaluate('longMusic.samplePosition'), String(loopStart + 22800 - 37))
    assert.equal(await session.evaluate('longMusic.lateCount'), '4')
    await session.evaluate('invalidate longMusic')
    assert.deepEqual(audio.mixer.inspectStreams(), { voices: 0, bytes: 0, pending: 0, reservedBytes: 0 })
  } catch (error) { failures.push(error) }
  release()
  if (seeking) await seeking.catch(() => {})
  try { await session.stop(); assert.equal(clock.tasks.size, 0); assert(Object.values(session.inspectOwnership()).every((count) => count === 0)) }
  catch (error) { failures.push(error) }
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, 'Long Ogg game playback or cleanup failed', { cause: failures[0] })
})
