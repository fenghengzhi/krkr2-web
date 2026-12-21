import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, copyFileSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs'
import { join, resolve } from 'node:path'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
  throw new Error('Independent FLAC disc authoring requires a GitHub-hosted runner')

const directory = resolve('out/verification/cdda-flac'), rate = 44100,
  sources = [
    { name: 'first', bits: 16, frames: 96 * rate + 137, windows: [
      { name: 'opening', start: 0, frames: 88200 }, { name: 'seek40', start: 1764000, frames: 88200 },
      { name: 'track2', start: 2072700, frames: 132300 }, { name: 'far80', start: 3528000, frames: 88200 },
      { name: 'far88', start: 3880800, frames: 88200 }, { name: 'tail', start: 4229190, frames: 4547 },
    ] },
    { name: 'second', bits: 24, frames: 6 * rate + 73, windows: [
      { name: 'opening', start: 0, frames: 88200 }, { name: 'seek3', start: 132300, frames: 88200 },
      { name: 'tail', start: 255780, frames: 8893 },
    ] },
  ], cue = 'FILE "first.flac" WAVE\n TRACK 01 AUDIO\n INDEX 01 00:00:00\n TRACK 02 AUDIO\n INDEX 01 00:48:00\n' +
    'FILE "second.flac" WAVE\n TRACK 03 AUDIO\n INDEX 01 00:00:00\n',
  manifest = { schema: 1, complete: false, commit: process.env.GITHUB_SHA, rate, channels: 2,
    cue: { file: 'disc.cue', track2Sample: 48 * rate, track2Sector: 3600 },
    sources: [], variants: [], commands: [], error: null,
    scope: 'Independent integer PCM and FFmpeg FLAC/F32. Long 16-bit source without seektable, identical PCM with metaflac seekpoints, and a separate 24-bit track. A separate 96-second album has binary and tagged cue layouts over identical encoded audio. No full decoded PCM is distributed.' }
mkdirSync(join(directory, 'logs'), { recursive: true })
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex'),
  save = () => writeFileSync(join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n'),
  hashFile = (path) => {
    const fd = openSync(path, 'r'), buffer = Buffer.alloc(1024 * 1024), digest = createHash('sha256')
    try { let count; while ((count = readSync(fd, buffer)) > 0) digest.update(buffer.subarray(0, count)) }
    finally { closeSync(fd) }
    return digest.digest('hex')
  }, run = (program, args, output) => {
    const number = String(manifest.commands.length).padStart(3, '0'), row = { program, args,
      stdout: output ?? `logs/${number}.stdout`, stderr: `logs/${number}.stderr`, complete: false }
    manifest.commands.push(row); save()
    try {
      const result = spawnSync(program, args, { timeout: 120000, maxBuffer: 8 * 1024 * 1024 })
      writeFileSync(join(directory, row.stdout), result.stdout ?? ''); writeFileSync(join(directory, row.stderr), result.stderr ?? '')
      Object.assign(row, { exitCode: result.status, signal: result.signal })
      if (result.error) throw result.error
      if (result.status !== 0) throw new Error(`${program} failed; ${row.stderr}`)
      row.complete = true
      return Buffer.from(result.stdout)
    } finally { save() }
  }

function metadata(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'fLaC')
  const blocks = []; let at = 4
  for (;;) {
    assert(at + 4 <= bytes.length)
    const last = !!(bytes[at] & 128), type = bytes[at] & 127, size = bytes.readUIntBE(at + 1, 3)
    assert(at + 4 + size <= bytes.length)
    blocks.push({ type, offset: at + 4, bytes: size })
    at += 4 + size
    if (last) break
  }
  assert.equal(blocks[0].type, 0); assert.equal(blocks[0].bytes, 34)
  const packed = bytes.readBigUInt64BE(blocks[0].offset + 10)
  return { blocks, audioOffset: at, rate: Number(packed >> 44n), channels: Number((packed >> 41n) & 7n) + 1,
    bits: Number((packed >> 36n) & 31n) + 1, frames: Number(packed & ((1n << 36n) - 1n)) }
}

