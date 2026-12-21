import assert from 'node:assert/strict'
import test from 'node:test'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { streamPageFrames } from '../../src/engine/media/stream-pcm.ts'
import { defaultSoundSettings, emptyLoops, type LoopLink, type PcmAsset, type SoundSettings,
  type WaveAsset } from '../../src/engine/ports/audio.ts'

function stereo(frames: number, sampleRate = 1000): PcmAsset {
  return { kind: 'pcm', sampleRate, sampleCount: frames, channels: 2, bits: 16, pcmEncoding: 's16',
    data: [new Float32Array(frames).fill(.25), new Float32Array(frames).fill(-.125)], loops: emptyLoops() }
}
const link = (from: number, to: number): LoopLink =>
  ({ from, to, condition: 'no', smooth: false, variable: 0, reference: 0 })

function listen(asset: WaveAsset, options: Partial<SoundSettings> = {}) {
  const mixer = new AudioMixer(asset.sampleRate)
  mixer.command({ op: 'load', id: 1, kind: 'wave', asset, settings: { ...defaultSoundSettings(), ...options } })
  const read = (frames: number, channels = 1, ahead = 0) => {
    const snapshot = mixer.snapshot(1), streams = mixer.inspectStreams(), time = mixer.frames
    const result = mixer.command({ op: 'waveSamples', id: 1, frames, channels, ahead })
    assert.deepEqual(result.events, [])
    assert.deepEqual(result.snapshot, snapshot)
    assert.deepEqual(mixer.snapshot(1), snapshot)
    assert.deepEqual(mixer.inspectStreams(), streams)
    assert.equal(mixer.frames, time)
    return result.waveSamples
  }
  assert.equal(read(1), undefined)
  mixer.command({ op: 'play', id: 1 })
  return { mixer, read }
}

test('Wave meters preserve signed source samples, speaker layout and the audible clock, including at zero volume', () => {
  const asset = stereo(4)
  asset.data[0]!.set([-1, .25, .5, .75])
  asset.data[1]!.set([32767 / 32768, -.125, -.25, -.5])
  const { mixer, read } = listen(asset, { volume: 0, pan: 100000 })
  try {
    assert.deepEqual(read(3, 2), Int16Array.of(-32768, 32767, 8192, -4096, 16384, -8192))
    assert.deepEqual(read(100), Int16Array.of(0, 2048, 4096, 4096))
    assert.deepEqual(read(20, 2, 1002), Int16Array.of(16384, -8192, 24576, -16384))
    assert.equal(read(5, 2, 4), undefined)
    for (const channels of [0, 3, 4, 8, 1.5]) assert.equal(read(4, channels), undefined)
    for (const invalid of [0, -1, Infinity, NaN, 1.5]) assert.equal(read(invalid), undefined)
    assert.equal(read(4, 1, -1), undefined)
    mixer.command({ op: 'pauseAll', paused: true })
    assert.equal(read(1), undefined)
    mixer.command({ op: 'pauseAll', paused: false })
    mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
    assert.equal(read(1), undefined)
    mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
    const left = new Float32Array(2), right = new Float32Array(2)
    assert.deepEqual(mixer.render(left, right), [])
    assert(left.every(n => n === 0) && right.every(n => n === 0))
    assert.deepEqual(read(2, 2), Int16Array.of(16384, -8192, 24576, -16384))
    mixer.command({ op: 'stop', id: 1 })
    assert.equal(read(4), undefined)
  } finally { mixer.command({ op: 'shutdown' }) }
})

test('output conversion, quad expansion, hard links and the per-read limit agree with the selected layout', () => {
  const asset = stereo(12000, 48000)
  asset.loops.links.push(link(2, 5), link(7, 0))
  asset.data[0]!.fill(.5, 5, 7)
  const mono = listen(asset, { waveConversion: 'i16m' }), quad = listen(asset, { waveExpandQuad: true })
  try {
    assert.equal(mono.read(2, 2), undefined)
    assert.deepEqual(mono.read(6), Int16Array.of(2048, 2048, 6144, 6144, 2048, 2048))
    assert.equal(quad.read(2, 2), undefined)
    assert.deepEqual(quad.read(2, 4, 3), Int16Array.of(16384, -4096, 16384, -4096, 8192, -4096, 8192, -4096))
    assert.equal(quad.read(0x7fffffff, 4)?.length, 16384)
    assert.deepEqual(quad.read(3, 1, 1), Int16Array.of(2048, 6144, 6144))
  } finally {
    mono.mixer.command({ op: 'shutdown' })
    quad.mixer.command({ op: 'shutdown' })
  }
})

test('a conditional route stays committed across a late choice and visualization never executes the next flag or label', () => {
  const asset = stereo(2000)
  asset.loops.links.push({ ...link(120, 1000), condition: 'eq', reference: 0 })
  asset.loops.labels.push({ name: 'opening', position: 10 }, { name: 'selected', position: 1005 },
    { name: ':[1]++', position: 1400 })
  asset.data[0]!.fill(.75, 1000)
  const { mixer, read } = listen(asset)
  try {
    mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
    for (let i = 0; i < 3; i++) {
      assert.deepEqual(read(4, 2, 119), Int16Array.of(8192, -4096, 24576, -4096, 24576, -4096, 24576, -4096))
      assert.deepEqual(read(500, 1, 498), Int16Array.of(10240, 10240))
      assert.equal(read(4, 1, 520), undefined)
    }
    assert.deepEqual(mixer.snapshot(1).flags.slice(0, 2), [1, 0])
    const left = new Float32Array(130), right = new Float32Array(130)
    const events = mixer.render(left, right)
    assert.deepEqual(events.map(event => event.type === 'label' ? event.label : event.type), ['opening', 'selected'])
    assert.deepEqual(left, asset.data[0]!.slice(0, 130).fill(.75, 120))
    assert.deepEqual(read(1, 2), Int16Array.of(24576, -4096))
  } finally { mixer.command({ op: 'shutdown' }) }
})

test('a missing stream page shortens a visualization without scheduling reads, advancing the voice or consuming pending data', () => {
  const asset = stereo(streamPageFrames, 48000)
  const { mixer, read } = listen({ kind: 'stream', streamId: 8, sampleCount: streamPageFrames * 8,
    channels: 2, bits: 16, sampleRate: asset.sampleRate, initial: [{ position: 0, data: asset.data }], loops: emptyLoops() })
  try {
    const requests = mixer.takeStreamRequests()
    assert.deepEqual(read(5, 2, streamPageFrames - 1), Int16Array.of(8192, -4096))
    assert.equal(read(2, 1, streamPageFrames), undefined)
    assert.deepEqual(mixer.takeStreamRequests(), [])
    const next = requests.find(row => row.position === streamPageFrames)
    assert(next)
    mixer.command({ op: 'streamData', request: next, data: asset.data })
    assert.deepEqual(read(3, 1, streamPageFrames - 1), Int16Array.of(2048, 2048, 2048))
  } finally { mixer.command({ op: 'shutdown' }) }
})
