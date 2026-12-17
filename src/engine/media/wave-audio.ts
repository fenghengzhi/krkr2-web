import { combineSoundVolumes, nativeAudioGains } from './native-audio.ts'

/** WaveImpl::SetVolumeToSoundBuffer truncates each integer division before
 * combining the next control. Quantizing only the final float product can
 * choose a different one-percent attenuation-table entry. Inputs are the
 * already narrowed/clamped public controls. */
export function waveCombinedVolume(volume: number, volume2: number, globalVolume: number, muted = false, muteVolume = 0): number {
  let value = combineSoundVolumes(volume, volume2)
  value = combineSoundVolumes(value, globalVolume)
  return combineSoundVolumes(value, muted ? muteVolume : 100000)
}
export function waveAudioGains(volume: number, volume2: number, globalVolume: number, pan: number, muted = false, muteVolume = 0) {
  return nativeAudioGains(waveCombinedVolume(volume, volume2, globalVolume, muted, muteVolume), pan)
}
