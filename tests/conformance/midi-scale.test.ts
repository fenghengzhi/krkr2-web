import assert from 'node:assert/strict'
import test from 'node:test'
import { MidiSynth } from '../../src/engine/media/midi-synth.ts'
import { MidiPitch, modulatedSeconds } from '../../src/engine/media/midi-pitch.ts'
import { decodeMidi } from '../../src/formats/audio/midi.ts'
import { midi } from '../helpers/audio.ts'
import { gsScalePacket, midiPitchLong } from '../helpers/midi-pitch.ts'
import { gsPartPacket, gsReceivePacket, gsResetPacket } from '../helpers/midi-rhythm.ts'

const send = (s: MidiSynth, status: number, ...data: number[]) => s.rawMessage({ status, data })
const reset = (s: MidiSynth) => send(s, 0xf0, ...gsResetPacket())
function note(s: MidiSynth, key: number, channel = 0) {
  send(s, 0xc0 + channel, 48)
  send(s, 0x90 + channel, key, 100)
}
function render(s: MidiSynth, first = 0, count = 1024, rate = 44100) {
  const pcm = new Float64Array(count)
  for (let i = 0; i < count; i++) {
    s.render((first + i) / rate, 1 / rate)
    assert(Number.isFinite(s.left) && Number.isFinite(s.right))
    pcm[i] = s.left
  }
  return pcm
}
function close(actual: Float64Array, reference: Float64Array, tolerance: number) {
  assert.equal(actual.length, reference.length)
  let peak = 0, error = 0
  for (let i = 0; i < actual.length; i++) {
    peak = Math.max(peak, Math.abs(reference[i]!))
    error = Math.max(error, Math.abs(reference[i]! - actual[i]!))
  }
  assert(peak > .001, 'A silent reference cannot verify tuning')
  assert(error < tolerance, `Peak sample error ${error} exceeds ${tolerance}`)
}
function fine(s: MidiSynth, channel: number, cents: number) {
  // RPN 1 encodes each quarter semitone in exactly 2048 steps.
  const value = 8192 + cents * 8192 / 100
  assert(Number.isInteger(value))
  for (const [cc, data] of [[101, 0], [100, 1], [6, value >> 7], [38, value & 127]] as const)
    send(s, 0xb0 + channel, cc, data)
}

test('GS scale cents are indexed from C in each octave and combine with fine and coarse tuning', () => {
  const cents = [-50, 25, -25, 50, 0, -25, 25, 50, 0, -50, 25, 50]
  for (const key of Array.from({ length: 24 }, (_, i) => i + 48)) {
    const actual = new MidiSynth(), reference = new MidiSynth()
    reset(actual)
    send(actual, 0xf0, ...gsScalePacket(1, cents, 0x7f))
    fine(actual, 0, 25)
    for (const [cc, value] of [[101, 0], [100, 2], [6, 76]] as const) send(actual, 0xb0, cc, value)
    fine(reference, 0, 25 + cents[key % 12]!)
    note(actual, key); note(reference, key + 12)
    assert.deepEqual(render(actual), render(reference))
  }
  const pitch = new MidiPitch()
  pitch.setScale([0, 127, 64], 0, 3)
  assert.equal(pitch.tuning(0, false), -.64)
  assert.equal(pitch.tuning(121, false), .63)
  assert.equal(pitch.tuning(62, false), 0)
})

test('a GS write reaches the addressed part at EOX and a shorter prefix preserves higher pitch classes', () => {
  const full = gsScalePacket(1, [50, -25, 0, 0, 0, 0, 0, 0, 0, 0, 0, 25])
  for (const mode of ['inactive', 'interrupted', 'unfinished', 'complete', 'escaped', 'overlong', 'controller', 'partial', 'gm', 'gs', 'xg']) {
    const actual = new MidiSynth(), reference = new MidiSynth()
    if (mode !== 'inactive') reset(actual)
    if (mode === 'escaped') send(actual, 0xf7, 0xf0, ...full)
    else if (mode === 'overlong') send(actual, 0xf0, ...full.slice(0, -2), ...new Array<number>(4096).fill(64), 0xf7)
    else {
      send(actual, 0xf0, ...full.slice(0, 11))
      if (mode === 'interrupted') send(actual, 0xb0, 1, 0)
      if (mode !== 'unfinished') send(actual, 0xf7, ...full.slice(11))
    }
    if (mode === 'partial') send(actual, 0xf0, ...gsScalePacket(1, [-50]))
    if (mode === 'gm') send(actual, 0xf0, 0x7e, 0x7f, 9, 1, 0xf7)
    if (mode === 'xg') send(actual, 0xf0, 0x43, 0x10, 0x4c, 0, 0, 0x7e, 0, 0xf7)
    if (mode === 'gs') reset(actual)
    if (mode === 'controller') send(actual, 0xb0, 121, 0)
    const active = ['complete', 'escaped', 'overlong', 'controller', 'partial'].includes(mode)
    for (const [key, cents] of [[60, mode === 'partial' ? -50 : 50], [61, -25], [71, 25]] as const) {
      fine(reference, 0, active ? cents : 0)
      note(actual, key); note(reference, key)
    }
    assert.deepEqual(render(actual), render(reference), mode)
  }
})

