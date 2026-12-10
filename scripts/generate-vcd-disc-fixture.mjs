import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || !process.env.RUNNER_TEMP)
  throw new Error('VCD disc authoring requires GitHub-hosted Actions')
const sourceDirectory = resolve('out/verification/video-tracks'), directory = join(sourceDirectory, 'vcd-disc'),
  temporary = mkdtempSync(join(process.env.RUNNER_TEMP, 'krkr-vcd-disc-')), commands = [], files = [],
  sha = bytes => createHash('sha256').update(bytes).digest('hex'), path = name => join(directory, name),
  common = ['-hide_banner', '-loglevel', 'error', '-y']
mkdirSync(directory, { recursive: true })
function run(program, args, name, { binary = false, cwd = directory } = {}) {
  const result = spawnSync(program, args, { cwd, encoding: binary ? undefined : 'utf8', timeout: 120000, maxBuffer: 64 * 1024 ** 2 })
  writeFileSync(path(name + '.stderr.log'), result.stderr ?? '')
  if (!binary) writeFileSync(path(name + '.stdout.log'), result.stdout ?? '')
  commands.push({ program, args, cwd, status: result.status, signal: result.signal, error: result.error?.message })
  if (result.error || result.status !== 0) throw new Error('VCD disc ' + name + ' failed', { cause: result.error })
  return result.stdout
}
function check(condition, message) { if (!condition) throw new Error(message) }
function paired32(bytes, at) {
  const value = bytes.readUInt32LE(at)
  check(value === bytes.readUInt32BE(at + 4), 'ISO both-endian values disagree')
  return value
}
// Deliberately independent of the product CUE/ISO readers. Record the author's
// physical addresses, rather than constructing a second ISO with guessed TOC.
function inspectDisc(bin, cue, sectorBytes = 2352, fileName = 'chapter-vcd.bin') {
  const tracks = []; let current
  check(cue.split(/\r?\n/).filter(line => /^FILE /.test(line)).map(line => line.trim()).join('') === `FILE "${fileName}" BINARY`, 'CUE must refer to its local BIN')
  for (const line of cue.split(/\r?\n/)) {
    const track = /^\s*TRACK (\d+) (\S+)\s*$/.exec(line), index = /^\s*INDEX (00|01) (\d+):(\d+):(\d+)\s*$/.exec(line)
    if (track) { current = { number: Number(track[1]), mode: track[2], index0: null, index1: -1 }; tracks.push(current) }
    if (index) {
      check(current && Number(index[3]) < 60 && Number(index[4]) < 75, 'Invalid authored CUE index')
      current[index[1] === '00' ? 'index0' : 'index1'] = Number(index[2]) * 4500 + Number(index[3]) * 75 + Number(index[4])
    }
  }
  const totalSectors = bin.length / sectorBytes
  check(Number.isInteger(totalSectors) && tracks.length === 2 && tracks.every((track, index) =>
    track.number === index + 1 && track.mode === `MODE2/${sectorBytes}` && track.index1 >= 0), 'Expected two normal VCD Mode2 tracks')
  check(tracks[0].index1 === 0 && tracks[1].index1 > 16 && tracks[1].index1 < totalSectors &&
    (tracks[1].index0 === null || tracks[1].index0 < tracks[1].index1), 'Unexpected VCD physical track geometry')
  const raw = lba => {
    check(Number.isSafeInteger(lba) && lba >= 0 && lba < totalSectors, 'ISO extent outside authored BIN')
    const bytes = bin.subarray(lba * sectorBytes, (lba + 1) * sectorBytes)
    if (sectorBytes === 2352) check(bytes[0] === 0 && bytes[11] === 0 &&
      bytes.subarray(1, 11).every(byte => byte === 255) && bytes[15] === 2, 'Expected raw Mode2 header')
    const subheaderAndData = bytes.subarray(sectorBytes === 2352 ? 16 : 0)
    check(subheaderAndData.subarray(0, 4).equals(subheaderAndData.subarray(4, 8)), 'Expected Mode2 duplicated subheaders')
    return subheaderAndData
  }, form1 = lba => {
    const bytes = raw(lba); check(!(bytes[2] & 32), 'ISO metadata must use Form1')
    return bytes.subarray(8, 8 + 2048)
  }, record = bytes => {
    check(bytes.length >= 34 && bytes[0] === bytes.length && bytes[32] > 0, 'Incomplete ISO directory record')
    const nameBytes = bytes.subarray(33, 33 + bytes[32]), su = 33 + bytes[32] + (bytes[32] % 2 ? 0 : 1),
      xa = bytes.subarray(su, su + 14)
    return { name: nameBytes[0] < 2 && nameBytes.length === 1 ? '.' : nameBytes.toString('ascii').replace(/;1$/, ''),
      extent: paired32(bytes, 2), dataLength: paired32(bytes, 10), directory: !!(bytes[25] & 2),
      directoryRecordHex: bytes.toString('hex'), xaHex: xa.toString('hex'),
      attributes: xa.length === 14 && xa.toString('ascii', 6, 8) === 'XA' ? xa.readUInt16BE(4) : null,
      attributesHex: xa.subarray(4, 6).toString('hex'), fileNumber: xa[8] }
  }, listing = entry => {
    check(entry.directory && entry.dataLength > 0 && entry.dataLength <= 64 * 2048, 'Unexpected authored directory size')
    const records = []
    for (let block = 0; block * 2048 < entry.dataLength; block++) {
      const data = form1(entry.extent + block)
      for (let offset = 0; offset < 2048 && data[offset];) {
        const length = data[offset]; check(offset + length <= 2048, 'Directory record crosses a logical block')
        records.push(record(data.subarray(offset, offset + length))); offset += length
      }
    }
    return records
  }
  const pvd = form1(16)
  check(pvd[0] === 1 && pvd.toString('ascii', 1, 6) === 'CD001' && pvd[6] === 1 &&
    pvd.readUInt16LE(128) === 2048 && pvd.readUInt16BE(130) === 2048, 'Missing normal ISO Primary Volume Descriptor')
  const volume = pvd.toString('ascii', 40, 72).trim(), root = record(pvd.subarray(156, 156 + pvd[156])),
    rootEntries = listing(root), mpegav = rootEntries.find(entry => entry.name === 'MPEGAV')
  check(volume === 'KRKR_VCD' && mpegav, 'VCD volume or MPEGAV directory missing')
  const entries = listing(mpegav), movie = entries.find(entry => entry.name === 'AVSEQ01.DAT')
  check(movie && !movie.directory && movie.attributes !== null && (movie.attributes & 0x1000) &&
    movie.dataLength > 0 && movie.dataLength % 2048 === 0, 'Expected XA Form2 movie and 2048-byte directory units')
  const sectors = movie.dataLength / 2048
  check(movie.extent >= tracks[1].index1 && movie.extent + sectors <= totalSectors,
    'Movie extent must be in the second track data, excluding the stored pregap')
  let videoSectors = 0, audioSectors = 0, paddingSectors = 0
  for (let i = 0; i < sectors; i++) {
    const bytes = raw(movie.extent + i)
    check(!!(bytes[2] & 32) && bytes[0] === movie.fileNumber, 'Movie includes a non-Form2 or different-file sector')
    if (bytes[2] & 2) videoSectors++
    if (bytes[2] & 4) audioSectors++
    if (!(bytes[2] & 6)) paddingSectors++
  }
  check(videoSectors > 0 && audioSectors > 0, 'VCD movie must contain real audio and video sectors')
  return { volume, sectorBytes, tracks, firstDataIndex1: tracks[0].index1, totalSectors,
    pvdSha256: sha(pvd), root: rootEntries, mpegav: entries,
    movie: { ...movie, path: 'MPEGAV/AVSEQ01.DAT', sectors, videoSectors, audioSectors, paddingSectors,
      rawSha256: sha(bin.subarray(movie.extent * sectorBytes, (movie.extent + sectors) * sectorBytes)) } }
}
function probe(file, name) {
  const metadata = JSON.parse(run('ffprobe', ['-v', 'error', '-f', 'mpeg', '-show_streams', '-show_format', '-of', 'json', file], name + '.probe')),
    packets = JSON.parse(run('ffprobe', ['-v', 'error', '-f', 'mpeg', '-show_packets', '-show_data_hash', 'sha256',
      '-show_entries', 'packet=stream_index,pts,dts,duration,size,data_hash', '-of', 'json', file], name + '.packets')).packets,
    timeline = JSON.parse(run('ffprobe', ['-v', 'error', '-fflags', '+genpts', '-f', 'mpeg', '-select_streams', 'v:0',
      '-show_frames', '-of', 'json', file], name + '.frames')).frames,
    origin = Number(metadata.format.start_time), normalizedVideoTimes = timeline.map(frame => Number(frame.best_effort_timestamp_time) - origin)
  check(Number.isFinite(origin) && packets?.length > 0 && metadata.streams.length === 2, 'Incomplete independent MPEG readback')
  const video = metadata.streams.find(stream => stream.codec_type === 'video'), audio = metadata.streams.find(stream => stream.codec_type === 'audio')
  check(video?.codec_name === 'mpeg1video' && video.width === 352 && video.height === 288 &&
    audio?.codec_name === 'mp2' && audio.sample_rate === '44100' && audio.channels === 2, 'VCD streams changed')
  return { metadata, packets, origin, normalizedVideoTimes }
}
let failure, author, source, layout, readback, compact, compactFailure
const compactFiles = []
try {
  const referenceBytes = readFileSync(join(sourceDirectory, 'vcd-reference.json')), reference = JSON.parse(referenceBytes),
    entry = reference.fixtures.find(item => item.file === 'legacy-vcd.mpg'), input = join(sourceDirectory, 'legacy-vcd.mpg'), bytes = readFileSync(input)
  check(reference.complete && reference.commit === process.env.GITHUB_SHA && entry && bytes.length === entry.bytes && sha(bytes) === entry.sha256,
    'Missing complete same-commit PAL VCD mux reference')
  source = { file: 'legacy-vcd.mpg', bytes: bytes.length, sha256: sha(bytes), referenceSha256: sha(referenceBytes) }
  author = { tool: 'vcdimager', version: run('vcdimager', ['--version'], 'author-version').trim(),
    documentation: 'https://manpages.debian.org/testing/vcdimager/vcdimager.1.en.html' }
  run('vcdimager', ['--type=vcd2', '--bin-file=chapter-vcd.bin', '--cue-file=chapter-vcd.cue', '--iso-volume-label=KRKR_VCD', input], 'author')
  const cue = readFileSync(path('chapter-vcd.cue')), bin = readFileSync(path('chapter-vcd.bin'))
  for (const [name, buffer] of [['chapter-vcd.cue', cue], ['chapter-vcd.bin', bin]]) files.push({ name, bytes: buffer.length, sha256: sha(buffer) })
  layout = inspectDisc(bin, cue.toString('utf8'))
  const info = run('vcd-info', ['--cue-file=' + path('chapter-vcd.cue'), '--show-filesystem', '--show-tracks', '--show-pvd-all', '--show-format'], 'disc-info')
  check(/MPEGAV/i.test(info) && /AVSEQ01\.DAT/i.test(info) && /KRKR_VCD/.test(info), 'Independent VCD directory listing missing movie or volume')
  run('vcdxrip', ['--cue-file=' + path('chapter-vcd.cue'), '--output-file=readback.xml', '--nofiles', '--nosegments'], 'disc-rip', { cwd: temporary })
  const xml = readFileSync(join(temporary, 'readback.xml'), 'utf8')
  writeFileSync(path('readback.xml'), xml)
  const sequences = [...xml.matchAll(/<sequence-item\b[^>]*\bsrc="([^"]+)"/g)]
  check(sequences.length === 1, 'Independent VCD rip must contain one sequence')
  const sequenceName = sequences[0][1]
  check(sequenceName === basename(sequenceName), 'Unexpected extracted sequence path')
  const extracted = join(temporary, sequenceName), extractedBytes = readFileSync(extracted), original = probe(input, 'original'), ripped = probe(extracted, 'ripped')
  // The author can remove mux padding and add track lead-in/out. Compare coded
  // media per stream and normalized clocks, not whole MPEG PS byte identity.
  let comparedPackets = 0
  for (const stream of original.metadata.streams) {
    const other = ripped.metadata.streams.find(candidate => candidate.codec_type === stream.codec_type),
      expected = original.packets.filter(packet => packet.stream_index === stream.index),
      actual = ripped.packets.filter(packet => packet.stream_index === other.index),
      base = stream.time_base.split('/').map(Number), otherBase = other.time_base.split('/').map(Number)
    check(expected.length === actual.length && expected.length > 0, 'VCD changed packet count')
    for (let i = 0; i < expected.length; i++) {
      const a = actual[i], b = expected[i]
      check(a.data_hash === b.data_hash && a.size === b.size, 'VCD changed compressed packet payload')
      for (const field of ['pts', 'dts', 'duration']) {
        check((a[field] === undefined) === (b[field] === undefined), 'VCD changed packet timing availability')
        if (a[field] === undefined) continue
        const actualTime = Number(a[field]) * otherBase[0] / otherBase[1] - (field === 'duration' ? 0 : ripped.origin),
          expectedTime = Number(b[field]) * base[0] / base[1] - (field === 'duration' ? 0 : original.origin)
        check(Number.isFinite(actualTime) && Number.isFinite(expectedTime) && Math.abs(actualTime - expectedTime) <= .00002,
          `VCD changed normalized ${stream.codec_type} ${field} at packet ${i}`)
      }
    }
    comparedPackets += actual.length
  }
  check(ripped.normalizedVideoTimes.length === 100 && ripped.normalizedVideoTimes.every((time, index) =>
    Number.isFinite(time) && Math.abs(time - entry.normalizedVideoTimes[index]) <= .00002), 'VCD changed the 100-picture timeline')
  const rgba = run('ffmpeg', [...common, '-f', 'mpeg', '-i', extracted, '-map', '0:v:0', '-threads:v', '1', '-vsync', '0',
    '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1'], 'ripped.rgba', { binary: true }),
    pcm = run('ffmpeg', [...common, '-f', 'mpeg', '-i', extracted, '-map', '0:a:0', '-f', 's16le', 'pipe:1'], 'ripped.pcm', { binary: true })
  readback = { tool: 'vcdxrip + ffprobe + ffmpeg', extracted: { bytes: extractedBytes.length, sha256: sha(extractedBytes) },
    comparedPackets, packetPayloadsMatched: true, normalizedTimestampsMatched: true, normalizedVideoTimes: ripped.normalizedVideoTimes,
    decoded: { videoBytes: rgba.length, videoSha256: sha(rgba), audioBytes: pcm.length, audioSha256: sha(pcm) }, decodedMatched: false }
  check(JSON.stringify(readback.decoded) === JSON.stringify(entry.decoded), 'VCD changed decoded pictures or PCM')
  readback.decodedMatched = true
} catch (error) { failure = error }
// Preserve the original 2352 author/readback result even if the second author
// fails. Its existing consumer does not depend on the 2336 manifest.
writeFileSync(path('manifest.json'), JSON.stringify({ schema: 1, commit: process.env.GITHUB_SHA, runId: process.env.GITHUB_RUN_ID,
  complete: !failure, failure: failure ? String(failure) : undefined, author, source, files, layout, readback, commands: [...commands],
  scope: 'Independent vcdimager VCD2 author; vcd-info ISO/XA listing and vcdxrip MPEG extraction. Track padding may differ; compressed media, normalized timing, all 100 decoded pictures and all PCM remain identical to the independent PAL mux reference.' }, null, 2) + '\n')
