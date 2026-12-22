import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { argumentObservations } from './argument-observations.ts'
import { transitionOptionCases, transitionOptionFiles, transitionOptionsSource } from '../helpers/transition-options.ts'
import { layerGammaCases, layerGammaExpected, layerGammaSource } from '../helpers/layer-gamma.ts'
import { layerTransferCases, layerTransferSource } from '../helpers/layer-transfers.ts'
import { layerPixelCases, layerPixelSource } from '../helpers/layer-pixels.ts'
import { layerHitCases, layerHitSource } from '../helpers/layer-hit.ts'
import { layerControlCases, layerControlSource } from '../helpers/layer-controls.ts'
import { layerOrderCases, layerOrderSource } from '../helpers/layer-order.ts'
import { layerJournal, layerJournalIds, layerObservation } from '../helpers/layer-journal.ts'
import { thumbnailStretchCases, thumbnailStretchSource } from '../helpers/thumbnail-stretch.ts'
import { sharedImageCases, sharedImageSource } from '../helpers/layer-image-sharing.ts'
import { layerAlphaRows, layerAlphaSource } from '../helpers/layer-alpha-rows.ts'
import { spriteSamplingCases, spriteSamplingSource } from '../helpers/sprite-sampling.ts'
import { layerInputBooleanCases, layerInputBooleanSource } from '../helpers/layer-input-booleans.ts'
import { layerPaintCases, layerPaintSource } from '../helpers/layer-paint-switches.ts'
import { closedVideoColorCases, closedVideoColorSource } from '../helpers/video-colors.ts'
import { videoActionCases, videoActionSource, videoArgumentCases, videoArgumentSource } from '../helpers/video-arguments.ts'
import { layerDefaultFontCases, layerDefaultFontSource } from '../helpers/layer-default-font.ts'
import { textMetricCases, textMetricFiles, textMetricSource } from '../helpers/text-metric-cache.ts'
import { mappedTextCases, mappedTextExpected, mappedTextFiles, mappedTextSource } from '../helpers/mapped-text.ts'
import { titleCases, titleFont, titleSource } from '../helpers/title-shadow.ts'
import { classContextCases, classContextSource } from '../helpers/native-class-context.ts'
import { nativeDebugCases, nativeDebugSource } from '../helpers/native-debug.ts'
import { systemLaunchCases, systemLaunchSource } from '../helpers/system-launch.ts'
import { fontMethodCases, fontMethodSource } from '../helpers/font-methods.ts'
import { fontMappingHeightCases, fontMappingHeightFiles, fontMappingHeightSource } from '../helpers/font-mapping-height.ts'
import { layerFocusCases, layerFocusSource } from '../helpers/layer-focus-result.ts'
import { layerColorOpacityCases, layerColorOpacitySource } from '../helpers/layer-color-opacity.ts'
import { fullscreenJournal, windowOptionCases, windowOptionSource } from '../helpers/window-option-booleans.ts'
import { imageAdaptiveCases, imageAdaptiveExpected, imageAdaptiveSource } from '../helpers/image-adaptive-key.ts'
import { imageRecoveryCases, imageRecoverySource, recoveryImages } from '../helpers/image-recovery.ts'
import { transitionEventCases, transitionEventsSource } from '../helpers/transition-events.ts'
import { graphicsJournal, graphicsObservation, routeBitmap, systemGraphicsCases, systemGraphicsSource } from '../helpers/system-graphics.ts'

assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(process.env.RUNNER_OS, 'Windows')
const output = resolve('out/verification/native-eri/transition'), game = resolve(output, 'game')
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const files = { ...transitionOptionFiles(), ...textMetricFiles(), ...mappedTextFiles(), ...fontMappingHeightFiles(), ...recoveryImages(),
  'title.tft': titleFont(), 'route-panel.bmp': routeBitmap(1, 1), 'route-later.bmp': routeBitmap(2, 1) }
