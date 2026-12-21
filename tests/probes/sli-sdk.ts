import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { sliInvalidNames, sliNativeFiles, sliNativeSource } from '../helpers/sli-native-fixtures.ts'
import { wavePrecisionFiles } from '../helpers/extensible-wave.ts'
import { wavePositionExpected, wavePositionFiles, wavePositionSource } from '../helpers/wave-position.ts'
import { waveFadeExpected, waveFadeDelayedExpected, waveFadeSource } from '../helpers/wave-fade.ts'
import { waveFrequencyExpected, waveFrequencyFiles, waveFrequencySource } from '../helpers/wave-frequency.ts'
import { waveReopenExpected, waveReopenFiles, waveReopenSource } from '../helpers/wave-reopen.ts'
import { waveGainSource, waveGainPublicExpected } from '../helpers/wave-gain.ts'
import { waveSeekFiles, waveSeekSource, waveSeekSdkExpected } from '../helpers/wave-seek.ts'
import { soundOpenExpected, soundOpenFiles, soundOpenSource } from '../helpers/sound-open.ts'
import { soundReceiverExpected, soundReceiverSource } from '../helpers/sound-receivers.ts'
import { waveBooleanExpected, waveBooleanSource } from '../helpers/wave-booleans.ts'
import { soundLoopingExpected, soundLoopingSource } from '../helpers/sound-looping.ts'
import { waveTailFiles, waveTailSdkExpected, waveTailSource } from '../helpers/wave-tail.ts'
import { waveResetFiles, waveResetExpected, waveResetSource } from '../helpers/wave-flags-reset.ts'
import { waveRiffFiles, waveRiffNames, waveRiffSdkExpected, waveRiffSource } from '../helpers/wave-riff-layout.ts'
import { waveMaskFiles, waveMaskSdkExpected, waveMaskSdkNames, waveMaskSdkSource } from '../helpers/wave-speaker-mask.ts'
import { waveFreeExpected, waveFreeFiles, waveFreeSource } from '../helpers/wave-free.ts'
import { conditionalFiles, conditionalSdkExpected, conditionalPrimedSdkExpected, conditionalSource,
  conditionalPausedSeekSdkSource } from '../helpers/wave-conditional-unit.ts'
import { labelOrderFiles, labelOrderExpected, labelOrderSource } from '../helpers/wave-label-order.ts'
import { createLongCompressedXp3, xp3CompressedAudioHeader, xp3SegmentScript, xp3SegmentText } from '../helpers/xp3-segment-fixtures.ts'
import { xp3PathArchive, xp3PathExpected, xp3PathReadSource } from '../helpers/xp3-path-game.ts'

assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
const wine = process.argv[3] === '--wine-pulse'
assert(process.argv[3] === undefined || wine)
assert.equal(process.env.RUNNER_OS, wine ? 'Linux' : 'Windows')
const output = resolve(wine ? 'out/verification/original-sound-wine' : 'out/verification/native-eri/sli')
const game = resolve(output, 'game')
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const expected: Record<string, string> = { open: 'open', names: '0|10|40|41|400|800',
  ...Object.fromEntries(sliInvalidNames.map((name) => [name, 'sli:<' + name + '.sli>'])),
  changed: 'changed:<bad-smooth.wav.sli>', reopen: 'open',
  '12-in-16.wav': 'open|48000', '20-in-24.wav': 'open|48000', '24-in-32.wav': 'open|48000',
  'foreign-guid.wav': 'wave:<foreign-guid.wav>', ...wavePositionExpected,
  ...Object.fromEntries(Object.entries(waveFadeExpected).map(([id, value]) => ['fade-' + id, value])),
  'fade-delayed': waveFadeDelayedExpected, 'frequency-original': waveFrequencyExpected,
  'wave-gain-controls': waveGainPublicExpected,
  'wave-seek-labels': waveSeekSdkExpected,
  ...waveBooleanExpected,
  ...soundLoopingExpected,
  ...waveTailSdkExpected,
  ...waveResetExpected,
  ...waveRiffSdkExpected,
  ...waveMaskSdkExpected,
  ...waveFreeExpected,
  ...labelOrderExpected,
  'wave-conditional-first': conditionalSdkExpected,
  'wave-conditional-scripted': conditionalSdkExpected,
  'wave-conditional-seek': conditionalSdkExpected,
  'wave-conditional-primed': conditionalPrimedSdkExpected,
  ...Object.fromEntries(Object.entries(waveReopenExpected).map(([id, value]) => ['wave-reopen-' + id, value])),
  ...Object.fromEntries(Object.entries(soundOpenExpected).map(([kind, value]) => ['sound-open-' + kind, value])),
  ...soundReceiverExpected,
  'xp3-decoder': [xp3SegmentScript, xp3SegmentText, 'stop', '48000', '0', '12000', '36320736', '1452000'].join('~'),
  'xp3-compressed': [xp3SegmentScript, xp3SegmentText, xp3CompressedAudioHeader, 'closed'].join('~'),
  'xp3-paths-raw': xp3PathExpected, 'xp3-paths-zlib': xp3PathExpected,
  'xp3-paths-raw-extended': xp3PathExpected, 'xp3-paths-zlib-extended': xp3PathExpected }
