import assert from 'node:assert/strict'
import test from 'node:test'
import { MidiSynth } from '../../src/engine/media/midi-synth.ts'
import { midiVelocityGain } from '../../src/engine/media/midi-volume.ts'
import { decodeMidi } from '../../src/formats/audio/midi.ts'
import { midi } from '../helpers/audio.ts'
import { concertScore } from '../helpers/midi-concert.ts'
import { gsPartPacket, gsReceivePacket, gsResetPacket } from '../helpers/midi-rhythm.ts'

const message = (synth: MidiSynth, status: number, ...data: number[]) => synth.rawMessage({ status, data })
const end = [0xff, 0x2f, 0]
const marker = (id: number, key: number, velocity: number) => [0, 0x90 + id, key, velocity]
function fill(synth: MidiSynth, id: number, count: number) {
  message(synth, 0xb0 + id, 7, 0)
  for (let i = 0; i < count; i++) message(synth, 0x90 + id, i, 80)
}
function sameAudio(actual: MidiSynth, reference: MidiSynth, start: number, frames: number, rate: number) {
  let error = 0, peak = 0
  for (let i = start; i < start + frames; i++) {
    actual.render(i / rate, 1 / rate)
    reference.render(i / rate, 1 / rate)
    assert.equal(actual.activeNotes, reference.activeNotes)
    error = Math.max(error, Math.abs(actual.left - reference.left), Math.abs(actual.right - reference.right))
    peak = Math.max(peak, Math.abs(reference.left), Math.abs(reference.right))
  }
  assert(peak > .001)
  assert(error < 1e-9, `${rate} Hz from frame ${start}, stereo error ${error}`)
}

test('all 127 MIDI strikes preserve the center and use DLS attenuation independently of CC7 and expression', () => {
  // Equivalent rational interpolation of the nine extra bits, saturating
  // at 65535. Also check known points on either side of the midpoint.
  assert.equal(midiVelocityGain(0), 0)
  for (const [velocity, expanded] of [[1, 512], [32, 16384], [64, 32768], [65, 33288],
    [72, 36929], [100, 51492], [126, 65015], [127, 65535], [255, 65535]])
    assert.equal(midiVelocityGain(velocity), (expanded / 65535) ** 2)
  for (const id of [0, 9]) for (let velocity = 1; velocity <= 127; velocity++) {
    const expanded = Math.min(65535, velocity * 512 + Math.floor(Math.max(velocity - 64, 0) * 512 / 63))
    const db = 40 * Math.log10(expanded / 65535), gain = 10 ** (db / 20)
    const start = (v: number) => {
      const synth = new MidiSynth()
      message(synth, 0xc0 + id, 16)
      message(synth, 0xb0 + id, 7, 87)
      message(synth, 0xb0 + id, 10, 39)
      message(synth, 0x90 + id, 36, v)
      return synth
    }
    const actual = start(velocity), full = start(127)
    let peak = 0, error = 0
    for (let i = 0; i < 400; i++) {
      if (i === 200) for (const synth of [actual, full]) message(synth, 0xb0 + id, 11, 57)
      actual.render(i / 44100, 1 / 44100)
      full.render(i / 44100, 1 / 44100)
      peak = Math.max(peak, Math.abs(full.left))
      error = Math.max(error, Math.abs(full.left * gain - actual.left), Math.abs(full.right * gain - actual.right))
    }
    assert(peak > .001 && error < 1e-13, `part ${id}, velocity ${velocity}, error ${error}`)
  }
})

test('every part can replace its own oldest note at capacity without disturbing newer ones', () => {
  for (let id = 0; id < 16; id++) {
    const actual = new MidiSynth(), expected = new MidiSynth()
    for (const synth of [actual, expected]) {
      if (id === 9) {
        // Let the drum part choose a sustained instrument for this check.
        message(synth, 0xf0, ...gsResetPacket())
        message(synth, 0xf0, ...gsPartPacket(0, 0))
      }
      message(synth, 0xc0 + id, 16)
      if (synth === actual)
        for (let key = 0; key < 127; key++) message(synth, 0x90 + id, key, 64)
      message(synth, 0x90 + id, 127, 80)
      message(synth, 0x90 + id, 127, 100)
      for (let key = 1; key < 127; key++) message(synth, 0x80 + id, key, 0)
    }
    // The 126 release tails have drained. Key zero must have given up
    // its slot and the two strikes on key 127 must still be present.
    sameAudio(actual, expected, 44100, 128, 44100)
  }
})