const cases = [...transitionOptionCases, ...layerGammaCases.map((row) => ({ id: row.id, expected: layerGammaExpected(row) })), ...layerOrderCases, ...thumbnailStretchCases, ...layerAlphaRows, ...sharedImageCases, ...spriteSamplingCases, ...layerInputBooleanCases, ...layerPaintCases, ...closedVideoColorCases, ...layerDefaultFontCases, ...textMetricCases,
  ...mappedTextCases.map((row) => ({ id: row.id, expected: mappedTextExpected(row) })), ...fontMappingHeightCases, ...layerFocusCases, ...layerColorOpacityCases, ...windowOptionCases,
  ...imageAdaptiveCases.map((row) => ({ id: row.id, expected: imageAdaptiveExpected(row) })), ...transitionEventCases, ...layerTransferCases,
  ...videoActionCases, ...videoArgumentCases, ...titleCases, ...classContextCases, ...nativeDebugCases, ...layerPixelCases, ...layerHitCases,
  ...fontMethodCases, ...layerControlCases, ...systemGraphicsCases, ...systemLaunchCases, ...imageRecoveryCases]
const save = (name: string, data: unknown) => writeFileSync(resolve(output, name), JSON.stringify(data, null, 2) + '\n')
const observeLayer = ({ id }: { id: string }) =>
  `try{record("${id}|"+${layerObservation(id)});}catch(e){record("${id}|error:"+e.message);}`