// Put a real binary CD table in a single FLAC. Keep the existing external
// CUE fixtures (including their partial last sectors) byte-for-byte separate.
function albumFixture(temporary) {
  const frames = 96 * rate, file = 'album.flac', album = join(directory, file)
  const sheet = 'FILE "album.wav" WAVE\n' +
    '  TRACK 01 AUDIO\n    INDEX 00 00:00:00\n    INDEX 01 00:00:06\n' +
    '  TRACK 02 AUDIO\n    FLAGS PRE\n    INDEX 00 00:31:00\n    INDEX 01 00:32:00\n    INDEX 02 00:45:10\n' +
    '  TRACK 03 AUDIO\n    INDEX 01 01:04:00\n'
  const input = join(directory, 'album-input.cue')
  writeFileSync(input, sheet)
  run('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', '-i', join(directory, 'first.flac'),
    '-af', `atrim=end_sample=${frames}`, '-c:a', 'flac', '-sample_fmt', 's16', album])
  const tagged = join(directory, 'tagged.flac'), tagInput = join(directory, 'tagged-input.cue')
  // Same encoded music, but this pressing starts track two 15 sectors later.
  const tagSheet = sheet.replace('INDEX 01 00:32:00', 'INDEX 01 00:32:15')
  writeFileSync(tagInput, tagSheet)
  copyFileSync(album, tagged)
  run('metaflac', ['--set-tag-from-file=CUESHEET=' + tagInput, tagged])
  const tagText = run('metaflac', ['--show-tag=CUESHEET', tagged], 'album-tag.txt').toString()
  assert.equal(tagText.trim(), 'CUESHEET=' + tagSheet.trim())
  run('metaflac', ['--import-cuesheet-from=' + input, album])
  const exported = run('metaflac', ['--export-cuesheet-to=-', album], 'album-export.cue').toString()
  const entries = text => text.split(/\r?\n/).map(line => line.trim()).filter(line => /^(TRACK|INDEX|FLAGS) /.test(line))
  assert.deepEqual(entries(exported), entries(sheet))
  const bytes = readFileSync(album), info = metadata(bytes), tables = info.blocks.filter(block => block.type === 5)
  const tagBytes = readFileSync(tagged), tagInfo = metadata(tagBytes)
  assert.equal(tagInfo.blocks.filter(block => block.type === 5).length, 0)
  assert(bytes.subarray(info.audioOffset).equals(tagBytes.subarray(tagInfo.audioOffset)))
  assert.equal(tables.length, 1)
  assert.equal(info.frames, frames); assert.equal(info.rate, rate); assert.equal(info.channels, 2); assert.equal(info.bits, 16)
  const decoded = join(temporary, 'album.f32')
  run('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', '-i', album, '-map', '0:a:0', '-c:a', 'pcm_f32le', '-f', 'f32le', decoded])
  const pcm = readFileSync(decoded)
  assert.equal(pcm.length, frames * 8)
  assert.equal(hash(pcm), hash(readFileSync(join(temporary, 'first.f32')).subarray(0, pcm.length)))
  const windows = []
  for (const [name, start, count] of [['first', 6 * 588, 8192], ['gap', 31 * rate - 512, rate + 512],
    ['second', 32 * rate, 8192], ['third', 64 * rate, 8192], ['tail', frames - 8192, 8192]]) {
    const data = pcm.subarray(start * 8, (start + count) * 8), path = 'album-' + name + '.f32'
    writeFileSync(join(directory, path), data)
    windows.push({ name, start, frames: count, file: path, bytes: data.length, sha256: hash(data) })
  }
  return { file, sha256: hash(bytes), bytes: bytes.length, frames, fullPcmSha256: hash(pcm), windows,
    metadata: info, inputSha256: hash(sheet), exportedSha256: hash(exported),
    tagInputSha256: hash(tagSheet), taggedSha256: hash(tagBytes) }
}

