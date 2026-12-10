import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

interface VcdDiscManifest {
  schema: 1
  commit: string
  complete: boolean
  author: { tool: string; version: string }
  source: { file: string; bytes: number; sha256: string; referenceSha256: string }
  files: { name: string; bytes: number; sha256: string }[]
  layout: {
    volume: string
    firstDataIndex1: number
    totalSectors: number
    tracks: { number: number; mode: string; index0: number | null; index1: number }[]
    movie: { path: string; extent: number; dataLength: number; sectors: number; attributes: number;
      attributesHex: string; fileNumber: number; directoryRecordHex: string; xaHex: string;
      videoSectors: number; audioSectors: number; paddingSectors: number; rawSha256: string }
  }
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

/** The actual independent VCD author output; neither BIN nor CUE is rewritten. */
export function vcdDiscInput() {
  const directory = new URL('../../out/verification/video-tracks/vcd-disc/', import.meta.url),
    manifest = JSON.parse(readFileSync(new URL('manifest.json', directory), 'utf8')) as VcdDiscManifest,
    { layout, readback } = manifest, movie = layout?.movie, tracks = layout?.tracks,
    sha = (buffer: Uint8Array) => createHash('sha256').update(buffer).digest('hex')
  if (manifest.schema !== 1 || !manifest.complete || manifest.author?.tool !== 'vcdimager' || !manifest.author.version ||
      manifest.source?.file !== 'legacy-vcd.mpg' || layout?.volume !== 'KRKR_VCD' || layout.firstDataIndex1 !== 0 ||
      !Number.isSafeInteger(layout.totalSectors) || layout.totalSectors <= 0 || tracks?.length !== 2 ||
      tracks.some((track, index) => track.number !== index + 1 || track.mode !== 'MODE2/2352' || !Number.isSafeInteger(track.index1)) ||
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
  const files = ['chapter-vcd.cue', 'chapter-vcd.bin'].map(name => {
    const record = manifest.files.find(file => file.name === name), buffer = readFileSync(new URL(name, directory))
    if (!record || buffer.length !== record.bytes || sha(buffer) !== record.sha256 ||
        name.endsWith('.bin') && (buffer.length !== layout.totalSectors * 2352 ||
          sha(buffer.subarray(movie.extent * 2352, (movie.extent + movie.sectors) * 2352)) !== movie.rawSha256))
      throw new Error('VCD author bytes differ: ' + name)
    return { name, buffer, mimeType: 'application/octet-stream' }
  })
  return { files, manifest }
}
