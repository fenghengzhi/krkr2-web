/** TransIntf receives a signed TJS integer for the duration, and an
 * unsigned tick from GetTransTick. Do not round either through a double. */
export function transitionDuration(time: bigint): bigint {
  const value = BigInt.asIntN(64, time)
  return value < 2n ? 2n : value
}

/** The three stock handlers share the same unsigned 64-bit multiplication
 * followed by integer division and a signed tjs_int phase. Never index a
 * blend table with a negative phase if an out-of-range script clock wraps. */
export function transitionPhase(tick: bigint, start: bigint, duration: bigint, maximum: number): number {
  const product = BigInt.asUintN(64, (tick - start) * BigInt(maximum))
  const phase = Number(BigInt.asIntN(32, product / duration))
  return Math.max(0, Math.min(maximum, phase))
}
