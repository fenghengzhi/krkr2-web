import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { cddaGame, mixedCddaGame } from '../helpers/cdda-disc.ts'
import { headless } from '../helpers/headless.ts'

for (const binary of [false, true]) test(`${binary ? 'bytecode' : 'source'}: CDDA selects, seeks and loops within the selected CUE track`, { timeout: 60000 }, async () => {
  const clock = new AudioClock(), left: number[] = [], right: number[] = [],
    audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (l, r) => {
      left.push(...l); right.push(...r)
    }, 1000),
    { session } = await headless(cddaGame(binary), { audio, now: () => clock.now, schedule: clock.schedule })
  const playAt = async (ms: number, loop: boolean) => {
    assert.equal(await session.evaluate(`cdSeek(${ms})`), String(ms * 44100 / 1000))
    assert.equal(await session.evaluate(`cdPlay(${loop})`), 'play')
    // A new playhead outside the primed prefix requests its page on the first
    // render quantum. Wait for the real decoder, then measure from the seek.
    clock.advance(1)
    await session.evaluate('cd.status')
    await settleAudioPages(audio)
    assert.equal(await session.evaluate(`cdSeek(${ms})`), String(ms * 44100 / 1000))
  }
  const render = async (ms: number, expectedLeft: number, expectedRight: number) => {
    left.length = right.length = 0
    for (let i = 0; i < ms; i += 10) {
      await settleAudioPages(audio)
      clock.advance(10)
      await session.idle()
      // Inspect also renders sub-timer intervals against the synthetic clock.
      await session.evaluate('cd.status')
    }
    assert.deepEqual(left, Array(ms).fill(expectedLeft))
    assert.deepEqual(right, Array(ms).fill(expectedRight))
  }
  try {
    await session.start()
    if (binary) assert.equal(new TextDecoder().decode(session.exportSaves()
      .find((entry) => entry.path === 'savedata/disc-player.cjs')!.bytes.subarray(0, 4)), 'TJS2')
    assert.equal(await session.evaluate('cdOpen("2")'), 'stop,1000,0,2,16')
    await playAt(500, false)
    await render(30, -0.5, 0.375)
    assert.equal(await session.evaluate('cdOpen("D:1")'), 'stop,2000,0,2,16')
    await playAt(1990, true)
    await render(40, 0.25, -0.125)
    assert.equal(await session.evaluate('cd.status'), 'play')
    const position = Number(await session.evaluate('cd.position'))
    assert(position >= 29 && position <= 31, `Expected looped track position near 30ms, got ${position}`)
    assert.equal(await session.evaluate('cdOpen("D:1")'), 'stop,2000,0,2,16')
    assert.equal(await session.evaluate('cdSeek(1950)'), '85995')
    assert.equal(await session.evaluate('cdPlayTail()'), 'play')
    assert.equal(await session.evaluate('cdTailEvents.join(",")'), 'play')
    await render(50, .25, -.125)
    // The first extra quantum reaches EOF. With no other voices the
    // headless device has no clock work after this one.
    await render(10, 0, 0)
    await session.idle()
    assert.equal(await session.evaluate('[cdTailEvents.join(","),cd.status,cd.samplePosition].join("|")'),
      'play,stop|stop|88200')
    assert.equal(await session.evaluate('cdOpen("audio/disc.wav")'), 'stop,3000,0,2,16')
  } finally {
    await session.stop()
    assert.equal(clock.tasks.size, 0)
    assert(Object.values(session.inspectOwnership()).every((count) => count === 0))
  }
})

for (const binary of [false, true]) test(`${binary ? 'bytecode' : 'source'}: CD buttons seek and loop across two differently encoded files and a generated gap`, { timeout: 60000 }, async () => {
  const clock = new AudioClock(), output: number[][] = [[], []],
    audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (left, right) => {
      output[0]!.push(...left); output[1]!.push(...right)
    }, 44100), { session } = await headless(mixedCddaGame(binary, true), { audio, now: () => clock.now, schedule: clock.schedule })
  try {
    await session.start()
    const windowId = Number(await session.evaluate('cdWindow.__windowId'))
    await session.input({ type: 'down', windowId, x: 58, y: 30, button: 0, shift: 8, clicks: 0 })
    await session.input({ type: 'up', windowId, x: 58, y: 30, button: 0, shift: 0, clicks: 1 })
    await session.idle()
    assert.equal(await session.evaluate('[cd.status,cd.totalTime,cd.channels,int(cd.looping)].join("|")'), 'play|2000|2|1')
    for (const position of [0, 43500, 44100, 87900, 43500]) {
      await session.evaluate('cd.paused=true')
      assert.equal(await session.evaluate(`(cd.samplePosition=${position},cd.samplePosition)`), String(position))
      await session.evaluate('cd.paused=false')
      await settleAudioPages(audio)
      for (const plane of output) plane.length = 0
      clock.advance(20)
      await session.idle()
      for (const [channel, plane] of output.entries()) {
        assert.equal(plane.length, 882)
        for (let i = 0; i < plane.length; i++) {
          const sample = (position + i) % 88200
          assert.equal(plane[i], sample < 43512 ? .25 : sample < 44100 ? 0 : channel ? .375 : -.5, `${sample}/${channel}`)
        }
      }
    }
    assert.equal(await session.evaluate('cdOpen("D:3")'), 'stop,1000,0,2,16')
    assert.equal(await session.evaluate('cdPlay(false)'), 'play')
    await settleAudioPages(audio)
    for (const plane of output) plane.length = 0
    clock.advance(20); await session.idle()
    assert.deepEqual(output, [Array(882).fill(.75), Array(882).fill(-.75)])
  } finally {
    await session.stop()
    assert.equal(clock.tasks.size, 0)
    assert.equal(audio.mixer.inspectStreams().voices, 0)
    assert(Object.values(session.inspectOwnership()).every(count => count === 0))
  }
})
