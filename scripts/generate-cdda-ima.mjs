import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
  throw new Error('IMA CD audio authoring requires GitHub-hosted Actions')
const directory = resolve('out/verification/cdda-ima'), rate = 44100, sourceFrames = rate * 3 + 37
mkdirSync(directory, { recursive: true })
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const file = (name) => resolve(directory, name)
const manifest = { schema: 1, complete: false, commit: process.env.GITHUB_SHA, rate, sourceFrames,
  ffmpeg: '', commands: [], variants: [] }
function run(tool, args) {
  manifest.commands.push([tool, ...args])
  return execFileSync(tool, args, { cwd: directory, timeout: 90000, maxBuffer: 4 * 1024 * 1024 })
}
// Independent RIFF inventory: no production reader/decoder is imported.
function inventory(bytes) {
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE' ||
      bytes.readUInt32LE(4) + 8 !== bytes.length) throw new Error('Unexpected authored RIFF')
  let format, fact, factOffset, data
  for (let at = 12; at + 8 <= bytes.length;) {
    const name = bytes.toString('ascii', at, at + 4), length = bytes.readUInt32LE(at + 4), start = at + 8
    if (start + length > bytes.length) throw new Error('Truncated authored chunk')
    if (name === 'fmt ') format = { tag: bytes.readUInt16LE(start), channels: bytes.readUInt16LE(start + 2),
      rate: bytes.readUInt32LE(start + 4), align: bytes.readUInt16LE(start + 12), bits: bytes.readUInt16LE(start + 14),
      samplesPerBlock: bytes.readUInt16LE(start + 18) }
    if (name === 'fact') { fact = bytes.readUInt32LE(start); factOffset = start }
    if (name === 'data') data = { offset: start, bytes: length }
    at = start + length + (length & 1)
  }
  if (!format || !data || !fact) throw new Error('Missing IMA format, fact or data')
  return { ...format, fact, factOffset, data }
}
function recordFile(name, channels, raw) {
  const encoded = readFileSync(file(name)), layout = inventory(encoded), align = channels * 256,
    complete = Math.floor(layout.data.bytes / align), tail = layout.data.bytes % align,
    capacity = complete * layout.samplesPerBlock + (tail ? 1 + Math.floor((tail - channels * 4) / (channels * 4)) * 8 : 0),
    referenceFile = name + '.s16le', trailing = name === 'stereo-tail.wav' ? 3 : 0
  if (layout.tag !== 17 || layout.bits !== 4 || layout.channels !== channels || layout.rate !== rate || layout.align !== align ||
      layout.samplesPerBlock !== 505 || layout.fact < sourceFrames || layout.fact > capacity || layout.fact - sourceFrames >= 505 ||
      (name === 'stereo-tail.wav' || name === 'stereo-aligned.wav' ? tail !== 40 + trailing || layout.fact !== sourceFrames : tail !== 0))
    throw new Error('Unexpected FFmpeg IMA block/fact layout: ' + name)
  const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', name]).toString())
  writeFileSync(file(name + '.ffprobe.json'), JSON.stringify(probe, null, 2) + '\n')
  if (probe.streams.length !== 1 || probe.streams[0].codec_name !== 'adpcm_ima_wav' || probe.streams[0].channels !== channels ||
      Number(probe.streams[0].sample_rate) !== rate) throw new Error('Independent format identity differs: ' + name)
  // Retain the original malformed-tail control. FFmpeg can report a packet
  // error for its last three bytes after emitting every declared sample.
  // The same valid groups must also decode cleanly with -xerror.
  const decoded = run('ffmpeg', ['-v', 'error', ...(trailing ? [] : ['-xerror']), '-i', name, '-c:a', 'pcm_s16le', '-f', 's16le', 'pipe:1'])
  if (decoded.length % (channels * 2) || decoded.length < layout.fact * channels * 2 || decoded.length > capacity * channels * 2)
    throw new Error('Independent IMA decoded size differs: ' + name)
  // Some demux/decoder versions expose padding after fact. Preserve that
  // independent count/hash, and compare the entire declared playable range.
  const reference = decoded.subarray(0, layout.fact * channels * 2)
  writeFileSync(file(referenceFile), reference)
  manifest.variants.push({ name, channels, frames: layout.fact, bytes: encoded.length, sha256: hash(encoded),
    referenceFile, referenceSha256: hash(reference), sourceSha256: hash(raw), layout,
    decodedFrames: decoded.length / (channels * 2), decodedSha256: hash(decoded), ungroupedBytes: trailing, strictDecode: !trailing })
  return { encoded, layout, reference }
}
try {
  manifest.ffmpeg = run('ffmpeg', ['-version']).toString()
  for (const channels of [1, 2]) {
    const name = channels === 1 ? 'mono.wav' : 'stereo.wav', raw = Buffer.alloc(sourceFrames * channels * 2),
      input = name + '.source.s16le', align = channels * 256
    for (let frame = 0; frame < sourceFrames; frame++) for (let channel = 0; channel < channels; channel++) {
      const frequency = channel ? 550 : frame < rate * 2 ? 440 : 880
      raw.writeInt16LE(Math.round((channel ? 5000 : 10000) * Math.sin(frame * 2 * Math.PI * frequency / rate)),
        (frame * channels + channel) * 2)
    }
    writeFileSync(file(input), raw)
    run('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', String(rate), '-ac', String(channels), '-i', input,
      '-c:a', 'adpcm_ima_wav', '-block_size', String(align), '-f', 'wav', name])
    const full = recordFile(name, channels, raw)
    if (channels === 2) {
      // Preserve the first 262 blocks, plus the next header/four complete
      // stereo groups and three ungrouped bytes. fact selects 27 of the last
      // 33 decodable frames. This is independently decoded again by FFmpeg.
      const dataBytes = Math.floor(sourceFrames / 505) * align + 43,
        tail = Buffer.concat([full.encoded.subarray(0, full.layout.data.offset + dataBytes), Buffer.alloc(1)])
      tail.writeUInt32LE(tail.length - 8, 4)
      tail.writeUInt32LE(dataBytes, full.layout.data.offset - 4)
      tail.writeUInt32LE(sourceFrames, full.layout.factOffset)
      writeFileSync(file('stereo-tail.wav'), tail)
      const trimmed = recordFile('stereo-tail.wav', channels, raw)
      if (!trimmed.reference.equals(full.reference.subarray(0, sourceFrames * 4))) throw new Error('Independent short-block PCM differs')
      const aligned = Buffer.from(tail.subarray(0, tail.length - 4)) // three ungrouped bytes plus RIFF padding
      aligned.writeUInt32LE(aligned.length - 8, 4)
      aligned.writeUInt32LE(dataBytes - 3, full.layout.data.offset - 4)
      writeFileSync(file('stereo-aligned.wav'), aligned)
      const clean = recordFile('stereo-aligned.wav', channels, raw)
      if (!clean.reference.equals(trimmed.reference)) throw new Error('Unpaired tail bytes changed declared PCM')
    }
  }
  manifest.complete = true
} finally { writeFileSync(file('reference.json'), JSON.stringify(manifest, null, 2) + '\n') }
