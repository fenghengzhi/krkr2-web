import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { convertLegacyMovie } from '../../src/backends/video/legacy/convert.ts'
import { validateLegacyMediaManifest, type LegacyMediaFactory, type LegacyMediaManifest, type LegacyMediaModule } from '../../src/backends/video/legacy/module.ts'
import { readVideoTimelineBlob } from '../../src/formats/video/mp4.ts'
import { videoClockFrameTime, videoClockSnapshot, videoFrameAt } from '../../src/engine/media/video-time.ts'
import { legacyVideoFormat } from '../../src/backends/video/legacy/format.ts'
import { inspectLegacyAudio } from '../helpers/legacy-audio-reference.ts'
import { inspectLegacyPictures } from '../helpers/legacy-picture-reference.ts'
import { declaredQuickTimeMovie, extendedBitmapAvi, movieAvcConfiguration, movieColorDeclaration } from '../helpers/legacy-video-colors.ts'
import { legacyVideoColors } from '../helpers/legacy-video-game.ts'

interface ColorMetadata {
  color_primaries?: string
  color_transfer?: string
  color_space?: string
  color_range?: string
}

interface ReferencePacket {
  pts?: number
  dts?: number
  duration?: number
  data_hash: string
}

interface InputReference {
  file: string; bytes: number; sha256: string; audioCodec: string | null; audioTag: string | null; audioTagValue: number | null
  videoCodec: string; videoTag: string
  compression?: number; bitmapDepth?: number; exactMasterPixels?: number; exactMasterSamples?: number
  fps: number; normalizedVideoTimes: number[]
  audioInputOffset: number
  metadata: { streams: (ColorMetadata & { codec_type: string; pix_fmt?: string })[] }
  timestampInputs?: {
    sourceSha256: string
    containerPackets: { packets: ReferencePacket[] }
    generatedPackets: { packets: ReferencePacket[] }
    decodedTail: unknown[]
  }
  audioTracks?: { index: number; codec: string; streamId: string; tone: number }[]
}

function videoPackets(file: string) {
  const report = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_packets',
    '-show_data_hash', 'sha256', '-show_entries', 'packet=pts_time,dts_time,duration_time,data_hash', '-of', 'json', file],
  { encoding: 'utf8', timeout: 30000 })
  const { packets } = JSON.parse(report) as {
    packets: { pts_time: string; dts_time: string; duration_time: string; data_hash: string }[]
  }
  return packets.map(({ pts_time, dts_time, duration_time, data_hash }) => {
    assert.match(data_hash, /^SHA256:[a-f0-9]{64}$/i)
    assert([pts_time, dts_time, duration_time].every((time) => Number.isFinite(Number(time))))
    return { pts_time, dts_time, duration_time, data_hash }
  })
}

function outputMetadata(file: string) {
  const metadata = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file],
    { encoding: 'utf8', timeout: 30000 })) as { streams: { tags?: Record<string, string> }[]; format: { tags?: Record<string, string> } }
  for (const tags of [metadata.format.tags, ...metadata.streams.map(stream => stream.tags)])
    assert(!Object.keys(tags ?? {}).some(key => key.startsWith('krkr_')), 'Internal color eligibility must not be published')
  return metadata
}

// Read the H.264 color description without the MP4 colr box. A browser may
// get the description from either the elementary stream or the container.
function h264Signal(file: string) {
  const packets = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v:0', '-c:v', 'copy',
    '-bsf:v', 'h264_mp4toannexb', '-f', 'h264', 'pipe:1'], { timeout: 30000, maxBuffer: 4 * 1024 * 1024 })
  const report = execFileSync('ffprobe', ['-v', 'error', '-f', 'h264', '-show_entries',
    'stream=width,height,color_range,color_space,color_transfer,color_primaries', '-of', 'json', 'pipe:0'],
  { input: packets, encoding: 'utf8', timeout: 30000 })
  const streams = JSON.parse(report).streams as (ColorMetadata & { width: number; height: number })[]
  assert.equal(streams.length, 1)
  const { width, height, color_range, color_space, color_transfer, color_primaries } = streams[0]!
  return { width, height, color_range, color_space, color_transfer, color_primaries }
}

function checkAvcCopy(inputPath: string, outputPath: string, input: Uint8Array, output: Uint8Array,
  observation: Record<string, unknown>) {
  const avcc = movieAvcConfiguration(input), copied = movieAvcConfiguration(output)
  const sourceSignal = h264Signal(inputPath), signal = h264Signal(outputPath)
  Object.assign(observation, { avcc: hash(avcc), copiedAvcc: hash(copied), sourceSignal, signal, metadata: outputMetadata(outputPath) })
  assert.deepEqual(copied, avcc, 'Preserve the full video decoder configuration')
  assert.deepEqual(signal, sourceSignal, 'An MP4 display hint must leave the encoded AVC color and range untouched')
}

function colorFields(input: ColorMetadata) {
  return [input.color_primaries, input.color_transfer, input.color_space].map(value => value ?? 'unknown')
}

// Independent of the game's MP4 parser and of FFprobe's guesses from the
// packet intervals. Read the actual timing fields in the output SPS.
function sequenceClock(file: string) {
  const trace = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'info', '-i', file, '-map', '0:v:0',
    '-c:v', 'copy', '-bsf:v', 'trace_headers', '-frames:v', '1', '-f', 'null', '-'],
  { encoding: 'utf8', timeout: 30000, maxBuffer: 4 * 1024 * 1024 })
  if (trace.error) throw trace.error
  assert.equal(trace.status, 0, trace.stderr.slice(-1024))
  const fields = [...trace.stderr.matchAll(/\b(timing_info_present_flag|num_units_in_tick|time_scale|fixed_frame_rate_flag)\s+[01]+\s*=\s*(\d+)/g)]
  return Object.fromEntries(fields.map(([, key, value]) => [key!, Number(value)])) as Record<string, number>
}

