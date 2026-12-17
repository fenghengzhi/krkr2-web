import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { surroundCddaGame } from '../helpers/cdda-disc.ts'
import { headless } from '../helpers/headless.ts'

for (const binary of [false, true]) test((binary ? 'bytecode' : 'source') +
  ': a chapter CD keeps center dialogue, converts a different pregap layout, then restores the next song mask', async () => {
  const clock = new AudioClock(), left: number[] = [], right: number[] = []
  const audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
    (l, r) => { left.push(...l); right.push(...r) }, 44100)
  const { session } = await headless(surroundCddaGame(binary), { audio, now: () => clock.now, schedule: clock.schedule })
  async function hear() {
    await settleAudioPages(audio)
    left.length = right.length = 0
    clock.advance(20)
    await session.idle()
    await session.evaluate('cd.status')
    assert.equal(left.length, 882)
    assert.equal(right.length, 882)
  }
  try {
    await session.start()
    assert.equal(await session.evaluate('cdOpen("D:1")'), 'stop,1000,0,4,16')
    assert.equal(await session.evaluate('cdPlay(true)'), 'play')
    await hear()
    for (const plane of [left, right]) assert.deepEqual(plane, Array(882).fill(.25))
    assert.equal(await session.evaluate('cdOpen("D:2")'), 'stop,2000,0,2,16')
    assert.equal(await session.evaluate('cdPlay(true)'), 'play')
    const center = Math.fround(.35355339)
    for (const position of [0, 44090, 88190, 8190, 44100, 44090]) {
      assert.equal(await session.evaluate(`(cd.paused=true,cd.samplePosition=${position},cd.samplePosition)`), String(position))
      await session.evaluate('cd.paused=false')
      await hear()
      for (const [channel, output] of [left, right].entries()) {
        assert.deepEqual(output, Array.from({ length: 882 }, (_, i) =>
          (position + i) % 88200 < 44100 ? center : channel ? .125 : -.5), position + '/' + channel)
      }
    }
    assert.equal(await session.evaluate('cdOpen("D:3")'), 'stop,1000,0,3,16')
    assert.equal(await session.evaluate('cdPlay(true)'), 'play')
    await hear()
    assert.deepEqual(left, Array(882).fill(.25))
    assert.deepEqual(right, Array(882).fill(-.25))
    assert.equal(audio.mixer.inspectStreams().voices, 1)
  } finally { await session.stop() }
  assert.equal(clock.tasks.size, 0)
  assert.equal(audio.mixer.inspectStreams().voices, 0)
  assert(Object.values(session.inspectOwnership()).every(value => value === 0))
})
