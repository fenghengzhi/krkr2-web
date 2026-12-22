import assert from 'node:assert/strict'
import test from 'node:test'
import { MidiSynth } from '../../src/engine/media/midi-synth.ts'
import { decodeMidi } from '../../src/formats/audio/midi.ts'
import { midiHeldUntilRelease, midiSustainFile } from '../helpers/midi-sustain.ts'

test('pedal-up at 31.2 seconds matches an authored note-off and differs from releasing one frame early', () => {
  const releaseScore = decodeMidi(midiHeldUntilRelease())
  assert.equal(releaseScore.sampleCount, 60 * 44100)
  assert.equal(releaseScore.events.find(e => e.status === 0x80)?.time, 31.2)
  for (const rate of [8000, 44100, 48000]) {
    const actual = new MidiSynth(decodeMidi(midiSustainFile()))
    const early = new MidiSynth(decodeMidi(midiSustainFile(true)))
    const reference = new MidiSynth(releaseScore)
    const boundary = rate * 312 / 10
    for (const synth of [actual, early, reference]) {
      synth.seek(31)
      for (let i = rate * 31; i < boundary; i++) synth.render(i / rate, 1 / rate)
    }
    actual.rawMessage({ status: 0xb0, data: [64, 0] }, boundary / rate)
    early.rawMessage({ status: 0x80, data: [69, 0] }, (boundary - 1) / rate)
    let distinct = 0
    for (let i = boundary; i < boundary + rate; i++) {
      actual.render(i / rate, 1 / rate)
      early.render(i / rate, 1 / rate)
      reference.render(i / rate, 1 / rate)
      assert.equal(actual.left, reference.left)
      assert.equal(actual.right, reference.right)
      if (Math.fround(early.left) !== Math.fround(reference.left)) distinct++
    }
    assert(distinct > rate / 2, `${rate} Hz: a one-sample discrepancy should change the audible tail`)
    assert.equal(actual.activeNotes, 0)
  }
})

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