const sdMovies = new Set([
  'legacy-program.mpg', 'legacy-elementary.m1v', 'legacy-ntsc.mpv', 'legacy-mpeg2.mpg',
  'legacy-xvid.avi', 'legacy-div3.avi', 'legacy-mp42.avi', 'legacy-part2.mp4',
  'legacy-wmv1.wmv', 'legacy-wmv2.wmv', 'legacy-vc1.wmv',
  'legacy-bilingual.mpg', 'legacy-vcd.mpg', 'legacy-vcd#opening.DAT', 'legacy-vcd-raw.dat', 'legacy-vcd-2336.dat', 'legacy-wmv9.wmv',
])

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
async function legacyKernel() {
  const directory = resolve('.generated/legacy-media'),
    manifest = JSON.parse(readFileSync(resolve(directory, 'manifest.json'), 'utf8')) as LegacyMediaManifest
  validateLegacyMediaManifest(manifest)
  assert.equal(manifest.source.postSha256, hash(readFileSync(resolve('native/legacy-media/post.js'))))
  assert.equal(manifest.source.asfVc1ClockSha256, hash(readFileSync(resolve('native/legacy-media/asf-vc1-clock.patch'))))
  assert.equal(manifest.source.rgbColorSha256, hash(readFileSync(resolve('native/legacy-media/rgb-bitmap-colors.patch'))))
  for (const kind of ['mjs', 'wasm'] as const) {
    const bytes = readFileSync(resolve(directory, manifest.assets[kind].file))
    assert.equal(bytes.length, manifest.assets[kind].bytes); assert.equal(hash(bytes), manifest.assets[kind].sha256)
  }
  const { default: factory } = await import(pathToFileURL(resolve(directory, manifest.assets.mjs.file)).href) as { default: LegacyMediaFactory },
    wasmBinary = new Uint8Array(readFileSync(resolve(directory, manifest.assets.wasm.file)))
  const create = (log: string[]) => factory({ wasmBinary, noInitialRun: true, print: line => log.push(line),
    printErr: line => log.push(line), locateFile: name => resolve(directory, name) })
  return { manifest, create }
}

// The embedded CLI owns a single decoder, not the Node process hosting it.
// Observe its real return value without resetting or overriding either status.
function observeExit(engine: LegacyMediaModule, row: Record<string, unknown>) {
  const run = engine.runLegacy.bind(engine)
  engine.runLegacy = args => {
    row.hostExitBefore = process.exitCode ?? null
    try {
      const status = run(args)
      row.decoderExit = status
      return status
    } finally { row.hostExitAfter = process.exitCode ?? null }
  }
}

