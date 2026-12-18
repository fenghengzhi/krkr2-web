import type { ByteSource } from '../../engine/ports/storage.ts'
import { cueFileLayout, type CueSheet } from '../audio/cue.ts'
import type { RawForm2Sectors } from './track.ts'
import { form2SectorMap, type Form2Extent } from './xa-sector-map.ts'

const rawBytes = 2352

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
  const extents: Form2Extent[] = [], volume = sheet.tracks.find(track => track.mode !== 'AUDIO')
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
    if (!source) break
    const layout = cueFileLayout(tracks)
    if (!layout) break
    if (!Number.isSafeInteger(source.size) || source.size < 0) throw new Error('Invalid CUE sector source size')
    let inserted = 0, lastSector = 0
    for (const [index, { track, stride, sector: fileSector, byte: fileByte }] of layout.entries()) {
      const first = track.indices.get(1)!
      const available = fileSector + Math.floor((source.size - fileByte) / stride)
      const end = layout[index + 1]?.sector ?? Math.min(available,
        sheet.files.length === 1 ? sheet.leadOut ?? Infinity : Infinity)
      if (!Number.isSafeInteger(first) || first < fileSector || !Number.isSafeInteger(end) || end < first || end > available)
        throw new Error('CUE track has no complete physical sector range')
      inserted += track.pregap
      const start = discEnd + inserted + first
      if (track === volume) origin = start
      if (file.type === 'BINARY' && (track.mode === 'MODE2/2352' || track.mode === 'MODE2/2336') && first < end)
        extents.push({ start, end: discEnd + inserted + end, byteOffset: fileByte + (first - fileSector) * stride, source, stride })
      lastSector = end
      inserted += track.postgap
    }
    discEnd += lastSector + inserted
    if (!Number.isSafeInteger(discEnd)) throw new Error('CUE disc address exceeds exact sector arithmetic')
  }
  if (origin === undefined || !extents.length) return
  const base = origin, sectors = discEnd - base, startFrame = fileStartFrame(sheet, files, volume.file),
    selected = extents.filter(extent => extent.end > base).map(extent => ({ ...extent, start: extent.start - base, end: extent.end - base }))
  return form2SectorMap(selected, sectors, startFrame === undefined ? undefined : startFrame + base, sheet.scrambledData)
}
