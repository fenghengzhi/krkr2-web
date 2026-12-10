import type { Mp4TrackDescriptions } from '../../../formats/video/mp4.ts'
import { mp4Tag, mp4TimelineStarts } from '../../../formats/video/mp4-source.ts'
import { extractStorageExt } from '../../../engine/storage/public-path.ts'

const legacyVideoFormats = ['mpeg', 'mpegvideo', 'avi', 'asf', 'mov'] as const
export type LegacyVideoFormat = typeof legacyVideoFormats[number]
export const isLegacyVideoFormat = (value: unknown): value is LegacyVideoFormat =>
  typeof value === 'string' && (legacyVideoFormats as readonly string[]).includes(value)

// VideoOverlay.Open separates optional parameters at the first question mark.
// A number sign in a game directory or movie name is an ordinary character.
export function movieStorageExtension(name: string): string {
  return extractStorageExt(name.split('?', 1)[0]!).toLowerCase()
}

/** These are the movie providers selected by the stock Win32 extension
 * dispatch. Keep MP4, WebM and unrelated resources on the native path. */
export function legacyVideoFormat(name: string): LegacyVideoFormat | undefined {
  switch (movieStorageExtension(name)) {
    case '.mpg':
    case '.mpeg':
    // Stock dsmovie::ParseVideoType selects MPEG1VideoCD for .dat. Sector
    // containers use the converter's read-only MPEG user-data view.
    case '.dat': return 'mpeg'
    case '.mpv':
    case '.m1v': return 'mpegvideo'
    case '.avi': return 'avi'
    // Fixed dsmovie IsWindowsMediaFile routes all three to CWMReader and
    // WMV/WMA Decoder DMOs. The WASM build includes WMV1/2/3, VC-1 and
    // WMA standard/professional audio. A movie must contain a video stream.
    case '.wmv':
    case '.asf':
    case '.wma': return 'asf'
  }
}

/** Existing games occasionally rename media without changing its bytes. */
export function nativeMovieMime(header: Uint8Array): 'video/mp4' | 'video/webm' | undefined {
  if (header.length >= 8 && mp4TimelineStarts.includes(mp4Tag(header, 4))) return 'video/mp4'
  if (header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3) return 'video/webm'
}

// Choose by the recorded sample descriptions, including tracks the native
// player might silently omit. Common AVC/AAC movies keep their original bytes.
const oldQuickTimeVideo = new Set(['mp4v', 'rle ', 'rpza', 'cvid', 'jpeg', 'mjpa'])
const convertibleVideo = new Set([...oldQuickTimeVideo, 'avc1', 'avc3'])
const oldQuickTimeAudio = new Set(['ima4', 'alaw', 'ulaw', 'lpcm', 'sowt', 'twos', 'in24', 'in32', 'fl32', 'fl64', 'raw '])
const convertibleAudio = new Set([...oldQuickTimeAudio, 'mp4a', '.mp3', 'mp3 ', 'ac-3'])
export type VideoConversion = 'copy' | 'encode'
export function quickTimeVideoConversion(tracks: readonly Mp4TrackDescriptions[]): VideoConversion | undefined {
  if (tracks.length > 16) return // The converter accepts at most 16 container streams.
  const video = tracks.filter((track) => track.handler === 'vide')
  if (!video.length) return
  for (const track of tracks) {
    if (track.handler !== 'vide' && track.handler !== 'soun') continue
    const supported = track.handler === 'vide' ? convertibleVideo : convertibleAudio
    if (!track.entries.length || track.entries.some((entry) => !supported.has(entry))) return
  }
  if (video.some((track) => track.entries.some((entry) => oldQuickTimeVideo.has(entry)))) return 'encode'
  const convertAudio = tracks.some((track) => track.handler === 'soun' && track.entries.some((entry) => oldQuickTimeAudio.has(entry)))
  // MOV may switch decoder configurations by sample description. The
  // stream-copy muxer writes one configuration per output track.
  if (convertAudio) return video.every((track) => track.entries.length === 1) ? 'copy' : 'encode'
}
