/** Fixed 2.32 Win32 addalphablend.nas ordinary bitmap kernels. Scanlines are
 * 16-byte aligned, so logical destination x selects their paired fast path.
 * The partial-opacity HDA and additive-destination variants remain scalar. */
export function blendAdditiveRow(
  target: Uint8Array, at: number, source: Uint8Array, from: number,
  x: number, width: number, opacity: number, face: number, hold: boolean,
): boolean {
  const full = opacity === 255, preserve = face === 1 && hold
  if ((face !== 1 && face !== 4) || (!full && (face !== 1 || hold))) return false
  const factor = full ? 256 : opacity + (opacity >> 7)
  const pixel = (copy = false) => {
    const alpha = (source[from + 3]! * factor) >> 8
    for (let c = 0; c < (preserve ? 3 : 4); c++) {
      const d = target[at + c]!, s = (source[from + c]! * factor) >> 8
      target[at + c] = copy ? s : Math.min(255, d - ((d * alpha) >> 8) + s)
    }
    at += 4; from += 4
  }
  if (full && !preserve) {
    // Both full-opacity kernels copy an opaque pair in the aligned interior.
    // Their prefix and final one/two pixels still use the subtractive product.
    if (width > 2 && (x & 1)) { pixel(); width-- }
    while (width > 2) {
      const copy = source[from + 3] === 255 && source[from + 7] === 255
      pixel(copy); pixel(copy); width -= 2
    }
  }
  while (width-- > 0) pixel()
  return true
}
