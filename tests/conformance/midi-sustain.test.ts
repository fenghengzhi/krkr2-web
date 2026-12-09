import assert from 'node:assert/strict'
import test from 'node:test'
import { MidiSynth } from '../../src/engine/media/midi-synth.ts'
import { decodeMidi } from '../../src/formats/audio/midi.ts'
import { midiSustainFile } from '../helpers/midi-sustain.ts'

test('pedal-held MIDI notes remain audible beyond thirty seconds and release normally without enlarging polyphony', () => {
  for (const channel of [0, 7]) {
    const actual = new MidiSynth(decodeMidi(midiSustainFile(false, channel))),
      reference = new MidiSynth(decodeMidi(midiSustainFile(true, channel)))
    // A complete 32-second device timeline at 1000 Hz, with no seek. Both
    // scores have the same note/program; only the key-versus-pedal hold differs.
    let lateEnergy = 0
    for (let frame = 0; frame < 32000; frame++) {
      actual.render(frame / 1000, .001); reference.render(frame / 1000, .001)
      assert.equal(actual.left, reference.left); assert.equal(actual.right, reference.right)
      if (frame >= 31000) lateEnergy += actual.left ** 2
    }
    assert(lateEnergy > 1); assert.equal(actual.activeNotes, 1)
    // Align the messages with the same completed device sample. The raw
    // pedal up and the reference key up must begin the identical release.
    actual.rawMessage({ status: 0xb0 + channel, data: [64, 0] })
    reference.rawMessage({ status: 0x80 + channel, data: [69, 0] })
    for (let frame = 32000; frame < 33000; frame++) {
      actual.render(frame / 1000, .001); reference.render(frame / 1000, .001)
      assert.equal(actual.left, reference.left); assert.equal(actual.right, reference.right)
    }
    assert.equal(actual.left, 0); assert.equal(actual.activeNotes, 0)
  }
  const capped = new MidiSynth()
  capped.rawMessage({ status: 0xc0, data: [48] })
  capped.rawMessage({ status: 0xb0, data: [64, 127] })
  for (let note = 0; note < 129; note++) capped.rawMessage({ status: 0x90, data: [69, 100] })
  capped.rawMessage({ status: 0xb0, data: [123, 0] })
  capped.render(31, .001)
  assert.equal(capped.activeNotes, 128, 'Pedal sustain retains the existing voice cap')
  capped.rawMessage({ status: 0xb0, data: [64, 0] })
  capped.render(32, .001)
  assert.equal(capped.activeNotes, 0); assert.equal(capped.left, 0); assert.equal(capped.right, 0)
})
