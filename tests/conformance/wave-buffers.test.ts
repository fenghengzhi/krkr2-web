import assert from 'node:assert/strict'
import test from 'node:test'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { streamPageFrames, streamPcmReservation } from '../../src/engine/media/stream-pcm.ts'
import { waveBufferOptions, wavePausedUnits, wavePrefetchFrames, waveStartupUnits, waveUnitFrames } from '../../src/engine/media/wave-buffers.ts'
import { audioFilterChainMemoryBytes } from '../../src/engine/media/audio-filter-chain.ts'
import { defaultSoundSettings, type MixerCommand, type SoundSettings, type StreamingPcmAsset } from '../../src/engine/ports/audio.ts'

test('Wave lengths use signed native integers, whole 125 ms units and independent defaults', () => {
  for (const value of [undefined, -1n, 0n, 600000n, 0xffffffffn, 1000n])
    assert.deepEqual(waveBufferOptions(value, value), {})
  for (const [value, units] of [[1n, 2], [249n, 2], [374n, 2], [375n, 3], [499n, 3],
    [500n, 4], [999n, 7], [599999n, 4799], [4294967671n, 3]] as const) {
    assert.deepEqual(waveBufferOptions(value, 0n), { waveL1Units: units })
    assert.deepEqual(waveBufferOptions(-1n, value), { waveL2Units: units })
    assert.equal(waveStartupUnits(waveBufferOptions(value, value)), Math.min(units, 4))
  }
  assert.equal(waveUnitFrames(44100), 5512)
  assert.equal(wavePrefetchFrames({}, 44100), 44096)
  assert.equal(wavePausedUnits({}, 5512), 12)
  assert.equal(wavePausedUnits(waveBufferOptions(250n, 250n), 1000), 4)
  assert.equal(wavePausedUnits(waveBufferOptions(375n, 250n), 1000), 5)
  assert.equal(wavePausedUnits(waveBufferOptions(1000n, 1500n), 125), 16)
  assert.equal(wavePausedUnits(waveBufferOptions(250n, 1624n), 1000), 14)
  assert.equal(wavePausedUnits(waveBufferOptions(1000n, 1500n), 4000), 16)
  assert.equal(wavePausedUnits(waveBufferOptions(1000n, 1500n), 4001), 15)
  assert.equal(wavePausedUnits(waveBufferOptions(599999n, 599999n), 125), 388)
  assert.equal(wavePausedUnits(waveBufferOptions(250n, 599999n), 125), 386)
  assert.equal(wavePausedUnits(waveBufferOptions(599999n, 599999n), 6000), 12)
  assert.equal(wavePausedUnits({}, 48000), 4)
  assert.equal(wavePausedUnits({ waveL1Units: 2 }, 48000), 3)
  assert.equal(audioFilterChainMemoryBytes(2, 6000, 12), 2 * 6000 * 12 * 4)
  for (const rate of [1000, 8000, 11025, 22050, 32000, 44100, 48000, 96000, 192000, 384000]) {
    const block = waveUnitFrames(rate)
    for (const l1 of [250n, 375n, 1000n]) {
      const settings = waveBufferOptions(l1, 599999n), units = wavePausedUnits(settings, block)
      assert((units - waveStartupUnits(settings)) * block <= 48000)
      assert(audioFilterChainMemoryBytes(2, block, units) <= 2 * 192000 * 4)
    }
  }
  assert.equal(wavePrefetchFrames(waveBufferOptions(1n, 375n), 44100), 16536)
})

