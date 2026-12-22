import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { sameTimestamp } from './video-reference-time.mjs'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
  throw new Error('MP4 timed text fixtures require a GitHub-hosted runner')

// Use the same authored red/blue pictures and voices as the other cutscenes.
// The text track lies between the two languages, deliberately not last.
const directory = resolve('out/verification/video-tracks')
const cues = ['At the ferry', 'Across the river'], titles = ['Opening', 'Arrival']
const captionFile = 'timed-text.srt', chapterFile = 'timed-text.ffmeta'
writeFileSync(resolve(directory, captionFile), `1
00:00:00,250 --> 00:00:02,250
${cues[0]}

2
00:00:03,250 --> 00:00:05,750
${cues[1]}

`)
writeFileSync(resolve(directory, chapterFile), ';FFMETADATA1\n' + titles.map((title, index) =>
  `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${index * 3000}\nEND=${(index + 1) * 3000}\ntitle=${title}\n`).join(''))
const report = { commit: process.env.GITHUB_SHA, runId: process.env.GITHUB_RUN_ID, complete: false,
  commands: [], fixtures: [], errors: [], cues, titles }
const save = () => writeFileSync(resolve(directory, 'timed-text.json'), JSON.stringify(report, null, 2) + '\n')
const run = (tool, args) => {
  report.commands.push({ tool, args }); save()
  return execFileSync(tool, args, { cwd: directory, encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024 })
}
report.toolchain = run('ffmpeg', ['-version'])
for (const fragmented of [false, true]) {
  const name = fragmented ? 'timed-text-fragments.mp4' : 'timed-text-chapters.mp4'
  try {
    const source = fragmented ? 'video-multitrack.mp4' : 'multitrack.mp4'
    run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', source, '-f', 'srt', '-i', captionFile,
      ...(!fragmented ? ['-f', 'ffmetadata', '-i', chapterFile] : []),
      '-map', '0:v:0', '-map', '0:a:0', '-map', '1:s:0', ...(fragmented ? ['-map', '0:v:1'] : []),
      // A bare -map_metadata -1 also turns off chapter metadata in
      // FFmpeg 6.1. Preserve the chapter titles from input 2 while
      // suppressing automatic global and stream metadata separately.
      '-map', '0:a:1', '-map_metadata:g', '-1', '-map_metadata:s', '-1',
      '-map_chapters', fragmented ? '-1' : '2',
      '-metadata:s:a:0', 'title=Original', '-metadata:s:a:1', 'title=Dubbed', '-metadata:s:s:0', 'title=Dialogue',
      '-metadata:s:s:0', 'language=eng', '-disposition:s:0', '0', '-c', 'copy', '-c:s', 'mov_text',
      '-movflags', fragmented ? '+empty_moov+omit_tfhd_offset+frag_keyframe' : '+faststart', name])
    const metadata = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_chapters',
      '-show_packets', '-show_data_hash', 'sha256', '-of', 'json', name]))
    const tracks = type => metadata.streams.filter(stream => stream.codec_type === type)
    const texts = tracks('subtitle'), audio = tracks('audio')
    if (tracks('video').length !== (fragmented ? 2 : 1) || audio.length !== 2 ||
        texts.length !== 1 || texts[0].codec_tag_string !== 'tx3g' ||
        !(audio[0].index < texts[0].index && texts[0].index < audio[1].index))
      throw new Error('Missing or reordered movie tracks')
    const chapters = metadata.chapters ?? []
    report.chapterReadback ??= {}
    report.chapterReadback[name] = chapters
    save()
    if (chapters.length !== (fragmented ? 0 : 2) || chapters.some((chapter, i) =>
      chapter.tags.title !== titles[i] || Number(chapter.start_time) !== i * 3 || Number(chapter.end_time) !== (i + 1) * 3))
      throw new Error('Chapter markers changed during independent muxing')
    const subtitles = run('ffmpeg', ['-v', 'error', '-i', name, '-map', '0:s:0', '-f', 'srt', 'pipe:1'])
    if (cues.some(cue => !subtitles.includes(cue))) throw new Error('Missing independently decoded dialogue')
    const references = []
    // Extract each video from this exact fragmented file for the browser's
    // full-picture comparison. These copies contain no subtitle track.
    if (fragmented) for (const index of [0, 1]) {
      const file = `timed-text-fragments-reference-${index}.mp4`
      run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-copyts', '-i', name, '-map', `0:v:${index}`,
        '-map', '0:a', '-c', 'copy', '-copytb', '1', '-avoid_negative_ts', 'disabled', '-movflags', '+faststart', file])
      const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_packets', '-show_streams',
        '-show_data_hash', 'sha256', '-of', 'json', file]))
      const track = tracks('video')[index], original = metadata.packets.filter(packet => packet.stream_index === track.index)
      const timeBase = probe.streams[0].time_base
      if (!original.length || original.length !== probe.packets.length || original.some((packet, i) =>
        packet.data_hash !== probe.packets[i].data_hash || packet.size !== probe.packets[i].size ||
        !sameTimestamp(packet.pts, track.time_base, probe.packets[i].pts, timeBase) ||
        !sameTimestamp(packet.dts, track.time_base, probe.packets[i].dts, timeBase)))
        throw new Error('Reference changed picture bytes or timing')
      references.push({ file, index, frames: original.length,
        sha256: createHash('sha256').update(readFileSync(resolve(directory, file))).digest('hex') })
    }
    const bytes = readFileSync(resolve(directory, name))
    report.fixtures.push({ name, fragmented, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
      metadata, subtitles, references })
  } catch (error) {
    report.errors.push({ name, message: String(error?.stack ?? error) })
  }
  save()
}
// A standalone title card can put tx3g before the sole picture track.
// Keep the same 72 numbered pictures in both layouts. Only the authored
// fragment addressing option changes, with no product code in this mux.
report.silent = []
for (const inherited of [true, false]) {
  const name = inherited ? 'timed-text-silent.mp4' : 'timed-text-silent-explicit.mp4'
  try {
    run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', 'numbered-multitrack.mp4',
      '-f', 'srt', '-i', captionFile, '-map', '1:s:0', '-map', '0:v:0', '-map_chapters', '-1',
      '-disposition:s:0', '0', '-metadata:s:s:0', 'language=eng', '-c:v', 'copy', '-c:s', 'mov_text',
      '-movflags', '+empty_moov+frag_keyframe+' + (inherited ? 'omit_tfhd_offset' : 'default_base_moof'), name])
    const metadata = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_chapters',
      '-show_packets', '-show_data_hash', 'sha256', '-of', 'json', name]))
    const [text, picture] = metadata.streams
    if (metadata.streams.length !== 2 || text.codec_tag_string !== 'tx3g' || picture.codec_type !== 'video' ||
        metadata.packets.filter(packet => packet.stream_index === picture.index).length !== 72)
      throw new Error('Expected a caption followed by one silent 72-picture track')
    const subtitles = run('ffmpeg', ['-v', 'error', '-i', name, '-map', '0:s:0', '-f', 'srt', 'pipe:1'])
    if (cues.some(cue => !subtitles.includes(cue))) throw new Error('Missing silent movie captions')
    const bytes = readFileSync(resolve(directory, name))
    report.silent.push({ name, inherited, bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'), metadata, subtitles, references: [] })
  } catch (error) {
    report.errors.push({ name, message: String(error?.stack ?? error) })
  }
  save()
}
report.complete = report.errors.length === 0
save()
if (!report.complete) throw new Error(JSON.stringify(report.errors))
