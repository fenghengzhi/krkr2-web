import type { CueSheet } from '../audio/cue.ts'
import type { ByteSource } from '../../engine/ports/storage.ts'
import { resourceReadBounds, resourceViewBounds } from '../../engine/storage/resource-source.ts'
import { TrackReader, type DiscVolumeTrack } from './track.ts'
import { discVolumeTrack, volumeTrackIndex } from './volume-label.ts'

interface Span { start: number; end: number; reader: TrackReader }
const sector = 2048
const invalid = (reason: string): never => { throw new Error('Invalid multi-session disc: ' + reason) }

/** The newest ISO directory may reuse an unchanged file from an earlier
 * recording. Only recorded Form 1 data is addressable. Do not concatenate
 * the tracks or synthesize zeroes for gaps between them. */
export async function sessionVolume(sheet: CueSheet, open: (name: string) => Promise<ByteSource>) {
  const selected = sheet.tracks[volumeTrackIndex(sheet)]
  if (!selected?.recording) return invalid('missing recorded data track')
  const sources = new Map<string, ByteSource>(), spans: Span[] = []
  let size = 0, archiveDepth = 0
  for (const [index, track] of sheet.tracks.entries()) {
    if (track.mode === 'AUDIO') continue
    const geometry = discVolumeTrack(sheet, index), info = track.recording
    if (!geometry || geometry === 'audio' || !info) return invalid('incomplete data track')
    const source = sources.get(geometry.file) ?? await open(geometry.file)
    sources.set(geometry.file, source)
    const reader = new TrackReader(source, geometry), start = info.lba * sector, end = start + reader.size
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < size || !reader.size ||
        reader.size !== (info.endFrame - geometry.first) * sector) return invalid('overlapping or truncated data tracks')
    spans.push({ start, end, reader })
    archiveDepth = Math.max(archiveDepth, source.archiveDepth ?? 0)
    size = end
  }
  function locate(at: number, length: number) {
    resourceViewBounds(size, at, length)
    let low = 0, high = spans.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (spans[middle]!.end <= at) low = middle + 1
      else high = middle
    }
    const span = spans[low]
    if (!span || at < span.start || length > span.end - at)
      return invalid('extent outside a recorded data track')
    return span
  }
  const source: ByteSource = { size, archiveDepth, async read(at, length) {
    resourceReadBounds(size, at, length)
    if (!length) return new Uint8Array()
    const span = locate(at, length)
    return span.reader.read(at - span.start, length)
  } }
  if (spans.every(span => span.reader.canBorrow)) source.borrowBlob = (at, length, checkpoint) => {
    // Zero-length ISO entries may be recorded at LBA 0 even on CD Extra.
    // An empty slice does not require addressing an audio sector.
    if (!length) {
      resourceViewBounds(size, at, length)
      return spans[0]!.reader.borrowBlob(0, 0, checkpoint)
    }
    const span = locate(at, length)
    return span.reader.borrowBlob(at - span.start, length, checkpoint)
  }
  const track: DiscVolumeTrack = {
    file: sheet.files[selected.file]!.name, first: 0, layout: { bytes: sector, payload: 0 },
    session: { lba: selected.recording.lba, checkExtent(at, length) { locate(at, length) } },
  }
  return { source, track }
}
