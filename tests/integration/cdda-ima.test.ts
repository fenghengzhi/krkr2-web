import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { adpcmCodecs, adpcmGame, adpcmReference } from '../helpers/cdda-ima.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { headless } from '../helpers/headless.ts'

for (const codec of adpcmCodecs) for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: CDDA game buttons play, seek, pause and loop ${codec} WAVE against independent PCM`, { timeout: 60000 }, async () => {
    const { files, decoded, record } = adpcmReference(codec), clock = new AudioClock(), output: number[][] = [[], []],
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (left, right) => {
        output[0]!.push(...left); output[1]!.push(...right)
      }, 44100), { session } = await headless(adpcmGame(codec, binary, files), { audio, now: () => clock.now, schedule: clock.schedule })
    const clear = () => { for (const plane of output) plane.length = 0 }
    try {
      await session.start()
      const id = Number(await session.evaluate('imaWindow.__windowId'))
      const click = async (action: number) => {
        const x = (action - 1) % 3 * 106 + 50, y = action <= 3 ? 28 : 88
        await session.input({ type: 'down', windowId: id, x, y, button: 0, shift: 8, clicks: 0 })
        await session.input({ type: 'up', windowId: id, x, y, button: 0, shift: 0, clicks: 1 }); await session.idle()
      }
      for (const track of [2, 1, 3]) {
        const item = record.variants.find(v => v.name === (track === 3 ? 'mono.wav' : 'stereo-tail.wav'))!,
          raw = decoded.get(item.name)!, start = track === 2 ? 88200 : 0,
          length = track === 2 ? item.frames - start : 88200
        const compare = (position: number, looping = true) => {
          for (const [channel, plane] of output.entries()) {
            assert.equal(plane.length, 882)
            for (let frame = 0; frame < plane.length; frame++) {
              const relative = position + frame, sample = looping ? relative % length : relative,
                expected = sample >= length ? 0 : raw.readInt16LE(((start + sample) * item.channels + channel % item.channels) * 2) / 32768
              assert.equal(plane[frame], expected, `${track}: ${relative}/${channel}`)
            }
          }
        }
        await click(track); await settleAudioPages(audio)
        assert.equal(await session.evaluate('imaMusic.status+":"+imaMusic.channels+":"+imaMusic.bits'), `play:${item.channels}:16`)
        assert.equal(Number(await session.evaluate('imaMusic.totalTime')), Math.floor(length * 1000 / 44100))
        clear(); clock.advance(20); await session.idle(); compare(0)
        await click(4)
        const paused = Number(await session.evaluate('imaMusic.samplePosition'))
        clear(); clock.advance(20); await session.idle()
        assert.deepEqual(output, [[], []], 'paused headless device has no scheduled render work')
        assert.equal(Number(await session.evaluate('imaMusic.samplePosition')), paused)
        await click(4)
        clear(); clock.advance(20); await session.idle(); compare(paused)
        await click(5); await settleAudioPages(audio)
        clear(); clock.advance(20); await session.idle(); compare(44100)
        await session.evaluate(`imaMusic.samplePosition=${length - 441}`); await settleAudioPages(audio)
        clear(); clock.advance(20); await session.idle(); compare(length - 441)
        // Console evaluation accepts one expression. Make both writes explicit
        // and observe the actual position before rendering the last half-page.
        await session.evaluate('imaMusic.looping=false')
        await session.evaluate(`imaMusic.samplePosition=${length - 441}`); await settleAudioPages(audio)
        assert.equal(await session.evaluate('[int(imaMusic.looping),imaMusic.samplePosition].join("|")'), '0|' + (length - 441))
        clear(); clock.advance(20); await session.idle(); compare(length - 441, false)
        assert.equal(await session.evaluate('imaMusic.status'), 'stop')
        await click(6)
      }
      await session.evaluate('imaMusic.open("stereo.wav")')
      assert.equal(Number(await session.evaluate('imaMusic.totalTime')),
        Math.floor(record.variants.find(v => v.name === 'stereo.wav')!.frames * 1000 / 44100))
      if (binary) assert.equal(Buffer.from(session.exportSaves().find(file => file.path.endsWith('/ima.cjs'))!.bytes).toString('ascii', 0, 4), 'TJS2')
    } finally {
      await session.stop()
      assert.equal(clock.tasks.size, 0)
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    }
  })