const pathArchives = await Promise.all([false, true].flatMap(extended => [false, true].map(async compressed => {
  const kind = (compressed ? 'zlib' : 'raw') + (extended ? '-extended' : '')
  const archive = await xp3PathArchive(compressed, extended)
  if (extended) assert(archive.evidence.extended && archive.evidence.extended.expanded > 64 * 1024 * 1024)
  return { id: 'xp3-paths-' + kind, name: 'path-' + kind + '.xp3', ...archive }
}))),
  precision = wavePrecisionFiles(), files = { ...sliNativeFiles(), ...precision, ...wavePositionFiles(), ...waveFrequencyFiles(), ...soundOpenFiles(), ...waveReopenFiles(), ...waveSeekFiles(), ...waveTailFiles(), ...waveResetFiles(), ...waveRiffFiles(), ...waveMaskFiles(), ...waveFreeFiles(), ...conditionalFiles(), ...labelOrderFiles(),
    ...Object.fromEntries(pathArchives.map(archive => [archive.name, Uint8Array.from(archive.bytes)])) }
const save = (name: string, data: unknown) => writeFileSync(resolve(output, name), JSON.stringify(data, null, 2) + '\n')
if (process.argv[2] === 'prepare') {
  mkdirSync(game, { recursive: true })
  for (const [name, bytes] of Object.entries(files)) writeFileSync(resolve(game, name), bytes)
  const archive = await createLongCompressedXp3(), archiveName = 'compressed-audio.xp3'
  writeFileSync(resolve(game, archiveName), archive.bytes)
  const startup = Buffer.from('\ufeff' + [
    'System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;',
    'var rows=[];function record(s){rows.add(s);rows.save("native-events.txt");}',
    'record("start");System.exceptionHandler=function(e){record("fatal|"+e.message);System.exit();return true;};',
    // These ordinary archive controls complete before any sound object or
    // device-dependent playback can prevent later observations.
    xp3PathReadSource,
    ...pathArchives.map(archive => `try{record("${archive.id}|"+xp3PathRead("${archive.name}>"));}catch(e){record("${archive.id}|unexpected-error:"+e.message);}`),
    sliNativeSource,
    wavePositionSource,
    waveBooleanSource,
    soundLoopingSource,
    waveResetSource,
    waveRiffSource,
    waveMaskSdkSource,
    ...waveMaskSdkNames.map((name) =>
      `try{record("wave-mask-${name}|"+maskSdk("mask-${name}.wav"));}catch(e){record("wave-mask-${name}|unexpected-error:"+e.message);}`),
    ...waveRiffNames.filter((name) => name !== 'riff-padded.wav').map((name) =>
      `try{record("wave-${name}|"+riffSdk("${name}"));}catch(e){record("wave-${name}|unexpected-error:"+e.message);}`),
    'try{record("wave-riff-play|"+riffSdk("riff-first.wav",true));}catch(e){record("wave-riff-play|unexpected-error:"+e.message);}',
    ...Object.keys(waveResetExpected).map((name) =>
      `try{record("${name}|"+resetSdk(${name === 'wave-flags-paused'}));}catch(e){record("${name}|unexpected-error:"+e.message);}`),
    ...Object.keys(waveBooleanExpected).map((name) =>
      `try{record("${name}|"+waveBooleanObserve("${name}"));}catch(e){record("${name}|unexpected-error:"+e.message);}`),
    ...Object.keys(soundLoopingExpected).map((name) =>
      `try{record("${name}|"+soundLoopObserve("${name.startsWith('midi') ? 'midi' : 'cdda'}"));}catch(e){record("${name}|unexpected-error:"+e.message);}`),
    ...Object.keys(wavePositionExpected).map((name) =>
      `try{record("${name}|"+wavePositionObserve("${name}"));}catch(e){record("${name}|unexpected-error:"+e.message);}`),
    'System.assignMessage("TVPInvalidLoopInformation","sli:<%1>");record("open|"+sliTryOpen("native.wav"));',
    String.raw`try{var n=["start",'"quoted"',"path\\tone","日本語","selected","later"],positions=[];
      for(var i=0;i<n.count;i++){positions.add(sliSound.labels[n[i]].samplePosition);}
      record("names|"+positions.join("|"));}catch(e){record("names|"+e.message);}`,
    ...sliInvalidNames.map((name) => `record("${name}|"+sliTryOpen("${name}"));`),
    'System.assignMessage("TVPInvalidLoopInformation","changed:<%1>");',
    'record("changed|"+sliTryOpen("bad-smooth.wav"));record("reopen|"+sliTryOpen("native.wav"));',
    'System.assignMessage("TVPUnknownWaveFormat","wave:<%1>");var opened;',
    ...Object.keys(precision).map((name) =>
      `opened=sliTryOpen("${name}");record("${name}|"+opened+(opened=="open"?"|"+sliSound.frequency:""));`),
    waveFrequencySource,
    labelOrderSource,
    ...Object.keys(labelOrderExpected).map((name) =>
      `try{record("${name}|"+labelOrderObserve(${name === 'wave-label-after'}));}catch(e){record("${name}|unexpected-error:"+e.message);}`),
    'try{record("frequency-original|"+waveFrequencyObserve());}catch(e){record("frequency-original|unexpected-error:"+e.message);}',
    soundReceiverSource,
    ...Object.keys(soundReceiverExpected).map(id =>
      `try{record("${id}|"+soundReceiverObserve("${id}"));}catch(e){record("${id}|unexpected-error:"+e.message);}`),
    soundOpenSource,
    ...Object.keys(soundOpenExpected).map((kind) =>
      `try{record("sound-open-${kind}|"+soundOpenObserve("${kind}"));}catch(e){record("sound-open-${kind}|unexpected-error:"+e.message);}`),
    waveReopenSource,
    ...Object.keys(waveReopenExpected).map((kind) =>
      `try{record("wave-reopen-${kind}|"+waveReopenObserve("${kind}"));}catch(e){record("wave-reopen-${kind}|unexpected-error:"+e.message);}`),
    waveFreeSource,
    ...Object.keys(waveFreeExpected).map((kind) =>
      `try{record("${kind}|"+waveFreeObserve("${kind}"));}catch(e){record("${kind}|unexpected-error:"+e.message);}`),
    waveGainSource,
    'try{record("wave-gain-controls|"+waveGainPublicControls());}catch(e){record("wave-gain-controls|unexpected-error:"+e.message);}',
    // The 2.32r2 bits/channels/totalTime getters use the DirectSound output
    // format. Wave.open has populated the decoder but has not created it yet.
    `var xp3Prefix="compressed-audio.xp3>",xp3Text,xp3Opened=false;
     try{Scripts.execStorage(xp3Prefix+"compressed-audio.tjs");xp3Text=xp3CompressedText(xp3Prefix);
       xp3OpenDecoder(xp3Prefix);xp3Opened=true;record("xp3-decoder|"+[xp3SegmentScript,xp3Text,xp3Audio.status,xp3Audio.frequency,xp3Audio.samplePosition,
         xp3Audio.labels["prefix"].samplePosition,xp3Audio.labels["far"].samplePosition,xp3Audio.labels["back"].samplePosition].join("~"));
     }catch(e){record("xp3-decoder|unexpected-error:"+e.message);}
     try{if(!xp3Opened)throw new Exception("XP3 decoder did not open");xp3Audio.paused=true;xp3Audio.play();xp3Audio.stop();
       var xp3Proof=[xp3SegmentScript,xp3Text,xp3CompressedHeader(),xp3CompressedClose()];record("xp3-compressed|"+xp3Proof.join("~"));
     }catch(e){record("xp3-compressed|unexpected-error:"+e.message);
       try{if(typeof global.xp3CompressedClose!="undefined")xp3CompressedClose();}catch(cleanup){record("xp3-cleanup|"+cleanup.message);}
     }`,
    waveFadeSource,
    waveSeekSource,
    waveTailSource,
    conditionalSource,
    conditionalPausedSeekSdkSource,
    'try{record("wave-conditional-primed|"+branchSdkPrimed());}catch(e){record("wave-conditional-primed|unexpected-error:"+e.message);}',
    ...Object.keys(waveFadeExpected).map((id) =>
      `try{record("fade-${id}|"+waveFadeObserve("${id}"));}catch(e){record("fade-${id}|unexpected-error:"+e.message);}`),
    'waveTailAfter=function(id,result){if(id=="done"){global.record("done");global.System.exit();}else global.record(id+"|"+result);};',
    'branchPausedSeekAfter=function(result){global.record("wave-paused-seek-observation|"+result);global.waveTailSdkStart();};',
    'branchAfter=function(result){global.record("wave-conditional-first|"+result);global.branchAfter=function(result){global.record("wave-conditional-scripted|"+result);global.branchAfter=function(result){global.record("wave-conditional-seek|"+result);global.branchPausedSeekStart();};global.branchSdkStart(false,true);};global.branchSdkStart(true);};',
    'waveSeekAfter=function(result){global.record("wave-seek-labels|"+result);global.branchSdkStart();};',
    'fadeDelayedAfter=function(result){global.record("fade-delayed|"+result);global.waveSeekSdkStart();};fadeDelayedStart();',
  ].join('\n'), 'utf16le')
  writeFileSync(resolve(game, 'startup.tjs'), startup)
  save('inputs.json', { commit: process.env.GITHUB_SHA, startupSha256: digest(startup),
    files: Object.entries(files).map(([name, bytes]) => ({ name, sha256: digest(bytes) })),
    xp3PathArchives: pathArchives.map(({ id, name, evidence }) => ({ id, name, ...evidence })),
    xp3Archive: { name: archiveName, bytes: archive.bytes.length, sha256: archive.sha256,
      waveBytes: archive.wave.size, waveSha256: archive.waveSha256, entries: archive.entries,
      scope: '72-MiB WAVE in one zlib segment with mixed-segment script and text. SDK checks decoder/labels at open, then creates a paused playback buffer for output format and duration.' } })
} else if (process.argv[2] === 'compare') {
  const manifest = JSON.parse(readFileSync(resolve(output, 'inputs.json'), 'utf8'))
  assert.equal(manifest.commit, process.env.GITHUB_SHA)
  assert.equal(digest(readFileSync(resolve(game, 'startup.tjs'))), manifest.startupSha256)
  for (const [name, bytes] of Object.entries(files)) assert.deepEqual(new Uint8Array(readFileSync(resolve(game, name))), bytes)
  assert.deepEqual(manifest.xp3PathArchives, pathArchives.map(({ id, name, evidence }) => ({ id, name, ...evidence })))
  const archiveBytes = readFileSync(resolve(game, 'compressed-audio.xp3'))
  assert.equal(manifest.xp3Archive.name, 'compressed-audio.xp3')
  assert.equal(archiveBytes.length, manifest.xp3Archive.bytes)
  assert.equal(digest(archiveBytes), manifest.xp3Archive.sha256)
  assert.equal(manifest.xp3Archive.waveBytes, 72 * 1024 * 1024 + 44)
  let sdk: { commit?: string; state?: string; exitCode?: number | null } = {}, processReportError: string | undefined
  try { sdk = JSON.parse(readFileSync(resolve(output, 'sdk-process.json'), 'utf8').replace(/^\ufeff/, '')) }
  catch (error) { processReportError = String(error) }
  const path = resolve(game, 'native-events.txt'), raw = existsSync(path) ? readFileSync(path) : Buffer.alloc(0)
  const lines = raw.toString(raw[0] === 255 && raw[1] === 254 ? 'utf16le' : 'utf8').replace(/^\ufeff/, '').trimEnd().split(/\r?\n/)
  const results = Object.entries(expected).map(([id, value]) => {
    const observed = lines.filter((line) => line.startsWith(id + '|')).map((line) => line.slice(id.length + 1))
    const matched = observed.length === 1 && observed[0] === value
    const unavailable = observed.some((line) => /DirectSoundCreate failed\.\/HR=88780078/i.test(line))
    return { id, expected: value, observed, matched,
      state: !observed.length ? 'unreported' : unavailable ? 'no-sound-driver' : matched ? 'matched' : 'mismatched' }
  })
  const pausedSeekRows = lines.filter(line => line.startsWith('wave-paused-seek-observation|'))
    .map(line => line.slice('wave-paused-seek-observation|'.length)),
    fields = pausedSeekRows.length === 1 ? pausedSeekRows[0]!.split('|') : [],
    number = (at: number) => /^\d+$/.test(fields[at] ?? '') && Number.isSafeInteger(Number(fields[at])),
    observed = fields.length === 17 && [0, 4, 8, 14].every(at => fields[at] === 'play') &&
      fields[1] === '1' && fields[5] === '1' && fields[9] === '0' && fields[15] === '0' &&
      [2, 6, 10, 16].every(at => number(at) && Number(fields[at]) < 32000) &&
      fields[3] === '0' && fields[7] === '0' && number(11) &&
      (fields[12] === 'middle' || fields[12] === 'next') &&
      fields[13]!.split(',').every(label => label === 'middle' || label === 'next') &&
      fields[13]!.split(',')[0] === fields[12],
    pausedSeek = { commit: manifest.commit, observed,
      state: pausedSeekRows.some(line => /DirectSoundCreate failed\.\/HR=88780078/i.test(line)) ? 'no-sound-driver'
        : observed ? 'observed' : pausedSeekRows.length ? 'incomplete' : 'unreported',
      raw: pausedSeekRows,
      ...(observed && { primed: { status: fields[0], paused: fields[1], samplePosition: Number(fields[2]), labels: 0 },
        sought: { status: fields[4], paused: fields[5], samplePosition: Number(fields[6]), labels: 0 },
        resumed: { status: fields[8], paused: fields[9], samplePosition: Number(fields[10]), labels: Number(fields[11]) },
        firstLabel: fields[12], labels: fields[13]!.split(','),
        afterFirstLabel: { status: fields[14], paused: fields[15], samplePosition: Number(fields[16]) } }),
      scope: 'Observation only: public paused=true, Play prefill, samplePosition=1200, then resume on the existing 8-kHz scripted.wav. Both possible first labels are retained without an expected queue length or a Web compatibility verdict. The ordinary onLabel handler captures the first label; a 20-ms Timer reads the subsequent state. No physical PCM recording is claimed. Existing ordinary and active-seek controls remain strict.' }
  save('paused-seek-observation.json', pausedSeek)
  const complete = sdk.commit === manifest.commit && sdk.state === 'observed' && sdk.exitCode === 0 &&
    lines.length === results.length + 3 && lines[0] === 'start' && lines.at(-1) === 'done' && results.every((r) => r.matched) && observed
  save('comparison.json', { commit: manifest.commit, complete, observationSha256: digest(raw), results,
    xp3Paths: { planned: pathArchives.length, matched: results.filter(row => row.id.startsWith('xp3-paths-') && row.matched).length,
      archives: manifest.xp3PathArchives,
      scope: 'The KAG browser and stock reader use the same four single-index XP3 inputs. Raw/zlib members use noncanonical separators and high flag 0x20. Two zlib indexes contain a File extension larger than 64 MiB. Direct Array.load and Scripts.evalStorage run before sound creation. No continued-index visibility assumption.' },
    pausedSeekObservation: pausedSeek,
    conditionalWave: { planned: 4, matched: results.filter((row) => row.id.startsWith('wave-conditional-') && row.matched).length,
      scope: 'Ordinary Wave StartPlay decodes four queued units even when paused, without advancing the audible cursor or delivering labels. Both SLI expressions and later script flag writes preserve the first selected middle phrase. Fixed Decode chooses its boundary before flag labels; no-device errors remain failures.' },
    waveRelease: { planned: Object.keys(waveFreeExpected).length,
      matched: results.filter((row) => row.id.startsWith('wave-free-') && row.matched).length,
      scope: 'Public static/instance freeDirectSound: unloaded controls retain fade, two paused playing Wave buffers stop in creation order, retain labels/flags/looping and can play again. Missing DirectSound remains a failed device observation; hardware PCM equivalence is not claimed.' },
    waveNaturalCompletion: { planned: 2,
      matched: results.filter((row) => row.id.startsWith('wave-stop-') && row.matched).length,
      scope: 'Actual normal/Smooth Wave completion: endpoint label precedes stop, both public cursors are zero inside the stop callback, which starts a different file once. Missing sound devices remain failed observations.' },
    waveSpeakerMasks: { planned: waveMaskSdkNames.length,
      matched: results.filter((row) => row.id.startsWith('wave-mask-') && row.matched).length,
      scope: 'Ordinary built-in Wave open/status/input frequency for declared surround/2.1/5.0/7.1-wide PCM without creating a sound device. Output-format properties and physical-device downmix equivalence are not inferred.' },
    waveReopen: { planned: Object.keys(waveReopenExpected).length,
      matched: results.filter((row) => row.id.startsWith('wave-reopen-') && row.matched).length },
    waveBoolean: { planned: Object.keys(waveBooleanExpected).length,
      matched: results.filter((row) => row.id.startsWith('wave-bool-') && row.matched).length,
      scope: 'Unopened ordinary Wave boolean setters: real/object/octet/null versus numeric string conversion, single evaluation and independent owners. These controls do not require a DirectSound device and do not claim hardware PCM equivalence.' },
    soundReceivers: { planned: Object.keys(soundReceiverExpected).length,
      matched: results.filter(row => Object.hasOwn(soundReceiverExpected, row.id) && row.matched).length,
      scope: 'Native constructors, method receivers, event dictionaries and returns. The visualization observation uses an unopened Wave instance and never passes a device buffer address.' },
    soundLooping: { planned: Object.keys(soundLoopingExpected).length,
      matched: results.filter((row) => row.id.endsWith('-loop-boolean') && row.matched).length,
      scope: 'Unopened MIDI/CDDA scalar looping: nonzero reals versus numeric strings, one evaluation, Stop retention and unchanged integer volume. No physical CD drive or MIDI timbre equivalence is inferred.' },
    waveTail: { planned: Object.keys(waveTailSdkExpected).length,
      matched: results.filter((row) => row.id.startsWith('wave-tail-') && row.matched).length,
      scope: 'Actual ordinary Wave playback, with and without an inactive Smooth link. The exact source endpoint label starts a second file, is delivered once, and precedes natural stop. Missing DirectSound or missing callbacks remain failures, never substitutes for audio playback.' },
    waveSeekScope: 'Seven actual-play SLI first-label observations: initial zero output rate, integer millisecond conversion, rejected endpoint/negative/out-of-range requests, exact sample seek, uint64 multiplication wrap, and retained/recreated output rates across reopen. Hardware PCM and elapsed getter positions are not inferred; an unavailable DirectSound device remains a failed observation.',
    xp3Archive: manifest.xp3Archive,
    host: wine ? 'Ubuntu / Wine 32-bit / PulseAudio' : 'Windows / DirectSound',
    processState: sdk.state ?? 'unreported', exitCode: sdk.exitCode ?? null, processReportError,
    wavePositionScope: 'Default ordinary sound mode: float coordinates, pan capability lifecycle and script errors. Device-dependent open/play failures remain failed observations, not spatial-rendering evidence or passing skips.' })
  // Keep the exact observations in the artifact. The public job annotation
  // only needs fixture identifiers, counts and the observation status.
  const report = JSON.stringify({
    host: wine ? 'wine-pulse' : 'windows', commitMatches: sdk.commit === manifest.commit,
    processObserved: sdk.state === 'observed', exitCode: sdk.exitCode ?? null,
    started: lines[0] === 'start', finished: lines.at(-1) === 'done', lines: lines.length,
    matched: results.filter(row => row.matched).length, planned: results.length,
    pausedSeek: pausedSeek.state,
    differences: results.filter(row => !row.matched).map(({ id, state }) => [id, state]),
  })
  console.log('::' + (complete ? 'notice' : 'error') + ' title=Original SLI and WAVE::' + report.replaceAll('%', '%25'))
  assert(complete, 'SLI file or label dictionary observations differed')
} else throw new Error('Expected prepare or compare')
