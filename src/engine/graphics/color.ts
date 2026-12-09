// Stock 2.32 colorRect: scalar erase and the Win32 MMX positive fill kernels
// in IA32/colorfill.nas, selected by tvpgl_ia32_intf.c on MMX-capable hosts.
export function makeOpacityTable(maxSource: 64 | 255): Uint8Array {
  const table = new Uint8Array((maxSource + 1) * 256)
  for (let source = 0; source <= maxSource; source++)
    for (let destination = 0; destination < 256; destination++) {
      let weight = 255
      if (destination) {
        const a = Math.fround(destination / 255),
          b = Math.fround(source / maxSource)
        let c = Math.fround(b / a)
        c = Math.fround(c / (1 - b + c))
        weight = Math.min(255, Math.trunc(Math.fround(c * 255)))
      }
      table[source * 256 + destination] = weight
    }
  return table
}
export const opacityTable = makeOpacityTable(255)
export function blendColor(
  data: Uint8Array,
  at: number,
  color: readonly number[],
  opacity: number,
  face: number,
): void {
  if (opacity === 0) return
  const amount = Math.max(0, Math.min(255, Math.trunc(face === 1 ? opacity : Math.abs(opacity)))),
    alpha = data[at + 3]!
  if (opacity < 0 && face !== 1) {
    if (face !== 0) throw new Error('Negative opacity requires dfAlpha')
    data[at + 3] = (alpha * (255 - amount)) >> 8
    return
  }
  if (amount === 255) {
    for (let c = 0; c < 3; c++) data[at + c] = color[c]!
    if (face !== 1) data[at + 3] = 255
    return
  }
  if (face === 1) {
    // TVPConstColorAlphaBlend multiplies both RGB values before shifting.
    // A negative input reaches this kernel with a weight of zero.
    for (let c = 0; c < 3; c++)
      data[at + c] = (color[c]! * amount + data[at + c]! * (255 - amount)) >>> 8
  } else if (face === 4) {
    // TVPConstColorAlphaBlend_a_mmx_a adjusts Sa, then subtracts each
    // destination product before adding the separately truncated source.
    const weight = amount + (amount >> 7)
    data[at + 3] = Math.min(255, alpha - ((alpha * weight) >> 8) + weight)
    for (let c = 0; c < 3; c++)
      data[at + c] = Math.min(
        255,
        data[at + c]! - ((data[at + c]! * weight) >> 8) + ((color[c]! * weight) >> 8),
      )
  } else {
    const weight = opacityTable[amount * 256 + alpha]!
    for (let c = 0; c < 3; c++)
      data[at + c] = data[at + c]! + (((color[c]! - data[at + c]!) * weight) >> 8)
    // The MMX _d kernel reads TVPNegativeMulTable, whose divisor is 255.
    data[at + 3] = 255 - Math.floor(((255 - alpha) * (255 - amount)) / 255)
  }
}
