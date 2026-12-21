import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { headless } from '../helpers/headless.ts'
import { flacAlbum, flacAlbumGame, flacGame, flacReference } from '../helpers/cdda-flac.ts'
import { concertGame, flacSpeakers, speakerFrames, speakerGap, speakerRate } from '../helpers/flac-speakers.ts'

for (const binary of [false, true]) test(`${binary ? 'bytecode' : 'source'}: CUE FLAC buttons play exact indexed stereo, seek, pause and loop`, { timeout: 180000 }, async () => {
  const reference = flacReference(), clock = new AudioClock(), output: number[][] = [[], []], failures: unknown[] = [],
    audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (left, right) => {
      output[0]!.push(...left); output[1]!.push(...right)
    }, 44100), { session } = await headless(flacGame(binary, reference.files), {
      audio, now: () => clock.now, schedule: clock.schedule,
    })
  try {
    await session.start()
    const windowId = Number(await session.evaluate('flacWindow.__windowId')),
      click = async (x: number) => {
        await session.input({ type: 'down', windowId, x, y: 30, button: 0, shift: 8, clicks: 0 })
        await session.input({ type: 'up', windowId, x, y: 30, button: 0, shift: 0, clicks: 1 })
        await session.idle()
      }
    for (const track of [1, 2, 3]) {
      await click(40)
      const variant = reference.manifest.variants.find((item) => item.name === (track === 3 ? 'second' : 'first'))!,
        start = track === 2 ? 2116800 : 0, length = track === 1 ? 2116800 : variant.frames - start,
        take = async (position: number, options: { settle?: boolean; milliseconds?: number } = {}) => {
          if (options.settle !== false) await settleAudioPages(audio)
          output.forEach((plane) => { plane.length = 0 })
          const milliseconds = options.milliseconds ?? 20, frames = milliseconds * 44100 / 1000
          clock.advance(milliseconds); await session.idle()
          for (let channel = 0; channel < 2; channel++) {
            assert.equal(output[channel]!.length, frames)
            for (let frame = 0; frame < frames; frame++) {
              const absolute = start + (position + frame) % length,
                window = variant.windows.find((entry) => absolute >= entry.start && absolute < entry.start + entry.frames)
              assert(window, `Independent reference covers track ${track}, frame ${absolute}`)
              assert.equal(output[channel]![frame], reference.windows.get(window.file)![channel]![absolute - window.start],
                `track ${track}, frame ${absolute}, channel ${channel}`)
            }
          }
        }
      assert.equal(await session.evaluate('[flacTrack,flacMusic.status,flacMusic.totalTime,flacMusic.channels,flacMusic.bits].join("|")'),
        `${track}|play|${track === 1 ? 48000 : track === 2 ? 48003 : 6001}|2|32`)
      await take(0)
      await click(120)
      const seek = track === 3 ? 132300 : 1764000
      assert.equal(await session.evaluate('flacMusic.samplePosition'), String(seek))
      await take(seek, { settle: false, milliseconds: 100 })
      await click(200)
      const paused = await session.evaluate('flacMusic.samplePosition')
      output.forEach((plane) => { plane.length = 0 }); clock.advance(100); await session.idle()
      assert.deepEqual(output, [[], []]); assert.equal(await session.evaluate('flacMusic.samplePosition'), paused)
      await click(200); await take(seek + 4410)
      await session.evaluate(`(flacMusic.samplePosition=${length - 441},0)`)
      await take(length - 441)
      assert.equal(await session.evaluate('flacMusic.samplePosition'), '441')
      await click(360)
      assert.equal(await session.evaluate('[flacMusic.status,flacMusic.samplePosition].join("|")'), 'stop|0')
      output.forEach((plane) => { plane.length = 0 }); clock.advance(20); await session.idle()
      assert.deepEqual(output, [[], []])
      await session.evaluate('flacMusic.play()'); await take(0)
      await session.evaluate('flacMusic.stop()')
    }
    if (binary) assert.equal(Buffer.from(session.exportSaves().find((file) => file.path.endsWith('/flac.cjs'))!.bytes).toString('ascii', 0, 4), 'TJS2')
    await session.evaluate('invalidate flacMusic'); await session.idle()
    assert.deepEqual(audio.mixer.inspectStreams(), { voices: 0, bytes: 0, pending: 0, reservedBytes: 0 })
  } catch (error) { failures.push(error) }
  try { await session.stop(); assert.equal(clock.tasks.size, 0)
    assert(Object.values(session.inspectOwnership()).every((count) => count === 0)) }
  catch (error) { failures.push(error) }
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, 'CUE FLAC game playback or cleanup failed', { cause: failures[0] })
})

