import type { MidiAsset, MidiEvent } from '../ports/audio.ts'
import { MidiPitch, modulatedSeconds } from './midi-pitch.ts'
import { resetsNativeSmfModule } from './midi-reset.ts'
import { midiVelocityGain } from './midi-volume.ts'
interface Channel {
  level: number
  expression: number
  pan: readonly [number, number]
  program: number
  bend: number
  pitch: MidiPitch
  sustain: boolean
  mono: boolean
  modulation: number
  percussion: boolean
}
interface Note {
  channel: number
  key: number
  velocityGain: number
  born: number
  released?: number
  held: boolean
  /** Melodic cycles, or the drum sample clock's displacement in seconds. */
  phase: number
  family: number
  tuning: number
  percussion: boolean
}
interface PhaseClock {
  cycles: Float64Array
  times: Float64Array
  target: number
}
// The bell partial is 2.76 = 69/25 times the fundamental. Restarting it
// after each fundamental cycle introduces a discontinuity at every wrap.
const phasePeriod = (family: number) => family === 1 || family === 14 ? 25 : 1
const eventTime = (event: MidiEvent) => event.outputTime ?? event.time
const channel = (bufferVolume = 127, previous?: Channel, percussion = false): Channel => ({
  level: Math.trunc(100 * bufferVolume / 127) / 127,
  expression: 1,
  pan: previous?.pan ?? [Math.SQRT1_2, Math.SQRT1_2],
  program: previous?.program ?? 0,
  bend: 0,
  pitch: new MidiPitch(previous?.pitch),
  sustain: false,
  mono: previous?.mono ?? false,
  modulation: 0,
  percussion: previous?.percussion ?? percussion,
})
const tau = 2 * Math.PI
const releaseSeconds = (family: number) => family === 5 || family === 11 ? .25 : .09
const drumDecay = (key: number) => key < 40 ? 14 : 35
const cutoff = Math.log(1000)
const voiceLimit = 128
// Least to most protected GS part, with the drum channel last.
const partOrder = [15, 14, 13, 12, 11, 10, 8, 7, 6, 5, 4, 3, 2, 1, 0, 9]
function releaseGain(note: Note, time: number): number {
  return note.released === undefined ? 1 : Math.exp(-(time - note.released) / releaseSeconds(note.family))
}
function envelopeAt(note: Note, age: number, release: number): number {
  if (note.percussion) return Math.exp(-age * drumDecay(note.key))
  const family = note.family, attack = family === 5 || family === 11 ? .08 : .005
  let level = Math.min(1, age / attack) * release
  if (family === 0 || family === 1 || family === 3 || family === 4 || family === 12 || family === 13 || family === 14)
    level *= Math.exp(-age / (family === 1 ? .65 : family === 4 ? 1.8 : 2.5))
  return level
}
function voiceGain(note: Note, part: Channel, envelope: number): number {
  return envelope * note.velocityGain * (part.level * part.level) * (part.expression * part.expression) * .15
}
// One short noise sample shared by the instrument bank. Indexing it by the
// note's clock keeps a cymbal's waveform independent of concurrent drums,
// the output sample rate and the number of samples skipped on a seek.
const drumNoise = new Float32Array(32768)
for (let i = 0, state = 0x12345678; i < drumNoise.length; i++) {
  state ^= state << 13
  state ^= state >>> 17
  state ^= state << 5
  drumNoise[i] = state / 2147483648
}
function noiseAt(seconds: number, key: number): number {
  const sample = seconds * 44100 + key * 257, index = Math.floor(sample), fraction = sample - index,
    mask = drumNoise.length - 1
  return drumNoise[index & mask]! * (1 - fraction) + drumNoise[(index + 1) & mask]! * fraction
}
function panGains(value: number): readonly [number, number] {
  // Selected Microsoft GM device curve, not a transformation of the MIDI
  // bytes sent by KRKR. SynthEngine.cpp 4db4520, ControlChange / UpdateVoice:
  // centered procedural instruments have no additional DLS region pan.
  const offset = ((value & 127) - 64) / 127
  if (offset === 0) return [Math.SQRT1_2, Math.SQRT1_2]
  const angle = (Math.max(-.5, Math.min(.5, offset)) + .5) * Math.PI / 2
  return [Math.cos(angle), Math.sin(angle)]
}
const defaultReceivers = () => Array.from({ length: 16 }, (_, part) => [part])
// Module-level reset recognition is separate from KRKR's F0-prefix volume
// resend. A scale block has 7 header bytes, 12 offsets and a checksum.
// Retain one extra byte to distinguish overlength messages at EOX.
const exclusiveLimit = 7 + 12 + 1 + 1
const gsModeSet = [0x41, 0x10, 0x42, 0x12, 0, 0, 0x7f]
const xgOn = [0x43, 0x10, 0x4c, 0, 0, 0x7e, 0]
const gsAddress = (payload: number[]) => payload.length >= 9 && payload[0] === 0x41 &&
  payload[2] === 0x42 && payload[3] === 0x12 && payload[4] === 0x40
