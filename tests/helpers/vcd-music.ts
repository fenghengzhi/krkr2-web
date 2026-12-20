import type { vcdDiscInput } from './vcd-disc.ts'

// WAVE_FORMAT_DVI_ADPCM. The last compressed block is deliberately almost
// empty. Neither the total byte length nor the block capacity gives the TOC.
export function interludeWave() {
  const block = 2048, samples = 2041, frames = 132 * 588 - 17
  const payload = Math.ceil(frames / samples) * block
  const bytes = Buffer.alloc(60 + payload)
  bytes.write('RIFF', 0)
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(20, 16)
  bytes.writeUInt16LE(0x11, 20)
  bytes.writeUInt16LE(2, 22)
  bytes.writeUInt32LE(44100, 24)
  bytes.writeUInt32LE(Math.floor(44100 * block / samples), 28)
  bytes.writeUInt16LE(block, 32)
  bytes.writeUInt16LE(4, 34)
  bytes.writeUInt16LE(2, 36)
  bytes.writeUInt16LE(samples, 38)
  bytes.write('fact', 40)
  bytes.writeUInt32LE(4, 44)
  bytes.writeUInt32LE(frames, 48)
  bytes.write('data', 52)
  bytes.writeUInt32LE(payload, 56)
  for (let at = 60; at < bytes.length; at += block) {
    bytes.writeInt16LE(4096, at)
    bytes.writeInt16LE(-4096, at + 4)
  }
  return bytes
}

/** Use the author's 150-sector gap for a separate music file with two
 * tracks, 14 generated gap sectors and four stored ones. Preserve every directory and movie
 * sector at its independently authored address. */
export function vcdMusic(input: ReturnType<typeof vcdDiscInput>) {
  const { sectorBytes, files, manifest } = input
  const track = manifest.layout.tracks[1]!, original = files.find(file => file.name.endsWith('.bin'))!.buffer
  if (track.index0 !== 300 || track.index1 !== 450 || manifest.layout.movie.extent !== 450)
    throw new Error('The independently authored VCD track layout changed')
  const cue = `FILE "directory.bin" BINARY
 TRACK 01 MODE2/${sectorBytes}
 INDEX 01 00:00:00
FILE "interlude.wav" WAVE
 TRACK 02 AUDIO
 PREGAP 00:00:03
 INDEX 01 00:00:00
 POSTGAP 00:00:04
 TRACK 03 AUDIO
 INDEX 00 00:00:54
 INDEX 01 00:00:57
 POSTGAP 00:00:05
FILE "opening.bin" BINARY
 TRACK 04 MODE2/${sectorBytes}
 PREGAP 00:00:02
 INDEX 00 00:00:00
 INDEX 01 00:00:04
`
  const part = (name: string, buffer: Buffer) => ({ name, buffer, mimeType: 'application/octet-stream' })
  return [
    part('chapter.cue', Buffer.from(cue)),
    part('directory.bin', original.subarray(0, track.index0 * sectorBytes)),
    part('interlude.wav', interludeWave()),
    part('opening.bin', original.subarray((track.index1 - 4) * sectorBytes)),
  ]
}
