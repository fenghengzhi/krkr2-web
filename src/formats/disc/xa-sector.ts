/** Raw CD-ROM sync, Mode 2 address header and duplicated XA Form 2 subheader. */
export function hasForm2Header(bytes: Uint8Array, at = 0): boolean {
  if (at + 24 > bytes.length || bytes[at] !== 0 || bytes[at + 11] !== 0 || bytes[at + 15] !== 2 ||
      !(bytes[at + 18]! & 0x20)) return false
  for (let i = 1; i <= 10; i++) if (bytes[at + i] !== 0xff) return false
  for (let i = 0; i < 4; i++) if (bytes[at + 16 + i] !== bytes[at + 20 + i]) return false
  return true
}
