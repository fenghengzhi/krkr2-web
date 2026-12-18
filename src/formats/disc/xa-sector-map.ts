import type { ByteSource } from '../../engine/ports/storage.ts'
import { descrambleCdSectors } from './cd-scrambler.ts'
import type { RawForm2Sectors } from './track.ts'
import { hasForm2Header, writeMode2Header } from './xa-sector.ts'

const rawBytes = 2352, maximumRead = 64 * 1024 * 1024
export interface Form2Extent { start: number; end: number; byteOffset: number; source: ByteSource; stride: number }

/** The directory's LBA zero can be a track start or the absolute disc origin.
 * Only the stored main channel contributes bytes. Gaps still advance MSF. */
export function form2SectorMap(extents: readonly Form2Extent[], sectors: number, originFrame: number | undefined,
  scrambled = false): RawForm2Sectors | undefined {
  if (!extents.length) return
  let previous = 0
  for (const { start, end, byteOffset, source, stride } of extents) {
    if (![sectors, start, end, byteOffset, source.size].every(Number.isSafeInteger) ||
        start < previous || end <= start || end > sectors || byteOffset < 0 ||
        (stride !== rawBytes && (stride !== 2336 || scrambled)) ||
        end - start > Math.floor((source.size - byteOffset) / stride))
      throw new Error('Invalid XA sector mapping')
    previous = end
  }
  return { sectors, async read(firstLba, count) {
    if (!Number.isSafeInteger(firstLba) || !Number.isSafeInteger(count) || firstLba < 0 || count < 0 ||
        firstLba > sectors || count > sectors - firstLba || count > Math.floor(maximumRead / rawBytes))
      throw new Error('Invalid XA raw sector range')
    const output = new Uint8Array(count * rawBytes)
    let copied = 0, at = 0
    while (copied < count) {
      const lba = firstLba + copied
      while (at < extents.length && extents[at]!.end <= lba) at++
      const extent = extents[at]
      if (!extent || lba < extent.start) throw new Error('ISO raw extent enters a gap, audio track or unavailable data track')
      const { stride } = extent, take = Math.min(count - copied, extent.end - lba, Math.floor(65536 / rawBytes))
      const data = await extent.source.read(extent.byteOffset + (lba - extent.start) * stride, take * stride)
      if (data.length !== take * stride) throw new Error('Incomplete XA raw sector read')
      if (stride === rawBytes) {
        output.set(scrambled ? descrambleCdSectors(data) : data, copied * rawBytes)
      } else {
        if (originFrame === undefined) throw new Error('Cannot determine the absolute address of a MODE2/2336 movie track')
        for (let sector = 0; sector < take; sector++) {
          const dest = (copied + sector) * rawBytes
          writeMode2Header(output, dest, originFrame + lba + sector)
          output.set(data.subarray(sector * stride, (sector + 1) * stride), dest + 16)
        }
      }
      for (let sector = copied; sector < copied + take; sector++)
        if (!hasForm2Header(output, sector * rawBytes))
          throw new Error('ISO raw extent is not recorded Mode 2 Form 2 data')
      copied += take
    }
    return output
  } }
}
