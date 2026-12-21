/** Integer device and playback rates give each source frame exactly
 * deviceRate ticks. One output sample spends frequency ticks. Keep the
 * entire boundary walk in these units so that a link or a block change
 * cannot round a fractional remainder into a different sample. Scale 1
 * keeps direct fractional rates and off-grid seeks in source frames. */
export function pcmScale(position: number, length: number, frequency: number, deviceRate: number): number {
  // Allow for rounding when converting ticks back to a fractional frame
  // and for a final high-rate step at the end of a very large stream.
  if (!Number.isInteger(frequency) || !Number.isInteger(deviceRate) ||
      length * deviceRate + frequency >= 2 ** 52) return 1
  return Math.round(position * deviceRate) / deviceRate === position ? deviceRate : 1
}

/** A filter's internal output phase can be fractional even when its
 * published source position is integral. Keep that phase intact when
 * returning from a fractional playback frequency. */
export function pcmTicks(position: number, scale: number): number {
  if (scale === 1) return position
  const value = position * scale, rounded = Math.round(value)
  return rounded / scale === position ? rounded : value
}
