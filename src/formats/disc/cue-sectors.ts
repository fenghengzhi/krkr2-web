import type { ByteSource } from '../../engine/ports/storage.ts'
import type { CueSheet } from '../audio/cue.ts'
import { descrambleCdSectors } from './cd-scrambler.ts'
import { isRawForm2Sector, type RawForm2Sectors } from './track.ts'

const rawBytes = 2352, maximumRead = 64 * 1024 * 1024
interface Extent { start: number; end: number; fileStart: number; source: ByteSource }
const widths = new Map([['AUDIO', 2352], ['MODE1/2048', 2048], ['MODE1/2352', 2352],
  ['MODE2/2336', 2336], ['MODE2/2352', 2352], ['CDI/2352', 2352]])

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
    const source = files[fileIndex], stride = widths.get(tracks[0]!.mode)
    if (!source || !stride || tracks.some(track => widths.get(track.mode) !== stride)) break
    if (!Number.isSafeInteger(source.size) || source.size < 0) throw new Error('Invalid CUE sector source size')
    const fileEnd = Math.min(Math.floor(source.size / stride),
      sheet.files.length === 1 ? sheet.leadOut ?? Infinity : Infinity)
    let inserted = 0
    for (const [index, track] of tracks.entries()) {
      const first = track.indices.get(1)!, next = tracks[index + 1], end = next?.indices.get(0) ?? next?.indices.get(1) ?? fileEnd
      if (!Number.isSafeInteger(first) || first < 0 || !Number.isSafeInteger(end) || end < first || end > fileEnd)
        throw new Error('CUE track has no complete physical sector range')
      inserted += track.pregap
      const start = discEnd + inserted + first
      if (track === volume) origin = start
      if (file.type === 'BINARY' && track.mode === 'MODE2/2352' && first < end)
        extents.push({ start, end: discEnd + inserted + end, fileStart: first, source })
      inserted += track.postgap
    }
    discEnd += fileEnd + inserted
    if (!Number.isSafeInteger(discEnd)) throw new Error('CUE disc address exceeds exact sector arithmetic')
  }
  if (origin === undefined || !extents.length) return
  const base = origin, sectors = discEnd - base,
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
      const take = Math.min(count - copied, extent.end - lba, Math.floor(65536 / rawBytes)),
        data = await extent.source.read((extent.fileStart + lba - extent.start) * rawBytes, take * rawBytes),
        raw = sheet.scrambledData ? descrambleCdSectors(data) : data
      if (raw.length !== take * rawBytes) throw new Error('Incomplete CUE raw sector read')
      for (let sector = 0; sector < take; sector++)
        if (!isRawForm2Sector(raw.subarray(sector * rawBytes, (sector + 1) * rawBytes)))
          throw new Error('ISO raw extent is not recorded Mode 2 Form 2 data')
      output.set(raw, copied * rawBytes); copied += take
    }
    return output
  } }
}