const baseManifestSha256 = sha(readFileSync(path('manifest.json'))), compactCommandStart = commands.length
if (!failure) try {
  const input = join(sourceDirectory, 'legacy-vcd.mpg'), bin = readFileSync(path('chapter-vcd.bin'))
  // Author a second real BIN from the same mux, not by deleting bytes from
  // the first image. Keep the writer's CUE even when its mode is mislabeled.
  run('vcdimager', ['--type=vcd2', '--sector-2336', '--bin-file=chapter-vcd-2336.bin',
    '--cue-file=chapter-vcd-2336.author.cue', '--iso-volume-label=KRKR_VCD', input], 'author-2336')
  const compactBin = readFileSync(path('chapter-vcd-2336.bin')),
    authorCue = readFileSync(path('chapter-vcd-2336.author.cue')),
    authorText = authorCue.toString('utf8'), modes = [...authorText.matchAll(/^\s*TRACK \d+ (\S+)\s*$/gm)].map(match => match[1])
  for (const [name, buffer] of [['chapter-vcd-2336.bin', compactBin], ['chapter-vcd-2336.author.cue', authorCue]])
    compactFiles.push({ name, bytes: buffer.length, sha256: sha(buffer) })
  check(modes.length === 2 && modes.every(mode => mode === 'MODE2/2352' || mode === 'MODE2/2336'), 'Unexpected 2336 author CUE modes')
  const playableCue = Buffer.from(authorText.replace(/^(\s*TRACK \d+ )MODE2\/2352(?=\s*$)/gm, '$1MODE2/2336'))
  writeFileSync(path('chapter-vcd-2336.cue'), playableCue)
  compactFiles.push({ name: 'chapter-vcd-2336.cue', bytes: playableCue.length, sha256: sha(playableCue) })
  compact = { complete: false, file: 'chapter-vcd-2336.bin', cue: 'chapter-vcd-2336.cue', authorCue: 'chapter-vcd-2336.author.cue',
    authorModes: modes, cueModeCorrected: !playableCue.equals(authorCue),
    cueCorrection: 'Only TRACK MODE2/2352 tokens, when emitted for --sector-2336, become MODE2/2336; all file names, flags and indices are preserved.',
    layout: inspectDisc(compactBin, playableCue.toString('utf8'), 2336, 'chapter-vcd-2336.bin'),
    movieSectorsCompared: 0, movieSectorBytesMatched: false }
  check(compact.layout.totalSectors === layout.totalSectors && compact.layout.firstDataIndex1 === layout.firstDataIndex1 &&
    compact.layout.volume === layout.volume && compact.layout.tracks.every((track, index) =>
      track.number === layout.tracks[index].number && track.index0 === layout.tracks[index].index0 && track.index1 === layout.tracks[index].index1),
    '2336 author changed physical disc geometry')
  for (const field of ['extent', 'dataLength', 'sectors', 'attributes', 'attributesHex', 'fileNumber', 'xaHex'])
    check(compact.layout.movie[field] === layout.movie[field], '2336 author changed movie ' + field)
  for (let i = 0; i < layout.movie.sectors; i++) {
    const lba = layout.movie.extent + i
    check(compactBin.subarray(lba * 2336, (lba + 1) * 2336).equals(bin.subarray(lba * 2352 + 16, (lba + 1) * 2352)),
      `2336 author changed movie sector ${i} (disc LBA ${lba})`)
    compact.movieSectorsCompared++
  }
  compact.movieSectorBytesMatched = true; compact.complete = true
} catch (error) { compactFailure = error }
rmSync(temporary, { recursive: true, force: true })
writeFileSync(path('manifest-2336.json'), JSON.stringify({ schema: 1, commit: process.env.GITHUB_SHA, runId: process.env.GITHUB_RUN_ID,
  ...compact, complete: !failure && !compactFailure, failure: failure ? '2352 reference incomplete' : compactFailure ? String(compactFailure) : undefined,
  baseManifestSha256, author, source, files: compactFiles, commands: commands.slice(compactCommandStart),
  scope: 'A second independent --sector-2336 author output is compared sector-for-sector with every original movie byte 16..2351, reusing the completed 2352 media reference. The original author CUE is retained beside any mode-only correction.' }, null, 2) + '\n')
if (failure) throw failure
if (compactFailure) throw compactFailure
