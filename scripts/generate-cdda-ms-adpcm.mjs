import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
  throw new Error('Microsoft ADPCM CD authoring requires GitHub-hosted Actions')
const directory = resolve('out/verification/cdda-ms-adpcm'), file = name => resolve(directory, name),
  rate = 44100, sourceFrames = 3 * rate + 37, samplesPerBlock = 500,
  hash = data => createHash('sha256').update(data).digest('hex'),
  manifest = { schema: 1, complete: false, commit: process.env.GITHUB_SHA, rate, sourceFrames,
    ffmpeg: '', commands: [], variants: [] }
mkdirSync(directory, { recursive: true })
function run(program, args) {
  manifest.commands.push([program, ...args])
  return execFileSync(program, args, { cwd: directory, timeout: 90000, maxBuffer: 4 * 1024 * 1024 })
}

// Inventory the encoder's RIFF structures without the Web format reader.
function inventory(bytes, channels) {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
  assert.equal(bytes.toString('ascii', 8, 12), 'WAVE')
  assert.equal(bytes.readUInt32LE(4) + 8, bytes.length)
  const chunks = new Map()
  for (let at = 12; at < bytes.length;) {
    const tag = bytes.toString('ascii', at, at + 4), length = bytes.readUInt32LE(at + 4)
    assert(!chunks.has(tag)); assert(at + 8 + length <= bytes.length)
    chunks.set(tag, { offset: at + 8, bytes: length })
    at += 8 + length + (length & 1)
  }
  const fmt = chunks.get('fmt '), factChunk = chunks.get('fact'), data = chunks.get('data')
  assert.equal(fmt.bytes, 50); assert.equal(factChunk.bytes, 4)
  const word = offset => bytes.readUInt16LE(fmt.offset + offset),
    coefficients = Array.from({ length: 14 }, (_, i) => bytes.readInt16LE(fmt.offset + 22 + 2 * i)),
    layout = { tag: word(0), channels: word(2), rate: bytes.readUInt32LE(fmt.offset + 4), align: word(12),
      bits: word(14), samplesPerBlock: word(18), coefficients, factOffset: factChunk.offset,
      fact: bytes.readUInt32LE(factChunk.offset), data }
  assert.deepEqual([layout.tag, layout.channels, layout.rate, layout.align, layout.bits, word(16), layout.samplesPerBlock, word(20)],
    [2, channels, rate, channels * 256, 4, 32, samplesPerBlock, 7])
  assert.deepEqual(coefficients, [256, 0, 512, -256, 0, 0, 192, 64, 240, 0, 460, -208, 392, -232])
  return layout
}
function record(name, raw, channels) {
  const bytes = readFileSync(file(name)), layout = inventory(bytes, channels),
    complete = Math.floor(layout.data.bytes / layout.align), tail = layout.data.bytes % layout.align,
    capacity = complete * samplesPerBlock + (tail ? 2 + (tail - 7 * channels) * 2 / channels : 0)
  assert(layout.fact >= sourceFrames && layout.fact < sourceFrames + samplesPerBlock && layout.fact <= capacity)
  if (name === 'stereo-tail.wav') {
    assert.equal(tail, 355); assert.equal(layout.fact, sourceFrames); assert.equal(capacity, sourceFrames + 6)
  } else assert.equal(tail, 0)
  const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', name]).toString())
  writeFileSync(file(name + '.ffprobe.json'), JSON.stringify(probe, null, 2) + '\n')
  assert.equal(probe.streams.length, 1)
  assert.equal(probe.streams[0].codec_name, 'adpcm_ms')
  assert.equal(probe.streams[0].channels, channels); assert.equal(Number(probe.streams[0].sample_rate), rate)
  const decoded = run('ffmpeg', ['-v', 'error', '-xerror', '-i', name, '-c:a', 'pcm_s16le', '-f', 's16le', 'pipe:1']),
    decodedFrames = decoded.length / (2 * channels), referenceFile = name + '.s16le',
    pcm = decoded.subarray(0, layout.fact * 2 * channels)
  assert(Number.isInteger(decodedFrames) && decodedFrames >= layout.fact && decodedFrames <= capacity)
  writeFileSync(file(referenceFile), pcm)
  manifest.variants.push({ name, channels, frames: layout.fact, bytes: bytes.length, sha256: hash(bytes),
    referenceFile, referenceSha256: hash(pcm), sourceSha256: hash(raw), layout, decodedFrames, decodedSha256: hash(decoded) })
  return { bytes, layout, pcm }
}
try {
  manifest.ffmpeg = run('ffmpeg', ['-version']).toString()
  for (const channels of [1, 2]) {
    const name = channels === 1 ? 'mono.wav' : 'stereo.wav', input = name + '.source.s16le',
      raw = Buffer.alloc(sourceFrames * 2 * channels)
    for (let frame = 0; frame < sourceFrames; frame++) for (let channel = 0; channel < channels; channel++) {
      const frequency = channel ? 550 : frame < rate * 2 ? 440 : 880
      raw.writeInt16LE(Math.round((channel ? 5000 : 10000) * Math.sin(2 * Math.PI * frequency * frame / rate)),
        (frame * channels + channel) * 2)
    }
    writeFileSync(file(input), raw)
    run('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', String(rate), '-ac', String(channels), '-i', input,
      '-c:a', 'adpcm_ms', '-block_size', String(channels * 256), '-f', 'wav', name])
    const { bytes, layout, pcm } = record(name, raw, channels)
    if (channels !== 2) continue
    // Leave a short final packet of 343 samples and one byte of RIFF
    // alignment. Only 337 of those samples belong to the declared track.
    const dataBytes = Math.floor(sourceFrames / samplesPerBlock) * layout.align + 355,
      tail = Buffer.concat([bytes.subarray(0, layout.data.offset + dataBytes), Buffer.alloc(1)])
    tail.writeUInt32LE(tail.length - 8, 4)
    tail.writeUInt32LE(dataBytes, layout.data.offset - 4)
    tail.writeUInt32LE(sourceFrames, layout.factOffset)
    writeFileSync(file('stereo-tail.wav'), tail)
    const trimmed = record('stereo-tail.wav', raw, channels)
    assert(trimmed.pcm.equals(pcm.subarray(0, sourceFrames * 4)))
    // FFmpeg's encoder normally chooses predictor zero. Have its decoder
    // interpret a second input exercising every preset in both channels.
    const predictors = Buffer.from(bytes)
    for (let i = 0; i < layout.data.bytes / layout.align; i++) {
      const at = layout.data.offset + i * layout.align
      predictors[at] = i % 7
      predictors[at + 1] = (i + 3) % 7
    }
    writeFileSync(file('predictors.wav'), predictors)
    assert(!record('predictors.wav', raw, channels).pcm.equals(pcm))
  }
  manifest.complete = true
} finally {
  writeFileSync(file('reference.json'), JSON.stringify(manifest, null, 2) + '\n')
}