test('remapped GS parts use independent scale tables and held notes retain their original tuning', () => {
  const actual = new MidiSynth(), reference = new MidiSynth()
  reset(actual)
  for (const [channel, cents] of [[0, 50], [1, -50]] as const) {
    send(actual, 0xf0, ...gsScalePacket(channel + 1, [cents]))
    fine(reference, channel, cents)
    for (const synth of [actual, reference]) {
      send(synth, 0xb0 + channel, 10, channel ? 127 : 0)
      send(synth, 0xc0 + channel, 48)
    }
  }
  send(actual, 0xf0, ...gsReceivePacket(2, 1))
  send(actual, 0x90, 60, 100)
  send(reference, 0x90, 60, 100); send(reference, 0x91, 60, 100)
  send(actual, 0xf0, ...gsScalePacket(2, [25]))
  fine(reference, 1, 25)
  send(actual, 0x90, 72, 100)
  send(reference, 0x90, 72, 100); send(reference, 0x91, 72, 100)
  for (let i = 0; i < 4096; i++) {
    actual.render(i / 48000, 1 / 48000)
    reference.render(i / 48000, 1 / 48000)
    assert.equal(actual.left, reference.left)
    assert.equal(actual.right, reference.right)
  }
})

test('kit notes obey GS scale and fine tuning, ignore coarse changes and have independent sample clocks', () => {
  for (const key of [36, 38, 42]) {
    const scaled = new MidiSynth(), control = new MidiSynth(), normal = new MidiSynth()
    reset(scaled)
    const cents = new Array<number>(12).fill(0)
    cents[key % 12] = 50
    send(scaled, 0xf0, ...gsScalePacket(0, cents))
    // Coarse tuning on the kit should not change its clock.
    send(scaled, 0xb9, 101, 0); send(scaled, 0xb9, 100, 2); send(scaled, 0xb9, 6, 76)
    fine(control, 9, 50)
    for (const synth of [scaled, control, normal]) note(synth, key, 9)
    // A simultaneously sounding but muted kit must not advance another
    // part's pseudo-random sequence, even when their note numbers match.
    send(scaled, 0xf0, ...gsPartPacket(1, 1))
    send(scaled, 0xb0, 7, 0); note(scaled, key)
    const raised = render(scaled)
    assert.deepEqual(raised, render(control))
    assert.notDeepEqual(raised, render(normal))
    send(scaled, 0xf0, ...gsScalePacket(0, new Array<number>(12).fill(0)))
    assert.deepEqual(render(scaled, 1024), render(control, 1024), 'held drum must retain its tuning')
  }
})

test('a 5 Hz modulation wheel integrates fractional cycles and long scores without rendering intervening samples', () => {
  // Independent midpoint quadrature for one cycle plus a fractional tail.
  const integrate = (start: number, length: number) => {
    const steps = 32768
    let sum = 0
    for (let i = 0; i < steps; i++) {
      const at = start + (i + .5) * length / steps
      sum += 2 ** (Math.sin(10 * Math.PI * at) * 30 / 1200)
    }
    return sum * length / steps
  }
  const start = .135, tail = .073, period = integrate(0, .2), end = integrate(start, tail)
  assert(Math.abs(modulatedSeconds(start, tail, 1) - end) < 1e-11)
  assert(Math.abs(modulatedSeconds(start, 86000 + tail, 1) - (430000 * period + end)) < 1e-8)
  assert.equal(modulatedSeconds(start, 72000, 0), 72000)
})

test('seeking through CC1, bend and a second scale change reconstructs the sounding melody and drums', () => {
  const reset = gsResetPacket(0x7f), tune = gsScalePacket(1, [0, 0, 0, 0, 0, 0, 0, 0, 0, 50]),
    second = gsScalePacket(1, [0, 0, 0, 0, 0, 0, 0, 0, 0, -25]),
    drums = gsScalePacket(0, [25, 0, -50])
  const score = decodeMidi(midi([[
    0, 0xf0, reset.length, ...reset, 0, 0xf0, tune.length, ...tune, 0, 0xf0, drums.length, ...drums,
    0, 0xc0, 48, 0, 0x90, 69, 100,
    20, 0xb0, 1, 127, 10, 0xe0, 0, 96,
    10, 0xf0, second.length, ...second, 0, 0x90, 81, 90,
    10, 0x99, 36, 100, 0, 0xb9, 1, 90, 0, 0xe9, 0, 48,
    10, 0x99, 38, 100, 0, 0xb0, 1, 15, 0, 0xe0, 0, 64,
    20, 0xb0, 121, 0, 60, 0xff, 0x2f, 0,
  ]], 100))
  for (const rate of [44100, 48000]) {
    const normal = new MidiSynth(score), history = render(normal, 0, rate * .6, rate)
    for (const at of [.18, .28, .35, .44]) {
      const direct = new MidiSynth(score), start = Math.round(rate * at)
      direct.seek(start / rate)
      close(render(direct, start, 1024, rate), history.slice(start, start + 1024), 1e-8)
    }
  }
})

test('seeking past 200 short kit notes never steals the sustained opening note', () => {
  const track = [0, 0xc0, 48, 0, 0x90, 69, 100]
  for (let i = 0; i < 200; i++) track.push(2, 0x99, 42, 90)
  track.push(100, 0xff, 0x2f, 0)
  const actual = new MidiSynth(decodeMidi(midi([track], 100))),
    melody = new MidiSynth(decodeMidi(midiPitchLong()))
  actual.seek(2.4)
  melody.seek(2.4)
  assert.equal(actual.activeNotes, 1)
  close(render(actual, 105840), render(melody, 105840), 1e-9)
})