function music(options: Partial<SoundSettings>, kind: 'wave' | 'cdda' = 'wave') {
  const mixer = new AudioMixer(48000), asset: StreamingPcmAsset = {
    kind: 'stream', streamId: 7, sampleRate: 48000, channels: 1, bits: 16, sampleCount: 64 * streamPageFrames,
    initial: [], loops: { labels: [], links: [] },
  }
  const load = (change: Partial<SoundSettings>) => mixer.command({ op: 'load', id: 1, kind, asset,
    settings: { ...defaultSoundSettings(), ...change } })
  load(options)
  const feed = () => {
    const requests = mixer.takeStreamRequests()
    assert(requests.length <= 4)
    for (const request of requests) mixer.command({ op: 'streamData', request,
      data: [new Float32Array(request.frames).fill(.25)] })
    return requests.map(request => request.position / streamPageFrames)
  }
  const start = (command: Extract<MixerCommand, { op: 'playSource' | 'seekSource' }>) => {
    const pages: number[] = [], previous = mixer.snapshot(1)
    for (let attempt = 0; attempt < 8; attempt++) {
      const result = mixer.command({ ...command, restart: attempt === 0 })
      assert.deepEqual(result.events, [])
      if (result.sourceReady) return pages
      assert.equal(mixer.snapshot(1).position, previous.position)
      assert.equal(mixer.snapshot(1).status, previous.status)
      const reads = feed()
      assert(reads.length > 0)
      pages.push(...reads)
    }
    throw new Error('Startup stalled')
  }
  return { mixer, load, feed, start }
}

test('Wave L1 bounds the PCM required for Play and an unaligned playing seek, independently of L2', () => {
  for (const [units, pages, seekPages] of [[2, 3, 4], [3, 5, 6], [4, 6, 7], [4799, 6, 7]] as const)
  for (const waveConversion of [undefined, 'i16', 'i16m'] as const) {
    const { mixer, start, feed } = music({ waveL1Units: units, waveL2Units: 2, waveConversion })
    try {
      assert.deepEqual(start({ op: 'playSource', id: 1, streamId: 7 }), Array.from({ length: pages }, (_, i) => i))
      assert.deepEqual(feed(), [])
      const position = streamPageFrames * 24 + 3999
      assert.deepEqual(start({ op: 'seekSource', id: 1, streamId: 7, position, preparation: 2 }),
        Array.from({ length: seekPages }, (_, i) => 24 + i))
      assert.equal(mixer.snapshot(1).position, position)
      const left = new Float32Array(128)
      assert.deepEqual(mixer.render(left, new Float32Array(128)), [])
      assert(left.every(sample => sample === .25))
      assert.equal(mixer.snapshot(1).position, position + left.length)
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('L2 controls sequential reads within the existing PCM reservation and does not affect CD audio', () => {
  for (const [units, pages, kind] of [[2, 4, 'wave'], [3, 5, 'wave'], [6, 9, 'wave'], [8, 12, 'wave'],
    [4799, 15, 'wave'], [2, 12, 'cdda']] as const) {
    const { mixer, feed } = music({ waveL1Units: 2, waveL2Units: units }, kind)
    try {
      mixer.command({ op: 'play', id: 1 })
      const reads = feed()
      for (let i = 0; i < 5; i++) {
        const left = new Float32Array(128)
        assert.deepEqual(mixer.render(left, new Float32Array(128)), [])
        assert(left.every(sample => sample === .25))
        reads.push(...feed())
        if (units === 2 && kind === 'wave' && i <= 2) {
          // 12,000 frames fit into three pages until 288 have been consumed.
          assert.deepEqual(reads, i < 2 ? [0, 1, 2] : [0, 1, 2, 3])
        }
      }
      assert.deepEqual(reads, Array.from({ length: pages }, (_, i) => i))
      assert.equal(mixer.snapshot(1).position, 640)
      assert.equal(mixer.snapshot(1).waveL2Units, kind === 'wave' ? units : undefined)
      assert.deepEqual(mixer.inspectStreams(), { voices: 1, bytes: pages * streamPageFrames * 4,
        pending: 0, reservedBytes: streamPcmReservation(1) })
    } finally { mixer.command({ op: 'shutdown' }) }
    assert.equal(mixer.inspectStreams().reservedBytes, 0)
  }
})

test('invalid buffer options do not retire a playing voice', () => {
  const { mixer, load } = music({ waveL1Units: 2 })
  try {
    mixer.command({ op: 'play', id: 1 })
    const previous = mixer.snapshot(1)
    for (const units of [0, 1, 2.5, 4800, Infinity, NaN]) {
      assert.throws(() => load({ waveL1Units: units }), /Invalid Wave buffer length/)
      assert.throws(() => load({ waveL2Units: units }), /Invalid Wave buffer length/)
      assert.deepEqual(mixer.snapshot(1), previous)
    }
  } finally { mixer.command({ op: 'shutdown' }) }
})
