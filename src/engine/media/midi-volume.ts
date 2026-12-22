import { combineSoundVolumes } from './native-audio.ts'

/** MIDIImpl's two public volume controls first combine in the 100000 scale,
 * then become one 7-bit module-volume control. Channel CC7 is scaled by that
 * integer separately; it is not a continuous gain on the final stereo PCM. */
export function midiBufferVolume(volume: number, volume2: number): number {
  const combined = combineSoundVolumes(volume, volume2)
  return Math.max(0, Math.min(127, Math.trunc(combined * 127 / 100000)))
}

/** MIDIImpl forwards note velocity unchanged. The selected Microsoft
 * device expands 7 to 16 bits with the MIDI min/center/max rule before
 * applying the DLS concave gain. In the upper half the low six bits
 * repeat into the nine vacant bits. Zero is handled as note-off. */
export function midiVelocityGain(velocity: number): number {
  // midiOut also accepts nonstandard high-bit data bytes. Do not let
  // these exceed a full strike or turn into note-offs by wrapping.
  const value = Math.min(127, velocity), upper = Math.max(0, value - 64)
  const expanded = (value << 9) | (upper << 3) | (upper >> 3)
  return (expanded / 65535) ** 2
}