if (process.argv[2] === 'prepare') {
  mkdirSync(game, { recursive: true })
  mkdirSync(resolve(game, 'savedata'), { recursive: true })
  for (const [name, bytes] of Object.entries(files)) writeFileSync(resolve(game, name), bytes)
  const startup = Buffer.from('\ufeff' + [
    'System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;',
    'var nativeTransitionRows=[];function record(s){nativeTransitionRows.add(s);nativeTransitionRows.save("native-events.txt");}',
    'record("start");System.exceptionHandler=function(e){record("fatal|"+e.message);System.exit();return true;};',
    transitionOptionsSource,
    ...transitionOptionCases.map(({ id }) => `record("${id}|"+transitionOptionRun("${id}"));`),
    'transitionOptionClose();',
    layerGammaSource,
    ...layerGammaCases.map(({ id }) => `record("${id}|"+layerGammaRun("${id}"));`),
    'layerGammaClose();',
    nativeDebugSource,
    'try{Debug.logLocation=Storages.extractStoragePath(Storages.getPlacedPath("startup.tjs"));Debug.startLogToFile(true);}catch(e){record("file-log-error|"+e.message);}',
    layerOrderSource,
    ...layerOrderCases.map(observeLayer),
    'layerOrderClose();',
    thumbnailStretchSource,
    ...thumbnailStretchCases.map(({ id }) => `try{record("${id}|"+thumbnailStretchRun("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    'thumbnailStretchClose();',
    layerAlphaSource,
    ...layerAlphaRows.map(({ id }) => `try{record("${id}|"+layerAlphaRun("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    'layerAlphaClose();',
    sharedImageSource,
    ...sharedImageCases.map(({ id }) => `try{record("${id}|"+sharedImageRun("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    spriteSamplingSource,
    ...spriteSamplingCases.map(({ id }) => `try{record("${id}|"+spriteSamplingRun("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    'spriteSamplingClose();',
    layerInputBooleanSource,
    ...layerInputBooleanCases.map(({ id }) => `try{record("${id}|"+layerInputBooleanObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    layerPaintSource,
    ...layerPaintCases.map(({ id }) => `try{record("${id}|"+layerPaintObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    closedVideoColorSource,
    'var colorProbeWindow=new Window(),colorProbeMovie=new VideoOverlay(colorProbeWindow);',
    ...closedVideoColorCases.map(({ id, name }) => `try{record("${id}|"+observeClosedVideoControl(colorProbeMovie,"${name}"));}catch(e){record("${id}|error:"+e.message);}`),
    'invalidate colorProbeMovie;invalidate colorProbeWindow;',
    layerDefaultFontSource,
    'Scripts.execStorage("default-font-platform.tjs");',
    ...layerDefaultFontCases.map(({ id }) => `try{record("${id}|"+layerDefaultFontObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    '[defaultFontObservedCodes].save("default-font-observed.txt");',
    textMetricSource,
    ...textMetricCases.map(({ id }) => `try{record("${id}|"+textMetricObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    mappedTextSource,
    ...mappedTextCases.map((row) => `try{record("${row.id}|"+mappedTextObserve("${row.id}",${row.face},${row.opacity},${row.hold},${'shadow' in row ? row.shadow : 'void'},${'level' in row ? row.level : 'void'}));}catch(e){record("${row.id}|error:"+e.message);}`),
    fontMappingHeightSource,
    ...fontMappingHeightCases.map(({ id }) => `try{record("${id}|"+fontMappingHeightObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    layerFocusSource,
    ...layerFocusCases.map(({ id }) => `try{record("${id}|"+layerFocusObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    layerColorOpacitySource,
    ...layerColorOpacityCases.map(({ id }) => `try{record("${id}|"+layerColorOpacityObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    windowOptionSource,
    ...windowOptionCases.map(({ id }) => `try{record("${id}|"+windowOptionObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    imageAdaptiveSource,
    ...imageAdaptiveCases.map(({ id }) => `try{record("${id}|"+imageAdaptiveObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    transitionEventsSource,
    ...transitionEventCases.map(({ id }) => `try{record("${id}|"+transitionEventObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    layerTransferSource,
    ...layerTransferCases.map(observeLayer),
    'layerTransferClose();',
    // The conversion-message changes belong after the prior layer journals.
    videoActionSource,
    ...videoActionCases.map(({ id }) =>
      `try{record("${id}|"+movieActionObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    videoArgumentSource,
    'var bindingWin=new Window(),bindingRoot=new Layer(bindingWin,null),bindingMovie=new VideoOverlay(bindingWin);',
    ...videoArgumentCases.map(({ id, prefix }) =>
      `try{record("${id}|"+closedMovieArguments(bindingMovie,bindingWin,bindingRoot,"${prefix}"));}catch(e){record("${id}|error:"+e.message);}`),
    'invalidate bindingMovie;invalidate bindingRoot;invalidate bindingWin;',
    titleSource,
    ...titleCases.map(({ id, phase }) =>
      `try{record("${id}|"+titleObserve(${phase}));}catch(e){record("${id}|error:"+e.message);}`),
    classContextSource,
    ...classContextCases.map(({ id, name }) =>
      `try{record("${id}|"+classContextObserve(global.${name}));}catch(e){record("${id}|error:"+e.message);}`),
    ...nativeDebugCases.map(({ id }) =>
      `try{record("${id}|"+debugNativeObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    layerPixelSource,
    ...layerPixelCases.map(({ id }) =>
      `try{record("${id}|"+pixelObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    layerHitSource,
    ...layerHitCases.map(({ id }) =>
      `try{record("${id}|"+choiceHitObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    fontMethodSource,
    ...fontMethodCases.map(({ id }) =>
      `try{record("${id}|"+chapterFontObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    layerControlSource,
    ...layerControlCases.map(({ id }) =>
      `try{record("${id}|"+chapterControlObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    systemGraphicsSource,
    ...systemGraphicsCases.map(({ id }) =>
      `try{record("${id}|"+${graphicsObservation(id)});}catch(e){record("${id}|error:"+e.message);}`),
    systemLaunchSource,
    ...systemLaunchCases.map(({ id }) =>
      `try{record("${id}|"+systemLaunchObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    imageRecoverySource,
    ...imageRecoveryCases.map(({ id }) =>
      `try{record("${id}|"+imageRecoveryObserve("${id}"));}catch(e){record("${id}|error:"+e.message);}`),
    'record("done");System.exit();',
  ].join('\n'), 'utf16le')
  writeFileSync(resolve(game, 'startup.tjs'), startup)
  save('inputs.json', {
    commit: process.env.GITHUB_SHA, startupSha256: sha(startup),
    helperSha256: sha(readFileSync('tests/helpers/transition-options.ts')),
    gammaHelperSha256: sha(readFileSync('tests/helpers/layer-gamma.ts')),
    systemGraphicsSha256: sha(readFileSync('tests/helpers/system-graphics.ts')),
    transferHelperSha256: sha(readFileSync('tests/helpers/layer-transfers.ts')),
    pixelHelperSha256: sha(readFileSync('tests/helpers/layer-pixels.ts')),
    hitHelperSha256: sha(readFileSync('tests/helpers/layer-hit.ts')),
    orderHelperSha256: sha(readFileSync('tests/helpers/layer-order.ts')),
    journalHelperSha256: sha(readFileSync('tests/helpers/layer-journal.ts')),
    thumbnailHelperSha256: sha(readFileSync('tests/helpers/thumbnail-stretch.ts')),
    sharedImageHelperSha256: sha(readFileSync('tests/helpers/layer-image-sharing.ts')),
    alphaRowHelperSha256: sha(readFileSync('tests/helpers/layer-alpha-rows.ts')),
    spriteHelperSha256: sha(readFileSync('tests/helpers/sprite-sampling.ts')),
    layerInputBooleanHelperSha256: sha(readFileSync('tests/helpers/layer-input-booleans.ts')),
    layerPaintHelperSha256: sha(readFileSync('tests/helpers/layer-paint-switches.ts')),
    videoColorHelperSha256: sha(readFileSync('tests/helpers/video-colors.ts')),
    videoArgumentHelperSha256: sha(readFileSync('tests/helpers/video-arguments.ts')),
    defaultFontHelperSha256: sha(readFileSync('tests/helpers/layer-default-font.ts')),
    textMetricHelperSha256: sha(readFileSync('tests/helpers/text-metric-cache.ts')),
    mappedTextHelperSha256: sha(readFileSync('tests/helpers/mapped-text.ts')),
    titleHelperSha256: sha(readFileSync('tests/helpers/title-shadow.ts')),
    classContextHelperSha256: sha(readFileSync('tests/helpers/native-class-context.ts')),
    nativeDebugHelperSha256: sha(readFileSync('tests/helpers/native-debug.ts')),
    systemLaunchHelperSha256: sha(readFileSync('tests/helpers/system-launch.ts')),
    fontMappingHeightHelperSha256: sha(readFileSync('tests/helpers/font-mapping-height.ts')),
    fontMethodHelperSha256: sha(readFileSync('tests/helpers/font-methods.ts')),
    layerControlHelperSha256: sha(readFileSync('tests/helpers/layer-controls.ts')),
    layerFocusHelperSha256: sha(readFileSync('tests/helpers/layer-focus-result.ts')),
    colorOpacityHelperSha256: sha(readFileSync('tests/helpers/layer-color-opacity.ts')),
    windowOptionHelperSha256: sha(readFileSync('tests/helpers/window-option-booleans.ts')),
    adaptiveImageHelperSha256: sha(readFileSync('tests/helpers/image-adaptive-key.ts')),
    recoveryImageHelperSha256: sha(readFileSync('tests/helpers/image-recovery.ts')),
    transitionEventsHelperSha256: sha(readFileSync('tests/helpers/transition-events.ts')),
    cases,
    files: Object.entries(files).map(([name, bytes]) => ({ name, bytes: bytes.length, sha256: sha(bytes) })),
    scope: 'Original transitions including layer exchange and notification suppression under public System.eventDisabled, gamma, layer order, hit targets, thumbnail resampling, alpha rows, shared images, transformed sprites, Layer booleans, closed video color controls and binding errors, default Layer font, bitmap-owned text metrics, signed font mapping identity, ordinary focus results, colorRect opacity by drawing face, Window option conversions, Layer transfer arguments and warnings, pixel receivers, discarded results, clip boundaries and drawing after a failed mask load.',
  })
} else if (process.argv[2] === 'compare') {
  mkdirSync(output, { recursive: true })
  const evidenceErrors: string[] = []
  const loadJson = (name: string): Record<string, unknown> | undefined => {
    const path = resolve(output, name)
    try { return JSON.parse(readFileSync(path, 'utf8').replace(/^\ufeff/, '')) as Record<string, unknown> }
    catch (error) { evidenceErrors.push(`${name}: ${String(error)}`); return undefined }
  }
  const manifest = loadJson('inputs.json'), sdk = loadJson('sdk-process.json')
  if (manifest?.commit !== process.env.GITHUB_SHA) evidenceErrors.push('Input commit differs from this checkout')
  if (sdk?.commit !== process.env.GITHUB_SHA) evidenceErrors.push('SDK process commit differs from this checkout')
  if (sdk?.run !== process.env.GITHUB_RUN_ID) evidenceErrors.push('SDK run differs from this checkout')
  if (JSON.stringify(manifest?.cases) !== JSON.stringify(cases)) evidenceErrors.push('Case manifest differs')
  const expectedFiles = Object.entries(files).map(([name, bytes]) => ({ name, bytes: bytes.length, sha256: sha(bytes) }))
  if (JSON.stringify(manifest?.files) !== JSON.stringify(expectedFiles)) evidenceErrors.push('Fixture hash manifest differs')
  for (const [name, expected] of [
    [resolve(game, 'startup.tjs'), manifest?.startupSha256],
    [resolve('tests/helpers/transition-options.ts'), manifest?.helperSha256],
    [resolve('tests/helpers/layer-gamma.ts'), manifest?.gammaHelperSha256],
    [resolve('tests/helpers/system-graphics.ts'), manifest?.systemGraphicsSha256],
    [resolve('tests/helpers/layer-transfers.ts'), manifest?.transferHelperSha256],
    [resolve('tests/helpers/layer-pixels.ts'), manifest?.pixelHelperSha256],
    [resolve('tests/helpers/layer-hit.ts'), manifest?.hitHelperSha256],
    [resolve('tests/helpers/layer-order.ts'), manifest?.orderHelperSha256],
    [resolve('tests/helpers/layer-journal.ts'), manifest?.journalHelperSha256],
    [resolve('tests/helpers/thumbnail-stretch.ts'), manifest?.thumbnailHelperSha256],
    [resolve('tests/helpers/layer-image-sharing.ts'), manifest?.sharedImageHelperSha256],
    [resolve('tests/helpers/layer-alpha-rows.ts'), manifest?.alphaRowHelperSha256],
    [resolve('tests/helpers/sprite-sampling.ts'), manifest?.spriteHelperSha256],
    [resolve('tests/helpers/layer-input-booleans.ts'), manifest?.layerInputBooleanHelperSha256],
    [resolve('tests/helpers/layer-paint-switches.ts'), manifest?.layerPaintHelperSha256],
    [resolve('tests/helpers/video-colors.ts'), manifest?.videoColorHelperSha256],
    [resolve('tests/helpers/video-arguments.ts'), manifest?.videoArgumentHelperSha256],
    [resolve('tests/helpers/layer-default-font.ts'), manifest?.defaultFontHelperSha256],
    [resolve('tests/helpers/text-metric-cache.ts'), manifest?.textMetricHelperSha256],
    [resolve('tests/helpers/mapped-text.ts'), manifest?.mappedTextHelperSha256],
    [resolve('tests/helpers/title-shadow.ts'), manifest?.titleHelperSha256],
    [resolve('tests/helpers/native-class-context.ts'), manifest?.classContextHelperSha256],
    [resolve('tests/helpers/native-debug.ts'), manifest?.nativeDebugHelperSha256],
    [resolve('tests/helpers/system-launch.ts'), manifest?.systemLaunchHelperSha256],
    [resolve('tests/helpers/font-mapping-height.ts'), manifest?.fontMappingHeightHelperSha256],
    [resolve('tests/helpers/font-methods.ts'), manifest?.fontMethodHelperSha256],
    [resolve('tests/helpers/layer-controls.ts'), manifest?.layerControlHelperSha256],
    [resolve('tests/helpers/layer-focus-result.ts'), manifest?.layerFocusHelperSha256],
    [resolve('tests/helpers/layer-color-opacity.ts'), manifest?.colorOpacityHelperSha256],
    [resolve('tests/helpers/window-option-booleans.ts'), manifest?.windowOptionHelperSha256],
    [resolve('tests/helpers/image-adaptive-key.ts'), manifest?.adaptiveImageHelperSha256],
    [resolve('tests/helpers/image-recovery.ts'), manifest?.recoveryImageHelperSha256],
    [resolve('tests/helpers/transition-events.ts'), manifest?.transitionEventsHelperSha256],
  ] as const) {
    if (!existsSync(name) || sha(readFileSync(name)) !== expected) evidenceErrors.push(`${name}: source hash differs or is missing`)
  }
  for (const [name, bytes] of Object.entries(files)) {
    const path = resolve(game, name)
    if (!existsSync(path) || !readFileSync(path).equals(Buffer.from(bytes))) evidenceErrors.push(`${name}: fixture bytes differ or are missing`)
  }
  const fontPlatform = sdk?.defaultFontPlatform as { codePage?: number; faceCodes?: string; sourceBytes?: number[]; scriptSha256?: string } | undefined,
    fontScript = resolve(game, 'default-font-platform.tjs'), fontObservation = resolve(game, 'default-font-observed.txt')
  let observedFontCodes: string | undefined
  if (!fontPlatform || !Number.isInteger(fontPlatform.codePage) || !fontPlatform.faceCodes || !/^\d+(?:,\d+)*$/.test(fontPlatform.faceCodes) ||
      JSON.stringify(fontPlatform.sourceBytes) !== '[130,108,130,114,32,130,111,131,83,131,86,131,98,131,78]')
    evidenceErrors.push('Missing actual Windows ACP/default-font source bytes')
  if (!existsSync(fontScript) || sha(readFileSync(fontScript)) !== fontPlatform?.scriptSha256)
    evidenceErrors.push('Default-font platform input hash differs or is missing')
  else if (!readFileSync(fontScript).equals(Buffer.from('\ufeffglobal.defaultFontExpectedCodes="' + fontPlatform?.faceCodes + '";', 'utf16le')))
    evidenceErrors.push('Default-font platform script differs from its ACP code-unit expectation')
  if (existsSync(fontObservation)) {
    observedFontCodes = readFileSync(fontObservation).toString('utf16le').replace(/^\ufeff/, '').trim()
    if (observedFontCodes !== fontPlatform?.faceCodes) evidenceErrors.push('Default-font face differs from the original narrow literal decoded by actual ACP')
  } else evidenceErrors.push('Missing default-font face observation')
  const path = resolve(game, 'native-events.txt'), raw = existsSync(path) ? readFileSync(path) : Buffer.alloc(0)
  const logPath = resolve(game, 'krkr.console.log')
  const log = existsSync(logPath) ? readFileSync(logPath) : Buffer.alloc(0)
  const lines = raw.toString(raw[0] === 255 && raw[1] === 254 ? 'utf16le' : 'utf8')
    .replace(/^\ufeff/, '').trimEnd().split(/\r?\n/)
  const results = cases.map(({ id, expected }) => {
    const recorded = lines.filter((line) => line.startsWith(id + '|')).map((line) => line.slice(id.length + 1))
    const journal = layerJournalIds.includes(id) ? layerJournal(log, id, recorded[0] ?? '')
      : id === 'window-options-screen-mode' ? fullscreenJournal(log, recorded[0] ?? '')
      : id.startsWith('system-touch-') ? graphicsJournal(log, id, recorded[0] ?? '') : undefined
    const observed = !journal ? recorded : journal.observed === undefined ? [] : [journal.observed]
    return { id, expected, recorded, journal, observed,
      arguments: observed.length === 1 ? argumentObservations(id, expected, observed[0]) : undefined,
      matched: recorded.length === 1 && observed.length === 1 && observed[0] === expected }
  })
  const sequenceMatches = lines.length === results.length + 2 && lines[0] === 'start' && lines.at(-1) === 'done' &&
    results.every((row, index) => row.matched && lines[index + 1] === row.id + '|' + row.recorded[0])
  const complete = evidenceErrors.length === 0 && sdk?.state === 'observed' && sdk.exitCode === 0 &&
    sdk.timedOut === false && sequenceMatches && results.every((row) => row.matched)
  save('comparison.json', {
    commit: process.env.GITHUB_SHA, planned: cases.length, reported: results.filter((row) => row.observed.length > 0).length,
    transitionOptions: { planned: transitionOptionCases.length,
      matched: results.slice(0, transitionOptionCases.length).filter((row) => row.matched).length },
    gamma: { planned: layerGammaCases.length,
      matched: results.slice(transitionOptionCases.length, transitionOptionCases.length + layerGammaCases.length).filter((row) => row.matched).length },
    layerTransfers: { planned: layerTransferCases.length,
      matched: results.filter((row) => layerTransferCases.some(({ id }) => id === row.id) && row.matched).length },
    systemGraphics: { planned: systemGraphicsCases.length,
      matched: results.filter(row => systemGraphicsCases.some(({ id }) => id === row.id) && row.matched).length },
    layerPixels: { planned: layerPixelCases.length,
      matched: results.filter(row => layerPixelCases.some(({ id }) => id === row.id) && row.matched).length },
    layerHits: { planned: layerHitCases.length,
      matched: results.filter(row => layerHitCases.some(({ id }) => id === row.id) && row.matched).length },
    layerOrder: { planned: layerOrderCases.length,
      matched: results.filter((row) => row.id.startsWith('order-') && row.matched).length },
    thumbnail: { planned: thumbnailStretchCases.length,
      matched: results.filter((row) => thumbnailStretchCases.some(({ id }) => id === row.id) && row.matched).length },
    sharedImages: { planned: sharedImageCases.length, matched: results.filter((row) => row.id.startsWith('shared-') && row.matched).length },
    alphaRows: { planned: layerAlphaRows.length,
      matched: results.filter((row) => layerAlphaRows.some(({ id }) => id === row.id) && row.matched).length },
    sprites: { planned: spriteSamplingCases.length,
      matched: results.filter((row) => row.id.startsWith('sprite-') && row.matched).length },
    inputBooleans: { planned: layerInputBooleanCases.length,
      matched: results.filter((row) => row.id.startsWith('layer-bool-') && row.matched).length },
    paintBooleans: { planned: layerPaintCases.length,
      matched: results.filter((row) => row.id.startsWith('paint-bool-') && row.matched).length },
    closedVideoColors: { planned: closedVideoColorCases.length,
      matched: results.filter((row) => row.id.startsWith('closed-video-') && row.matched).length },
    videoArguments: { planned: videoArgumentCases.length,
      matched: results.filter((row) => row.id.startsWith('video-arguments-') && row.matched).length },
    videoActions: { planned: videoActionCases.length,
      matched: results.filter((row) => videoActionCases.some(test => test.id === row.id) && row.matched).length },
    defaultFont: { planned: layerDefaultFontCases.length,
      matched: results.filter((row) => row.id.startsWith('default-font-') && row.matched).length,
      platform: fontPlatform, observedFaceCodes: observedFontCodes },
    textMetrics: { planned: textMetricCases.length,
      matched: results.filter((row) => row.id.startsWith('text-metric-') && row.matched).length },
    mappedText: { planned: mappedTextCases.length,
      matched: results.filter((row) => row.id.startsWith('mapped-') && row.matched).length,
      scope: 'Authored 65-level TFT ink, stock Win32 full-opacity MMX colormap and scalar opacity/shadow controls; logical RGBA is compared independently of installed font outlines.' },
    titleShadow: { planned: titleCases.length,
      matched: results.filter(row => row.id.startsWith('title-shadow-') && row.matched).length },
    classContext: { planned: classContextCases.length,
      matched: results.filter(row => row.id.startsWith('class-context-') && row.matched).length },
    debugClass: { planned: nativeDebugCases.length,
      matched: results.filter(row => row.id.startsWith('debug-native-') && row.matched).length },
    systemLaunch: { planned: systemLaunchCases.length,
      matched: results.filter(row => row.id.startsWith('system-launch-') && row.matched).length },
    fontMethods: { planned: fontMethodCases.length,
      matched: results.filter(row => row.id.startsWith('font-method-') && row.matched).length },
    layerControls: { planned: layerControlCases.length,
      matched: results.filter(row => layerControlCases.some(({ id }) => id === row.id) && row.matched).length },
    fontMappingHeight: { planned: fontMappingHeightCases.length,
      matched: results.filter((row) => fontMappingHeightCases.some(({ id }) => id === row.id) && row.matched).length },
    focusResults: { planned: layerFocusCases.length,
      matched: results.filter((row) => layerFocusCases.some(({ id }) => id === row.id) && row.matched).length },
    colorOpacity: { planned: layerColorOpacityCases.length,
      matched: results.filter((row) => layerColorOpacityCases.some(({ id }) => id === row.id) && row.matched).length },
    windowOptions: { planned: windowOptionCases.length,
      matched: results.filter((row) => windowOptionCases.some(({ id }) => id === row.id) && row.matched).length },
    adaptiveImages: { planned: imageAdaptiveCases.length,
      matched: results.filter((row) => imageAdaptiveCases.some(({ id }) => id === row.id) && row.matched).length },
    imageRecovery: { planned: imageRecoveryCases.length,
      matched: results.filter((row) => imageRecoveryCases.some(({ id }) => id === row.id) && row.matched).length },
    complete, sequenceMatches, evidenceErrors, sdkState: sdk?.state ?? 'unreported',
    sdkExitCode: sdk?.exitCode ?? null, sdkTimedOut: sdk?.timedOut ?? null, results, lines,
    observationSha256: sha(raw), consoleSha256: sha(log), run: sdk?.run,
    scope: 'Stock SDK option reads, gamma, hit targets, resampling, alpha rows, shared images, transformed sprite pixels, Layer booleans, unopened VideoOverlay color controls, arguments and native object checks, default font properties, bitmap-owned text metrics, ordinary focus results, face-specific colorRect opacity, Window option conversions, Layer transfer arguments and warnings, pixel receivers, discarded results, clip boundaries and drawing after a failed mask load. Default face is checked against the actual Windows ACP. Web rendering and input hints are recorded separately.',
  })
  assert(complete, 'Original transition option observations differ or are incomplete')
} else throw new Error('Expected prepare or compare')