for (const binary of [false, true]) test((binary ? 'bytecode' : 'source') + ' a FLAC CD can be changed, ejected and restored while a song is live',
  { timeout: 120000 }, async () => {
    const { bytes, sheet, windows } = flacAlbum(), clock = new AudioClock(), output: number[][] = [[], []]
    const audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (left, right) => {
      output[0]!.push(...left); output[1]!.push(...right)
    }, 44100)
    const name = 'album.flac', { session } = await headless({ ...flacAlbumGame(binary), [name]: bytes }, {
      cddaDiscs: [{ drive: 'D', cue: name, volumeLabel: 'CONCERT' }],
      audio, now: () => clock.now, schedule: clock.schedule,
    })
    const insert = (data: Uint8Array) => session.changeDisc({ kind: 'insert', drive: 'D', cue: name }, async () => [
      { name, size: data.length, read: async () => data.slice() },
    ])
    const take = async (key: string, offset: number) => {
      await settleAudioPages(audio)
      for (const plane of output) plane.length = 0
      clock.advance(20)
      await session.idle()
      for (let channel = 0; channel < 2; channel++) {
        const reference = windows.get(key)![channel]!
        assert.equal(output[channel]!.length, 882)
        assert.deepEqual(output[channel], [...reference.slice(offset, offset + 882)])
      }
    }
    try {
      await session.start()
      assert.equal(await session.evaluate('Storages.searchCD("CONCERT")'), 'D')
      assert.equal(await session.evaluate('flacChoose(1)'), '1:1:play:31920')
      await take('first', 0)
      // A failed swap cannot revoke the currently borrowed stream.
      const malformed = Buffer.from(bytes)
      malformed[sheet.offset + 136] = 0
      await assert.rejects(insert(malformed), /CD-DA/)
      assert.equal(await session.evaluate('flacMusic.status'), 'play')
      await take('first', 882)
      // Same filename, different valid table. Number the replacement
      // pressing from track 7 without shifting the stored samples.
      const replacement = Buffer.from(bytes)
      replacement[sheet.offset + 396 + 8] = 7
      replacement[sheet.offset + 456 + 8] = 8
      replacement[sheet.offset + 528 + 8] = 9
      await insert(replacement)
      await session.idle()
      assert.equal(await session.evaluate('flacMusic.status'), 'unload')
      assert.equal(await session.evaluate('Storages.searchCD("CONCERT")'), '')
      assert.equal(await session.evaluate('Storages.searchCD("Audio CD")'), 'D')
      assert.equal(await session.evaluate('flacChoose(7)'), '2:7:play:31920')
      await take('first', 0)
      await session.changeDisc({ kind: 'eject', drive: 'D' })
      await session.idle()
      assert.equal(await session.evaluate('flacMusic.status'), 'unload')
      assert.equal(await session.evaluate('Storages.searchCD("Audio CD")'), '')
      await session.changeDisc({ kind: 'reset', drive: 'D' })
      assert.equal(await session.evaluate('Storages.searchCD("CONCERT")'), 'D')
      assert.equal(await session.evaluate('flacChoose(3)'), '3:3:play:32000')
      await take('third', 0)
      await session.evaluate('(flacMusic.samplePosition=32*44100-441,0)')
      await settleAudioPages(audio)
      for (const plane of output) plane.length = 0
      clock.advance(20); await session.idle()
      for (let side = 0; side < 2; side++)
        assert.deepEqual(output[side], [...windows.get('tail')![side]!.slice(-441), ...windows.get('third')![side]!.slice(0, 441)])
      assert.equal(await session.evaluate('flacMusic.samplePosition'), '441')
    } finally {
      await session.stop()
      assert.equal(clock.tasks.size, 0)
      assert.deepEqual(audio.mixer.inspectStreams(), { voices: 0, bytes: 0, pending: 0, reservedBytes: 0 })
    }
  })

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: a concert bookmark inside the next file restores the same speakers and cue`,
  { timeout: 90000 }, async () => {
    const reference = flacSpeakers(), saveStore = new MemorySaveStore(), saved = speakerFrames + 12345
    for (const restore of [false, true]) {
      const clock = new AudioClock(), output: number[][] = [[], []]
      const audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (l, r) => {
        output[0]!.push(...l); output[1]!.push(...r)
      }, speakerRate)
      const { session, logs } = await headless(concertGame(binary, reference.files), {
        audio, saveStore, now: () => clock.now, schedule: clock.schedule,
      })
      try {
        await session.start()
        const windowId = Number(await session.evaluate('win.__windowId'))
        const click = async (x: number) => {
          await session.input({ type: 'down', windowId, x, y: 32, button: 0, shift: 8, clicks: 0 })
          await session.input({ type: 'up', windowId, x, y: 32, button: 0, shift: 0, clicks: 1 })
          await session.idle()
        }
        const hear = async (track: number, position: number) => {
          await settleAudioPages(audio)
          const duration = track === 1 ? speakerFrames + speakerGap : speakerFrames
          output.forEach(plane => { plane.length = 0 })
          clock.advance(20)
          await session.idle()
          for (const [side, samples] of output.entries())
            assert.deepEqual(samples, Array.from({ length: 882 }, (_, i) =>
              reference.sample(track, side, (position + i) % duration)), track + ' from ' + position)
          assert.equal(await session.evaluate('sound.samplePosition'), String((position + 882) % duration))
        }
        if (!restore) {
          await click(40)
          assert(logs.includes('concert:1:0:play'))
          await hear(1, 0)
          // Cross from the first FILE to the recorded pregap in a single
          // device callback, including the last sample before the cut.
          await session.evaluate('(sound.samplePosition=529200-437,0)')
          await hear(1, speakerFrames - 437)
          await click(120)
          assert(logs.includes('concert-saved:' + saved))
          assert(session.exportSaves().some(file => file.path === 'savedata/concert.ksd' && file.bytes.length > 0))
        } else {
          assert(logs.includes('concert:1:' + saved + ':play'))
          await hear(1, saved)
          await session.evaluate('(sound.samplePosition=793800-413,0)')
          await hear(1, speakerFrames + speakerGap - 413)
          await click(200)
          assert(logs.includes('concert:3:0:play'))
          await hear(3, 0)
        }
      } finally {
        await session.stop()
        assert.equal(clock.tasks.size, 0)
        assert.deepEqual(audio.mixer.inspectStreams(), { voices: 0, bytes: 0, pending: 0, reservedBytes: 0 })
      }
    }
  })
