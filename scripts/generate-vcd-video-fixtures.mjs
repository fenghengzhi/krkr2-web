import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || !process.env.RUNNER_TEMP)
  throw new Error('Video CD fixtures require GitHub-hosted Actions')
const directory = resolve('out/verification/video-tracks'), temporary = mkdtempSync(join(process.env.RUNNER_TEMP, 'krkr-vcd-')),
  width = 352, height = 288, frames = 100, fps = 25, rate = 44100,
  colors = [[220, 30, 30], [25, 210, 35], [30, 45, 220]],
  sha = bytes => createHash('sha256').update(bytes).digest('hex'), path = name => resolve(directory, name),
  commands = [], fixtures = [], common = ['-hide_banner', '-loglevel', 'error', '-y']
mkdirSync(directory, { recursive: true })
function run(program, args, name, binary = false) {
  const result = spawnSync(program, args, { encoding: binary ? undefined : 'utf8', timeout: 120000, maxBuffer: 64 * 1024 ** 2 })
  writeFileSync(path(`vcd-${name}.stderr.log`), result.stderr ?? '')
  if (!binary) writeFileSync(path(`vcd-${name}.stdout.log`), result.stdout ?? '')
  commands.push({ program, args, status: result.status, signal: result.signal, error: result.error?.message })
  if (result.error || result.status !== 0) throw new Error(`Video CD fixture ${name} failed`, { cause: result.error })
  return result.stdout
}
// CD-ROM Mode 2 Form 2: sync12, BCD address/mode4, duplicated subheader8,
// user2324, EDC4. Polynomial/init match the CD-ROM EDC, not ZIP's CRC32.
function sectorEdc(bytes) {
  let value = 0
  for (const byte of bytes) {
    value ^= byte
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xd8018001 : 0)
  }
  return value >>> 0
}
function cdxa(payload) {
  if (payload.length % 2324) throw new Error('VCD muxer did not produce complete 2324-byte packs')
  const count = payload.length / 2324, sectors = Buffer.alloc(count * 2352), bcd = n => Math.floor(n / 10) * 16 + n % 10
  let padded = 0, audio = 0, video = 0
  for (let index = 0; index < count; index++) {
    const pack = payload.subarray(index * 2324, (index + 1) * 2324), at = index * 2352, address = index + 150
    sectors.fill(255, at + 1, at + 11)
    sectors.set([bcd(Math.floor(address / 4500)), bcd(Math.floor(address / 75) % 60), bcd(address % 75), 2], at + 12)
    let kind = 0
    if (!pack.every(byte => byte === 0)) {
      if (pack.readUInt32BE(0) !== 0x000001ba) throw new Error(`VCD pack ${index} has no pack start`)
      // VCD's first packs carry a system header; subsequent complete PES
      // records stay inside their pack. Padding packs carry no media stream.
      for (let pos = 12; pos + 6 <= pack.length;) {
        if (pack.readUIntBE(pos, 3) !== 1) { pos++; continue }
        const id = pack[pos + 3], length = pack.readUInt16BE(pos + 4)
        if (pos + 6 + length > pack.length) throw new Error(`VCD PES crosses pack ${index}`)
        if (id >= 0xe0 && id <= 0xef) kind |= 2
        if (id >= 0xc0 && id <= 0xdf) kind |= 4
        pos += 6 + length
      }
    }
    if (!kind) padded++
    if (kind & 2) video++
    if (kind & 4) audio++
    const subheader = [1, 0, 0x60 | (kind || 8) | (index === count - 1 ? 0x81 : 0), 0]
    sectors.set(subheader, at + 16); sectors.set(subheader, at + 20); sectors.set(pack, at + 24)
    sectors.writeUInt32LE(sectorEdc(sectors.subarray(at + 16, at + 2348)), at + 2348)
  }
  if (!audio || !video) throw new Error('The authored VCD must retain both audio and video sectors')
  // Windows CDFS CdXAFileHeader: RIFF('CDXA' fmt(Owner, Attr, 'XA', FileNum, Reserved) data(raw2352)).
  const header = Buffer.alloc(44)
  header.write('RIFF'); header.writeUInt32LE(36 + sectors.length, 4); header.write('CDXA', 8)
  // Attributes are the original ISO XA directory's two bytes (big endian).
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16BE(0x1000, 24)
  header.write('XA', 26); header[28] = 1; header.write('data', 36); header.writeUInt32LE(sectors.length, 40)
  return { sectors, wrapped: Buffer.concat([header, sectors]), count, padded, audio, video }
}
let failure, packetReference, authored, packing
try {
  const rgb = Buffer.alloc(width * height * 3 * frames), pcm = Buffer.alloc(rate * 4 * 4)
  for (let frame = 0; frame < frames; frame++) {
    const phase = frame < 40 ? 0 : frame < 70 ? 1 : 2
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      let color = colors[phase]
      if (y >= 8 && y < 24 && x >= 8 + phase * 32 && x < 24 + phase * 32) color = [235, 235, 235]
      if (y >= 44 && y < 60 && x >= 6 && x < 90) {
        const level = frame & (1 << Math.floor((x - 6) / 12)) ? 235 : 16
        color = [level, level, level]
      }
      rgb.set(color, (frame * width * height + y * width + x) * 3)
    }
  }
  for (let at = 0; at < rate * 4; at++) {
    const time = at / rate, hz = time < .5 ? 0 : time < 1.6 ? 440 : time < 2.8 ? 660 : 880,
      sample = hz ? Math.round(.18 * 32767 * Math.sin(2 * Math.PI * hz * time)) : 0
    pcm.writeInt16LE(sample, at * 4); pcm.writeInt16LE(sample, at * 4 + 2)
  }
  authored = { width, height, frames, fps, rate, channels: 2, rgbSha256: sha(rgb), pcmSha256: sha(pcm), colors }
  const picture = join(temporary, 'source.rgb'), sound = join(temporary, 'source.s16le')
  writeFileSync(picture, rgb); writeFileSync(sound, pcm)
  run('ffmpeg', [...common, '-f', 'rawvideo', '-pixel_format', 'rgb24', '-video_size', `${width}x${height}`,
    '-framerate', '25', '-i', picture, '-f', 's16le', '-ar', String(rate), '-ac', '2', '-i', sound,
    '-map', '0:v:0', '-map', '1:a:0', '-target', 'pal-vcd', '-g', '12', '-bf', '2', '-threads', '1', '-t', '4',
    path('legacy-vcd.mpg')], 'encode')
  const payload = readFileSync(path('legacy-vcd.mpg')), packed = cdxa(payload), compact = Buffer.alloc(packed.count * 2336)
  for (let i = 0; i < packed.count; i++)
    packed.sectors.copy(compact, i * 2336, i * 2352 + 16, (i + 1) * 2352)
  packing = { payloadBytes: payload.length, payloadSha256: sha(payload), sectorBytes: 2352, userOffset: 24,
    compactSectorBytes: 2336, compactUserOffset: 8,
    userBytes: 2324, sectors: packed.count, paddingSectors: packed.padded, audioSectors: packed.audio, videoSectors: packed.video }
  writeFileSync(path('legacy-vcd#opening.DAT'), packed.wrapped)
  writeFileSync(path('legacy-vcd-raw.dat'), packed.sectors)
  writeFileSync(path('legacy-vcd-2336.dat'), compact)
  let pictureHash, audioHash
  for (const file of ['legacy-vcd.mpg', 'legacy-vcd#opening.DAT', 'legacy-vcd-raw.dat', 'legacy-vcd-2336.dat']) {
    let decodedPath = path(file)
    if (file !== 'legacy-vcd.mpg') {
      // Independent author-side extraction. Do not import the product view
      // or rely on a native demuxer guessing across physical sector headers.
      const stored = readFileSync(path(file)), header = file.endsWith('.DAT') ? 44 : 0,
        stride = file === 'legacy-vcd-2336.dat' ? 2336 : 2352, count = (stored.length - header) / stride
      if (!Number.isInteger(count)) throw new Error('Incomplete authored XA sectors')
      const extracted = Buffer.alloc(count * 2324)
      for (let sector = 0; sector < count; sector++) {
        const end = header + (sector + 1) * stride, xa = end - 2336
        if ((stride === 2352 && stored[xa - 1] !== 2) || !(stored[xa + 2] & 32) ||
            !stored.subarray(xa, xa + 4).equals(stored.subarray(xa + 4, xa + 8)))
          throw new Error('Authored sector is not duplicated Mode2/Form2')
        if (stored.readUInt32LE(end - 4) !== sectorEdc(stored.subarray(xa, end - 4)))
          throw new Error('Authored sector EDC differs')
        stored.copy(extracted, sector * 2324, xa + 8, end - 4)
      }
      if (!extracted.equals(payload)) throw new Error('XA sector users differ from the independent VCD mux bytes')
      decodedPath = join(temporary, file + '.payload.mpg'); writeFileSync(decodedPath, extracted)
    }
    const metadata = JSON.parse(run('ffprobe', ['-v', 'error', '-f', 'mpeg', '-show_streams', '-show_format', '-of', 'json', decodedPath], file + '.probe')),
      video = metadata.streams.filter(stream => stream.codec_type === 'video'), audio = metadata.streams.filter(stream => stream.codec_type === 'audio')
    if (video.length !== 1 || video[0].codec_name !== 'mpeg1video' || video[0].width !== width || video[0].height !== height ||
        audio.length !== 1 || audio[0].codec_name !== 'mp2' || audio[0].sample_rate !== '44100' || audio[0].channels !== 2)
      throw new Error('Unexpected Video CD stream inventory: ' + file)
    const timeline = JSON.parse(run('ffprobe', ['-v', 'error', '-fflags', '+genpts', '-f', 'mpeg', '-select_streams', 'v:0', '-show_frames', '-of', 'json', decodedPath], file + '.frames')),
      origin = Number(metadata.format.start_time), times = timeline.frames.map(frame => Number(frame.best_effort_timestamp_time) - origin)
    if (times.length !== frames || times.some((value, index) => !Number.isFinite(value) || Math.abs(value - times[0] - index / fps) > .00002) ||
        !timeline.frames.some(frame => frame.pict_type === 'B')) throw new Error('Video CD lost picture order or timing: ' + file)
    const packets = JSON.parse(run('ffprobe', ['-v', 'error', '-f', 'mpeg', '-show_packets', '-show_data_hash', 'sha256',
      '-show_entries', 'packet=stream_index,pts,dts,duration,size,data_hash', '-of', 'json', decodedPath], file + '.packets')).packets
    if (!packets?.length) throw new Error('Video CD has no independently read packets')
    packetReference ??= packets
    if (JSON.stringify(packets) !== JSON.stringify(packetReference)) throw new Error('XA headers/padding changed MPEG packet data or timestamps')
    const rgba = run('ffmpeg', [...common, '-f', 'mpeg', '-i', decodedPath, '-map', '0:v:0', '-threads', '1',
      '-vsync', '0', '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1'], file + '.rgba', true),
      decodedAudio = run('ffmpeg', [...common, '-f', 'mpeg', '-i', decodedPath, '-map', '0:a:0', '-f', 's16le', 'pipe:1'], file + '.pcm', true)
    if (rgba.length !== width * height * 4 * frames) throw new Error('Incomplete Video CD picture decode')
    pictureHash ??= sha(rgba); audioHash ??= sha(decodedAudio)
    if (sha(rgba) !== pictureHash || sha(decodedAudio) !== audioHash) throw new Error('Sector wrapping changed decoded video or audio')
    for (let frame = 0; frame < frames; frame++) {
      const phase = frame < 40 ? 0 : frame < 70 ? 1 : 2, center = (frame * width * height + 32 * width + 48) * 4
      for (let channel = 0; channel < 3; channel++)
        if (Math.abs(rgba[center + channel] - colors[phase][channel]) > 22)
          throw new Error(`Video CD color changed: ${file} frame ${frame} channel ${channel}`)
      let code = 0
      for (let bit = 0; bit < 7; bit++) {
        const at = (frame * width * height + 52 * width + 12 + bit * 12) * 4,
          level = (rgba[at] + rgba[at + 1] + rgba[at + 2]) / 3
        if (level > 180) code |= 1 << bit
        else if (level > 70) throw new Error(`Video CD marker ambiguous: ${file} frame ${frame} bit ${bit} level ${level}`)
      }
      if (code !== frame) throw new Error(`Video CD marker changed: ${file} ${code}/${frame}`)
    }
    const bytes = readFileSync(path(file))
    fixtures.push({ file, aliases: [], bytes: bytes.length, sha256: sha(bytes), videoCodec: 'mpeg1video', videoTag: video[0].codec_tag_string,
      audioCodec: 'mp2', audioTag: audio[0].codec_tag_string, audioTagValue: Number(audio[0].codec_tag), audioInputOffset: 0,
      fps, normalizedVideoTimes: times, metadata, packetCount: packets.length, payloadSha256: sha(payload),
      decoded: { videoBytes: rgba.length, videoSha256: sha(rgba), audioBytes: decodedAudio.length, audioSha256: sha(decodedAudio) } })
  }
} catch (error) { failure = error }
finally { rmSync(temporary, { recursive: true, force: true }) }
writeFileSync(path('vcd-reference.json'), JSON.stringify({ schema: 1, commit: process.env.GITHUB_SHA, runId: process.env.GITHUB_RUN_ID,
  complete: !failure, failure: failure ? String(failure) : undefined, width, height, frames, fps, authored, packing,
  scope: 'Native PAL-VCD MPEG-1/MP2 authoring. Independent extraction checks EDC and compares raw 2352/2336 Mode2/Form2 and Windows RIFF/CDXA user bytes to the mux output before native packet, picture and sound readback.',
  fixtures, commands }, null, 2) + '\n')
if (failure) throw failure
