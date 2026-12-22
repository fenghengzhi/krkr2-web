import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { createHeadlessRuntime, headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { smoothCycle, smoothShortCycle, smoothSamples, waveSmoothFiles, waveSmoothSource,
  crossingScores } from '../helpers/wave-smooth.ts'

const variant = process.env.KRKR_WAVE_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected Wave test runtime')
const createRuntime = variant === 'jspi' ? await loadHeadlessRuntime(variant) : createHeadlessRuntime

for (const { l2, held, route: crossingRoute, samples: crossingSamples } of crossingScores)
for (const binary of [false, true]) test(`${variant}/${binary ? 'bytecode' : 'source'}${l2 === 1000 ? '' : '/long L2'}: ordinary streamed Smooth music preserves both ramps, audible labels, pause, replay and reopen`, { timeout: 60000 }, async () => {
  const clock = new AudioClock(), left: number[] = [], right: number[] = [], failures: unknown[] = [],
    audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (l, r) => {
      left.push(...l); right.push(...r)
    }, 1000), { session } = await headless({ ...waveSmoothFiles(), 'smooth.tjs': waveSmoothSource,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("smooth.tjs","savedata/smooth.cjs",false,true,false);Scripts.execStorage("savedata/smooth.cjs");'
        : 'Scripts.execStorage("smooth.tjs");' }, { audio, createRuntime, now: () => clock.now, schedule: clock.schedule })
  const pcm = (values: readonly number[]) => {
    assert.deepEqual(left.splice(0), smoothSamples(values)); assert.deepEqual(right.splice(0), smoothSamples(values))
  }
  try {
    await session.start()
    if (binary) assert.equal(new TextDecoder().decode(session.exportSaves()
      .find((entry) => entry.path === 'savedata/smooth.cjs')!.bytes.subarray(0, 4)), 'TJS2')
    if (l2 !== 1000) await session.evaluate(`(System.setArgument("-wsl2len","${l2}"),0)`)
    await session.evaluate('(global.music=new SmoothSound(),music.open("smooth.wav"),music.samplePosition=72,music.play(),0)')
    await settleAudioPages(audio); clock.advance(20); await session.idle(); pcm(smoothCycle.slice(0, 20))
    assert.equal(await session.evaluate('[music.samplePosition,music.labelsSeen.join(","),music.filters.count].join("|" )'), '20|before,jump,after|0')
    await session.evaluate('(music.paused=true,0)'); clock.advance(40); await session.idle()
    assert.deepEqual(left, []); assert.deepEqual(right, []); assert.equal(await session.evaluate('music.samplePosition'), '20')
    await session.evaluate('(music.paused=false,0)'); clock.advance(20); await session.idle(); pcm(smoothCycle.slice(20, 40))
    assert.equal(await session.evaluate('music.samplePosition'), '40')
    await session.evaluate('(music.stop(),music.labelsSeen.clear(),music.play(),0)')
    await settleAudioPages(audio); clock.advance(20); await session.idle(); pcm(Array(20).fill(-8192))
    assert.equal(await session.evaluate('[music.samplePosition,music.labelsSeen.join(",")].join("|" )'), '20|jump,after')
    await session.evaluate('(music.open("smooth-short.wav"),music.labelsSeen.clear(),music.samplePosition=72,music.play(),0)')
    await settleAudioPages(audio); clock.advance(20); await session.idle(); pcm(smoothShortCycle.slice(0, 20))
    assert.equal(await session.evaluate('[music.samplePosition,music.flags[1],music.labelsSeen.join(",")].join("|" )'), '20|0|before,jump,after')
    await session.evaluate('(invalidate music,0)')
    assert.equal(crossingRoute.length, held + 1)
    await session.evaluate(`(global.music=crossingPrime(${crossingRoute.length}),0)`)
    const choice = '[music.flags[0],music.flags[1],music.paused,music.samplePosition,music.route].join("|")'
    const branches = '[music.flags[2],music.flags[3]].join("|")'
    assert.equal(await session.evaluate(choice), '1|4|1|125|')
    assert.equal(await session.evaluate(branches), '4|0')
    await settleAudioPages(audio)
    for (let unit = 5; unit <= held; unit++) {
      clock.advance(125); await session.idle()
      pcm(Array(125).fill(0))
      assert.equal(await session.evaluate(choice), `1|${unit}|1|125|`)
      assert.equal(await session.evaluate(branches), `4|${unit - 4}`)
    }
    assert.equal(audio.mixer.hasClockWork, false)
    await session.evaluate('crossingResume(music)')
    assert.equal(await session.evaluate(choice), `0|${held}|0|125|`)
    for (let at = 0; at < crossingRoute.length; at++) {
      clock.advance(125); await session.idle()
      pcm(crossingSamples.slice(125 * at, 125 * (at + 1)))
      assert.equal(await session.evaluate('music.route'), crossingRoute.slice(0, at + 1))
    }
    assert.equal(await session.evaluate(choice), `0|${held + 1}|0|125|${crossingRoute}`)
    assert.equal(await session.evaluate(branches), `5|${held - 4}`)
    await session.evaluate('(invalidate music,0)')
    assert.equal(audio.inspect().voices, 0)
    assert.deepEqual(audio.mixer.inspectStreams(), { voices: 0, bytes: 0, pending: 0, reservedBytes: 0 })
  } catch (error) { failures.push(error) }
  try { await session.stop(); assert.equal(clock.tasks.size, 0)
    assert(Object.values(session.inspectOwnership()).every((count) => count === 0)) }
  catch (error) { failures.push(error) }
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, 'Smooth Wave playback or cleanup failed', { cause: failures[0] })
})
