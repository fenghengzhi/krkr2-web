import assert from 'node:assert/strict'
import test from 'node:test'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { MidiSynth } from '../../src/engine/media/midi-synth.ts'
import { defaultSoundSettings } from '../../src/engine/ports/audio.ts'
import { decodeMidi } from '../../src/formats/audio/midi.ts'
import { midi } from '../helpers/audio.ts'
import { masterPacket, masterPlain, masterScore, masterTail } from '../helpers/midi-master-volume.ts'

const rate = 44100, half = (8192 / 16383) ** 2, fine = (8193 / 16383) ** 2
function player(bytes: Uint8Array, loop = false, deviceRate = rate) {
  const mixer = new AudioMixer(deviceRate)
  mixer.command({ op: 'load', id: 1, kind: 'midi', asset: decodeMidi(bytes), settings: { ...defaultSoundSettings(), looping: loop } })
  mixer.command({ op: 'play', id: 1 }); return mixer
}
function render(mixer: AudioMixer, frames: number) {
  const left = new Float32Array(frames), right = new Float32Array(frames), events = mixer.render(left, right)
  assert(!events.some((event) => event.type === 'error')); assert.deepEqual(left, right)
  return left
}
/** Baseline contains no master messages. The independent gain schedule is
 * applied to its unrounded procedural samples, before the real float32 sink. */
function masterReference(frames: number, gain: (frame: number) => number, deviceRate = rate) {
  const synth = new MidiSynth(decodeMidi(masterPlain())), output = new Float32Array(frames)
  for (let at = 0; at < frames; at++) {
    synth.render(at / deviceRate, 1 / deviceRate)
    const level = gain(at)
    // The silent output buffer starts at +0, even for a negative oscillator.
    output[at] = level === 0 ? 0 : synth.left * level
  }
  return output
}