// The same four compressed planes describe three different playback
// layouts. Verify the physical samples before using any stereo policy.
function speakerFixtures(temporary) {
  const frames = 12 * rate, frequencies = [300, 500, 800, 1100], peaks = [2048, 2048, 8192, 4096]
  const cycle = Buffer.alloc(441 * 8)
  for (let frame = 0; frame < 441; frame++) for (let channel = 0; channel < 4; channel++)
    cycle.writeInt16LE(Math.round(peaks[channel] * Math.sin(2 * Math.PI * frequencies[channel] * frame / rate)),
      frame * 8 + channel * 2)
  const raw = join(temporary, 'planes.raw'), base = join(temporary, 'quad.flac')
  writeFileSync(join(directory, 'planes-cycle.s16'), cycle)
  writeFileSync(raw, Buffer.alloc(frames * 8, cycle))
  run('ffmpeg', ['-nostdin', '-v', 'error', '-f', 's16le', '-ar', String(rate), '-ac', '4',
    '-channel_layout', 'quad', '-i', raw, '-c:a', 'flac', base])
  const pcmSha256 = hashFile(raw), layouts = []
  for (const [name, value] of [['dialogue', '0x0000000F'], ['balcony', '0x5003'], ['front', '0x3']]) {
    const file = name + '.flac', target = join(directory, file), output = join(temporary, name + '.raw')
    const tag = 'WAVEFORMATEXTENSIBLE_CHANNEL_MASK'
    copyFileSync(base, target)
    run('metaflac', ['--remove-tag=' + tag, '--set-tag=' + tag + '=' + value, target])
    assert.equal(run('metaflac', ['--show-tag=' + tag, target]).toString().trim(), tag + '=' + value)
    const bytes = readFileSync(target), info = metadata(bytes)
    assert.equal(info.rate, rate); assert.equal(info.frames, frames)
    assert.equal(info.channels, 4); assert.equal(info.bits, 16)
    // Decode without requesting a new layout. A partial mask must not
    // remove or remap the two auxiliary planes in the encoded FLAC.
    run('flac', ['--silent', '--decode', '--force-raw-format', '--endian=little', '--sign=signed', '-o', output, target])
    assert.equal(hashFile(output), pcmSha256)
    layouts.push({ file, mask: Number(value), sha256: hash(bytes), audioOffset: info.audioOffset,
      framesSha256: hash(bytes.subarray(info.audioOffset)) })
  }
  assert.equal(new Set(layouts.map(row => row.framesSha256)).size, 1)
  return { frames, frequencies, peaks, pcmSha256, cycleSha256: hash(cycle), layouts }
}

