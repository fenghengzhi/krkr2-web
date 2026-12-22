import assert from 'node:assert/strict'
import test from 'node:test'
import { MidiSynth } from '../../src/engine/media/midi-synth.ts'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { defaultSoundSettings } from '../../src/engine/ports/audio.ts'
import { decodeMidi } from '../../src/formats/audio/midi.ts'
import { midi } from '../helpers/audio.ts'
import { pairedNotes } from '../helpers/midi-intervals.ts'
import { gsReceivePacket, gsResetPacket } from '../helpers/midi-rhythm.ts'

const end = [0xff, 0x2f, 0]
const rates = [8000, 44100, 48000, 96000]
// MIDI velocity 100 expands to 0xc924. The initial wire CC7 remains 100.
const strike = (51492 / 65535) ** 2 * (100 / 127) ** 2 * .15

// Independent continuous-time reference. The Web bank evaluates the carrier
// one output step ahead of the envelope. The bend is +12 semitones during
// ticks 66..107. The half-open integral ends at the current sample, then
// the current pitch supplies the last step. No modulo on either partial.
function expected(time: number, step: number, program: number) {
  const tick = 1 / 1994, age = time - 37 * tick
  if (age < 0) return 0
  const bent = Math.max(0, Math.min(time, 107 * tick) - 66 * tick)
  const phase = 2 * Math.PI * 440 * (age + bent + step * (time >= 66 * tick && time < 107 * tick ? 2 : 1))
  const release = Math.exp(-Math.max(0, time - 210 * tick) / .09)
  const wave = program !== 16
    ? (Math.sin(phase) + .5 * Math.sin(phase * 2.76) * Math.exp(-4 * age)) * Math.exp(-age / (program === 8 ? .65 : 2.5))
    : Math.sin(phase) + .33 * Math.sin(3 * phase) + .2 * Math.sin(5 * phase)
  return wave * Math.min(1, age / .005) * release * strike
}

test('delayed attacks, bends, damper release and the 69:25 bell partial follow the score between samples', () => {
  for (const program of [16, 8, 112]) {
    const asset = decodeMidi(midi([[
      0, 0xc0, program, 0, 0xb0, 10, 0, 0, 0xb0, 101, 0, 0, 0xb0, 100, 0, 0, 0xb0, 6, 24,
      37, 0x90, 69, 100, 29, 0xe0, 0, 96, 41, 0xe0, 0, 64,
      43, 0xb0, 64, 127, 0, 0x80, 69, 0, 60, 0xb0, 64, 0, 0x82, 0, ...end,
    ]], 997))
    for (const rate of rates) {
      const live = new MidiSynth(asset), sought = new MidiSynth(asset)
      let error = 0, peak = 0
      for (let frame = 0; frame < rate / 5; frame++) {
        const at = frame / rate, step = 1 / rate
        live.render(at, step)
        assert.equal(live.right, 0)
        if (frame % 119 === 0) sought.seek(at)
        sought.render(at, step)
        const sample = expected(at, step, program)
        error = Math.max(error, Math.abs(live.left - sample), Math.abs(sought.left - sample))
        peak = Math.max(peak, Math.abs(sample))
      }
      assert(peak > .02)
      assert(error < 1e-9, `program ${program}, ${rate} Hz, error ${error}`)
    }
  }
})

test('multiple earlier events precede a live control and same-sample file events still follow it', () => {
  // 32000 PPQ gives exactly eight ticks per device sample at 8 kHz.
  const file = decodeMidi(midi([[
    1, 0x90, 60, 100, 1, 0xe0, 0, 32, 2, 0x90, 64, 100,
    1, 0xb0, 1, 88, 3, 0x90, 69, 100, 32, ...end,
  ]], 32000))
  const synth = new MidiSynth(file)
  synth.render(0, 1 / 8000)
  assert.equal(synth.activeNotes, 0)
  synth.rawMessage({ status: 0xb0, data: [120, 0] }, 1 / 8000)
  assert.equal(synth.activeNotes, 0)
  synth.render(1 / 8000, 1 / 8000)
  assert.equal(synth.activeNotes, 1)
  synth.render(2 / 8000, 1 / 8000)
  assert.notEqual(synth.left, 0)
  assert.equal(synth.activeNotes, 1)
})

