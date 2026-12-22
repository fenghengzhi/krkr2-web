import { createHash } from 'node:crypto'
import { discBootInput } from './disc-boot.ts'
import { distributionZip, member } from './deflated-distribution.ts'

// Preserve the complete, independently authored logical image. Use a
// distinct fill for the unused ECC area so bad strides cannot read as zeros.
export function dataTrackDump(iso: Uint8Array, mode: 'mode1' | 'mode2' | 'xa2336', pregap = false) {
  const stride = mode === 'xa2336' ? 2336 : 2352, skip = pregap ? 150 : 0
  if (iso.length % 2048) throw new Error('Incomplete logical sector')
  const raw = Buffer.alloc((skip + iso.length / 2048) * stride, 0xd3)
  const bcd = (value: number) => parseInt(String(value), 16)
  for (let i = 0; i < iso.length / 2048; i++) {
    let at = (i + skip) * stride
    if (stride === 2352) {
      const frame = i + 150
      raw.set([0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0,
        bcd(Math.floor(frame / 4500)), bcd(Math.floor(frame / 75) % 60), bcd(frame % 75),
        mode === 'mode1' ? 1 : 2], at)
      at += 16
    }
    if (mode !== 'mode1') {
      raw.set([3, 1, 8, 0, 3, 1, 8, 0], at)
      at += 8
    }
    raw.set(iso.subarray(i * 2048, (i + 1) * 2048), at)
  }
  return raw
}

export function singleTrackRelease(binary: boolean) {
  const original = discBootInput(binary)
  const mode = binary ? 'mode2' : 'mode1', name = binary ? 'Media/Story.IMG' : 'Story.BIN'
  const raw = dataTrackDump(original.files.find(file => file.name.endsWith('.iso'))!.buffer, mode, binary)
  const manifest = { source: original.image, name, mode, pregap: binary ? 150 : 0,
    bytes: raw.length, sha256: createHash('sha256').update(raw).digest('hex') }
  const files = binary ? [{ name: 'Disc.zip', mimeType: 'application/zip',
    buffer: distributionZip([member(name, raw), member('Readme.txt', 'Single data track')]) }]
    : [{ name, mimeType: 'application/octet-stream', buffer: raw }]
  return { files, manifest }
}
