import type { ByteSource } from '../../engine/ports/storage.ts'
import type { CueSheet } from '../audio/cue.ts'
import { descrambleCdSectors } from './cd-scrambler.ts'
import { isRawForm2Sector, type RawForm2Sectors } from './track.ts'
import { writeMode2Header } from './xa-sector.ts'

const rawBytes = 2352, maximumRead = 64 * 1024 * 1024
interface Extent { start: number; end: number; byteOffset: number; source: ByteSource; stride: number }
const widths = new Map([['AUDIO', 2352], ['MODE1/2048', 2048], ['MODE1/2352', 2352],
  ['MODE2/2336', 2336], ['MODE2/2352', 2352], ['CDI/2352', 2352]])

/** Absolute time of sector zero of the FILE containing the ISO track, before
 * adding the generated gaps in that FILE. Earlier tracks can only be audio. */
function fileStartFrame(sheet: CueSheet, files: readonly (ByteSource | undefined)[], volumeFile: number): number | undefined {
  const first = sheet.tracks[0]!, index1 = first.indices.get(1)!, index0 = first.indices.get(0) ?? index1
  // A stored INDEX 00 and a generated PREGAP already supply that many lead-in
  // frames. A plain data disc starts at 00:02:00 with neither in its BIN.
  let frame = Math.max(150, first.pregap + index1 - index0) - first.pregap - index1
  for (let i = first.file; i < volumeFile; i++) {
    const tracks = sheet.tracks.filter(track => track.file === i)
    if (!tracks.length) continue
    const bytes = files[i]?.size, type = sheet.files[i]!.type
    if (bytes === undefined || (type !== 'BINARY' && type !== 'MOTOROLA') || bytes % rawBytes !== 0) return
    frame += bytes / rawBytes
    for (const track of tracks) frame += track.pregap + track.postgap
  }
  return frame
}

/** Compile CUE file-local addresses into volume-relative LBA intervals. A
 * FILE contributes its recorded sectors once; PREGAP/POSTGAP add disc time
 * without file bytes. INDEX 00 belongs to a gap, never to a readable movie.
 * Encoded audio has no byte-derived sector length, so a later file cannot be
 * placed from its compressed size. Keep only the preceding known intervals. */
export function cueForm2Sectors(sheet: CueSheet, files: readonly (ByteSource | undefined)[]): RawForm2Sectors | undefined {
  const extents: Extent[] = [], volume = sheet.tracks.find(track => track.mode !== 'AUDIO')
  if (!volume) return
  let discEnd = 0, origin: number | undefined
  for (const [fileIndex, file] of sheet.files.entries()) {
    // The ISO origin is inside this FILE. Earlier files cancel out of every
    // relative address, even if they contain compressed audio of unknown size.
    if (fileIndex < volume.file) continue
    const tracks = sheet.tracks.filter(track => track.file === fileIndex)
    if (!tracks.length) continue
    if (file.type !== 'BINARY' && file.type !== 'MOTOROLA') break
    const source = files[fileIndex]
    if (!source || tracks.some(track => !widths.has(track.mode))) break
    if (!Number.isSafeInteger(source.size) || source.size < 0) throw new Error('Invalid CUE sector source size')
    let inserted = 0, fileSector = 0, fileByte = 0
    for (const [index, track] of tracks.entries()) {
      const stride = widths.get(track.mode)!, first = track.indices.get(1)!, next = tracks[index + 1]
      // A recorded INDEX 00 is stored using the incoming track's sector size.
      // A generated gap changes only the disc address, never the byte offset.
      const available = fileSector + Math.floor((source.size - fileByte) / stride)
      const end = next?.indices.get(0) ?? next?.indices.get(1) ?? Math.min(available,
        sheet.files.length === 1 ? sheet.leadOut ?? Infinity : Infinity)
      if (!Number.isSafeInteger(first) || first < fileSector || !Number.isSafeInteger(end) || end < first || end > available)
        throw new Error('CUE track has no complete physical sector range')
      inserted += track.pregap
      const start = discEnd + inserted + first
      if (track === volume) origin = start
      if (file.type === 'BINARY' && (track.mode === 'MODE2/2352' || track.mode === 'MODE2/2336') && first < end)
        extents.push({ start, end: discEnd + inserted + end, byteOffset: fileByte + (first - fileSector) * stride, source, stride })
      fileByte += (end - fileSector) * stride
      fileSector = end
      inserted += track.postgap
    }
    discEnd += fileSector + inserted
    if (!Number.isSafeInteger(discEnd)) throw new Error('CUE disc address exceeds exact sector arithmetic')
  }
  if (origin === undefined || !extents.length) return
  const base = origin, sectors = discEnd - base, startFrame = fileStartFrame(sheet, files, volume.file),
    selected = extents.filter(extent => extent.end > base).map(extent => ({ ...extent, start: extent.start - base, end: extent.end - base }))
  if (!selected.length) return
  return { sectors, async read(firstLba, count) {
    if (!Number.isSafeInteger(firstLba) || !Number.isSafeInteger(count) || firstLba < 0 || count < 0 ||
        firstLba > sectors || count > sectors - firstLba || count > Math.floor(maximumRead / rawBytes))
      throw new Error('Invalid CUE raw sector range')
    const output = new Uint8Array(count * rawBytes)
    let copied = 0, at = 0
    while (copied < count) {
      const lba = firstLba + copied
      while (at < selected.length && selected[at]!.end <= lba) at++
      const extent = selected[at]
      if (!extent || lba < extent.start) throw new Error('ISO raw extent enters a CUE gap, audio track or unavailable file')
      const { stride } = extent, take = Math.min(count - copied, extent.end - lba, Math.floor(65536 / rawBytes))
      const data = await extent.source.read(extent.byteOffset + (lba - extent.start) * stride, take * stride)
      if (data.length !== take * stride) throw new Error('Incomplete CUE raw sector read')
      if (stride === rawBytes) {
        output.set(sheet.scrambledData ? descrambleCdSectors(data) : data, copied * rawBytes)
      } else {
        if (startFrame === undefined) throw new Error('Cannot determine the absolute address of a MODE2/2336 movie track')
        for (let sector = 0; sector < take; sector++) {
          const dest = (copied + sector) * rawBytes
          writeMode2Header(output, dest, startFrame + base + lba + sector)
          output.set(data.subarray(sector * stride, (sector + 1) * stride), dest + 16)
        }
      }
      for (let sector = copied; sector < copied + take; sector++)
        if (!isRawForm2Sector(output.subarray(sector * rawBytes, (sector + 1) * rawBytes)))
          throw new Error('ISO raw extent is not recorded Mode 2 Form 2 data')
      copied += take
    }
    return output
  } }
}