let temporary
save()
try {
  temporary = mkdtempSync(join(process.env.RUNNER_TEMP, 'krkr-cdda-flac-'))
  manifest.ffmpeg = run('ffmpeg', ['-version']).toString()
  manifest.ffprobe = run('ffprobe', ['-version']).toString()
  manifest.metaflac = run('metaflac', ['--version']).toString()
  const cueBytes = Buffer.from(cue)
  writeFileSync(join(directory, 'disc.cue'), cueBytes)
  Object.assign(manifest.cue, { bytes: cueBytes.length, sha256: hash(cueBytes) })
  for (const source of sources) {
    const path = join(temporary, source.name + '.raw'), fd = openSync(path, 'wx'),
      rawHash = createHash('sha256'), floatHash = createHash('sha256'), sampleBytes = source.bits / 8
    try {
      for (let from = 0; from < source.frames; from += 8192) {
        const count = Math.min(8192, source.frames - from), raw = Buffer.alloc(count * 2 * sampleBytes), floats = Buffer.alloc(count * 8)
        for (let i = 0; i < count; i++) {
          const frame = from + i, angle = frame * 2 * Math.PI / rate,
            left = source.name === 'second' ? 330 : frame < 32 * rate ? 440 : frame < 64 * rate ? 660 : 880,
            right = source.name === 'second' ? 770 : 550
          for (let side = 0; side < 2; side++) {
            // Integer PCM has no negative zero. Normalize before forming the
            // independent float bytes as well as before writing the integers.
            const value = Math.round((2 ** (source.bits - 1) - 1) * (side ? .125 : .25) * Math.sin((side ? right : left) * angle)) || 0
            raw.writeIntLE(value, (i * 2 + side) * sampleBytes, sampleBytes)
            floats.writeFloatLE(value / 2 ** (source.bits - 1), i * 8 + side * 4)
          }
        }
        let offset = 0
        while (offset < raw.length) { const count = writeSync(fd, raw, offset, raw.length - offset); assert(count > 0); offset += count }
        rawHash.update(raw); floatHash.update(floats)
      }
    } finally { closeSync(fd) }
    const sourceRow = { name: source.name, bits: source.bits, frames: source.frames, bytes: statSync(path).size,
      sha256: rawHash.digest('hex'), normalizedF32Sha256: floatHash.digest('hex'),
      left: source.name === 'first' ? [{ start: 0, hz: 440 }, { start: 32 * rate, hz: 660 }, { start: 64 * rate, hz: 880 }] : [{ start: 0, hz: 330 }],
      rightHz: source.name === 'first' ? 550 : 770 }
    manifest.sources.push(sourceRow); save()
    const encoded = join(directory, source.name + '.flac')
    run('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', '-f', `s${source.bits}le`, '-ar', String(rate), '-ac', '2', '-i', path,
      '-map', '0:a:0', '-c:a', 'flac', '-compression_level', '5', encoded])
    for (const seektable of source.name === 'first' ? [false, true] : [false]) {
      const name = source.name + (seektable ? '-seektable' : ''), file = name + '.flac', target = join(directory, file)
      if (seektable) { copyFileSync(encoded, target); run('metaflac', ['--add-seekpoint=10s', target]) }
      const bytes = readFileSync(target), info = metadata(bytes), tables = info.blocks.filter((block) => block.type === 3)
      assert.equal(info.rate, rate); assert.equal(info.channels, 2); assert.equal(info.bits, source.bits); assert.equal(info.frames, source.frames)
      assert.equal(tables.length, seektable ? 1 : 0)
      if (seektable) assert(tables[0].bytes >= 9 * 18)
      const row = { complete: false, name, file, bytes: bytes.length, sha256: hash(bytes), bits: source.bits,
        frames: source.frames, seektable, metadata: info, windows: [] }
      manifest.variants.push(row); save()
      const probeFile = name + '.probe.json', probe = JSON.parse(run('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_streams', '-of', 'json', target], probeFile).toString())
      assert.equal(probe.streams.length, 1)
      const stream = probe.streams[0]
      assert.equal(stream.codec_name, 'flac'); assert.equal(Number(stream.sample_rate), rate); assert.equal(stream.channels, 2)
      assert.equal(Number(stream.bits_per_raw_sample), source.bits); assert.equal(Number(stream.duration_ts), source.frames)
      const decoded = join(temporary, name + '.f32')
      run('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', '-i', target, '-map', '0:a:0', '-c:a', 'pcm_f32le', '-f', 'f32le', decoded])
      assert.equal(statSync(decoded).size, source.frames * 8)
      Object.assign(row, { probeFile, decodedFrames: source.frames, fullPcmSha256: hashFile(decoded) })
      assert.equal(row.fullPcmSha256, sourceRow.normalizedF32Sha256, 'Lossless decode must preserve independently authored integer PCM')
      const input = openSync(decoded, 'r')
      try {
        for (const window of source.windows) {
          const buffer = Buffer.alloc(window.frames * 8)
          let at = 0
          while (at < buffer.length) { const count = readSync(input, buffer, at, buffer.length - at, window.start * 8 + at); assert(count > 0); at += count }
          const file = `${name}-${window.name}.f32`
          writeFileSync(join(directory, file), buffer)
          row.windows.push({ ...window, file, bytes: buffer.length, sha256: hash(buffer) })
        }
      } finally { closeSync(input) }
      row.complete = true; save()
    }
  }
  manifest.album = albumFixture(temporary)
  manifest.speakers = speakerFixtures(temporary)
  manifest.complete = true
} catch (error) {
  manifest.error = { name: error.name, message: error.message, stack: error.stack }
  throw error
} finally {
  if (temporary) rmSync(temporary, { recursive: true, force: true })
  save()
}
