/** RPN 0/1/2 and per-part GS scale tuning. KRKR2 sends these
 * messages through MIDI_MAPPER; the configured device is not fixed.
 * Microsoft's documented Compatible mode retains fine-tuning LSB on MSB
 * writes, ignores bend cents and preserves RPN selection across CC121:
 * https://microsoft.github.io/MIDI/kb/in-box-general-midi-synth/#compatible-mode
 * This does not reproduce its instrument bank or bend glide. */
export class MidiPitch {
  private parameter = 0x3fff
  private bendSemitones = 2
  private fine = 8192
  private coarse = 64
  private readonly scale = new Int8Array(12)
  constructor(previous?: MidiPitch) {
    // MIDIImpl replay sends CC121, not a module reset. The older GS device
    // preserves tuning parameters and their current selection at this point.
    if (previous) {
      this.parameter = previous.parameter
      this.bendSemitones = previous.bendSemitones
      this.fine = previous.fine
      this.coarse = previous.coarse
      this.scale.set(previous.scale)
    }
  }
  control(controller: number, value: number): void {
    // Invalid raw data bytes are still transported by midiOut's native
    // parser; they do not define a valid parameter update in this renderer.
    if (!Number.isInteger(value) || value < 0 || value > 127) return
    // Microsoft MIDI 4db4520, SynthEngine::ControlChange. Either half of
    // an NRPN clears both RPN selectors. A later single selector byte must
    // not combine with the previous parameter, including across CC121.
    if (controller === 101) this.parameter = (this.parameter & 127) | (value << 7)
    else if (controller === 100) this.parameter = (this.parameter & 0x3f80) | value
    else if (controller === 98 || controller === 99) this.parameter = 0x3fff
    else if (controller === 6 || controller === 38) {
      if (this.parameter === 0) {
        if (controller === 6) this.bendSemitones = value
      } else if (this.parameter === 1) {
        this.fine = controller === 6 ? (value << 7) | (this.fine & 127) : (this.fine & 0x3f80) | value
      } else if (this.parameter === 2 && controller === 6) this.coarse = value
    }
  }
  /** GS 40 1p 40 writes cents starting at C. Short writes preserve the
   * remaining pitch classes. Capture the combined value only at note-on. */
  setScale(payload: readonly number[], start: number, count: number): void {
    for (let i = 0; i < Math.min(count, 12); i++) this.scale[i] = payload[start + i]! - 64
  }
  tuning(key: number, percussion: boolean): number {
    // The older device applies fine and scale tuning to drums, but skips
    // coarse tuning. A later program/rhythm assignment cannot change this.
    return (percussion ? 0 : this.coarse - 64) + (this.fine - 8192) / 8192 + this.scale[key % 12]! / 100
  }
  bendOffset(bend: number): number { return bend * this.bendSemitones }
}

/** Integrate this bank's 5 Hz, 30-cent modulation wheel over a score
 * interval. Seeking across hours costs the same as a single output step.
 * The speed is exp(k sin(wt)), |k| <= 0.018 for MIDI controller values.
 * Integrating its first six powers by parts leaves less than 2e-16 of
 * the interval duration in omitted terms for a full wheel. */
export function modulatedSeconds(start: number, duration: number, modulation: number): number {
  if (!modulation || !duration) return duration
  const tau = 2 * Math.PI, omega = tau * 5, k = modulation * Math.LN2 * (0.3 / 12),
    a = ((start * 5) % 1) * tau, b = a + ((duration * 5) % 1) * tau,
    sineA = Math.sin(a), sineB = Math.sin(b)
  let left = Math.cos(a) / omega, right = Math.cos(b) / omega
  // I[n] = (sin^(n-1)(a)cos(a)/w - sin^(n-1)(b)cos(b)/w + (n-1) I[n-2]) / n
  let even = duration, odd = left - right, coefficient = k, sum = duration + k * odd
  for (let n = 2; n <= 6; n++) {
    left *= sineA
    right *= sineB
    const integral = (left - right + (n - 1) * (n & 1 ? odd : even)) / n
    if (n & 1) odd = integral
    else even = integral
    coefficient *= k / n
    sum += coefficient * integral
  }
  return sum
}