test('legacy movie conversion retains MPEG-2 color declarations and limits inferred color to SD pictures', { timeout: 180000 }, async () => {
  const output = resolve('out/ci/mpeg-color'), { manifest, create } = await legacyKernel(),
    observations: Record<string, unknown>[] = [], failures: unknown[] = []
  mkdirSync(output, { recursive: true })
  // Four frames per control. Values in sequence_display_extension use 1 for
  // BT.709 and 2 for unspecified. Check the source independently before use.
  for (const [name, width, height, primaries, transfer, matrix] of [
    ['sd-limit', 720, 576, 2, 2, 2],
    ['wide', 736, 576, 2, 2, 2],
    ['tall', 720, 592, 2, 2, 2],
    ['primaries', 320, 240, 1, 2, 2],
    ['transfer', 320, 240, 2, 1, 2],
    ['matrix', 320, 240, 2, 2, 1],
    ['declared', 320, 240, 1, 1, 1],
  ] as const) {
    const inputPath = resolve(output, name + '.mpg'), outputPath = resolve(output, name + '.mp4'),
      fields = [primaries, transfer, matrix].map(code => code === 1 ? 'bt709' : 'unknown'),
      args = ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${width}x${height}:rate=25`,
        '-frames:v', '4', '-an', '-threads:v', '1', '-c:v', 'mpeg2video', '-pix_fmt', 'yuv420p', '-q:v', '3',
        '-g', '1', '-bf', '0', '-seq_disp_ext', fields.includes('bt709') ? 'always' : 'never',
        '-color_primaries', String(primaries), '-color_trc', String(transfer), '-colorspace', String(matrix), '-f', 'vob', inputPath],
      log: string[] = [], row: Record<string, unknown> = { name, args, log }
    observations.push(row)
    try {
      execFileSync('ffmpeg', args, { timeout: 30000 })
      const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0',
        '-show_streams', '-of', 'json', inputPath], { encoding: 'utf8', timeout: 30000 })) as {
        streams: (ColorMetadata & { codec_name: string; width: number; height: number; pix_fmt: string; nb_read_frames: string })[]
      }
      const input = readFileSync(inputPath), source = probe.streams[0]!
      Object.assign(row, { source, inputSha256: hash(input) })
      assert.deepEqual([source.codec_name, source.width, source.height, source.pix_fmt, source.color_range, Number(source.nb_read_frames)],
        ['mpeg2video', width, height, 'yuv420p', 'tv', 4])
      assert.deepEqual(colorFields(source), fields)
      const movie = convertLegacyMovie(await create(log), input, 'mpeg', log)
      const bytes = new Uint8Array(await movie.arrayBuffer())
      writeFileSync(outputPath, bytes)
      const color = movieColorDeclaration(bytes), signal = h264Signal(outputPath)
      Object.assign(row, { outputSha256: hash(bytes), color, signal, metadata: outputMetadata(outputPath) })
      assert.deepEqual([signal.width, signal.height, signal.color_range], [width, height, 'tv'])
      assert.equal((await readVideoTimelineBlob(movie))?.times.length, 4)
      if (name === 'sd-limit') {
        assert.deepEqual(color, { type: 'nclx', primaries: 1, transfer: 1, matrix: 6, fullRange: false })
        assert.deepEqual(colorFields(signal), ['bt709', 'bt709', 'smpte170m'])
      } else {
        assert.deepEqual(colorFields(signal), fields, 'Keep even a single source color field without filling its neighbors')
        if (name === 'declared') assert.deepEqual(color, { type: 'nclx', primaries: 1, transfer: 1, matrix: 1, fullRange: false })
        else assert.equal(color, undefined, 'Incomplete fields must not produce a complete MP4 color description')
      }
      row.matched = true
    } catch (error) { row.error = String(error); failures.push(error) }
  }
  writeFileSync(resolve(output, 'comparison.json'), JSON.stringify({ complete: !failures.length, manifest, observations }, null, 2) + '\n')
  if (failures.length) throw new AggregateError(failures, 'MPEG-2 color controls failed', { cause: failures[0] })
})

test('AVI color defaults stop at the SD size on both axes for Xvid, DivX 3 and MP42', { timeout: 180000 }, async () => {
  const output = resolve('out/ci/avi-color'), { manifest, create } = await legacyKernel(),
    observations: Record<string, unknown>[] = [], failures: unknown[] = []
  mkdirSync(output, { recursive: true })
  for (const [codec, tag] of [['mpeg4', 'XVID'], ['msmpeg4', 'DIV3'], ['msmpeg4v2', 'MP42']] as const)
    for (const [width, height] of [[720, 576], [736, 576], [720, 592]] as const) {
      const name = tag + '-' + width + 'x' + height, inputPath = resolve(output, name + '.avi'),
        outputPath = resolve(output, name + '.mp4'), args = ['-v', 'error', '-y', '-f', 'lavfi',
          '-i', 'testsrc2=size=' + width + 'x' + height + ':rate=25', '-frames:v', '4', '-an',
          '-threads:v', '1', '-c:v', codec, '-vtag', tag, '-pix_fmt', 'yuv420p', '-q:v', '6', '-bf', '0', '-f', 'avi', inputPath],
        log: string[] = [], row: Record<string, unknown> = { name, args, log }
      observations.push(row)
      try {
        execFileSync('ffmpeg', args, { timeout: 30000 })
        const input = readFileSync(inputPath), at = input.indexOf('strf'),
          source = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', inputPath],
            { encoding: 'utf8', timeout: 30000 })).streams[0] as ColorMetadata & { codec_tag_string: string; pix_fmt: string }
        Object.assign(row, { source, inputSha256: hash(input) })
        assert(at > 0)
        assert.deepEqual([input.readUInt32LE(at + 4), input.readUInt32LE(at + 8)], [40, 40])
        assert.deepEqual([source.codec_tag_string, source.pix_fmt], [tag, 'yuv420p'])
        assert.deepEqual(colorFields(source), ['unknown', 'unknown', 'unknown'])
        const module = await create(log)
        observeExit(module, row)
        const movie = convertLegacyMovie(module, input, 'avi', log), bytes = new Uint8Array(await movie.arrayBuffer())
        writeFileSync(outputPath, bytes)
        const color = movieColorDeclaration(bytes), signal = h264Signal(outputPath)
        Object.assign(row, { outputSha256: hash(bytes), color, signal, metadata: outputMetadata(outputPath) })
        assert.equal(row.decoderExit, 0)
        assert.equal(row.hostExitAfter, row.hostExitBefore)
        assert.deepEqual([signal.width, signal.height], [width, height])
        assert.deepEqual((await readVideoTimelineBlob(movie))?.times, [0, 40, 80, 120])
        if (width === 720 && height === 576) {
          assert.deepEqual(color, { type: 'nclx', primaries: 1, transfer: 1, matrix: 6, fullRange: false })
          assert.deepEqual(colorFields(signal), ['bt709', 'bt709', 'smpte170m'])
          assert.equal(signal.color_range, 'tv')
        } else {
          assert.equal(color, undefined)
          assert.deepEqual(colorFields(signal), ['unknown', 'unknown', 'unknown'])
        }
        row.matched = true
      } catch (error) { row.error = String(error); failures.push(error) }
    }
  writeFileSync(resolve(output, 'comparison.json'), JSON.stringify({ complete: !failures.length, manifest, observations }, null, 2) + '\n')
  if (failures.length) throw new AggregateError(failures, 'AVI color boundary checks failed')
})

test('Windows Media and QuickTime SD colors respect picture size, explicit profiles and unmodified AVC',
  { timeout: 240000 }, async () => {
    const output = resolve('out/ci/windows-quicktime-color'), { manifest, create } = await legacyKernel()
    const observations: Record<string, unknown>[] = [], failures: unknown[] = []
    mkdirSync(output, { recursive: true })
    const inputs = [
      ['wmv1', 'WMV1', 'asf'], ['wmv2', 'WMV2', 'asf'], ['mpeg4', 'mp4v', 'mov'], ['libx264', 'avc1', 'mov'],
    ] as const
    for (const [codec, tag, format] of inputs) {
      // All variants have four progressive pictures. Change only one axis
      // for the boundary pairs. The same coded packets test MOV extensions.
      const variants = ['sd', 'wide', 'tall', ...(format === 'mov' ? ['nclc', 'icc', 'gamma', 'unspecified'] as const : []),
        ...(tag === 'avc1' ? ['full', 'transfer', 'avc3'] as const : [])] as const
      for (const variant of variants) {
        const name = tag + '-' + variant, width = variant === 'wide' ? 736 : 720, height = variant === 'tall' ? 592 : 576
        const copy = tag === 'avc1', mux = format === 'asf' ? 'asf' : 'mp4'
        const path = resolve(output, name + '-input.' + mux), target = resolve(output, name + '-output.mp4')
        const args = ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=' + width + 'x' + height + ':rate=25',
          '-frames:v', '4', '-an', '-threads:v', '1', '-c:v', codec, '-bf', '0', '-pix_fmt', 'yuv420p',
          ...(copy ? ['-preset', 'veryfast', '-crf', '20'] : ['-q:v', '5']),
          ...(variant === 'full' ? ['-x264-params', 'fullrange=on'] : []),
          ...(variant === 'transfer' ? ['-x264-params', 'transfer=bt709'] : []),
          ...(variant === 'avc3' ? ['-tag:v', 'avc3'] : []), '-f', mux, path]
        const log: string[] = [], row: Record<string, unknown> = { name, log }
        observations.push(row)
        try {
          let profile: Buffer | undefined
          if ((tag === 'mp4v' || tag === 'avc1') &&
              (variant === 'nclc' || variant === 'icc' || variant === 'gamma' || variant === 'unspecified')) {
            const base = resolve(output, tag + '-sd-input.mp4')
            const declared = declaredQuickTimeMovie(readFileSync(base), variant, tag)
            writeFileSync(path, declared.bytes)
            profile = declared.profile
            assert.deepEqual(videoPackets(path), videoPackets(base))
            row.base = base
          } else {
            row.args = args
            execFileSync('ffmpeg', args, { timeout: 30000 })
          }
          const input = readFileSync(path)
          const source = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_streams',
            '-of', 'json', path], { encoding: 'utf8', timeout: 30000 })).streams[0] as ColorMetadata & {
            width: number; height: number; codec_tag_string: string; pix_fmt: string
          }
          Object.assign(row, { source, inputSha256: hash(input) })
          assert.deepEqual([source.codec_tag_string, source.width, source.height], [variant === 'avc3' ? 'avc3' : tag, width, height])
          if (variant === 'full') assert.equal(source.color_range, 'pc')
          else assert.equal(source.pix_fmt, 'yuv420p')
          if (variant === 'transfer') assert.equal(source.color_transfer, 'bt709')
          else if (variant !== 'nclc') assert.deepEqual(colorFields(source), ['unknown', 'unknown', 'unknown'])
          const engine = await create(log)
          observeExit(engine, row)
          const movie = convertLegacyMovie(engine, input, format, log, copy ? 'copy' : 'encode')
          const bytes = new Uint8Array(await movie.arrayBuffer()), color = movieColorDeclaration(bytes)
          writeFileSync(target, bytes)
          const signal = h264Signal(target)
          Object.assign(row, { color, signal, outputSha256: hash(bytes), metadata: outputMetadata(target) })
          assert.equal(row.decoderExit, 0)
          assert.equal(row.hostExitAfter, row.hostExitBefore)
          assert.deepEqual([signal.width, signal.height], [width, height])
          assert.deepEqual((await readVideoTimelineBlob(movie))?.times, [0, 40, 80, 120])
          if (copy) {
            const original = videoPackets(path)
            assert.equal(original.length, 4)
            assert.deepEqual(videoPackets(target), original)
            checkAvcCopy(path, target, input, bytes, row)
          }
          if (variant === 'sd') {
            assert.deepEqual(color, { type: 'nclx', primaries: 1, transfer: 1, matrix: 6, fullRange: false })
            if (!copy) {
              assert.deepEqual(colorFields(signal), ['bt709', 'bt709', 'smpte170m'])
              assert.equal(signal.color_range, 'tv')
            }
          } else if (variant === 'nclc') {
            assert.deepEqual(color, { type: 'nclx', primaries: 1, transfer: 1, matrix: 1, fullRange: false })
          } else if (variant === 'icc') {
            assert(profile)
            assert.equal(color?.type, 'prof')
            assert.deepEqual(color?.profile, profile)
          } else {
            assert.equal(color, undefined, 'Do not supply an inferred display description for ' + name)
            if (!copy) assert.deepEqual(colorFields(signal), ['unknown', 'unknown', 'unknown'])
          }
          row.matched = true
        } catch (error) {
          row.error = error instanceof Error ? error.stack : String(error)
          failures.push(error)
        }
      }
    }
    writeFileSync(resolve(output, 'comparison.json'), JSON.stringify({ complete: !failures.length, manifest, observations }, null, 2) + '\n')
    if (failures.length) throw new AggregateError(failures, 'Windows Media or QuickTime color comparisons failed', { cause: failures[0] })
  })

for (const group of [
  { label: 'MPEG and AVI', reference: 'legacy-video-reference.json', output: 'legacy-media',
    required: ['legacy-program.mpg', 'legacy-mjpeg.avi', 'legacy-elementary.m1v', 'legacy-ntsc.mpv'] },
  { label: 'MPEG-2 program streams and Xvid AVI', reference: 'mpeg2-xvid-reference.json', output: 'mpeg2-xvid',
    required: ['legacy-mpeg2.mpg', 'legacy-xvid.avi'] },
  { label: 'ASF with WMV1/WMA1 and WMV2/WMA2', reference: 'windows-media-reference.json', output: 'windows-media',
    required: ['legacy-wmv1.wmv', 'legacy-wmv2.wmv'] },
  { label: 'QuickTime Animation, Apple Video and QuickTime audio', reference: 'quicktime-reference.json', output: 'quicktime',
    required: ['legacy-animation.mov', 'legacy-part2.mp4', 'legacy-apple-video.mov', 'legacy-avc-pcm.mov', 'legacy-avc-pcm-alaw.mov'] },
  { label: 'Windows Media 9', reference: 'wmv9-reference.json', output: 'wmv9', required: ['legacy-wmv9.wmv'] },
  { label: 'VC-1 Advanced Profile with WMA Professional', reference: 'vc1-reference.json', output: 'vc1', required: ['legacy-vc1.wmv'] },
  { label: 'AVI with MS Video 1/IMA ADPCM or G.711 and DivX 3/Microsoft ADPCM', reference: 'avi-adpcm-reference.json', output: 'avi-adpcm',
    required: ['legacy-msvideo1.avi', 'legacy-div3.avi', 'legacy-msvideo1-mulaw.avi'] },
  { label: 'AVI with MP42/A-law or Microsoft RLE4/8 and PCM', reference: 'avi-classic-reference.json', output: 'avi-classic',
    required: ['legacy-mp42.avi', 'legacy-rle8.avi', 'legacy-rle4.avi'] },
  { label: 'MPEG-2 with selectable AC-3 and DVD LPCM', reference: 'dvd-audio-reference.json', output: 'dvd-audio',
    required: ['legacy-bilingual.mpg'] },
  { label: 'PAL Video CD MPEG payload and raw or RIFF CDXA sectors', reference: 'vcd-reference.json', output: 'vcd',
    required: ['legacy-vcd.mpg', 'legacy-vcd#opening.DAT', 'legacy-vcd-raw.dat', 'legacy-vcd-2336.dat'] },
]) test(`the actual single-thread legacy WASM decodes authored ${group.label} into complete selectable MP4 timelines`, { timeout: 600000 }, async () => {
  const fixtures = resolve('out/verification/video-tracks'), output = resolve('out/ci', group.output),
    { manifest, create } = await legacyKernel(),
    reference = JSON.parse(readFileSync(resolve(fixtures, group.reference), 'utf8')) as {
      complete: boolean; frames: number; fps: number; width: number; height: number; fixtures: InputReference[]; cinepak: unknown
    }, observations: unknown[] = [], failures: unknown[] = []
  mkdirSync(output, { recursive: true })
  assert.equal(reference.complete, true)
  for (const name of group.required) assert(reference.fixtures.some((entry) => entry.file === name))
  if (group.output === 'windows-media')
    assert.deepEqual(reference.fixtures.map((entry) => [entry.videoCodec, entry.audioCodec]), [['wmv1', 'wmav1'], ['wmv2', 'wmav2']])
  if (group.output === 'quicktime')
    assert.deepEqual(reference.fixtures.map((entry) => [entry.videoCodec, entry.videoTag, entry.audioCodec]),
      [['qtrle', 'rle ', 'pcm_s16be'], ['mpeg4', 'mp4v', 'aac'],
        ['rpza', 'rpza', 'adpcm_ima_qt'], ['h264', 'avc1', 'pcm_s16be'], ['h264', 'avc1', 'pcm_alaw']])
  if (group.output === 'wmv9' || group.output === 'vc1')
    assert.deepEqual(reference.fixtures.map((entry) => [entry.videoCodec, entry.videoTag, entry.audioCodec]),
      [group.output === 'wmv9' ? ['wmv3', 'WMV3', 'wmav2'] : ['vc1', 'WVC1', 'wmapro']])
  if (group.output === 'mpeg2-xvid') {
    assert.deepEqual(reference.fixtures.map((entry) => [entry.videoCodec, entry.audioCodec]), [['mpeg2video', 'mp2'], ['mpeg4', 'mp3']])
    assert.equal(reference.fixtures.find((entry) => entry.file === 'legacy-xvid.avi')?.videoTag, 'XVID')
  }
  if (group.output === 'avi-adpcm')
    assert.deepEqual(reference.fixtures.map((entry) => [entry.videoCodec, entry.videoTag, entry.audioCodec]),
      [['msvideo1', 'MSVC', 'adpcm_ima_wav'], ['msmpeg4v3', 'DIV3', 'adpcm_ms'], ['msvideo1', 'MSVC', 'pcm_mulaw']])
  if (group.output === 'avi-classic')
    assert.deepEqual(reference.fixtures.map(entry => [entry.videoCodec, entry.compression ?? entry.videoTag,
      entry.audioCodec, entry.audioTagValue]), [['msmpeg4v2', 'MP42', 'pcm_alaw', 6],
      ['msrle', 1, 'pcm_s16le', 1], ['msrle', 2, 'pcm_s16le', 1]])
  for (const entry of reference.fixtures) {
    const log: string[] = [], observation: Record<string, unknown> = { input: entry.file, videoCodec: entry.videoCodec,
      audioCodec: entry.audioCodec, audioTag: entry.audioTag, audioTagValue: entry.audioTagValue }
    observations.push(observation)
    try {
      const bytes = new Uint8Array(readFileSync(resolve(fixtures, entry.file)))
      assert.equal(bytes.length, entry.bytes); assert.equal(hash(bytes), entry.sha256)
      if (group.output === 'vc1') {
        observation.sourceTimestampInputs = entry.timestampInputs
        assert(entry.timestampInputs)
        assert.equal(entry.timestampInputs.sourceSha256, entry.sha256)
        assert(entry.timestampInputs.containerPackets.packets.length > 0)
        assert(entry.timestampInputs.generatedPackets.packets.length > 0)
        assert.equal(entry.timestampInputs.decodedTail.length, 3)
      }
      if (entry.file === 'legacy-avc-pcm-alaw.mov') assert.equal(entry.audioTag, 'alaw')
      if (entry.file === 'legacy-msvideo1-mulaw.avi') assert.equal(entry.audioTagValue, 7)
      if (entry.videoCodec === 'msrle') {
        const depth = entry.file === 'legacy-rle8.avi' ? 8 : 4
        assert.equal(entry.bitmapDepth, depth)
        assert.equal(entry.exactMasterPixels, 96 * 64 * 100)
        assert.equal(entry.exactMasterSamples, 48000 * 4)
        const data = Buffer.from(bytes), index = data.lastIndexOf('idx1'), movi = data.indexOf('movi')
        assert(index > movi && movi > 0)
        assert.equal(data.readUInt32LE(index + 4), (100 * 2 + (depth === 8 ? 2 : 0)) * 16)
        const header = data.indexOf('vidsmrle')
        assert(header > 0)
        assert.equal(data.readUInt32LE(header + 8), depth === 8 ? 0x10000 : 0)
        let at = index + 8
        for (let frame = 0; frame < 100; frame++) {
          if (depth === 8 && (frame === 40 || frame === 70)) {
            const change = movi + data.readUInt32LE(at + 8)
            assert.equal(data.toString('ascii', change, change + 4), '00pc')
            assert.equal(data.readUInt32LE(at + 4), 0x100)
            assert.deepEqual([...data.subarray(change + 8, change + 16)],
              [255, 1, 0, 0, ...legacyVideoColors[frame === 40 ? 1 : 2], 0])
            at += 16
          }
          const packet = movi + data.readUInt32LE(at + 8)
          const key = !(frame % 12) || frame === 40 || frame === 70
          assert.equal(data.toString('ascii', packet, packet + 4), '00dc')
          assert.equal(data.readUInt32LE(at + 4), key ? 16 : 0)
          assert.equal(data.readUInt32LE(packet + 4), data.readUInt32LE(at + 12))
          if (key) {
            assert.equal(data[packet + 8], 7)
            assert.deepEqual([...data.subarray(packet + 10, packet + 12)], [0, 5])
            const pair = data[packet + 12]!
            if (depth === 4) assert.notEqual(pair >> 4, pair & 15)
            else assert.notEqual(pair, data[packet + 13])
            assert.equal(data[packet + (depth === 4 ? 15 : 17)], 0)
          } else assert.deepEqual([...data.subarray(packet + 8, packet + 12)], [0, 2, 8, 0])
          const sound = movi + data.readUInt32LE(at + 24)
          assert.equal(data.toString('ascii', sound, sound + 4), '01wb')
          assert.equal(data.readUInt32LE(sound + 4), 48000 * 2 / 25)
          at += 32
        }
        assert.equal(at, data.length)
      }
      // Each CLI invocation is a fresh native process, as in the real Worker.
      const format = group.output === 'quicktime' ? 'mov' : legacyVideoFormat(entry.file),
        copyVideo = entry.file === 'legacy-avc-pcm.mov' || entry.file === 'legacy-avc-pcm-alaw.mov'
      assert(format)
      const module = await create(log)
      observeExit(module, observation)
      const blob = convertLegacyMovie(module, bytes, format, log, copyVideo ? 'copy' : 'encode'),
        converted = new Uint8Array(await blob.arrayBuffer()), timeline = await readVideoTimelineBlob(blob)
      assert.equal(observation.decoderExit, 0)
      assert.equal(observation.hostExitAfter, observation.hostExitBefore)
      const moviePath = resolve(output, entry.file + '.mp4')
      writeFileSync(moviePath, converted)
      Object.assign(observation, { outputBytes: converted.length, outputSha256: hash(converted), timeline })
      const sourceVideo = entry.metadata.streams.find(stream => stream.codec_type === 'video'); assert(sourceVideo)
      const color = movieColorDeclaration(converted), bitmap = ['qtrle', 'rpza', 'msvideo1', 'msrle'].includes(entry.videoCodec),
        sdMovie = sdMovies.has(entry.file)
      Object.assign(observation, { decodedSourceFormat: sourceVideo.pix_fmt, sourceColor: colorFields(sourceVideo),
        sourceRange: sourceVideo.color_range, outputColor: color })
      const decodedFailures: unknown[] = [], timingFailures: string[] = []
      if (bitmap || sdMovie) {
        try {
          if (sdMovie) {
            assert(['mpeg1video', 'mpeg2video', 'wmv1', 'wmv2', 'wmv3', 'vc1', 'mpeg4', 'msmpeg4v2', 'msmpeg4v3'].includes(entry.videoCodec))
            if (entry.file === 'legacy-part2.mp4') assert.equal(format, 'mov')
            else if (['mpeg4', 'msmpeg4v2', 'msmpeg4v3'].includes(entry.videoCodec)) assert.equal(format, 'avi')
            else if (['wmv1', 'wmv2', 'wmv3', 'vc1'].includes(entry.videoCodec)) assert.equal(format, 'asf')
            assert(reference.width <= 720 && reference.height <= 576)
            assert.equal(sourceVideo.pix_fmt, 'yuv420p')
            assert(['tv', 'unknown'].includes(sourceVideo.color_range ?? 'unknown'))
            assert.deepEqual(colorFields(sourceVideo), ['unknown', 'unknown', 'unknown'])
          } else if (entry.videoCodec === 'msrle') assert.equal(sourceVideo.pix_fmt, 'pal8')
          else assert(['rgb24', 'rgb555le', 'rgb555be'].includes(sourceVideo.pix_fmt ?? ''), 'The tested decoder must actually produce RGB')
          const signal = h264Signal(moviePath)
          Object.assign(observation, { signal, metadata: outputMetadata(moviePath) })
          assert.deepEqual(color, { type: 'nclx', primaries: 1, transfer: sdMovie ? 1 : 13, matrix: 6, fullRange: false })
          assert.deepEqual(signal, { width: reference.width, height: reference.height, color_range: 'tv',
            color_space: 'smpte170m', color_transfer: sdMovie ? 'bt709' : 'iec61966-2-1', color_primaries: 'bt709' })
        } catch (error) { decodedFailures.push(error) }
      } else if (!copyVideo && colorFields(sourceVideo).includes('unknown')) {
        try {
          const signal = h264Signal(moviePath)
          observation.signal = signal
          assert(!(color?.primaries === 1 && (color.transfer === 1 || color.transfer === 13) && color.matrix === 6),
            'Unselected inputs must not acquire a compatibility color description in MP4')
          assert(!(signal.color_primaries === 'bt709' && ['bt709', 'iec61966-2-1'].includes(signal.color_transfer ?? '') &&
            signal.color_space === 'smpte170m'), 'Unselected inputs must not acquire a compatibility color description in H.264')
        } catch (error) { decodedFailures.push(error) }
      }
      if (entry.file === 'legacy-wmv1.wmv') {
        const { createFile, MP4BoxBuffer } = await import('mp4box')
        const mp4 = createFile(false)
        mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(converted.buffer, 0))
        mp4.flush()
        const info = mp4.getInfo(), video = info.videoTracks[0]!, audio = info.audioTracks[0]!
        const clock = { movie: info.timescale, video: video.timescale, audio: audio.timescale,
          videoEdits: video.edits, audioEdits: audio.edits }
        Object.assign(observation, { clock })
        assert.equal(clock.movie, clock.video)
        const [lead, pictures] = clock.videoEdits ?? []
        assert(lead && pictures)
        assert.equal(lead.media_time, -1)
        assert.equal(lead.segment_duration, Math.round(entry.normalizedVideoTimes[0]! * clock.movie))
        assert.equal(lead.segment_duration / clock.video, .043)
        assert.equal(pictures.media_time, 0)
        assert.equal(clock.audio, 48000)
        assert.equal(clock.audioEdits?.[0]?.media_time, 1024)
      }
      assert.equal(blob.type, 'video/mp4'); assert.equal(String.fromCharCode(...converted.subarray(4, 8)), 'ftyp')
      assert(timeline)
      assert.equal(timeline.videoStreams, 1); assert.equal(timeline.audioStreams, entry.audioTracks?.length ?? (entry.audioCodec ? 1 : 0))
      if (group.output === 'dvd-audio') {
        assert.equal(entry.videoCodec, 'mpeg2video')
        assert.deepEqual(entry.audioTracks!.map((track, index) => {
          assert.equal(track.index, index)
          return [track.codec, Number(track.streamId), track.tone]
        }).sort(), [['ac3', 0x80, 440], ['pcm_dvd', 0xa0, 880]])
      }
      assert.equal(timeline.times.length, reference.frames)
      assert.equal(timeline.videoTracks![0]!.width, reference.width)
      assert.equal(timeline.videoTracks![0]!.height, reference.height)
      const fps = entry.file === 'legacy-ntsc.mpv' ? 30000 / 1001 : reference.fps
      assert.equal(entry.fps, fps)
      observation.expectedFrameDuration = 1000 / fps
      try { assert(Math.abs(timeline.frameDuration - 1000 / fps) < .001) }
      catch (error) { decodedFailures.push(error) }
      const expected = entry.normalizedVideoTimes.map((time) => time * 1000)
      observation.expectedTimes = expected
      assert.equal(expected.length, reference.frames)
      assert(expected.every(Number.isFinite))
      if (copyVideo) try {
        const original = videoPackets(resolve(fixtures, entry.file)), copied = videoPackets(moviePath)
        Object.assign(observation, { originalPackets: original, copiedPackets: copied })
        assert.equal(original.length, reference.frames)
        assert(original.some((packet) => packet.pts_time !== packet.dts_time), 'The source must have reordered pictures')
        assert.deepEqual(copied, original, 'Changing the audio must preserve the H.264 packets and their presentation and decode times')
        const inputPath = resolve(fixtures, entry.file)
        assert.equal(movieColorDeclaration(bytes), undefined)
        assert.equal(sourceVideo.pix_fmt, 'yuv420p')
        assert.deepEqual(colorFields(sourceVideo), ['unknown', 'unknown', 'unknown'])
        assert.equal(sourceVideo.color_range ?? 'unknown', 'unknown')
        checkAvcCopy(inputPath, moviePath, bytes, converted, observation)
        assert.deepEqual(color, { type: 'nclx', primaries: 1, transfer: 1, matrix: 6, fullRange: false })
      } catch (error) { decodedFailures.push(error) }
      for (const [index, time] of timeline.times.entries())
        if (!(Math.abs(time - expected[index]!) < .1))
          timingFailures.push(`${entry.file} frame ${index}: ${time} ms / independent source ${expected[index]} ms`)
      observation.timingFailures = timingFailures
      // A timestamp mismatch must retain the independent picture/PCM result
      // too, rather than hide whether frames or sound survived conversion.
      try { assert.deepEqual(timingFailures, []) } catch (error) { decodedFailures.push(error) }
      if (group.output === 'vc1') {
        try {
          const vui = sequenceClock(moviePath), packets = videoPackets(moviePath)
          observation.vui = vui
          observation.pictureTail = packets.slice(-3)
          assert.equal(vui.timing_info_present_flag, 1)
          assert.equal(vui.fixed_frame_rate_flag, 0)
          assert(vui.num_units_in_tick! > 0)
          assert.equal(vui.time_scale! / (2 * vui.num_units_in_tick!), fps)
          assert.deepEqual(packets.slice(-3).map(p => [Number(p.pts_time), Number(p.duration_time)]),
            [[3.92, .04], [3.96, .02], [3.98, .04]])
          assert.equal(timeline.duration, 4020)
          assert.equal(videoClockFrameTime(timeline, 99, timeline.duration), 3960)
          assert.equal(videoClockSnapshot(timeline, 3980, timeline.duration).frame, 100)
          assert.deepEqual([3960, 3979, 3980, 4000].map(t => videoFrameAt(timeline, t)), [98, 98, 99, 99])
        } catch (error) { decodedFailures.push(error) }
        // Keep the ordinary product invocation above untouched. Trace a
        // second instance so the independent ASF packet report can be aligned
        // with the pinned decoder, filter and encoder at drain time.
        const trace: string[] = [], tracePath = moviePath + '.trace.mp4'
        try {
          const diagnostic = await create(trace), run = diagnostic.runLegacy.bind(diagnostic)
          diagnostic.runLegacy = (args) => {
            const level = args.indexOf('-loglevel')
            assert(level >= 0)
            const traced = [...args]
            traced.splice(level, 2, '-loglevel', 'info', '-debug_ts', '-nostats')
            return run(traced)
          }
          const traced = convertLegacyMovie(diagnostic, bytes, format, trace)
          writeFileSync(tracePath, new Uint8Array(await traced.arrayBuffer()))
          const decoded = trace.filter(line => line.includes('decoder ->') && line.includes('type:video'))
          observation.decoderTail = decoded.slice(-3)
          assert.equal(decoded.length, reference.frames)
          assert.deepEqual(videoPackets(tracePath), videoPackets(moviePath),
            'The diagnostic must retain the ordinary conversion’s picture packets, timestamps and durations')
          // Check the timestamp at its point of inference as well as on the
          // decoded frames. ASF stores decode times in milliseconds.
          const demuxed = trace.filter(line => line.startsWith('demuxer ->') && line.includes('type:video')),
            ordinary = entry.timestampInputs!.containerPackets.packets,
            generated = entry.timestampInputs!.generatedPackets.packets
          observation.demuxerTail = demuxed.slice(-3)
          assert.equal(demuxed.length, generated.length)
          assert.equal(ordinary.length, generated.length)
          const last = generated.at(-1)!, raw = ordinary.at(-1)!, packet = demuxed.at(-1)!
          assert.equal(last.data_hash, raw.data_hash)
          assert.equal(last.dts, raw.dts)
          assert(last.dts !== undefined && last.duration !== undefined && last.duration > 0)
          assert.equal(last.pts, raw.pts ?? last.dts + last.duration)
          assert.equal(Number(/\bpkt_dts:(-?\d+)/.exec(packet)?.[1]), last.dts)
          assert.equal(Number(/\bpkt_pts:(-?\d+)/.exec(packet)?.[1]), last.pts)
          assert.equal(Number(/\bduration:(\d+)/.exec(packet)?.[1]), last.duration)
        } catch (error) { decodedFailures.push(error) }
        finally { writeFileSync(moviePath + '.timestamps.log', trace.join('\n') + '\n') }
      }
      if (sdMovie || ['windows-media', 'wmv9', 'vc1', 'quicktime', 'avi-adpcm', 'avi-classic', 'dvd-audio', 'vcd'].includes(group.output)) try {
        const picture = inspectLegacyPictures(moviePath, entry.normalizedVideoTimes, observation, reference.width, reference.height)
        if (bitmap || sdMovie || copyVideo) for (const frame of picture.frames) {
          const expected = legacyVideoColors[frame.index < 40 ? 0 : frame.index < 70 ? 1 : 2]
          for (let channel = 0; channel < 3; channel++)
            assert(Math.abs(frame.center[channel]! - expected[channel]!) <= 32, `Independent color at frame ${frame.index}, channel ${channel}`)
        }
      }
      catch (error) { decodedFailures.push(error) }
      const aviTag = entry.file === 'legacy-msvideo1.avi' ? 'MSVC' : entry.file === 'legacy-xvid.avi' ? 'XVID'
        : entry.file === 'legacy-div3.avi' ? 'DIV3' : entry.file === 'legacy-mp42.avi' ? 'MP42'
        : entry.file === 'legacy-rle4.avi' ? 'RLE4' : entry.file === 'legacy-rle8.avi' ? 'RLE8' : undefined
      const declarations = entry.file === 'legacy-animation.mov' ? ['nclc', 'icc', 'gamma'] as const
        : aviTag ? ['avi-v4', 'avi-v5'] as const : []
      if (declarations.length) {
        const controls: unknown[] = []; observation.declaredBitmapControls = controls
        for (const declaration of declarations) try {
          const avi = declaration === 'avi-v4' || declaration === 'avi-v5',
            prefix = aviTag && aviTag !== 'MSVC' ? 'declared-' + aviTag + '-' : 'declared-'
          const authored = avi ? extendedBitmapAvi(Buffer.from(bytes), declaration, aviTag) : declaredQuickTimeMovie(Buffer.from(bytes), declaration, 'rle '),
            inputPath = resolve(output, `${prefix}${declaration}.${format}`),
            outputPath = resolve(output, `${prefix}${declaration}.mp4`), messages: string[] = [],
            row: Record<string, unknown> = { declaration, inputSha256: hash(authored.bytes) }
          controls.push(row); writeFileSync(inputPath, authored.bytes)
          assert.deepEqual(videoPackets(inputPath), videoPackets(resolve(fixtures, entry.file)), 'Color controls retain every independent source video packet')
          const engine = await create(messages),
            outputBytes = new Uint8Array(await convertLegacyMovie(engine, authored.bytes, format, messages).arrayBuffer()),
            declarationOut = movieColorDeclaration(outputBytes)
          writeFileSync(outputPath, outputBytes)
          Object.assign(row, { outputSha256: hash(outputBytes), outputColor: declarationOut, log: messages })
          if (declaration === 'nclc')
            assert.deepEqual(declarationOut, { type: 'nclx', primaries: 1, transfer: 1, matrix: 1, fullRange: false })
          else if (declaration === 'icc') {
            assert.equal(declarationOut?.type, 'prof'); assert.deepEqual(declarationOut?.profile, authored.profile)
          } else assert.equal(declarationOut, undefined, 'Explicit gamma and extended AVI headers exclude the compatibility default')
          row.metadata = outputMetadata(outputPath)
          if (avi) {
            const signal = h264Signal(outputPath)
            row.signal = signal
            assert.equal(signal.width, reference.width)
            assert.equal(signal.height, reference.height)
            assert(!['iec61966-2-1', 'bt709'].includes(signal.color_transfer ?? ''))
            inspectLegacyPictures(outputPath, entry.normalizedVideoTimes, row, reference.width, reference.height)
          }
          const controlTimeline = await readVideoTimelineBlob(new Blob([outputBytes.buffer]))
          assert.deepEqual(controlTimeline?.times, timeline.times)
        } catch (error) { decodedFailures.push(error) }
      }
      for (const track of entry.audioTracks ?? (entry.audioCodec ? [undefined] : [])) try {
        const audio = inspectLegacyAudio(moviePath, entry.audioInputOffset, observation, track)
        if (entry.audioCodec === 'pcm_alaw' || entry.audioCodec === 'pcm_mulaw') {
          assert.equal(audio.streams[0]!.codec_name, 'aac')
          assert.equal(audio.streams[0]!.sample_rate, '48000')
          assert.equal(audio.streams[0]!.channels, 1)
        }
      }
      catch (error) { decodedFailures.push(error) }
      if (decodedFailures.length === 1) throw decodedFailures[0]
      if (decodedFailures.length) throw new AggregateError(decodedFailures, 'Independent picture and audio comparisons failed', { cause: decodedFailures[0] })
      observation.matched = true
    } catch (error) { observation.error = String(error); failures.push(error) }
    finally { observation.log = log }
  }
  if (group.output === 'vcd') {
    const log: string[] = [], engine = await create(log), row: Record<string, unknown> = { input: 'non-video.dat', log }
    observations.push(row)
    observeExit(engine, row)
    try {
      assert.throws(() => convertLegacyMovie(engine, new TextEncoder().encode('ordinary chapter data, not a movie'), 'mpeg', log),
        /Legacy movie conversion failed \(-?[1-9]\d*\)/)
      assert(Number.isInteger(row.decoderExit) && row.decoderExit !== 0)
      row.rejected = true
      assert.equal(row.hostExitAfter, row.hostExitBefore)
    } catch (error) { row.error = String(error); failures.push(error) }
  }
  writeFileSync(resolve(output, 'comparison.json'), JSON.stringify({ complete: !failures.length, manifest, cinepak: reference.cinepak,
    scope: 'Real pinned WASM conversion, independent source timestamps and FFmpeg audio readback. Windows Media, QuickTime, MS Video 1, DivX 3 and MPEG-1/2 check all 100 picture markers and display timestamps within 0.1 ms. Unprofiled bitmap and SD cases compare all 100 authored colors, MP4 colr and H.264 VUI. Copied unmarked SD avc1 gains only a container color description and keeps avcC, elementary signal, video packets and timestamps. Bilingual MPEG checks silence and tone windows for both audio tracks.',
    observations }, null, 2) + '\n')
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, 'Legacy movie conversions failed', { cause: failures[0] })
})