test('an off-grid reset, split receive-channel change, modulation and bends survive melody and snare seeks', () => {
  const reset = gsResetPacket(), route = gsReceivePacket(0, 1)
  const score = decodeMidi(midi([[
    3, 0xf0, reset.length, ...reset,
    1, 0xb0, 10, 0, 0, 0xb9, 10, 127, 0, 0xc0, 16,
    2, 0xf0, 6, ...route.slice(0, 6), 1, 0xf7, route.length - 6, ...route.slice(6),
    3, 0x90, 38, 100, 102, 0xb0, 1, 120, 11, 0xe0, 0, 18,
    18, 0x90, 40, 70, 31, 0xe0, 0, 100, 2, 0xb0, 1, 24,
    19, 0xb0, 121, 0, 48, 0x80, 38, 0, 7, 0x80, 40, 0, 0x82, 0, ...end,
  ]], 997))
  const onset = 3 / 1994 + .05
  assert(Math.abs(score.events.find(event => event.status === 0x90)!.outputTime! - onset) < 1e-15)
  for (const rate of rates) {
    const live = new MidiSynth(score), resumed = new MidiSynth(score)
    let difference = 0, left = 0, right = 0
    for (let frame = 0; frame < rate * .24; frame++) {
      const at = frame / rate
      live.render(at, 1 / rate)
      if (frame % 71 === 0) resumed.seek(at)
      resumed.render(at, 1 / rate)
      if (at < onset) assert.equal(live.activeNotes, 0)
      else if (at < 112 / 1994) assert.equal(live.activeNotes, 2)
      assert.equal(resumed.activeNotes, live.activeNotes)
      difference = Math.max(difference, Math.abs(live.left - resumed.left), Math.abs(live.right - resumed.right))
      left = Math.max(left, Math.abs(live.left))
      right = Math.max(right, Math.abs(live.right))
    }
    assert(left > .01 && right > .01)
    assert(difference < 1e-8, `stereo reconstruction error at ${rate} Hz: ${difference}`)
  }
})

test('half-cycle spacing cancels only the right pair at different device rates, playback speeds and block sizes', () => {
  for (const rate of rates) for (const frequency of [44100, 32000, 59641]) {
    const mixer = new AudioMixer(rate)
    const render = (frames: number) => {
      const left = new Float32Array(frames), right = new Float32Array(frames)
      assert.deepEqual(mixer.render(left, right), [])
      return { left, right }
    }
    try {
      for (const offset of [false, true]) {
        mixer.command({ op: 'load', id: 1, kind: 'midi', asset: decodeMidi(pairedNotes(offset)), settings: defaultSoundSettings() })
        mixer.command({ op: 'set', id: 1, property: 'frequency', value: frequency })
        mixer.command({ op: 'play', id: 1 })
        for (const frames of [1, 13, 17, 128, Math.ceil(rate * .03)]) render(frames)
        const verify = (block: ReturnType<typeof render>) => {
          assert(block.left.some(sample => Math.abs(sample) > .02))
          if (offset) assert(block.right.every(sample => Math.abs(sample) < 1e-8), `${rate}/${frequency}`)
          else assert(block.right.some(sample => Math.abs(sample) > .04))
        }
        verify(render(599))
        mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
        mixer.command({ op: 'set', id: 1, property: 'position', value: 44100 * 32 + 7 })
        const silent = render(517)
        assert(silent.left.every(value => value === 0) && silent.right.every(value => value === 0))
        mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
        verify(render(601))
      }
    } finally {
      mixer.command({ op: 'shutdown' })
      assert.equal(mixer.inspect().voices, 0)
    }
  }
})

