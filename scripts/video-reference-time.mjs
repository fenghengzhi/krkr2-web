// Compare encoded packet clocks exactly, including remuxed tracks whose
// time bases changed. Decimal strings from ffprobe are rounded for display.
export const sameTimestamp = (left, leftBase, right, rightBase) => {
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) return false
  const [ln, ld] = leftBase.split('/').map(BigInt), [rn, rd] = rightBase.split('/').map(BigInt)
  return ld > 0n && rd > 0n && BigInt(left) * ln * rd === BigInt(right) * rn * ld
}
