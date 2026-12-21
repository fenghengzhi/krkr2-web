import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { decodeWav } from '../../src/formats/audio/wav.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { headless } from '../helpers/headless.ts'
import { overtureFiles, overtureSource } from '../helpers/wave-buffers.ts'

for (const binary of [false, true]) for (const row of [
  { l1: '0xfa', l2: '4294967546', units: 2, ahead: 2, jump: 2200, labels: 'dusk,moon' },
  { l1: '4294967671', l2: '1', units: 3, ahead: 2, jump: 3200, labels: 'dawn,moon' },
  { l1: '-1', l2: '600000', units: 4, ahead: undefined, jump: 4000, labels: 'dawn,sun' },
]) test(`${binary ? 'compiled' : 'source'}: ${row.units} queued Wave units select the overture and survive seeks and new voices`,
  { timeout: 60000 }, async () => {
    const files = overtureFiles(), music = decodeWav(files['overture.wav'])!, clock = new AudioClock(),
      output: number[][] = [[], []], audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
        (left, right) => { output[0]!.push(...left); output[1]!.push(...right) }, 8000),
      { session } = await headless({ ...files, 'overture.tjs': overtureSource, 'startup.tjs': binary
        ? 'Scripts.compileStorage("overture.tjs","savedata/overture.cjs",false,true,false);Scripts.execStorage("savedata/overture.cjs");'
        : 'Scripts.execStorage("overture.tjs");' }, { audio, now: () => clock.now, schedule: clock.schedule }),
      listen = async (jump = row.jump, labels = row.labels) => {
        output.forEach(plane => { plane.length = 0 })
        await settleAudioPages(audio)
        clock.advance(480); await session.idle()
        for (const [index, plane] of music.data.entries()) {
          const expected = Array.from({ length: 3840 }, (_, frame) => plane[frame < jump ? frame : frame + 4000])
          assert.deepEqual(output[index], expected)
        }
        assert.equal(await session.evaluate('overture.heard.join(",")'), labels)
        assert.equal(await session.evaluate('overture.samplePosition'), jump < 3840 ? '7840' : '3840')
      }
    try {
      await session.start()
      await session.evaluate(`(System.setArgument("-wsl1len","${row.l1}"),System.setArgument("-wsl2len","${row.l2}"),0)`)
      for (const attempt of [0, 1]) {
        if (attempt) await session.evaluate('(System.setArgument("-wsl1len","1000"),System.setArgument("-wsl2len","1000"),0)')
        assert.equal(await session.evaluate('overturePrepare()'), `play|1|0|0|${row.units}`)
        const snapshot = audio.mixer.snapshot(attempt + 1)
        assert.equal(snapshot.waveL2Units, row.ahead)
        assert.equal(snapshot.waveL1Units, row.units === 4 ? undefined : row.units)
        assert.equal(audio.inspect().voices, 1)
        await session.evaluate('overture.paused=false')
        await listen()
        assert.equal(await session.evaluate('overtureSeek()'), `0|0|${row.units}`)
        await listen()
      }
      // A chapter choice made after a sustained pause cannot change either
      // phrase already decoded by the background queue. No label may fire
      // or move the audible clock while its samples are only buffered.
      assert.equal(await session.evaluate('overturePrepare(true)'), `play|1|0|0|${row.units}`)
      output.forEach(plane => { plane.length = 0 })
      const extra = row.ahead ?? 8
      for (let i = 1; i <= extra; i++) {
        await settleAudioPages(audio)
        // With a 375 ms L1 the script may inspect flag 1 on either
        // side of the very next device frame. Keep the other layouts
        // advancing whole decode units as before.
        if (row.units === 3) {
          clock.advance(124.875)
          await session.idle()
          assert.equal(await session.evaluate('overtureRead()'), `play|1|0|0|${row.units + i - 1}`)
          assert.equal(output[0]!.length, 1000 * i - 1)
          clock.advance(.125)
        } else clock.advance(125)
        await session.idle()
        assert.equal(await session.evaluate('overtureRead()'), `play|1|0|0|${row.units + i}`)
      }
      assert.equal(audio.mixer.hasClockWork, false)
      for (const plane of output) {
        assert.equal(plane.length, extra * 1000)
        assert(plane.every(sample => sample === 0))
      }
      await session.evaluate('(overture.flags[0]=1,overture.paused=false,0)')
      await listen(4000, 'dawn,sun')
      await session.evaluate('overtureClose()')
      assert.equal(audio.inspect().voices, 0)
      assert.equal(audio.mixer.inspectStreams().reservedBytes, 0)
    } finally {
      await session.stop()
      assert.equal(clock.tasks.size, 0)
      assert(Object.values(session.inspectOwnership()).every(count => count === 0))
    }
  })
