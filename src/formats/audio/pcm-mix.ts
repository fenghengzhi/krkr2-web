import type { StereoSpeakerMix } from '../../engine/media/wave-speaker-mask.ts'

// Two scratch planes, at most 128 KiB. Keep the accumulator unrounded
// until the de-emphasis filter (if any) has processed the stereo timeline.
export const mixBlockFrames = 8192
export function stereoPlanes(planes: Float32Array[], mix: StereoSpeakerMix, frames: number) {
  const left = new Float64Array(frames), right = new Float64Array(frames)
  for (let channel = 0; channel < mix.length; channel++) {
    const [l, r] = mix[channel]!, source = planes[channel]!
    if (!l && !r) continue
    for (let i = 0; i < frames; i++) {
      left[i] += source[i]! * l
      right[i] += source[i]! * r
    }
  }
  return [left, right]
}
