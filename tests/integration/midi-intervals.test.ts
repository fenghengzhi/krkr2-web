import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { AudioClock } from '../helpers/audio.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { midiIntervalFiles } from '../helpers/midi-intervals.ts'

const variant = process.env.KRKR_WAVE_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected MIDI kernel')
const createRuntime = await loadHeadlessRuntime(variant)

for (const binary of [false, true]) for (const devices of [[44100, 48000], [48000, 44100]]) {
  test(variant + '/' + (binary ? 'bytecode' : 'source') + ' restores an offset MIDI pair across ' + devices.join(' to '),
    { timeout: 60000 }, async () => {
      const files = midiIntervalFiles(binary), saveStore = new MemorySaveStore()
      let original: Uint8Array | undefined
      for (const [visit, rate] of devices.entries()) {
        const left: number[] = [], right: number[] = [], clock = new AudioClock()
        const audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
          (l, r) => { left.push(...l); right.push(...r) }, rate)
        const { session } = await headless(files, { audio, createRuntime, saveStore,
          now: () => clock.now, schedule: clock.schedule })
        const save = () => session.exportSaves().find(entry => entry.path === 'savedata/ensemble.kdt')?.bytes
        const take = async () => {
          left.length = right.length = 0
          clock.advance(200)
          await session.idle()
          assert.equal(left.length, rate / 5)
          assert.equal(right.length, rate / 5)
          assert(left.some(sample => Math.abs(sample) > .02))
        }
        try {
          await session.start()
          if (!visit) {
            assert.equal(await session.evaluate('bandStart(false)'), 'play')
            await take()
            assert(right.some(sample => Math.abs(sample) > .04))
            assert.equal(await session.evaluate('bandStart(true)'), 'play')
          } else {
            assert.deepEqual(save(), original)
            assert.equal(await session.evaluate('bandRestore()'), 'offset.mid|8820|play')
          }
          await take()
          // The right A4 pair cancels after attack. A distinct C4 must
          // still be at its original phase on the left after switching DACs.
          let error = 0
          for (let i = 0; i < left.length; i++) {
            const time = visit / 5 + i / rate
            if (time < .01) continue
            const p = 2 * Math.PI * 261.6255653005986 * (time + 1 / rate)
            const expected = (Math.sin(p) + .33 * Math.sin(3 * p) + .2 * Math.sin(5 * p)) *
              .15 * (51492 / 65535) ** 2 * (100 / 127) ** 2
            error = Math.max(error, Math.abs(left[i]! - expected), Math.abs(right[i]!))
          }
          assert(error < 1e-7, `stereo error ${error} on visit ${visit}`)
          if (!visit) {
            assert.equal(await session.evaluate('bandSave()'), '8820')
            original = save()?.slice()
            assert(original?.length)
          } else {
            assert.equal(await session.evaluate('bandMusic.samplePosition'), '17640')
            assert.deepEqual(save(), original)
          }
          await session.evaluate('invalidate bandMusic')
          assert.equal(audio.inspect().voices, 0)
        } finally {
          await session.stop()
          assert.equal(clock.tasks.size, 0)
          assert.equal(session.snapshot().handles, 0)
          assert(Object.values(session.inspectOwnership()).every(count => count === 0))
        }
      }
    })
}
