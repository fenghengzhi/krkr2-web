import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { loopHalfRate, loopPhrase, waveLoopResamplingFiles, waveLoopResamplingSource } from '../helpers/wave-loop-resampling.ts'

const variant = process.env.KRKR_WAVE_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected Wave kernel')
const createRuntime = await loadHeadlessRuntime(variant)
const game = (binary: boolean) => ({ ...waveLoopResamplingFiles(), 'resample.tjs': waveLoopResamplingSource,
  'startup.tjs': binary ? 'Scripts.compileStorage("resample.tjs","savedata/resample.cjs",false,true,false);Scripts.execStorage("savedata/resample.cjs");'
    : 'Scripts.execStorage("resample.tjs");' })

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: normal game music joins whole-song and streamed SLI phrases before device resampling`, { timeout: 60000 }, async () => {
    const clock = new AudioClock(), output: number[][] = [[], []], failures: unknown[] = [],
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
        (l, r) => { output[0]!.push(...l); output[1]!.push(...r) }, 2000),
      { session } = await headless(game(binary), { audio, createRuntime, now: () => clock.now, schedule: clock.schedule }),
      expected = Array.from({ length: 80 }, (_, frame) => loopHalfRate[frame % 8]!),
      take = async (ms: number, left: number[]) => {
        await settleAudioPages(audio); output.forEach((plane) => { plane.length = 0 })
        clock.advance(ms); await session.idle()
        assert.deepEqual(output, [left, left.map((value) => value ? -value / 2 : 0)])
      }
    try {
      await session.start()
      for (const whole of [true, false]) {
        assert.equal(await session.evaluate(`resampleStart(${whole})`), 'play')
        await take(40, expected)
        assert.equal(await session.evaluate('resampleMusic.status'), 'play')
        if (!whole) assert.equal(await session.evaluate('resampleMusic.marks'), '10')
        await session.evaluate('(resampleMusic.paused=true,0)')
        const position = await session.evaluate('resampleMusic.samplePosition'), labels = await session.evaluate('resampleMusic.marks')
        await take(20, [])
        assert.equal(await session.evaluate('resampleMusic.samplePosition'), position)
        assert.equal(await session.evaluate('resampleMusic.marks'), labels)
        await session.evaluate('(resampleMusic.paused=false,0)'); await take(40, expected)
        if (!whole) assert.equal(await session.evaluate('resampleMusic.marks'), '20')
        await session.evaluate('resampleMusic.stop()'); await take(20, [])
        assert.equal(await session.evaluate('resampleMusic.status'), 'stop')
      }
      await session.evaluate('resampleStart(true)'); await take(40, expected)
      await session.evaluate('(resampleMusic.looping=false,0)'); await take(20, Array<number>(40).fill(0))
      assert.equal(await session.evaluate('resampleMusic.status+":"+resampleMusic.samplePosition'), 'stop:0')
      await session.evaluate('invalidate resampleMusic'); assert.equal(audio.inspect().voices, 0)
      assert.deepEqual(audio.mixer.inspectStreams(), { voices: 0, bytes: 0, pending: 0, reservedBytes: 0 })
    } catch (error) { failures.push(error) }
    try { await session.stop(); assert.equal(clock.tasks.size, 0)
      assert(Object.values(session.inspectOwnership()).every((count) => count === 0)) }
    catch (error) { failures.push(error) }
    if (failures.length) throw new AggregateError(failures, 'WAVE loop resampling or cleanup failed', { cause: failures[0] })
  })

for (const binary of [false, true]) for (const rate of [44100, 48000])
  test(`${variant}/${binary ? 'bytecode' : 'source'}/${rate}: music cues stay on the audible side of a rate change and pause`,
    { timeout: 60000 }, async () => {
      const clock = new AudioClock(), left: number[] = [], right: number[] = []
      const audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
        (l, r) => { left.push(...l); right.push(...r) }, rate)
      const { session } = await headless(game(binary), { audio, createRuntime, now: () => clock.now, schedule: clock.schedule })
      const read = () => session.evaluate('resampleMusic.samplePosition+"|"+resampleMusic.marks+"|"+resampleMusic.paused')
      const play = async (start: number, frequency: number, state: string) => {
        left.length = right.length = 0
        await settleAudioPages(audio)
        clock.advance(20)
        await session.idle()
        assert.equal(left.length, rate / 50)
        assert.equal(right.length, left.length)
        for (let i = 0; i < left.length; i++) {
          const index = (start + Math.floor(i * frequency / rate)) % 4, part = (i * frequency % rate) / rate
          const expected = loopPhrase[index]! * (1 - part) + loopPhrase[(index + 1) % 4]! * part
          assert(Math.abs(left[i]! - expected) < 1e-7 && Math.abs(right[i]! + expected / 2) < 1e-7,
            `${frequency} Hz, output frame ${i}`)
        }
        assert.equal(await read(), state)
      }
      try {
        await session.start()
        assert.equal(await session.evaluate('resampleStart(false)'), 'play')
        await session.evaluate('resampleMusic.frequency=700')
        await play(0, 700, '8190|4|0')
        await session.evaluate('(resampleMusic.paused=true,resampleMusic.frequency=900,0)')
        left.length = right.length = 0
        clock.advance(20)
        await session.idle()
        assert.equal(left.length + right.length, 0)
        assert.equal(await read(), '8190|4|1')
        await session.evaluate('resampleMusic.paused=false')
        // The 8th phrase ends exactly here. The 9th callback belongs
        // to the first device sample after restoring the native rate.
        await play(2, 900, '8188|8|0')
        await session.evaluate('resampleMusic.frequency=0')
        await play(0, 1000, '8188|13|0')
        await session.evaluate('invalidate resampleMusic')
        assert.equal(audio.inspect().voices, 0)
      } finally {
        await session.stop()
        assert.equal(clock.tasks.size, 0)
        assert(Object.values(session.inspectOwnership()).every(count => count === 0))
      }
    })