test('a full Web bank admits only an equal or higher priority GS part, even after routing', () => {
  const order = [9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15]
  for (const existing of order) for (const incoming of order) {
    if (existing === incoming) continue
    const synth = new MidiSynth()
    fill(synth, existing, 128)
    message(synth, 0x90 + incoming, 69, 127)
    assert.equal(synth.activeNotes, 128)
    message(synth, 0xb0 + existing, 120, 0)
    assert.equal(synth.activeNotes, Number(order.indexOf(incoming) < order.indexOf(existing)),
      `part ${incoming} against ${existing}`)
  }
  const routed = new MidiSynth()
  message(routed, 0xf0, ...gsResetPacket())
  message(routed, 0xf0, ...gsReceivePacket(0, 16))
  fill(routed, 14, 128)
  message(routed, 0x9f, 36, 100)
  message(routed, 0xbe, 120, 0)
  const drum = new MidiSynth()
  message(drum, 0x99, 36, 100)
  sameAudio(routed, drum, 0, 1024, 48000)
})

test('the release comparison protects damper-held notes and respects equal-gain ties and cross-part age', () => {
  for (const mode of ['held', 'sustained', 'quiet', 'tie', 'older'] as const) {
    const full = new MidiSynth(), remaining = new MidiSynth()
    fill(full, 0, 126)
    const first = mode === 'older' ? 3 : 5, second = 5
    const struck = (synth: MidiSynth, id: number, note: number, velocity: number) => {
      message(synth, 0xc0 + id, 16)
      message(synth, 0x90 + id, note, velocity)
    }
    const secondVelocity = mode === 'quiet' ? 64 : 100
    struck(full, first, 60, 100)
    struck(full, second, 64, secondVelocity)
    const keepFirst = mode === 'quiet' || mode === 'sustained'
    if (keepFirst) struck(remaining, first, 60, 100)
    else struck(remaining, second, 64, secondVelocity)
    for (const synth of [full, remaining]) {
      for (let frame = 0; frame < 512; frame++) synth.render(frame / 48000, 1 / 48000)
      if (mode === 'sustained') {
        // Key 64 is already releasing when the damper catches key 60.
        message(synth, 0x80 + second, 64, 0)
        message(synth, 0xb0 + first, 64, 127)
        message(synth, 0x80 + first, 60, 0)
      } else if (mode !== 'held') {
        if (mode !== 'older') message(synth, 0x80 + first, 60, 0)
        message(synth, 0x80 + second, 64, 0)
      }
      struck(synth, 2, 69, 127)
    }
    message(full, 0xb0, 120, 0)
    sameAudio(full, remaining, 512, 2048, 48000)
  }
})

test('a music restore reconstructs the quietest tail between device samples and keeps the original attack', () => {
  // A fully occupied bank. Channel 1 is protected. Channel 6 has
  // a quieter tail after expression changes, despite a louder strike.
  const backing = [0, 0xb0, 7, 0]
  for (let key = 0; key < 126; key++) backing.push(...marker(0, key, 90))
  const score = (dense: boolean) => decodeMidi(midi([[
    ...(dense ? backing : []), 0, 0xc3, 16, 0, 0xc5, 16, 0, 0xc2, 16,
    ...marker(3, 69, 64), ...(dense ? marker(5, 72, 127) : []),
    49, 0x83, 69, 0, 0, 0x85, 72, 0, 1, 0xb5, 11, 12,
    1, 0x92, 81, 64, 0, 0xb0, 120, 0, 0x83, 0, ...end,
  ]], 997))
  for (const rate of [8000, 44100, 48000]) {
    const full = score(true), expected = score(false)
    const from = Math.ceil(51 * rate / 1994)
    for (const seek of [false, true]) {
      const actual = new MidiSynth(full), reference = new MidiSynth(expected)
      for (const synth of [actual, reference]) {
        if (seek) synth.seek(from / rate)
        else for (let i = 0; i < from; i++) synth.render(i / rate, 1 / rate)
      }
      sameAudio(actual, reference, from, 1024, rate)
    }
  }
})

test('a crowded score keeps both soloists at the same phase on first play, seek, and rewind', () => {
  const full = new MidiSynth(decodeMidi(concertScore(true))), pair = new MidiSynth(decodeMidi(concertScore(false)))
  for (const rate of [8000, 44100, 48000, 96000]) {
    for (const synth of [full, pair]) {
      synth.rewind(0)
      for (let i = 0; i < Math.ceil(rate * .037); i++) synth.render(i / rate, 1 / rate)
    }
    sameAudio(full, pair, Math.ceil(rate * .037), 1024, rate)
    for (const synth of [full, pair]) synth.seek(30)
    sameAudio(full, pair, rate * 30, 512, rate)
  }
})
