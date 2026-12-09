import { createHash } from 'node:crypto'
import { discBootInput } from './disc-boot.ts'
import { legacyZip } from './legacy-zip-names.ts'

export const neroAudioFrames = 300 * 588
export function neroAudioSample(frame: number, channel: number) {
  return channel === 0 ? (frame % 100 < 50 ? 8192 : -8192) : (frame % 50 < 25 ? -16384 : 16384)
}
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
function chunk(name: string, bytes: Buffer) {
  const header = Buffer.alloc(8)
  header.write(name, 0, 'ascii'); header.writeUInt32BE(bytes.length, 4)
  return Buffer.concat([header, bytes])
}

/** Literal Nero track tables around the separately authored and SHA-checked
 * ISO. This author does not import the production NRG parser. Audio is plain
 * stereo signed16 little-endian, with distinct channels and a nonzero tail. */
export function neroGameInput(binary: boolean) {
  const original = discBootInput(binary), iso = original.files.find(file => file.name.endsWith('.iso'))!.buffer,
    audio = Buffer.alloc(neroAudioFrames * 4), dataSectors = iso.length / 2048
  if (!Number.isInteger(dataSectors) || dataSectors < 17) throw new Error('Invalid independent boot ISO extent')
  for (let frame = 0; frame < neroAudioFrames; frame++) {
    audio.writeInt16LE(neroAudioSample(frame, 0), frame * 4)
    audio.writeInt16LE(neroAudioSample(frame, 1), frame * 4 + 2)
  }
  const storedPregap = !binary,
    dataGap = storedPregap ? Buffer.alloc(150 * 2048) : Buffer.alloc(0),
    // In ETNF the file-sector offset is expressed in this track's own
    // stride. Keep the second payload at dataSectors * 2352 even though
    // the first track contains cooked 2048-byte sectors.
    audioGap = Buffer.alloc(storedPregap ? 150 * 2352 : dataSectors * (2352 - 2048)),
    dataStart = dataGap.length, dataEnd = dataStart + iso.length,
    audioStart = dataEnd + audioGap.length, audioEnd = audioStart + audio.length,
    table = Buffer.alloc(binary ? 2 * 20 : 22 + 2 * 42),
    tracks = [
      { number: 1, sectorBytes: 2048, mode: 0, pregapByte: 0, start: dataStart, end: dataEnd, lba: 0 },
      { number: 2, sectorBytes: 2352, mode: 7, pregapByte: dataEnd, start: audioStart, end: audioEnd, lba: dataSectors + 150 },
    ]
  if (!binary) {
    table.writeUInt32BE(table.length, 0)
    table[20] = 1; table[21] = 2
  }
  for (const [index, track] of tracks.entries()) {
    if (binary) {
      const at = index * 20
      table.writeUInt32BE(track.start, at); table.writeUInt32BE(track.end - track.start, at + 4)
      table.writeUInt32BE(track.mode, at + 8); table.writeUInt32BE(track.start / track.sectorBytes, at + 12)
    } else {
      const at = 22 + index * 42
      table.writeUInt16BE(track.sectorBytes, at + 12); table[at + 14] = track.mode
      table.writeBigUInt64BE(BigInt(track.pregapByte), at + 18)
      table.writeBigUInt64BE(BigInt(track.start), at + 26)
      table.writeBigUInt64BE(BigInt(track.end), at + 34)
    }
  }
  // CUEX uses binary signed LBAs with BCD track/index fields. The first
  // stored pregap is before logical sector zero, unlike an audio file prefix.
  const toc = [
    { control: 0x41, track: 0x00, index: 0x00, lba: -150 },
    { control: 0x41, track: 0x01, index: 0x00, lba: -150 },
    { control: 0x41, track: 0x01, index: 0x01, lba: 0 },
    { control: 0x01, track: 0x02, index: 0x00, lba: dataSectors },
    { control: 0x01, track: 0x02, index: 0x01, lba: dataSectors + 150 },
    { control: 0x01, track: 0xaa, index: 0x01, lba: dataSectors + 150 + 300 },
  ], cue = Buffer.alloc(toc.length * 8), media = Buffer.alloc(4), session = Buffer.alloc(4)
  for (const [index, entry] of toc.entries()) {
    const at = index * 8
    cue[at] = entry.control; cue[at + 1] = entry.track; cue[at + 2] = entry.index
    cue.writeInt32BE(entry.lba, at + 4)
  }
  media.writeUInt32BE(1); session.writeUInt32BE(2)
  const metadata = Buffer.concat([...(binary ? [] : [chunk('CUEX', cue)]),
    chunk(binary ? 'ETNF' : 'DAOX', table), chunk('SINF', session),
    ...(binary ? [] : [chunk('MTYP', media)]), chunk('END!', Buffer.alloc(0))]),
    footer = Buffer.alloc(binary ? 8 : 12)
  footer.write(binary ? 'NERO' : 'NER5', 0, 'ascii')
  if (binary) footer.writeUInt32BE(audioEnd, 4)
  else footer.writeBigUInt64BE(BigInt(audioEnd), 4)
  const image = Buffer.concat([dataGap, iso, audioGap, audio, metadata, footer]),
    file = { name: 'Story.nrg', mimeType: 'application/octet-stream', buffer: image },
    files = binary ? [{ name: 'release.zip', mimeType: 'application/zip',
      buffer: legacyZip([{ name: file.name, bytes: image }]) }] : [file]
  return { files, image, manifest: {
    schema: 1, source: original.manifest, sourceImage: original.image,
    scope: 'Explicit ordinary Nero DAOX/ETNF mixed-disc author, not a Nero-executable or independent-tool result. Original hosted ISO is unchanged; no production parser is used to write its wrapper.',
    layout: binary ? 'ETNF' : 'DAOX', footer: binary ? 'NERO' : 'NER5', metadataOffset: audioEnd,
    ...(binary ? {} : { toc, mediaType: 1 }),
    storedPregapSectors: storedPregap ? 150 : 0, virtualPregapSectors: binary ? 150 : 0,
    tracks, image: { name: file.name, bytes: image.length, sha256: sha(image) },
    audio: { track: 2, rate: 44100, channels: 2, bits: 16, encoding: 's16le', frames: neroAudioFrames,
      bytes: audio.length, sha256: sha(audio), samples: [0, 24, 25, 49, 50, 99, 100, neroAudioFrames - 1]
        .map(frame => ({ frame, left: neroAudioSample(frame, 0), right: neroAudioSample(frame, 1) })) },
    files: files.map(({ name, buffer }) => ({ name, bytes: buffer.length, sha256: sha(buffer) })),
  } }
}
