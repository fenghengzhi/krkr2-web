/** Raw CD-ROM sync, Mode 2 address header and duplicated XA Form 2 subheader. */
export function hasForm2Header(bytes: Uint8Array, at = 0): boolean {
  if (at + 24 > bytes.length || bytes[at] !== 0 || bytes[at + 11] !== 0 || bytes[at + 15] !== 2 ||
      !(bytes[at + 18]! & 0x20)) return false
  for (let i = 1; i <= 10; i++) if (bytes[at + i] !== 0xff) return false
  for (let i = 0; i < 4; i++) if (bytes[at + 16 + i] !== bytes[at + 20 + i]) return false
  return true
}

const bcd = (value: number) => Math.floor(value / 10) * 16 + value % 10

/** A MODE2/2336 image starts at the XA subheader. The omitted address is
 * absolute disc time in BCD minutes, seconds and 1/75-second frames. */
export function writeMode2Header(bytes: Uint8Array, at: number, frame: number): void {
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= 100 * 60 * 75)
    throw new Error('Mode 2 sector address is outside the two-digit MSF range')
  bytes[at] = bytes[at + 11] = 0
  bytes.fill(255, at + 1, at + 11)
  bytes[at + 12] = bcd(Math.floor(frame / 4500))
  bytes[at + 13] = bcd(Math.floor(frame / 75) % 60)
  bytes[at + 14] = bcd(frame % 75)
  bytes[at + 15] = 2
}
