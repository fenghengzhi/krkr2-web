import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { createHeadlessRuntime, headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { conditionalFiles, conditionalSource } from '../helpers/wave-conditional-unit.ts'

const variant = process.env.KRKR_WAVE_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected Wave test runtime')
const createRuntime = variant === 'jspi' ? await loadHeadlessRuntime(variant) : createHeadlessRuntime

for (const binary of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}: a real streamed conditional BGM plays the native first phrase and restarts its branch after flag/seek controls`, { timeout: 60000 }, async () => {
    const clock = new AudioClock(), output: number[][] = [[], []], failures: unknown[] = [],
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (left, right) => {
        output[0]!.push(...left); output[1]!.push(...right)
      }, 8000), { session } = await headless({ ...conditionalFiles(), 'branch.tjs': conditionalSource,
        'startup.tjs': binary ? 'Scripts.compileStorage("branch.tjs","savedata/branch.cjs",false,true,false);Scripts.execStorage("savedata/branch.cjs");'
          : 'Scripts.execStorage("branch.tjs");' }, { audio, createRuntime, now: () => clock.now, schedule: clock.schedule }),
      prefix = [...Array(400).fill(.125), ...Array(400).fill(.25), ...Array(400).fill(.125), ...Array(400).fill(.5)],
      next = [...Array(400).fill(.125), ...Array(400).fill(.5), ...Array(400).fill(.125), ...Array(400).fill(.5)],
      take = async (milliseconds: number, expected: number[]) => {
        await settleAudioPages(audio); output.forEach((plane) => { plane.length = 0 })
        clock.advance(milliseconds); await session.idle()
        assert.deepEqual(output[0], expected); assert.deepEqual(output[1], expected.map((sample) => sample ? -sample / 2 : 0))
      }
    try {
      await session.start()
      if (binary) assert.equal(new TextDecoder().decode(session.exportSaves()
        .find((file) => file.path === 'savedata/branch.cjs')!.bytes.subarray(0, 4)), 'TJS2')
      assert.equal(await session.evaluate('branchStart()'), 'play')
      assert.equal(await session.evaluate('[branchMusic.flags[0],branchMusic.samplePosition,branchMusic.journal.count].join("|")'), '1|0|0')
      await take(200, prefix)
      assert.equal(await session.evaluate('[branchMusic.first,branchMusic.journal.join(","),branchMusic.flags[0],branchMusic.status].join("|")'), 'middle|middle,next|1|play')
      const position = await session.evaluate('branchMusic.samplePosition')
      // The conditional decoder now keeps the device clock active while
      // the paused queue has room. Every rendered stereo sample is silent.
      await session.evaluate('(branchMusic.paused=true,0)'); await take(40, Array(320).fill(0))
      assert.equal(await session.evaluate('branchMusic.samplePosition'), position)
      await session.evaluate('(branchStopRestart(0),0)'); await take(200, prefix)
      assert.equal(await session.evaluate('branchMusic.first'), 'middle')
      await session.evaluate('(branchStopRestart(1),0)'); await take(200, next)
      assert.equal(await session.evaluate('branchMusic.first'), 'next')
      await session.evaluate('(branchMusic.stop(),branchMusic.play(),0)'); await take(200, next)
      await session.evaluate('(branchMusic.stop(),branchMusic.flags.reset(),branchMusic.play(),0)'); await take(200, prefix)
      assert.equal(await session.evaluate('branchStart(true)'), 'play')
      assert.equal(await session.evaluate('[branchMusic.flags[0],branchMusic.samplePosition,branchMusic.journal.count].join("|")'), '1|0|0')
      await session.evaluate('(branchMusic.flags[0]=1,0)'); await take(40, Array(320).fill(0))
      assert.equal(await session.evaluate('[branchMusic.samplePosition,branchMusic.journal.count].join("|")'), '0|0')
      await session.evaluate('(branchMusic.paused=false,0)'); await take(200, prefix)
      assert.equal(await session.evaluate('branchMusic.journal.join(",")'), 'middle,next')
      await session.evaluate('branchScripted()')
      assert.equal(await session.evaluate('[branchMusic.flags[0],branchMusic.samplePosition,branchMusic.journal.count].join("|")'), '1|0|0')
      await take(40, Array(320).fill(0))
      await session.evaluate('(branchMusic.paused=false,0)')
      const oldPhrase = [...Array(400).fill(.125), ...Array(400).fill(.25)]
      await take(500, Array.from({ length: 5 }, () => oldPhrase).flat())
      assert.equal(await session.evaluate('branchMusic.journal.join(",")'), 'middle,middle,middle,middle,middle')
      await take(100, next.slice(0, 800))
      assert.equal(await session.evaluate('branchMusic.journal.join(",")'), 'middle,middle,middle,middle,middle,next')
      // Repeat the actual paused-seek button at controlled device times.
      // The 125 and 250 ms holds end inside a phrase, as in the hosted
      // Firefox recordings. A seek cannot finish or drop that fragment.
      for (const wait of [0, 125, 250, 1000]) {
        await session.evaluate('branchScripted()')
        if (wait) await take(wait, Array(wait * 8).fill(0))
        assert.equal(await session.evaluate('[branchMusic.samplePosition,branchMusic.journal.count].join("|")'), '0|0')
        await session.evaluate('branchRestart(0)')
        const held = Array.from({ length: wait * 8 }, (_, frame) => frame % 800 < 400 ? .125 : .5)
        await take(600 + wait, [...Array.from({ length: 5 }, () => oldPhrase).flat(), ...held, ...oldPhrase])
        const pending = held.filter((_, frame) => frame % 800 === 400).map(() => 'next')
        assert.equal(await session.evaluate('branchMusic.journal.join(",")'),
          [...Array(5).fill('middle'), ...pending, 'middle'].join(','), String(wait))
      }
      await session.evaluate('(branchStopRestart(1),0)'); await take(100, next.slice(0, 800))
      assert.equal(await session.evaluate('branchMusic.journal.join(",")'), 'next')
      await session.evaluate('(branchMusic.stop(),branchMusic.flags[0]=0,branchMusic.play(),0)')
      await take(100, oldPhrase)
      // Preserve the exact public sequence from the hosted stock observation.
      // It observed a zero public cursor and old middle label after the seek;
      // the later four-unit boundary below tests this Web queue, not native L2 size.
      // evaluate() accepts one expression. The shared game function runs
      // the whole SDK sequence, including creation after the old close.
      await session.evaluate('branchPrimeScripted()')
      assert.equal(await session.evaluate('branchMusic.flags[0]'), '0')
      const pausedState = '[branchMusic.status,branchMusic.paused,branchMusic.samplePosition,branchMusic.journal.count].join("|")'
      assert.equal(await session.evaluate(pausedState), 'play|1|0|0')
      await session.evaluate('branchMusic.samplePosition=1200')
      assert.equal(await session.evaluate(pausedState), 'play|1|0|0')
      await take(20, Array(160).fill(0))
      await session.evaluate('branchMusic.paused=false')
      assert.equal(await session.evaluate(pausedState), 'play|0|0|0')
      await take(60, [...Array(400).fill(.125), ...Array(80).fill(.25)])
      assert.equal(await session.evaluate('[branchMusic.first,branchMusic.journal.join(",")].join("|")'), 'middle|middle')
      await take(440, [...Array(320).fill(.25), ...Array.from({ length: 4 }, () => oldPhrase).flat()])
      await take(40, Array(320).fill(.5))
      assert.equal(await session.evaluate('branchMusic.journal.join(",")'), 'middle,middle,middle,middle,middle,next')
      await session.evaluate('branchQuiet()'); await take(20, Array(160).fill(0))
      assert.equal(await session.evaluate('branchMusic.status'), 'play')
      await session.evaluate('branchSeek()')
      assert.equal(await session.evaluate('[branchMusic.flags[0],branchMusic.samplePosition,branchMusic.journal.count].join("|")'), '1|0|0')
      await take(500, Array.from({ length: 5 }, () => oldPhrase).flat())
      assert.equal(await session.evaluate('branchMusic.journal.join(",")'), 'middle,middle,middle,middle,middle')
      await take(100, next.slice(0, 800))
      assert.equal(await session.evaluate('branchMusic.journal.join(",")'), 'middle,middle,middle,middle,middle,next')
      await session.evaluate('branchClose()')
      assert.equal(audio.inspect().voices, 0)
      assert.deepEqual(audio.mixer.inspectStreams(), { voices: 0, bytes: 0, pending: 0, reservedBytes: 0 })
    } catch (error) { failures.push(error) }
    try { await session.stop(); assert.equal(clock.tasks.size, 0)
      assert(Object.values(session.inspectOwnership()).every((count) => count === 0)) }
    catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Conditional music or cleanup failed', { cause: failures[0] })
  })
