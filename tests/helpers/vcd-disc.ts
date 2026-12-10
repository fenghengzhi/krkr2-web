import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

interface VcdDiscLayout {
  volume: string
  sectorBytes: 2352 | 2336
  firstDataIndex1: number
  totalSectors: number
  tracks: { number: number; mode: string; index0: number | null; index1: number }[]
  movie: { path: string; extent: number; dataLength: number; sectors: number; attributes: number;
    attributesHex: string; fileNumber: number; directoryRecordHex: string; xaHex: string;
    videoSectors: number; audioSectors: number; paddingSectors: number; rawSha256: string }
}

interface VcdDiscManifest {
  schema: 1
  commit: string
  complete: boolean
  author: { tool: string; version: string }
  source: { file: string; bytes: number; sha256: string; referenceSha256: string }
  files: { name: string; bytes: number; sha256: string }[]
  layout: VcdDiscLayout
  compact?: { schema: 1; commit: string; baseManifestSha256: string; files: VcdDiscManifest['files'];
    complete: boolean; file: string; cue: string; authorCue: string; authorModes: string[];
    cueModeCorrected: boolean; layout: VcdDiscLayout; movieSectorsCompared: number; movieSectorBytesMatched: boolean }
  readback: {
    tool: string
    comparedPackets: number
    packetPayloadsMatched: boolean
    normalizedTimestampsMatched: boolean
    normalizedVideoTimes: number[]
    decodedMatched: boolean
    decoded: { videoBytes: number; videoSha256: string; audioBytes: number; audioSha256: string }
  }
}

/** Both BINs are independent author output. The 2336 CUE changes only an
 * incorrect author's TRACK mode; the untouched author CUE remains evidence. */
export function vcdDiscInput(sectorBytes: 2352 | 2336 = 2352) {
  const directory = new URL('../../out/verification/video-tracks/vcd-disc/', import.meta.url),
    baseBytes = readFileSync(new URL('manifest.json', directory)), base = JSON.parse(baseBytes.toString('utf8')) as VcdDiscManifest,
    compact = sectorBytes === 2336 ? JSON.parse(readFileSync(new URL('manifest-2336.json', directory), 'utf8')) as NonNullable<VcdDiscManifest['compact']> : undefined,
    reference = compact ? { ...base, compact, files: [...base.files, ...compact.files] } : base,
    selectedLayout = sectorBytes === 2352 ? base.layout : compact?.layout
  if (!selectedLayout) throw new Error('Missing independent VCD sector layout')
  const manifest = { ...reference, layout: selectedLayout }, { layout, readback } = manifest,
    movie = layout.movie, tracks = layout.tracks,
    sha = (buffer: Uint8Array) => createHash('sha256').update(buffer).digest('hex')
  if (manifest.schema !== 1 || !manifest.complete || manifest.author?.tool !== 'vcdimager' || !manifest.author.version ||
      manifest.source?.file !== 'legacy-vcd.mpg' || layout?.volume !== 'KRKR_VCD' || layout.sectorBytes !== sectorBytes || layout.firstDataIndex1 !== 0 ||
      !Number.isSafeInteger(layout.totalSectors) || layout.totalSectors <= 0 || tracks?.length !== 2 ||
      tracks.some((track, index) => track.number !== index + 1 || track.mode !== `MODE2/${sectorBytes}` || !Number.isSafeInteger(track.index1)) ||
      tracks[0]!.index1 !== 0 || tracks[1]!.index1 <= 16 || movie?.path !== 'MPEGAV/AVSEQ01.DAT' ||
      !Number.isSafeInteger(movie.extent) || movie.extent < tracks[1]!.index1 ||
      !Number.isSafeInteger(movie.sectors) || movie.sectors <= 0 || movie.extent + movie.sectors > layout.totalSectors ||
      movie.dataLength !== movie.sectors * 2048 || !(movie.attributes & 0x1000) ||
      movie.attributesHex !== movie.attributes.toString(16).padStart(4, '0') ||
      !Number.isInteger(movie.fileNumber) || movie.fileNumber < 0 || movie.fileNumber > 255 ||
      !movie.directoryRecordHex || !movie.xaHex || movie.videoSectors <= 0 || movie.audioSectors <= 0 ||
      readback?.tool !== 'vcdxrip + ffprobe + ffmpeg' || !readback.packetPayloadsMatched || !readback.normalizedTimestampsMatched ||
      !readback.decodedMatched || readback.comparedPackets <= 100 || readback.normalizedVideoTimes?.length !== 100 ||
      readback.normalizedVideoTimes.some((time, index, values) => !Number.isFinite(time) || Math.abs(time - values[0]! - index / 25) > .00002) ||
      readback.decoded.videoBytes !== 352 * 288 * 4 * 100 || readback.decoded.audioBytes <= 0 ||
      process.env.GITHUB_SHA && manifest.commit !== process.env.GITHUB_SHA)
    throw new Error('Incomplete or mismatched independent VCD disc reference')
  const stem = sectorBytes === 2352 ? 'chapter-vcd' : 'chapter-vcd-2336'
  if (sectorBytes === 2336) {
    if (!compact?.complete || compact.schema !== 1 || compact.commit !== reference.commit ||
        compact.baseManifestSha256 !== sha(baseBytes) || compact.file !== stem + '.bin' || compact.cue !== stem + '.cue' ||
        compact.authorCue !== stem + '.author.cue' || !compact.movieSectorBytesMatched ||
        compact.movieSectorsCompared !== movie.sectors || compact.authorModes?.length !== 2 ||
        compact.authorModes.some(mode => mode !== 'MODE2/2352' && mode !== 'MODE2/2336'))
      throw new Error('Incomplete independent 2336-sector comparison')
    const name = compact.authorCue, row = manifest.files.find(file => file.name === name),
      original = readFileSync(new URL(name, directory)), playable = readFileSync(new URL(stem + '.cue', directory)),
      expected = Buffer.from(original.toString('utf8').replace(/^(\s*TRACK \d+ )MODE2\/2352(?=\s*$)/gm, '$1MODE2/2336'))
    if (!row || original.length !== row.bytes || sha(original) !== row.sha256 || !playable.equals(expected) ||
        compact.cueModeCorrected !== !playable.equals(original))
      throw new Error('2336 CUE differs from the recorded mode-only correction')
  }
  const files = [stem + '.cue', stem + '.bin'].map(name => {
    const record = manifest.files.find(file => file.name === name), buffer = readFileSync(new URL(name, directory))
    if (!record || buffer.length !== record.bytes || sha(buffer) !== record.sha256 ||
        name.endsWith('.bin') && (buffer.length !== layout.totalSectors * sectorBytes ||
          sha(buffer.subarray(movie.extent * sectorBytes, (movie.extent + movie.sectors) * sectorBytes)) !== movie.rawSha256))
      throw new Error('VCD author bytes differ: ' + name)
    return { name, buffer, mimeType: 'application/octet-stream' }
  })
  return { files, manifest, sectorBytes }
}
