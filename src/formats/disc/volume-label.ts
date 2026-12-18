import type { ByteSource } from '../../engine/ports/storage.ts'
import type { CueSheet } from '../audio/cue.ts'
import { TrackReader, type DiscVolumeTrack, type SectorLayout } from './track.ts'
import { openBridgedUdf, openUdfVolume } from './udf.ts'
import { cp437 } from '../text/legacy-names.ts'
export { isDataSector, type DiscVolumeTrack } from './track.ts'

const layouts = new Map<string, SectorLayout>([
  ['MODE1/2048', { bytes: 2048, payload: 0 }],
  ['MODE1/2352', { bytes: 2352, payload: 16 }],
  ['MODE2/2048', { bytes: 2048, payload: 0 }],
  ['MODE2/2336', { bytes: 2336, payload: 8 }],
  ['MODE2/2352', { bytes: 2352, payload: 24 }],
])

/** Read the first data track in the latest session that contains data. */
export function volumeTrackIndex(sheet: CueSheet): number {
  let found = -1, latest = 0
  for (const [index, track] of sheet.tracks.entries()) {
    const session = track.recording?.session ?? 1
    if (track.mode !== 'AUDIO' && session > latest) { found = index; latest = session }
  }
  return found
}

/** INDEX times are file-local sector counts. Only an actual data track has
 * volume descriptors; a CUE album TITLE is independent of the volume. */
export function discVolumeTrack(sheet: CueSheet, index = volumeTrackIndex(sheet)): DiscVolumeTrack | 'audio' | undefined {
  if (index === -1) return 'audio'
  const track = sheet.tracks[index]!, layout = layouts.get(track.mode), file = sheet.files[track.file]!
  if (!layout || file.type !== 'BINARY') return
  const first = track.indices.get(1)!, next = sheet.tracks[index + 1]
  const mixed = layout.bytes !== 2352 && sheet.tracks.slice(0, index).some(previous => previous.file === track.file)
  // Every preceding track is audio. Sectors from this track's own stored
  // pregap onward use its data stride, even when both tracks share one BIN.
  const boundary = track.indices.get(0) ?? first
  return { file: file.name, layout, first, ...(mixed && { firstByte: boundary * 2352 + (first - boundary) * layout.bytes }),
    ...(sheet.scrambledData ? { scrambled: true } : {}),
    end: track.recording?.endFrame ?? (next?.file === track.file ? next.indices.get(0) ?? next.indices.get(1) : !next ? sheet.leadOut : undefined) }
}

/** ECMA-119 volume descriptors start at logical sector 16. Windows CDFS
 * keeps the first primary descriptor and prefers the first following Joliet
 * descriptor with a recognized escape sequence. Read their headers only.
 * A mounted UDF namespace supplies its logical volume label, including on bridges. */
export async function readDiscVolumeLabel(source: ByteSource, track: DiscVolumeTrack,
  decodeName: (bytes: Uint8Array) => string = cp437): Promise<string | undefined> {
  const reader = new TrackReader(source, track), base = track.session?.lba ?? 0
  let primary: Uint8Array | undefined
  const primaryLabel = () => primary && decodeName(primary).replace(/[\0 ]+$/, '')
  for (let i = base + 16; i < base + 80 && (i + 1) * 2048 <= reader.size; i++) {
    const header = await reader.recognitionHeader(i, 91)
    if (!header) break
    const id = String.fromCharCode(...header.subarray(1, 6))
    if (!track.session && !primary && id === 'BEA01' && header[0] === 0 && header[6] === 1)
      return (await openUdfVolume(reader, i))?.label
    if (id !== 'CD001' || header[6] !== 1) break
    if (header[0] === 255) return !primary || track.session ? primaryLabel()
      : (await openBridgedUdf(reader, i, true))?.label ?? primaryLabel()
    const field = header.subarray(40, 72)
    if (header[0] === 1 && !primary) {
      // A bridge may contain a primary label in a different code page. Only
      // decode it if no Joliet or UDF volume supplied its own Unicode label.
      primary = field.slice()
    } else if (header[0] === 2 && primary && header[88] === 37 && header[89] === 47 &&
        (header[90] === 64 || header[90] === 67 || header[90] === 69)) {
      let label = ''
      for (let p = 0; p < field.length; p += 2) label += String.fromCharCode((field[p]! << 8) | field[p + 1]!)
      const joliet = label.replace(/[\0 ]+$/, '')
      return track.session ? joliet : (await openBridgedUdf(reader, i, false))?.label ?? joliet
    }
  }
  return primaryLabel()
}
