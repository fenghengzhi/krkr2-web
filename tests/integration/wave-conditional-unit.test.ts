import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { createHeadlessRuntime, headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { conditionalFiles, conditionalSource } from '../helpers/wave-conditional-unit.ts'
import { concertFiles, concertScript, queuedRouteFiles } from '../helpers/wave-queued-route.ts'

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

for (const binary of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}: save the next queued chorus at the cut and restore the music and caller in a new VM`,
    { timeout: 60000 }, async () => {
      const saveStore = new MemorySaveStore()
      const files = { ...queuedRouteFiles(), ...concertFiles, 'concert.tjs': concertScript, 'startup.tjs': binary
        ? 'Scripts.compileStorage("concert.tjs","savedata/concert.cjs",false,true,false);Scripts.execStorage("savedata/concert.cjs");'
        : 'Scripts.execStorage("concert.tjs");' }
      let saved: Uint8Array | undefined
      for (const resume of [false, true]) {
        const clock = new AudioClock(), left: number[] = [], right: number[] = [], errors: unknown[] = []
        const audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
          (l, r) => { left.push(...l); right.push(...r) }, 8000)
        const { session } = await headless(files, { createRuntime, audio, saveStore, now: () => clock.now, schedule: clock.schedule })
        const slot = () => session.exportSaves().find(file => file.path === 'savedata/concert.kdt')?.bytes
        const hear = async (sample: number, state: string) => {
          await settleAudioPages(audio)
          left.length = right.length = 0
          clock.advance(125)
          await session.idle()
          assert.deepEqual(left, Array(1000).fill(sample))
          assert.deepEqual(right, Array(1000).fill(sample ? -sample / 2 : 0))
          assert.equal(await session.evaluate('concertState()'), 'stage.ks|1|' + state)
        }
        try {
          await session.start()
          if (binary) assert.equal(Buffer.from(session.exportSaves().find(file => file.path === 'savedata/concert.cjs')!.bytes)
            .toString('ascii', 0, 4), 'TJS2')
          assert.equal(await session.evaluate(`concertStart(${resume})`), resume
            ? 'stage.ks|1|2048|256|1|0|' : 'stage.ks|1|0|0|1|0|')
          if (!resume) {
            await hear(.125, '2048|256|1|0|intro')
            assert.equal(await session.evaluate('concertSave()'), 'stage.ks|1|2048|256|1|1|intro')
            saved = slot()?.slice()
            assert(saved)
            assert.equal(Buffer.from(saved).toString('ascii', 0, 8), 'KBAD100\0')
            // The background decoder can fill the secondary queue while
            // paused. Neither the chorus nor its cue has been heard yet.
            await hear(0, '2048|256|1|1|intro')
            await session.evaluate('concert.paused=false')
            await hear(.5, '0|0|1|0|intro,chorus')
            assert.equal(await session.evaluate('concertReturn()'), 'exit|LOBBY|0|intro,chorus')
          } else {
            await hear(.5, '0|0|1|0|chorus')
            // The saved flag affects the next traversal, after the
            // already selected phrase. The alternate cue must wait too.
            await hear(.125, '1000|125|1|0|chorus,intro')
            await hear(.25, '2000|250|1|0|chorus,intro,alternate')
            assert.equal(await session.evaluate('concertReturn()'), 'exit|LOBBY|0|chorus,intro,alternate')
          }
          assert.deepEqual(slot(), saved)
          assert.equal(audio.inspect().voices, 0)
          assert.deepEqual(audio.mixer.inspectStreams(), { voices: 0, bytes: 0, pending: 0, reservedBytes: 0 })
        } catch (error) { errors.push(error) }
        try {
          await session.stop()
          assert.equal(clock.tasks.size, 0)
          assert(Object.values(session.inspectOwnership()).every(count => count === 0))
        } catch (error) { errors.push(error) }
        if (errors.length === 1) throw errors[0]
        if (errors.length) throw new AggregateError(errors, 'Concert playback or shutdown failed', { cause: errors[0] })
      }
    })