test('ordinary SMF master volume changes the complete held music at EOX, including split F7 and the low seven bits', () => {
  for (const device of [0, 0x10, 0x7f]) for (const split of [false, true]) {
    const bytes = masterScore(split, device), asset = decodeMidi(bytes), mixer = player(bytes)
    try {
      assert.equal(asset.sampleCount, 22050); assert(asset.events.every((event) => event.outputTime === undefined))
      assert.deepEqual(asset.events.filter(event => event.status === 0xf0 || event.status === 0xf7).map(event => event.time),
        split ? [.1, .15, .2, .3, .4] : [.1, .2, .3, .4])
      const heard = render(mixer, 22050), expected = masterReference(22050,
        (frame) => frame < (split ? 6615 : 4410) ? 1 : frame < 8820 ? half : frame < 13230 ? 0 : frame < 17640 ? fine : 1)
      assert.deepEqual(heard, expected)
      assert(heard.subarray(8820, 13230).every((value) => value === 0))
      assert(heard.subarray(13230).some((value) => value !== 0), 'Silence must advance note phase and allow the same note to return')
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('score times and final sample survive tempo changes, intervening messages and stacked reset waits', () => {
  // 100 PPQ. 20 ticks at 500000 and 20 ticks at 1000000 us per
  // quarter reach 300 ms. Both resets at 200 ms must end by that note.
  const reset = [0xf0, 5, 0x7e, 0x7f, 9, 1, 0xf7]
  const score = decodeMidi(midi([
    [20, 0xff, 0x51, 3, 0x0f, 0x42, 0x40, 20, 0xff, 0x2f, 0],
    [10, 0xc0, 80, 20, ...reset, 0, ...reset, 0, 0xb0, 7, 120, 10, 0x90, 69, 99, 0, 0xff, 0x2f, 0],
  ], 100))
  assert.deepEqual(score.events.map(event => [event.time, event.outputTime]),
    [[.05, undefined], [.2, undefined], [.2, .25], [.2, .3], [.3, undefined]])
  assert.equal(score.sampleCount, 13230)
  // Each tick spans a fraction of a sample. Never quantize a tempo
  // interval, or round down an incomplete last frame.
  const fine = decodeMidi(midi([[1, 0xc0, 80, 1, 0xff, 0x2f, 0]], 32767))
  assert.equal(fine.sampleCount, 2)
  for (const fps of [24, 25, 29, 30]) {
    const fixed = decodeMidi(midi([[1, 0xff, 0x51, 3, 0, 0, 1, 9, 0xc0, 80, 0, 0xff, 0x2f, 0]],
      ((256 - fps) << 8) | 10))
    assert.equal(fixed.events[0]!.time, fps === 29 ? 100 / 2997 : 1 / fps)
    assert.equal(fixed.sampleCount, Math.ceil(rate / (fps === 29 ? 29.97 : fps)))
  }
})

test('master changes land on the first eligible output sample at different device rates, even across render calls', () => {
  for (const device of [11025, 44100, 48000, 96000]) {
    const score = player(masterScore(true), false, device),
      buffered = player(masterPlain(), false, device), split = player(masterPlain(), false, device)
    try {
      const duration = Math.ceil(device / 2), samples = new Float32Array(duration)
      for (let at = 0; at < duration; at += 128)
        samples.set(render(score, Math.min(128, duration - at)), at)
      assert.deepEqual(samples, masterReference(duration,
        n => n * 20 < 3 * device ? 1 : n * 5 < device ? half : n * 10 < 3 * device ? 0 : n * 5 < 2 * device ? fine : 1, device))
      assert.equal(score.snapshot(1).position, 22050)
      render(score, 1)
      assert.equal(score.snapshot(1).status, 'stop')

      // Direct mixer clients queue raw messages on the device clock.
      // At 11025 Hz the two 50 ms intervals end at 551.25 and 1102.5.
      const data = Uint8Array.from([0xff, 0, 0xf0, ...masterPacket(0), 0xff, 0, 0xf0, ...masterPacket(16383)])
      for (const mixer of [buffered, split]) mixer.command({ op: 'midiOut', data })
      const count = Math.ceil(device / 5), expected = masterReference(count,
        n => n * 20 < device || n * 10 >= device ? 1 : 0, device)
      assert.deepEqual(render(buffered, count), expected)
      const parts = new Float32Array(count)
      for (let at = 0; at < count; at += 113)
        parts.set(render(split, Math.min(113, count - at)), at)
      assert.deepEqual(parts, expected)
      assert.deepEqual(split.snapshot(1), buffered.snapshot(1))
    } finally { for (const mixer of [score, buffered, split]) mixer.command({ op: 'shutdown' }) }
  }
})

test('device-rate MIDI transport carries phase through pause and rate changes, and discards it on a seek', () => {
  const mixer = player(masterScore(), false, 48000)
  try {
    render(mixer, 4799)
    mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
    assert(render(mixer, 512).every(n => n === 0))
    mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
    render(mixer, 1)
    assert.equal(mixer.snapshot(1).position, 4410)
    mixer.command({ op: 'set', id: 1, property: 'frequency', value: 22050 })
    render(mixer, 9600)
    assert.equal(mixer.snapshot(1).position, 8820)
    assert(render(mixer, 17).every(n => n === 0))
    mixer.command({ op: 'set', id: 1, property: 'position', value: 13230 })
    assert(render(mixer, 200).some(n => n !== 0))
    assert.equal(mixer.snapshot(1).position, 13230 + Math.floor(200 * 22050 / 48000))
    mixer.command({ op: 'stop', id: 1 })
    assert.equal(mixer.snapshot(1).position, 0)
  } finally { mixer.command({ op: 'shutdown' }) }
})

test('fractional score loops retain the source-frame remainder and drain the final controller before the next pass', () => {
  const tiny = player(masterPlain(1), true, 48000), tail = player(masterTail(), true, 11025)
  try {
    // 1 tick lasts 220.5 source frames, rounded once to 221. 160 * 221
    // device frames cover 147 passes exactly at a 44100:48000 ratio.
    assert.equal(tiny.snapshot(1).sampleCount, 221)
    const frames = 160 * 221
    for (let at = 0; at < frames; at += 127) render(tiny, Math.min(127, frames - at))
    assert.equal(tiny.snapshot(1).position, 221)
    render(tiny, 1)
    assert.equal(tiny.snapshot(1).position, 0)
    assert.equal(tiny.snapshot(1).status, 'play')
    // The mute lies halfway between device frames 5512 and 5513.
    const heard = render(tail, 11025)
    assert(heard.subarray(0, 5513).some(value => value !== 0))
    assert(heard.subarray(5513).every(value => value === 0))
    assert.equal(tail.snapshot(1).position, 22050)
  } finally { for (const mixer of [tiny, tail]) mixer.command({ op: 'shutdown' }) }
})

test('raw master volume affects active channels without changing their controllers; CC121 is not a module reset', () => {
  for (const channel of [0, 7, 9]) {
    const actual = new MidiSynth(), reference = new MidiSynth(), send = (data: number[]) => actual.rawMessage({ status: 0xf7, data })
    for (const synth of [actual, reference]) {
      synth.rawMessage({ status: 0xc0 + channel, data: [80] })
      synth.rawMessage({ status: 0x90 + channel, data: [channel === 9 ? 35 : 69, 100] })
    }
    send([0xf0, ...masterPacket(8192, 0)])
    for (let frame = 0; frame < 882; frame++) {
      actual.render(frame / rate, 1 / rate); reference.render(frame / rate, 1 / rate)
      assert.equal(actual.left, reference.left * half)
    }
    actual.rawMessage({ status: 0xb0 + channel, data: [121, 0] })
    reference.rawMessage({ status: 0xb0 + channel, data: [121, 0] })
    send([0xf0, 0x7f, 0x7f, 4, 1, 0, 0x40]) // no EOX: keep the previous gain
    actual.render(.02, 1 / rate); reference.render(.02, 1 / rate)
    assert.equal(actual.left, reference.left * half)
    send([0xf0, ...masterPacket(0)])
    actual.render(.021, 1 / rate); reference.render(.021, 1 / rate); assert.equal(actual.left, 0)
    send([0xf0, 0x7e, 0x10, 9, 1, 0xf7])
    reference.rawMessage({ status: 0xf7, data: [0xf0, 0x7e, 0x10, 9, 1, 0xf7] })
    for (const synth of [actual, reference]) synth.rawMessage({ status: 0x90 + channel, data: [69, 100] })
    actual.render(.04, 1 / rate); reference.render(.04, 1 / rate)
    assert.equal(actual.left, reference.left, 'GM reset restores full master volume on its addressed module')
  }
})

test('one master gain follows the sum of independently panned notes and mute preserves both phases', () => {
  const actual = new MidiSynth(), plain = new MidiSynth()
  for (const synth of [actual, plain]) for (const [channel, key, pan] of [[0, 69, 17], [1, 72, 92], [2, 50, 67]]) {
    synth.rawMessage({ status: 0xb0 + channel, data: [10, pan] })
    synth.rawMessage({ status: 0x90 + channel, data: [key, 91] })
  }
  for (const [phase, volume] of [8192, 0, 8193, 16383].entries()) {
    actual.rawMessage({ status: 0xf7, data: [0xf0, ...masterPacket(volume)] })
    const gain = (volume / 16383) ** 2
    for (let sample = 0; sample < 512; sample++) {
      const time = (phase * 512 + sample) / rate
      actual.render(time, 1 / rate); plain.render(time, 1 / rate)
      assert.equal(actual.left, gain === 0 ? 0 : plain.left * gain)
      assert.equal(actual.right, gain === 0 ? 0 : plain.right * gain)
    }
  }
})

test('end-tick mute survives loops and same-song replay, while seek, a new score and GM reset retain their separate lifetimes', () => {
  const mixer = player(masterTail(), true), expected = masterReference(22050, () => 1)
  try {
    assert.deepEqual(render(mixer, 22050), expected)
    assert(render(mixer, 22050).every((value) => value === 0))
    mixer.command({ op: 'stop', id: 1 }); mixer.command({ op: 'play', id: 1 })
    assert(render(mixer, 22050).every((value) => value === 0))
    mixer.command({ op: 'set', id: 1, property: 'position', value: 0 })
    assert.deepEqual(render(mixer, 22050), expected)
    mixer.command({ op: 'set', id: 1, property: 'looping', value: false })
    render(mixer, 1); assert.equal(mixer.snapshot(1).status, 'stop')
    mixer.command({ op: 'play', id: 1 }); assert(render(mixer, 882).every((value) => value === 0))
    mixer.command({ op: 'load', id: 1, kind: 'midi', asset: decodeMidi(masterTail()), settings: defaultSoundSettings() })
    mixer.command({ op: 'play', id: 1 }); assert.deepEqual(render(mixer, 4410), expected.subarray(0, 4410))
    mixer.command({ op: 'stop', id: 1 }); mixer.command({ op: 'play', id: 1 })
    assert.deepEqual(render(mixer, 22050), expected, 'Early Stop cannot execute the future final-tick mute')
    render(mixer, 1)
    mixer.command({ op: 'midiOut', data: new Uint8Array([0xf0, 0x7e, 0x7f, 9, 1, 0xf7]) })
    mixer.command({ op: 'play', id: 1 }); assert.deepEqual(render(mixer, 22050), expected)
  } finally { mixer.command({ op: 'shutdown' }); assert.equal(mixer.inspect().voices, 0) }
})
