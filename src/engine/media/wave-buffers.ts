import type { SoundSettings } from '../ports/audio.ts'

// WaveImpl uses integer divisions in this order, including at 44.1 kHz.
const accessFrequency = 8
const unitMilliseconds = 1000 / accessFrequency
const defaultUnits = 1000 / unitMilliseconds
const maximumMilliseconds = 600000
const maximumUnits = Math.floor((maximumMilliseconds - 1) / unitMilliseconds)

export const waveUnitFrames = (rate: number) => Math.floor(rate / accessFrequency)

function bufferUnits(value: bigint | undefined): number {
  if (value === undefined) return defaultUnits
  const milliseconds = Number(BigInt.asIntN(32, value))
  return milliseconds > 0 && milliseconds < maximumMilliseconds
    ? Math.max(2, Math.floor(milliseconds / unitMilliseconds)) : defaultUnits
}

export type WaveBufferSettings = Pick<SoundSettings, 'waveL1Units' | 'waveL2Units'>

export function waveBufferOptions(l1: bigint | undefined, l2: bigint | undefined): WaveBufferSettings {
  const waveL1Units = bufferUnits(l1), waveL2Units = bufferUnits(l2)
  return {
    ...(waveL1Units !== defaultUnits ? { waveL1Units } : {}),
    ...(waveL2Units !== defaultUnits ? { waveL2Units } : {}),
  }
}

export function validateWaveBuffers({ waveL1Units, waveL2Units }: WaveBufferSettings): void {
  for (const units of [waveL1Units, waveL2Units])
    if (units !== undefined && (!Number.isInteger(units) || units < 2 || units > maximumUnits))
      throw new Error('Invalid Wave buffer length')
}

// StartPlay attempts four writes before enabling the device. It cannot
// overwrite the stopped read cursor after the L1 ring wraps back to zero.
export const waveStartupUnits = (settings: WaveBufferSettings) => Math.min(4, settings.waveL1Units ?? defaultUnits)
// A paused device retains the primed L1 units. WaveImpl's decode thread
// can still fill L2. A long configured L2 can hold more than the default
// eight units at lower sample rates. Keep the same PCM ceilings in frames,
// both for the extra queue and for the combined L1/L2 allocation.
export function wavePausedCapacity(unitFrames: number, startup = 4): number {
  return Math.min(startup + Math.floor(48000 / unitFrames), Math.floor(4 * waveUnitFrames(384000) / unitFrames))
}
export function wavePausedUnits(settings: WaveBufferSettings, unitFrames: number): number {
  const startup = waveStartupUnits(settings)
  return Math.min(startup + (settings.waveL2Units ?? defaultUnits), wavePausedCapacity(unitFrames, startup))
}
export const wavePrefetchFrames = (settings: WaveBufferSettings, rate: number) =>
  (settings.waveL2Units ?? defaultUnits) * waveUnitFrames(rate)