test('looping through a fractional last output sample carries the new opening phase exactly once', () => {
  // 113 ticks at 997 PPQ is 2499.147... source samples. KRKR's Web
  // transport exposes 2500 integral samples, including the rounded tail.
  const asset = decodeMidi(midi([[0, 0xc0, 16, 0, 0xb0, 10, 0, 0, 0x90, 69, 100, 113, ...end]], 997))
  assert.equal(asset.sampleCount, 2500)
  const rate = 48000, mixer = new AudioMixer(rate)
  try {
    mixer.command({ op: 'load', id: 1, kind: 'midi', asset, settings: { ...defaultSoundSettings(), looping: true } })
    mixer.command({ op: 'play', id: 1 })
    const left = new Float32Array(rate), right = new Float32Array(rate)
    assert.deepEqual(mixer.render(left, right), [])
    let error = 0
    for (let i = 0; i < rate; i++) {
      const age = (i * 44100 % (2500 * rate)) / (rate * 44100)
      const phase = 2 * Math.PI * 440 * (age + 1 / rate)
      const value = Math.sin(phase) + .33 * Math.sin(phase * 3) + .2 * Math.sin(phase * 5)
      const level = Math.min(1, age / .005) * strike
      error = Math.max(error, Math.abs(left[i]! - value * level))
    }
    assert(error < 1e-7, `fractional loop error ${error}`)
    assert(right.every(sample => sample === 0))
  } finally { mixer.command({ op: 'shutdown' }) }
})

test('the first attack after a twenty-hour rest has no phase contribution from an earlier bent or released part', () => {
  // 1 PPQ, default tempo. 0x88 0xe5 0x00 is 144000 ticks. The interval
  // after the new note is exactly representable at both score positions.
  const wheel = [0, 0xb0, 101, 0, 0, 0xb0, 100, 0, 0, 0xb0, 6, 127, 0, 0xe0, 127, 127]
  const finalNote = [0, 0xc0, 16, 0, 0x90, 71, 100, 4, ...end]
  const reference = new MidiSynth(decodeMidi(midi([finalNote], 1)))
  const controls = [[], [0, 0x90, 60, 80, 0, 0x80, 60, 0], [0, 0x90, 65, 90, 0, 0xb0, 120, 0]]
  const scores = controls.map(early => new MidiSynth(decodeMidi(midi([[
    ...early, ...wheel, 0x88, 0xe5, 0x00, 0xe0, 0, 64, ...finalNote,
  ]], 1))))
  reference.seek(1 / 64)
  for (const score of scores) {
    score.seek(72000 + 1 / 64)
    assert.equal(score.activeNotes, 1)
  }
  for (let frame = 0; frame < 1024; frame++) {
    const time = 1 / 64 + frame / 32768
    reference.render(time, 1 / 32768)
    for (const score of scores) {
      score.render(72000 + time, 1 / 32768)
      assert.equal(score.left, reference.left)
      assert.equal(score.right, reference.right)
    }
  }
})

test('tempo changes and SMPTE frame clocks keep a delayed octave in phase with its uninterrupted score', () => {
  // At tick 23 switch from 500000 to 750000 microseconds per quarter.
  // A fixed 29.97 fps clock with 80 subframes ignores the tempo message.
  for (const [division, start] of [[457, (23 * .5 + 13 * .75) / 457], [0xe350, 36 * 100 / (2997 * 80)]] as const) {
    const asset = decodeMidi(midi([
      [23, 0xff, 0x51, 3, 0x0b, 0x71, 0xb0, 101, ...end],
      [0, 0xc0, 16, 0, 0xb0, 10, 0, 36, 0x90, 81, 100, 0x82, 0, ...end],
    ], division))
    assert(Math.abs(asset.events.at(-1)!.time - start) < 1e-14)
    const live = new MidiSynth(asset), direct = new MidiSynth(asset)
    const rate = 44100, at = Math.ceil((start + .01) * rate)
    direct.seek(at / rate)
    let error = 0
    for (let i = 0; i < at + 1024; i++) {
      const time = i / rate
      live.render(time, 1 / rate)
      if (i < at) continue
      direct.render(time, 1 / rate)
      const phase = 2 * Math.PI * 880 * (time + 1 / rate - start)
      const waveform = Math.sin(phase) + .33 * Math.sin(3 * phase) + .2 * Math.sin(5 * phase)
      const sample = waveform * strike
      error = Math.max(error, Math.abs(sample - live.left), Math.abs(sample - direct.left))
    }
    assert(error < 1e-9, `division ${division}, error ${error}`)
  }
})
