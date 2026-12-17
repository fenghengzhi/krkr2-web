import assert from 'node:assert/strict'
import test from 'node:test'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { defaultSoundSettings, emptyLoops } from '../../src/engine/ports/audio.ts'
import { discOutputWindow } from '../helpers/cdda-ima.ts'

test('44.1 kHz CD music wraps from a partial final sector into the selected track at the device rate', () => {
  const frames = 44137, start = 88200, raw = Buffer.alloc((start + frames) * 4, 0x7f)
  for (let i = 0; i < frames; i++) for (let c = 0; c < 2; c++)
    raw.writeInt16LE(((i * (31 + c * 60)) % 25000) - 12500, (start + i) * 4 + c * 2)
  const data = [0, 1].map(c => Float32Array.from({ length: frames },
    (_, i) => raw.readInt16LE((start + i) * 4 + c * 2) / 32768))
  for (const streamed of [false, true]) for (const rate of [32000, 44100, 48000, 96000]) {
    const mixer = new AudioMixer(rate), initial = frames - 37,
      info = { sampleRate: 44100, sampleCount: frames, channels: 2, bits: 16, loops: emptyLoops() },
      length = rate * 2, expected = [0, 1].map(c => discOutputWindow(raw, 2, c, start, frames, initial, rate, length))
    try {
      mixer.command({ op: 'load', kind: 'cdda', id: 1, settings: { ...defaultSoundSettings(), looping: true },
        asset: streamed ? { ...info, kind: 'stream', streamId: 51,
          initial: Array.from({ length: Math.ceil(frames / 4096) }, (_, i) => ({
            position: i * 4096, data: data.map(samples => samples.slice(i * 4096, (i + 1) * 4096)),
          })) } : { ...info, kind: 'pcm', data } })
      mixer.command({ op: 'set', id: 1, property: 'position', value: initial })
      mixer.command({ op: 'play', id: 1 })
      for (let frame = 0; frame < length; frame += 128) {
        const count = Math.min(length - frame, 128), channels = [new Float32Array(count), new Float32Array(count)]
        assert.deepEqual(mixer.render(channels[0]!, channels[1]!), [])
        for (const [c, plane] of channels.entries()) for (let i = 0; i < count; i++) {
          const error = Math.abs(plane[i]! - expected[c]![frame + i]!)
          if (!(error < 0.000001)) assert.fail(JSON.stringify({ streamed, rate, c, at: frame + i, error }))
        }
      }
      assert.deepEqual(mixer.takeStreamRequests(), [])
      assert.equal(mixer.snapshot(1).status, 'play')
      assert(Math.abs(mixer.sourcePosition(1) - (initial + 88200) % frames) < 0.00001)
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('a missing CD loop head holds the old cursor and labels until fractional interpolation can complete', () => {
  const mixer = new AudioMixer(48000), tail = 8192, position = tail + .25,
    left = new Float32Array(1), right = new Float32Array(1)
  try {
    mixer.command({ op: 'load', kind: 'cdda', id: 1, settings: { ...defaultSoundSettings(), looping: true },
      asset: { kind: 'stream', streamId: 1, channels: 1, bits: 16, sampleRate: 12000, sampleCount: tail + 1,
        loops: { links: [], labels: [{ position: 0, name: 'head' }] },
        initial: [{ position: tail, data: [Float32Array.of(.5)] }] } })
    mixer.command({ op: 'set', id: 1, property: 'position', value: position })
    mixer.command({ op: 'play', id: 1 })
    const requests = mixer.takeStreamRequests(), head = requests.find(r => r.position === 0)!
    assert(head)
    assert.deepEqual(mixer.render(left, right), [])
    assert.equal(left[0], 0)
    assert.equal(mixer.sourcePosition(1), position)
    mixer.command({ op: 'streamData', request: head, data: [new Float32Array(head.frames).fill(-.5)] })
    for (const sample of [.25, 0, -.25]) {
      assert.deepEqual(mixer.render(left, right), [])
      assert.equal(left[0], sample)
      assert.equal(right[0], sample)
    }
    const events = mixer.render(left, right)
    assert.deepEqual(events.map(e => e.type === 'label' && e.label), ['head'])
    assert.equal(left[0], -.5)
    assert.equal(mixer.sourcePosition(1), .25)
    mixer.command({ op: 'set', id: 1, property: 'looping', value: false })
    mixer.command({ op: 'set', id: 1, property: 'position', value: position })
    assert.deepEqual(mixer.render(left, right), [])
    assert.equal(left[0], .5)
  } finally { mixer.command({ op: 'shutdown' }) }
})