const gsReset = (payload: number[]) => payload.length === 9 && gsAddress(payload) && payload[5] === 0 && payload[6] === 0x7f
function resetsModule(payload: number[]): boolean {
  const matches = (bytes: number[]) => bytes.every((value, at) => payload[at] === value)
  return (payload.length === 4 && payload[0] === 0x7e && payload[2] === 9 && (payload[3] === 1 || payload[3] === 3)) ||
    gsReset(payload) || matches(gsModeSet) ||
    (payload.length === xgOn.length && matches(xgOn))
}

/** Browser-resident procedural instrument bank. MIDI sequencing and controller
 * behavior are separate from timbre; a sample-bank backend can replace this. */
export class MidiSynth {
  private channels = Array.from({ length: 16 }, (_, id) => channel(127, undefined, id === 9))
  // MIDIImpl remembers CC7 on the outgoing channel. GS assigns that channel
  // to zero or more instrument parts at the device, after CC7 is scaled.
  private readonly inputs = Array.from({ length: 16 }, () => ({ volume: 100, used: false }))
  private receivers = defaultReceivers()
  private notes: Note[] = []
  private readonly oldest = new Int16Array(16)
  private readonly newer = new Int16Array(voiceLimit)
  private cursor = 0
  private time = 0
  private readonly modulationSteps = new Float64Array(16)
  private readonly phaseClock: PhaseClock = { cycles: new Float64Array(16), times: new Float64Array(16), target: 0 }
  private exclusive?: number[]
  private bufferVolume = 127
  private masterGain = 1
  private gsActive = false
  left = 0
  right = 0
  constructor(private readonly asset?: MidiAsset) {}
  get activeNotes(): number {
    return this.notes.length
  }
  setBufferVolume(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 127)
      throw new Error('Invalid MIDI buffer volume')
    if (this.bufferVolume === value) return
    this.bufferVolume = value
    for (const [id, input] of this.inputs.entries())
      if (input.used) this.sendVolume(id)
  }
  private sendVolume(input: number): void {
    const level = Math.trunc(this.inputs[input]!.volume * this.bufferVolume / 127) / 127
    for (const part of this.receivers[input]!) this.channels[part]!.level = level
  }
  private setReceiveChannel(part: number, input: number): void {
    const target = this.receivers[input]!
    if (target.includes(part)) return
    for (const parts of this.receivers) {
      const index = parts.indexOf(part)
      if (index >= 0) { parts.splice(index, 1); break }
    }
    target.push(part)
    target.sort((a, b) => a - b)
  }
  reset(): void {
    this.resetSequence(false)
  }
  private resetSequence(keepParameters: boolean): void {
    this.notes = []
    if (keepParameters) {
      // StartPlay sends CC121 on the outgoing channels the song used.
      for (const [id, input] of this.inputs.entries()) {
        if (!input.used) continue
        for (const part of this.receivers[id]!) this.resetControllers(part, 0)
      }
    } else {
      this.channels = this.channels.map((_, id) => channel(this.bufferVolume, undefined, id === 9))
      this.receivers = defaultReceivers()
      this.masterGain = 1
      this.gsActive = false
    }
    for (const input of this.inputs) { input.used = false; input.volume = 100 }
    this.exclusive = undefined
    this.cursor = 0
    this.time = 0
  }
  seek(time: number): void {
    this.position(time, false)
  }
  /** MIDIImpl StopPlay/StartPlay rewinds tracks, silences notes and resets
   * controllers, but sends no ProgramChange. An instrument selected later in
   * the same song therefore remains selected on its next loop or replay;
   * the old GS device also retains pan, mono mode, registered tuning and its
   * GS rhythm-part assignment. A module reset is separate from transport. */
  rewind(time: number): void {
    this.position(time, true)
  }
  private position(time: number, keepParameters: boolean): void {
    this.resetSequence(keepParameters)
    if (time > 0) this.beforeSample(time)
  }
  private settlePart(id: number, at: number): void {
    const { times, cycles } = this.phaseClock, from = times[id]!
    if (from < 0 || from === at) return
    const state = this.channels[id]!
    const elapsed = at < from
      ? -modulatedSeconds(at, from - at, state.modulation)
      : modulatedSeconds(from, at - from, state.modulation)
    cycles[id] = cycles[id]! + elapsed * 440 * 2 ** (state.pitch.bendOffset(state.bend) / 12)
    times[id] = at
  }
  /** Process events strictly before this sample in score order. On a seek
   * each part starts at its first note. In playback the previous sample already
   * advanced each oscillator to this boundary at its old pitch. Subtract
   * only the interval from the first intervening event to the boundary,
   * then integrate it at the actual bends and modulation. No lookahead. */
  private beforeSample(time: number): void {
    this.time = time
    const events = this.asset?.events
    if (!events || this.cursor >= events.length || eventTime(events[this.cursor]!) >= time) return
    const clock = this.phaseClock
    clock.target = time
    clock.cycles.fill(0)
    clock.times.fill(-1)
    for (const note of this.notes) clock.times[note.channel] = time
    while (this.cursor < events.length && eventTime(events[this.cursor]!) < time) {
      const event = events[this.cursor++]!
      this.time = eventTime(event)
      if (event.status === 0xf0 || event.status === 0xf7)
        for (let id = 0; id < 16; id++) this.settlePart(id, this.time)
      else if (event.status < 0xf0)
        for (const part of this.receivers[event.status & 15]!) this.settlePart(part, this.time)
      this.applyMessage(event, true, clock)
    }
    this.time = time
    for (let id = 0; id < 16; id++) this.settlePart(id, time)
    this.retireSilentNotes()
    for (const note of this.notes) {
      const cycles = clock.cycles[note.channel]!
      if (note.percussion) {
        note.phase += cycles / 440
        continue
      }
      const period = phasePeriod(note.family)
      if (cycles === 0 && note.phase >= 0 && note.phase < period) continue
      const phase = (note.phase + cycles * 2 ** ((note.key - 69 + note.tuning) / 12)) % period
      note.phase = phase < 0 ? phase + period : phase
    }
  }
  /** Replaying messages on seek skips the normal sample-by-sample envelope
   * cleanup. Expired percussion must not evict an unchanged sustained part
   * when the replay reaches the voice limit. Keep original voice order. */
  private retireSilentNotes(): number {
    let keep = 0, sounding = 0
    for (const note of this.notes) {
      if (note.released !== undefined && this.time - note.released > cutoff * releaseSeconds(note.family)) continue
      if (note.percussion && (this.time - note.born) * drumDecay(note.key) > cutoff) continue
      this.notes[keep++] = note
      sounding |= 1 << note.channel
    }
    this.notes.length = keep
    return sounding
  }
  /** Mirror the compatible device's PriorityVictim traversal at the Web
   * bank's voice limit. Visit eligible parts in priority order, oldest
   * first within each. The age and release comparisons depend on that
   * order. Build the lists only on overflow, without sorting in render. */
  private makeRoom(part: number): boolean {
    this.oldest.fill(-1)
    for (let i = this.notes.length - 1; i >= 0; i--) {
      const id = this.notes[i]!.channel
      this.newer[i] = this.oldest[id]!
      this.oldest[id] = i
    }
    let victim = -1, quietest = Infinity
    for (const id of partOrder) {
      for (let i = this.oldest[id]!; i >= 0; i = this.newer[i]!) {
        const note = this.notes[i]!
        if (note.released === undefined) {
          // A key sustained by the damper is still a sounding voice.
          if (victim < 0 || i < victim) { victim = i; quietest = Infinity }
        } else {
          // Evaluate both output gains at this event, independent of
          // waveform phase or whether a seek skipped all earlier samples.
          const c = this.channels[id]!, envelope = envelopeAt(note, this.time - note.born, releaseGain(note, this.time))
          const gain = voiceGain(note, c, envelope) * (c.pan[0] + c.pan[1]) * this.masterGain
          if (gain < quietest) { victim = i; quietest = gain }
        }
      }
      if (id === part) break
    }
    if (victim < 0) return false
    // Array order is also the start order for simultaneous note-ons.
    this.notes.copyWithin(victim, victim + 1)
    this.notes.pop()
    return true
  }
  message(event: Pick<MidiEvent, 'status' | 'data'>): void {
    this.applyMessage(event, true)
  }
  /** Raw output goes straight to the module; it must neither scale its CC7
   * again nor overwrite the owning SMF track's remembered channel volume. */
  rawMessage(event: Pick<MidiEvent, 'status' | 'data'>, time = this.time): void {
    // Earlier file messages precede a live control on this sample. Events
    // exactly on the boundary still follow it when render() runs.
    this.beforeSample(time)
    this.applyMessage(event, false)
  }
  private applyMessage(event: Pick<MidiEvent, 'status' | 'data'>, fromFile: boolean, phaseOrigins?: PhaseClock): void {
    const { status, data } = event,
      id = status & 15,
      kind = status & 0xf0,
      a = data[0] ?? 0,
      b = data[1] ?? 0
    if (status === 0xf0 || status === 0xf7) {
      if (status === 0xf0) this.exclusive = []
      for (const value of data) {
        if (value === 0xf0) this.exclusive = []
        else if (value === 0xf7) {
          if (this.exclusive && resetsModule(this.exclusive)) {
            this.masterGain = 1
            this.gsActive = gsReset(this.exclusive)
            const resend = fromFile && resetsNativeSmfModule(event)
            this.receivers = defaultReceivers()
            this.channels = this.channels.map((_, id) => channel(resend ? this.bufferVolume : 127, undefined, id === 9))
            if (resend) for (const input of this.inputs) { input.volume = 100; input.used = true }
            this.notes = []
          } else if (this.exclusive && this.gsActive && gsAddress(this.exclusive) &&
              (this.exclusive[5]! & 0xf0) === 0x10) {
            // Older Windows GS numbering places the drum part first,
            // followed by channels 1..9 and then 11..16.
            const part = this.exclusive[5]! & 15, id = part === 0 ? 9 : part < 10 ? part - 1 : part
            const address = this.exclusive[6], value = this.exclusive[7]!
            if (address === 0x15 && this.exclusive.length === 9) this.channels[id]!.percussion = value !== 0
            // Microsoft MIDI 4db4520 DispatchSysEx / SetScaleTuning skips
            // the checksum and takes at most one octave, starting at C.
            if (address === 0x40) this.channels[id]!.pitch.setScale(this.exclusive, 7, this.exclusive.length - 8)
            // The legacy Windows GS device uses one-based receive channels
            // at address 40 1p 02 and leaves the part assigned on zero.
            if (address === 0x02 && value !== 0) this.setReceiveChannel(id, (value - 1) & 15)
          } else if (this.exclusive?.length === 6 && this.exclusive[0] === 0x7f &&
              this.exclusive[2] === 4 && this.exclusive[3] === 1) {
            // KRKR forwards F0/F7 unchanged. Universal real-time Device
            // Control: device id is not filtered by the selected Windows GM
            // behavior; ll/mm form one 14-bit master volume. The DLS concave
            // law is 40*log10(value/16383) dB, hence squared linear gain.
            // Microsoft MIDI 4db4520, UmpDispatcher::DispatchSysEx and
            // SynthEngine::SetMasterVolume / DlsUnits::ConcaveTransformDb.
            // This procedural bank uses exact silence for master volume zero;
            // it does not reproduce a physical GS device's noise floor.
            const value = this.exclusive[4]! + this.exclusive[5]! * 128
            this.masterGain = (value / 16383) ** 2
          }
          this.exclusive = undefined
        } else if (value < 0x80 && this.exclusive && this.exclusive.length < exclusiveLimit) {
          // Keep one byte beyond the longest exact match. Arbitrary bulk
          // dumps can span F7 events without growing retained synth state.
          this.exclusive.push(value)
        } else if (value >= 0x80 && value < 0xf8) this.exclusive = undefined
      }
      return
    }
    if (status < 0xf8) this.exclusive = undefined
    if (status >= 0xf0) return
    const input = this.inputs[id]!
    if (kind === 0x90 && fromFile) {
      // MIDIImpl sends this before the first note-on, including velocity zero.
      // A raw controller sent before a track's delayed first note cannot
      // replace the owner's initial remembered CC7 at this boundary.
      if (!input.used) this.sendVolume(id)
      input.used = true
    }
    if (fromFile && kind === 0xb0 && a === 7) {
      input.volume = b; input.used = true
      this.sendVolume(id)
      return
    }
    for (const part of this.receivers[id]!) this.channelMessage(part, kind, a, b, phaseOrigins)
    if (fromFile && kind === 0xb0 && a === 121) {
      input.volume = 100; input.used = true
      this.sendVolume(id)
    }
  }
  private channelMessage(id: number, kind: number, a: number, b: number, phaseOrigins?: PhaseClock): void {
    const c = this.channels[id]!
    if (kind === 0x90 && b) {
      // Older Windows GS melodic behavior; KRKR2 forwards these channel
      // messages through MIDI_MAPPER. Mono note-on releases still-held
      // voices even with damper on, without restarting existing release tails.
      // Microsoft MIDI SynthEngine.cpp (4db4520bd0e95ed224bb4458ad810091df783aac),
      // NoteOn / ControllerMonoMode; this does not emulate the GS sound bank.
      if (c.mono)
        for (const note of this.notes)
          if (note.channel === id && note.released === undefined) {
            note.held = false
            note.released = this.time
          }
      if (phaseOrigins) {
        // After a reset, a cut or a long release, start a fresh origin.
        // Subtracting hours of silent, bent cycles at the next note-on
        // can erase the fractional cycles needed for its opening samples.
        const sounding = this.retireSilentNotes()
        if (!(sounding & (1 << id))) phaseOrigins.cycles[id] = 0
        phaseOrigins.times[id] = this.time
      } else if (this.notes.length >= voiceLimit) this.retireSilentNotes()
      if (this.notes.length >= voiceLimit && !this.makeRoom(id)) return
      const tuning = c.pitch.tuning(a, c.percussion)
      this.notes.push({
        channel: id,
        key: a,
        velocityGain: midiVelocityGain(b),
        born: this.time,
        held: true,
        // The drum renderer already adds the note's age at the target.
        // Only newly born voices need to subtract it from the origin.
        phase: !phaseOrigins ? 0 : c.percussion ? this.time - phaseOrigins.target - phaseOrigins.cycles[id]! / 440
          : -phaseOrigins.cycles[id]! * 2 ** ((a - 69 + tuning) / 12),
        family: c.program >> 3,
        tuning,
        percussion: c.percussion,
      })
    } else if (kind === 0x80 || kind === 0x90) {
      // KRKR forwards note-off (including velocity-zero note-on) unchanged.
      // The selected Windows GS behavior releases every still-held voice for
      // this channel/key, not just one overlapping note. Other pitches and
      // channels, damper-held notes and already running release tails survive.
      // Microsoft MIDI 4db4520 SynthEngine::NoteOff / AllNotesOff.
      for (const note of this.notes)
        if (note.channel === id && note.key === a && note.held) {
          note.held = false
          if (!c.sustain) note.released = this.time
        }
    } else if (kind === 0xc0) c.program = a
    else if (kind === 0xe0) c.bend = (a + (b << 7) - 8192) / 8192
    else if (kind === 0xb0) {
      if (a === 7) c.level = b / 127
      else if (a === 11) c.expression = b / 127
      else if (a === 10) c.pan = panGains(b)
      else if (a === 1) c.modulation = b / 127
      else if (a === 64) {
        c.sustain = b >= 64
        if (!c.sustain)
          for (const note of this.notes)
            if (note.channel === id && !note.held && note.released === undefined)
              note.released = this.time
      } else if (a === 6 || a === 38 || (a >= 98 && a <= 101)) c.pitch.control(a, b)
      else if (a === 120) this.notes = this.notes.filter((note) => note.channel !== id)
      else if (a === 126 || a === 127) {
        c.mono = a === 126
        // Both mode messages perform All Sound Off on this channel. CC121
        // leaves this selection alone; a module reset restores poly mode.
        this.notes = this.notes.filter((note) => note.channel !== id)
      } else if (a === 123) {
        for (const note of this.notes)
          if (note.channel === id && note.held) {
            note.held = false
            if (!c.sustain) note.released = this.time
          }
      } else if (a === 121) this.resetControllers(id, b)
    }
  }
  private resetControllers(id: number, value: number): void {
    const previous = this.channels[id]!, reset = channel(127, previous)
    // CC121=0 preserves device CC7 and pan. A file's separate volume
    // resend is applied on its input channel after this device reset.
    if (value === 0) reset.level = previous.level
    else reset.pan = [Math.SQRT1_2, Math.SQRT1_2]
    this.channels[id] = reset
    for (const note of this.notes)
      if (note.channel === id && !note.held && note.released === undefined) note.released = this.time
  }
  /** Consume due messages without generating a sample. MIDIImpl processes
   * every event at the final tick before noticing EOT and rewinding/stopping. */
  advanceEvents(time: number): void {
    this.beforeSample(time)
    if (this.asset)
      while (this.cursor < this.asset.events.length &&
          eventTime(this.asset.events[this.cursor]!) === time)
        this.message(this.asset.events[this.cursor++]!)
  }
  render(time: number, step: number): void {
    if (time + 1e-8 < this.time) this.seek(time)
    this.advanceEvents(time)
    this.left = this.right = 0
    let modulated = 0
    for (let i = this.notes.length - 1; i >= 0; i--) {
      const note = this.notes[i]!,
        c = this.channels[note.channel]!,
        age = time - note.born,
        family = note.family
      const release = releaseGain(note, time)
      // A key-up note can still be held by CC64. MIDIImpl forwards the
      // pedal unchanged; the melodic device releases it on pedal-up, not
      // after an arbitrary age. The existing 128-voice limit still applies.
      if (release < 0.001) {
        this.notes.splice(i, 1)
        continue
      }
      const envelope = envelopeAt(note, age, release)
      let elapsed = step
      if (c.modulation) {
        const bit = 1 << note.channel
        if (!(modulated & bit)) {
          this.modulationSteps[note.channel] = modulatedSeconds(time, step, c.modulation)
          modulated |= bit
        }
        elapsed = this.modulationSteps[note.channel]!
      }
      const bend = c.pitch.bendOffset(c.bend)
      let wave: number
      if (note.percussion) {
        const clock = (age + note.phase) * 2 ** (note.tuning / 12)
        note.phase += elapsed * 2 ** (bend / 12) - step
        wave =
          note.key === 35 || note.key === 36
            ? Math.sin(tau * (45 * clock + 8 * (1 - Math.exp(-clock * 30))))
            : note.key === 38 || note.key === 40
              ? noiseAt(clock, note.key) * 0.7 + Math.sin(tau * 180 * clock) * 0.3
              : noiseAt(clock, note.key)
        if (envelope < 0.001) {
          this.notes.splice(i, 1)
          continue
        }
      } else {
        const frequency = 440 * 2 ** ((note.key - 69 + note.tuning + bend) / 12)
        note.phase = (note.phase + frequency * elapsed) % phasePeriod(family)
        const phase = note.phase * tau,
          base = Math.sin(phase)
        if (family === 0 || family === 3 || family === 4)
          wave = base + 0.3 * Math.sin(phase * 2) * Math.exp(-age * 3) + 0.15 * Math.sin(phase * 3)
        else if (family === 1 || family === 14)
          wave = base + 0.5 * Math.sin(phase * 2.76) * Math.exp(-age * 4)
        else if (family === 2 || family === 8 || family === 10)
          wave = base + 0.33 * Math.sin(phase * 3) + 0.2 * Math.sin(phase * 5)
        else if (family === 5 || family === 6 || family === 7 || family === 11)
          wave =
            base +
            0.3 * Math.sin(phase * 2) +
            0.15 * Math.sin(phase * 3) +
            0.08 * Math.sin(phase * 4)
        else if (family === 12 || family === 15)
          wave = Math.sin(phase + Math.sin(phase * 2) * 2 * Math.exp(-age))
        else wave = base + 0.1 * Math.sin(phase * 3)
      }
      // Original SMF playback rewrites CC7 as integer channelVolume *
      // BufferVolume / 127, including first notes and controller/module resets.
      // The independent raw midiOut synth keeps BufferVolume=127.
      // Selected Microsoft GS/DLS controller law: channel volume and
      // expression each contribute 40*log10(value/127) dB (SynthEngine
      // 4db4520 UpdateVoice, DlsUnits::ConcaveTransformDb). The equivalent
      // linear amplitudes are squared; zero remains exact Web silence.
      // This follows the device side after KRKR's integer CC7 rewrite, not
      // another sound-buffer gain. Strike velocity is fixed at note-on.
      const value = wave * voiceGain(note, c, envelope)
      this.left += value * c.pan[0]
      this.right += value * c.pan[1]
    }
    // Universal Master Volume scales the complete module output. A mute
    // keeps oscillator phase, note lifetimes and controller changes running.
    if (!this.masterGain) this.left = this.right = 0
    else {
      this.left *= this.masterGain
      this.right *= this.masterGain
    }
  }
}
