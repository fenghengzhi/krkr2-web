import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { convertLegacyMovie } from '../../src/backends/video/legacy/convert.ts'
import { validateLegacyMediaManifest, type LegacyMediaFactory, type LegacyMediaManifest } from '../../src/backends/video/legacy/module.ts'
import { readVideoTimelineBlob } from '../../src/formats/video/mp4.ts'
import { legacyVideoFormat } from '../../src/backends/video/legacy/format.ts'
import { inspectLegacyAudio } from '../helpers/legacy-audio-reference.ts'
import { inspectLegacyPictures } from '../helpers/legacy-picture-reference.ts'
import { declaredBitmapMovie, movieColorDeclaration } from '../helpers/legacy-video-colors.ts'
import { legacyVideoColors } from '../helpers/legacy-video-game.ts'

interface InputReference {
  file: string; bytes: number; sha256: string; audioCodec: string | null; audioTag: string | null; audioTagValue: number | null
  videoCodec: string; videoTag: string
  fps: number; normalizedVideoTimes: number[]
  audioInputOffset: number
  metadata: { streams: { codec_type: string; pix_fmt?: string; color_primaries?: string; color_transfer?: string; color_space?: string }[] }
  timestampInputs?: {
    sourceSha256: string
    containerPackets: { packets: unknown[] }
    generatedPackets: { packets: unknown[] }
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
  { label: 'MPEG-2 with selectable AC-3 and DVD LPCM', reference: 'dvd-audio-reference.json', output: 'dvd-audio',
    required: ['legacy-bilingual.mpg'] },
  { label: 'PAL Video CD MPEG payload and raw or RIFF CDXA sectors', reference: 'vcd-reference.json', output: 'vcd',
    required: ['legacy-vcd.mpg', 'legacy-vcd#opening.DAT', 'legacy-vcd-raw.dat'] },
]) test(`the actual single-thread legacy WASM decodes authored ${group.label} into complete selectable MP4 timelines`, { timeout: 600000 }, async () => {
  const directory = resolve('.generated/legacy-media'), fixtures = resolve('out/verification/video-tracks'),
    output = resolve('out/ci', group.output), hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex'),
    manifest = JSON.parse(readFileSync(resolve(directory, 'manifest.json'), 'utf8')) as LegacyMediaManifest,
    reference = JSON.parse(readFileSync(resolve(fixtures, group.reference), 'utf8')) as {
      complete: boolean; frames: number; fps: number; width: number; height: number; fixtures: InputReference[]; cinepak: unknown
    }, observations: unknown[] = [], failures: unknown[] = []
  mkdirSync(output, { recursive: true })
  validateLegacyMediaManifest(manifest)
  assert.equal(manifest.source.rgbColorSha256, hash(readFileSync(resolve('native/legacy-media/rgb-bitmap-colors.patch'))))
  assert.equal(reference.complete, true)
  for (const kind of ['mjs', 'wasm'] as const) {
    const bytes = readFileSync(resolve(directory, manifest.assets[kind].file))
    assert.equal(bytes.length, manifest.assets[kind].bytes); assert.equal(hash(bytes), manifest.assets[kind].sha256)
  }
  const { default: factory } = await import(pathToFileURL(resolve(directory, manifest.assets.mjs.file)).href) as { default: LegacyMediaFactory },
    wasmBinary = new Uint8Array(readFileSync(resolve(directory, manifest.assets.wasm.file)))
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
      // Each CLI invocation is a fresh native process, as in the real Worker.
      const format = group.output === 'quicktime' ? 'mov' : legacyVideoFormat(entry.file),
        copyVideo = entry.file === 'legacy-avc-pcm.mov' || entry.file === 'legacy-avc-pcm-alaw.mov'
      assert(format)
      const module = await factory({ wasmBinary, noInitialRun: true, print: (line) => log.push(line), printErr: (line) => log.push(line),
        locateFile: (name) => resolve(directory, name) }),
        blob = convertLegacyMovie(module, bytes, format, log, copyVideo ? 'copy' : 'encode'),
        converted = new Uint8Array(await blob.arrayBuffer()), timeline = await readVideoTimelineBlob(blob)
      const moviePath = resolve(output, entry.file + '.mp4')
      writeFileSync(moviePath, converted)
      Object.assign(observation, { outputBytes: converted.length, outputSha256: hash(converted), timeline })
      const sourceVideo = entry.metadata.streams.find(stream => stream.codec_type === 'video'); assert(sourceVideo)
      const color = movieColorDeclaration(converted), bitmap = entry.videoCodec === 'qtrle' || entry.videoCodec === 'rpza'
      Object.assign(observation, { decodedSourceFormat: sourceVideo.pix_fmt, outputColor: color })
      if (bitmap) {
        assert(['rgb24', 'rgb555le', 'rgb555be'].includes(sourceVideo.pix_fmt ?? ''), 'The tested decoder must actually produce RGB')
        assert.deepEqual(color, { type: 'nclx', primaries: 1, transfer: 13, matrix: 6, fullRange: false })
      } else if (!copyVideo &&
          [sourceVideo.color_primaries, sourceVideo.color_transfer, sourceVideo.color_space]
            .every(value => value === undefined || value === 'unknown')) {
        if (entry.file === 'legacy-wmv9.wmv' || entry.file === 'legacy-msvideo1.avi')
          assert.equal(color, undefined, 'These archived output bytes had no colr declaration')
        else assert(!(color?.primaries === 1 && color.transfer === 13 && color.matrix === 6 && color.fullRange === false),
          'Unselected YUV/AVI inputs must not acquire the QuickTime bitmap default')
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
      assert(Math.abs(timeline.frameDuration - 1000 / fps) < .001)
      const expected = entry.normalizedVideoTimes.map((time) => time * 1000)
      observation.expectedTimes = expected
      assert.equal(expected.length, reference.frames)
      assert(expected.every(Number.isFinite))
      const decodedFailures: unknown[] = [], timingFailures: string[] = []
      if (copyVideo) try {
        const original = videoPackets(resolve(fixtures, entry.file)), copied = videoPackets(moviePath)
        Object.assign(observation, { originalPackets: original, copiedPackets: copied })
        assert.equal(original.length, reference.frames)
        assert(original.some((packet) => packet.pts_time !== packet.dts_time), 'The source must have reordered pictures')
        assert.deepEqual(copied, original, 'Changing the audio must preserve the H.264 packets and their presentation and decode times')
        assert.deepEqual(movieColorDeclaration(converted), movieColorDeclaration(bytes), 'Copied video keeps its color declaration')
      } catch (error) { decodedFailures.push(error) }
      for (const [index, time] of timeline.times.entries())
        if (!(Math.abs(time - expected[index]!) < .1))
          timingFailures.push(`${entry.file} frame ${index}: ${time} ms / independent source ${expected[index]} ms`)
      observation.timingFailures = timingFailures
      // A timestamp mismatch must retain the independent picture/PCM result
      // too, rather than hide whether frames or sound survived conversion.
      try { assert.deepEqual(timingFailures, []) } catch (error) { decodedFailures.push(error) }
      if (['windows-media', 'wmv9', 'vc1', 'quicktime', 'avi-adpcm', 'dvd-audio', 'vcd'].includes(group.output)) try {
        const picture = inspectLegacyPictures(moviePath, entry.normalizedVideoTimes, observation, reference.width, reference.height)
        if (bitmap) for (const frame of picture.frames) {
          const expected = legacyVideoColors[frame.index < 40 ? 0 : frame.index < 70 ? 1 : 2]
          for (let channel = 0; channel < 3; channel++)
            assert(Math.abs(frame.center[channel]! - expected[channel]!) <= 32, `Independent bitmap color at frame ${frame.index}, channel ${channel}`)
        }
      }
      catch (error) { decodedFailures.push(error) }
      if (entry.file === 'legacy-animation.mov') try {
        const controls: unknown[] = []; observation.declaredBitmapControls = controls
        for (const declaration of ['nclc', 'icc', 'gamma'] as const) {
          const authored = declaredBitmapMovie(Buffer.from(bytes), declaration), inputPath = resolve(output, `declared-${declaration}.mov`),
            outputPath = resolve(output, `declared-${declaration}.mp4`), messages: string[] = [],
            row: Record<string, unknown> = { declaration, inputSha256: hash(authored.bytes) }
          controls.push(row); writeFileSync(inputPath, authored.bytes)
          assert.deepEqual(videoPackets(inputPath), videoPackets(resolve(fixtures, entry.file)), 'Only the color declaration differs from the independent QTRLE source')
          const engine = await factory({ wasmBinary, noInitialRun: true, print: line => messages.push(line), printErr: line => messages.push(line),
            locateFile: name => resolve(directory, name) }),
            outputBytes = new Uint8Array(await convertLegacyMovie(engine, authored.bytes, 'mov', messages).arrayBuffer()),
            declarationOut = movieColorDeclaration(outputBytes)
          writeFileSync(outputPath, outputBytes)
          Object.assign(row, { outputSha256: hash(outputBytes), outputColor: declarationOut, log: messages })
          if (declaration === 'nclc')
            assert.deepEqual(declarationOut, { type: 'nclx', primaries: 1, transfer: 1, matrix: 1, fullRange: false })
          else if (declaration === 'icc') {
            assert.equal(declarationOut?.type, 'prof'); assert.deepEqual(declarationOut?.profile, authored.profile)
          } else assert.equal(declarationOut, undefined, 'Explicit gamma excludes the compatibility default')
          const metadata = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', outputPath],
            { encoding: 'utf8', timeout: 30000 })) as { streams: { codec_type: string; tags?: Record<string, string> }[]; format: { tags?: Record<string, string> } }
          row.metadata = metadata
          for (const tags of [metadata.format.tags, ...metadata.streams.map(stream => stream.tags)])
            assert(!Object.keys(tags ?? {}).some(key => key.startsWith('krkr_')), 'Internal color eligibility must not be published')
          const controlTimeline = await readVideoTimelineBlob(new Blob([outputBytes.buffer]))
          assert.deepEqual(controlTimeline?.times, timeline.times)
        }
      } catch (error) { decodedFailures.push(error) }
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
    const log: string[] = [], engine = await factory({ wasmBinary, noInitialRun: true,
      print: line => log.push(line), printErr: line => log.push(line), locateFile: name => resolve(directory, name) })
    try {
      assert.throws(() => convertLegacyMovie(engine, new TextEncoder().encode('ordinary chapter data, not a movie'), 'mpeg', log),
        /Legacy movie conversion failed/)
      observations.push({ input: 'non-video.dat', rejected: true, log })
    } catch (error) { observations.push({ input: 'non-video.dat', error: String(error), log }); failures.push(error) }
  }
  writeFileSync(resolve(output, 'comparison.json'), JSON.stringify({ complete: !failures.length, manifest, cinepak: reference.cinepak,
    scope: 'Real pinned WASM decoding and encoding, independent source timestamps and system FFmpeg audio readback. Windows Media, QuickTime, ADPCM/G.711 AVI and bilingual MPEG check all 100 picture markers and display timestamps within 0.1 ms. H.264 with PCM or G.711 retains every encoded video packet and timestamp; G.711 sound is independently decoded from the AAC output. Bilingual MPEG also checks independent silence and tone windows for each decoded audio track.',
    observations }, null, 2) + '\n')
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, 'Legacy movie conversions failed', { cause: failures[0] })
})
