export type StereoSpeakerMix = readonly (readonly [number, number])[]

const surround = 0.70710678

/** Stock WaveIntf preserves dwChannelMask and WaveImpl forwards it unchanged
 * to DirectSound. The Web renderer has a stereo destination: retain the named
 * speaker identity rather than guessing it from the number of input planes.
 * Coefficients retain our existing Web downmix policy, not a claim of exact
 * output from every Windows audio driver. WAVE and FLAC list the speakers
 * in increasing bit order (WAVEFORMATEXTENSIBLE, RFC 9639 §8.6.2). */
export function waveSpeakerMix(channels: number, mask: number | undefined): StereoSpeakerMix | undefined {
  if (mask === undefined || !Number.isInteger(channels) || channels < 1 || channels > 8) return
  if (!Number.isInteger(mask) || mask < 0 || mask > 0x3ffff)
    return // Preserve the previous channel-count route for unmapped layouts.
  const mix: Array<readonly [number, number]> = [], side = mask & 0x30 ? 0.5 : surround
  for (let bit = 1; bit <= 0x20000 && mix.length < channels; bit *= 2) if (mask & bit) {
    switch (bit) {
      case 0x1: case 0x40: mix.push([1, 0]); break // FL, FLC
      case 0x2: case 0x80: mix.push([0, 1]); break // FR, FRC
      case 0x4: mix.push(channels === 1 ? [1, 1] : [surround, surround]); break
      case 0x8: mix.push([0, 0]); break // No stereo LFE output, as in the existing 5.1 path.
      case 0x10: mix.push([surround, 0]); break
      case 0x20: mix.push([0, surround]); break
      // Project height channels at half amplitude, preserving the previous
      // front height gains in 5.1.2 and keeping all center images centered.
      case 0x100: case 0x800: case 0x2000: case 0x10000: mix.push([0.5, 0.5]); break // BC, TC, TFC, TBC
      case 0x1000: case 0x8000: mix.push([0.5, 0]); break // TFL, TBL
      case 0x4000: case 0x20000: mix.push([0, 0.5]); break // TFR, TBR
      case 0x200: mix.push([side, 0]); break
      case 0x400: mix.push([0, side]); break
    }
  }
  // Excess recorded channels (e.g. matrix auxiliaries after FL/FR) have
  // no physical destination. Keep their PCM intact for non-speaker reads.
  while (mix.length < channels) mix.push([0, 0])
  return mix
}

// Canonical unlabelled planes after decoder reordering. Four planes have
// always meant quad in the mixer. At other widths, plane 3 is reserved for
// LFE. Keep these weights common to the mixer and multi-file CD audio.
const quad: StereoSpeakerMix = [[1, 0], [0, 1], [surround, 0], [0, surround]]
const legacy: StereoSpeakerMix = [
  [1, 0], [0, 1], [surround, surround], [0, 0],
  [surround, 0], [0, surround], [0.5, 0], [0, 0.5],
]

/** Undefined uses the fast path for mono duplication or direct stereo. */
export function pcmSpeakerMix(channels: number, mask?: number): StereoSpeakerMix | undefined {
  return waveSpeakerMix(channels, mask) ??
    (channels <= 2 ? undefined : channels === 4 ? quad : legacy.slice(0, channels))
}
