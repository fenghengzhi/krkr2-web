import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { AudioClock } from '../helpers/audio.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { concertFiles } from '../helpers/midi-concert.ts'

const variant = process.env.KRKR_WAVE_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown MIDI runtime')
const createRuntime = await loadHeadlessRuntime(variant)

// Program 16 has three odd partials. Use absolute time, independent
// attack gains and carrier phases for the two score parts and live key.
function tone(age: number, rate: number, hz: number, strike: number): number {
  if (age < 0) return 0
  const phase = 2 * Math.PI * hz * (age + 1 / rate)
  const carrier = Math.sin(phase) + .33 * Math.sin(3 * phase) + .2 * Math.sin(5 * phase)
  return carrier * Math.min(1, age / .005) * .15 * (strike / 65535) ** 2
}

for (const binary of [false, true]) for (const devices of [[44100, 48000], [48000, 44100]])
  test(`${variant}/${binary ? 'bytecode' : 'source'}: high-polyphony music, live keys and a saved position across ${devices.join('/')} Hz`,
    { timeout: 60000 }, async () => {
      const files = concertFiles(binary), saveStore = new MemorySaveStore()
      let saved: Uint8Array | undefined
      for (const [visit, rate] of devices.entries()) {
        const clock = new AudioClock(), left: number[] = [], right: number[] = []
        const audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
          (l, r) => { left.push(...l); right.push(...r) }, rate)
        const { session } = await headless(files, { createRuntime, audio, saveStore,
          now: () => clock.now, schedule: clock.schedule })
        const slot = () => session.exportSaves().find(item => item.path === 'savedata/concert.kdt')?.bytes
        const listen = async (start: number, key: boolean) => {
          left.length = right.length = 0
          clock.advance(200)
          await session.idle()
          assert.equal(left.length, rate / 5)
          assert.equal(right.length, rate / 5)
          let error = 0
          for (let i = 0; i < left.length; i++) {
            const time = start + i / rate
            const a = tone(time, rate, 440, 32768), b = tone(time - .037, rate, 880, 51492)
            const c = key ? tone(i / rate, rate, 220, 16384) : 0
            const l = a + b * Math.sin(Math.PI / 508) + c, r = b * Math.cos(Math.PI / 508)
            error = Math.max(error, Math.abs(l - left[i]!), Math.abs(r - right[i]!))
          }
          assert(error < 1e-7, `${rate} Hz, ${start} s, stereo error ${error}`)
        }
        try {
          await session.start()
          if (!visit) {
            assert.equal(await session.evaluate('concertStart()'), 'play')
            await listen(0, false)
            await session.evaluate('concertPlayKey()')
            await listen(.2, true)
            assert.equal(audio.inspect().liveMidiNotes, 1)
            await session.evaluate('concertLiftKey()')
            assert.equal(audio.inspect().liveMidiNotes, 0)
            assert.equal(await session.evaluate('concertSave()'), '17640')
            saved = slot()?.slice()
            assert(saved?.length)
          } else {
            assert.deepEqual(slot(), saved)
            assert.equal(await session.evaluate('concertLoad()'), 'concert.mid|17640|play')
            await listen(.4, false)
            assert.equal(await session.evaluate('concert.samplePosition'), '26460')
            assert.deepEqual(slot(), saved)
          }
          await session.evaluate('invalidate concert')
          assert.equal(audio.inspect().voices, 0)
        } finally {
          await session.stop()
          assert.equal(clock.tasks.size, 0)
          assert.equal(session.snapshot().handles, 0)
          assert(Object.values(session.inspectOwnership()).every(count => count === 0))
        }
      }
    })
