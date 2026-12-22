import { readFile } from 'node:fs/promises'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { createHash } from 'node:crypto'
import { test, expect } from '../helpers/library-browser.ts'
import { discBootInput, discReleaseInput, localizedDiscRelease, nestedBootDiscInput, nestedBootEntry } from '../helpers/disc-boot.ts'
import { discStoryMenu } from '../helpers/disc-story.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { aiffReference } from '../helpers/cdda-aiff.ts'
import { flacReference } from '../helpers/cdda-flac.ts'
import { damagedMetadataGameDisc, udfGameDisc, udfMetadataGameDisc, udfSparableGameDisc } from '../helpers/udf-game-discs.ts'
import { cloneCdDiscInput, scrambledCloneCdDiscInput } from '../helpers/clone-cd-game.ts'
import { oemGameDiscInput } from '../helpers/oem-game-disc.ts'
import { discSessions } from '../helpers/disc-sessions.ts'
import { singleTrackRelease } from '../helpers/single-track.ts'
import { neroGameInput } from '../helpers/nero-game.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { attachPhaseCapture, beginPhaseCapture, closePhaseCapture, endPhaseCapture,
  observeNativePhaseMixer, openPhaseCapture, phaseMetrics } from '../helpers/web-phase-vocoder.ts'

function bootDiscWithMusic(name: string, cueType: string, mimeType: string, bytes: Uint8Array) {
  const disc = discBootInput(false),
    cue = 'FILE "boot-source.iso" BINARY\n TRACK 01 MODE1/2048\n INDEX 01 00:00:00\n' +
      `FILE "${name}" ${cueType}\n TRACK 02 AUDIO\n INDEX 01 00:00:00\n`
  return { manifest: disc.manifest, files: [
    { name: 'game.cue', mimeType: 'text/plain', buffer: Buffer.from(cue) }, ...disc.files,
    { name, mimeType, buffer: Buffer.from(bytes) },
  ] }
}

function patchedDisc(binary: boolean) {
  const game = binary ? discReleaseInput(true) : discBootInput(false)
  const menu = '[eval exp="f.discEdition=Scripts.evalStorage(\'edition-id.tjs\')"]\n' +
    discStoryMenu.replace('Open the story disc', 'Open the translated story')
  const patch = xp3Fixture({ 'first.ks': Buffer.from('\ufeff' + menu, 'utf16le'),
    'edition-id.tjs': '"translated"' }, { compressed: true }).bytes
  const update = binary ? { name: 'Update.zip', mimeType: 'application/zip', buffer: distributionZip([
    member('中文/patch2.xp3.002', patch.subarray(9)), member('中文/patch2.xp3.001', patch.subarray(0, 9)),
    member('other/patch2.xp3', 'unselected'), member('startup.tjs', 'throw "wrong game";'),
  ]) } : { name: 'PATCH.xp3', mimeType: 'application/octet-stream', buffer: patch }
  return { ...game, files: [...game.files, update] }
}

const editions = [
  { kind: 'track', binary: false, label: 'single Mode 1 BIN without a sheet', suffix: ' BIN',
    names: ['Story.BIN'], open: () => singleTrackRelease(false) },
  { kind: 'track-zip', binary: true, label: 'ZIP with a single Mode 2 IMG and pregap', suffix: ' IMG',
    names: ['Disc.zip'], open: () => singleTrackRelease(true) },
  { kind: 'udf-file', binary: false, label: 'standalone UDF file', suffix: ' UDF file',
    names: ['Story.udf'], open: () => {
      const game = udfGameDisc(false)
      return { ...game, files: [{ ...game.files[0]!, name: 'Story.udf' }] }
    } },
  { kind: 'session-ccd', binary: false, label: 'appended CloneCD chapter reusing the first XP3', suffix: ' appended CCD',
    names: ['Append.ccd', 'Append.img'], open: () => discSessions(false, 'CCD') },
  { kind: 'session-zip', binary: true, label: 'CD Extra Nero game after the music session in ZIP', suffix: ' CD Extra',
    names: ['Sessions.zip'], open: () => discSessions(true, 'ETN2', true) },
  { kind: 'patched-disc', binary: false, label: 'ISO with a replacement XP3', suffix: ' patched ISO',
    names: ['boot-source.iso', 'PATCH.xp3'], open: () => patchedDisc(false) },
  { kind: 'patched-zip', binary: true, label: 'CUE in a split release with a split patch2', suffix: ' patched CUE',
    names: ['StoryBytecode.zip.003', 'StoryBytecode.zip.002', 'StoryBytecode.zip.001', 'Update.zip'], open: () => patchedDisc(true) },
  ...[false, true].flatMap((binary) => [
    { kind: 'disc', binary, label: binary ? 'CUE+ISO bytecode' : 'ISO-only source', suffix: '',
      names: binary ? ['boot.cue', 'boot-bytecode.iso'] : ['boot-source.iso'], open: () => discBootInput(binary) },
    { kind: 'zip', binary, label: 'ZIP release ' + (binary ? 'CUE+ISO bytecode' : 'ISO-only source'), suffix: ' ZIP',
      names: binary ? ['StoryBytecode.zip.003', 'StoryBytecode.zip.002', 'StoryBytecode.zip.001', 'Readme.txt'] : ['StorySource.zip'],
      open: () => discReleaseInput(binary) },
    { kind: 'localized-zip', binary, label: binary ? 'Windows-949 CUE' : 'Windows-1251 CUE', suffix: ' localized ZIP',
      names: ['Release.zip'], open: () => localizedDiscRelease(binary) },
    { kind: 'udf', binary, label: binary ? 'UDF 2.01 bytecode' : 'UDF 1.02 source', suffix: ' UDF',
      names: [binary ? 'boot-udf201-bytecode.iso' : 'boot-udf102-source.iso'], open: () => udfGameDisc(binary) },
    { kind: binary ? 'nero-zip' : 'nero', binary, label: binary ? 'Nero ETNF bytecode in ZIP' : 'Nero DAOX mixed-mode source', suffix: ' NRG',
      names: binary ? ['release.zip'] : ['Story.nrg'], open: () => neroGameInput(binary) },
  ]),
  { kind: 'nested', binary: false, label: 'Joliet game with a nested startup script', suffix: ' nested',
    names: ['boot-nested.iso'], open: nestedBootDiscInput },
  { kind: 'aifc', binary: false, label: 'CUE with an AIFF-C audio track', suffix: ' AIFF-C',
    names: ['game.cue', 'boot-source.iso', 'Music.AIFC'],
    open: () => bootDiscWithMusic('Music.AIFC', 'AIFF', 'audio/aiff', aiffReference().files.get('disc-alaw.aifc')!) },
  { kind: 'flac', binary: false, label: 'CUE with a FLAC audio track', suffix: ' FLAC',
    names: ['game.cue', 'boot-source.iso', 'Score.FLAC'],
    open: () => bootDiscWithMusic('Score.FLAC', 'WAVE', 'audio/flac', flacReference().files.get('second.flac')!) },
  { kind: 'udf-sparable', binary: false, label: 'UDF 2.01 sparable source', suffix: ' UDF sparable',
    names: ['boot-udf201-sparable-source.iso'], open: udfSparableGameDisc },
  { kind: 'udf-metadata', binary: false, label: 'UDF 2.50 metadata source', suffix: ' UDF metadata',
    names: ['boot-udf250-metadata-source.iso'], open: () => udfMetadataGameDisc(false) },
  { kind: 'udf-bridge', binary: false, label: 'UDF 2.50 bridge source', suffix: ' UDF bridge',
    names: ['boot-udf250-bridge-source.iso'], open: () => udfMetadataGameDisc(true) },
  { kind: 'udf-damaged', binary: false, label: 'UDF with damaged root and mirror file set', suffix: ' UDF recovered',
    names: ['boot-udf250-metadata-source.iso'], open: () => damagedMetadataGameDisc(false) },
  { kind: 'udf-damaged-bridge', binary: false, label: 'UDF bridge with damaged file set and mirror root', suffix: ' UDF bridge recovered',
    names: ['boot-udf250-bridge-source.iso'], open: () => damagedMetadataGameDisc(true) },
  { kind: 'ccd', binary: false, label: 'CloneCD mixed-mode source', suffix: ' CCD',
    names: ['boot-clonecd-source.ccd', 'boot-clonecd-source.img'], open: cloneCdDiscInput },
  { kind: 'ccd', binary: false, label: 'CloneCD scrambled data and CD audio', suffix: ' scrambled CCD',
    names: ['boot-clonecd-source.ccd', 'boot-clonecd-source.img'], open: scrambledCloneCdDiscInput },
  { kind: 'oem', binary: false, label: 'CP932 primary ISO source', suffix: ' OEM',
    names: ['boot-oem932-source.iso'], open: oemGameDiscInput },
]

for (const backend of ['asyncify', 'jspi']) for (const edition of editions) {
  const { binary, kind } = edition, localized = kind === 'localized-zip', nero = kind === 'nero' || kind === 'nero-zip',
    multi = kind === 'session-ccd' || kind === 'session-zip', track = kind === 'track' || kind === 'track-zip',
    patch = kind === 'patched-zip' ? 'Update.zip>中文/patch2.xp3' : kind === 'patched-disc' ? 'PATCH.xp3' : '',
    packaged = kind === 'zip' || kind === 'patched-zip' || localized || kind === 'nero-zip' || kind === 'session-zip' || kind === 'track-zip',
    udf = kind.startsWith('udf'), oem = kind === 'oem'
  test(`${backend}/${edition.label}: importing the complete disc boots original KAG and restores its chapter after library refresh`, async ({ page }, info) => {
    test.setTimeout(180000)
    const input = edition.open(),
      files = kind === 'zip' && binary ? [...input.files,
        { name: 'Readme.txt', mimeType: 'text/plain', buffer: Buffer.from('Boot the release from Media/boot.cue.') }] : input.files,
      drive = packaged ? 'G' : 'D', medium = `file://./${drive.toLowerCase()}/`,
      gameDirectory = oem ? '表game/' : 'discgame/',
      workingDirectory = medium + gameDirectory + (kind === 'nested' ? 'data/' : 'data.xp3>'),
      startup = workingDirectory + (kind === 'nested' ? 'scenario/engine.xp3>startup.tjs' : 'startup.tjs'),
      localizedCue = 'Release.zip>Media/' + (binary ? 'Диск.cue' : '한글.cue'),
      mapping = kind === 'track-zip' ? 'G=Disc.zip>Media/Story.IMG' :
        kind === 'session-zip' ? 'G=Sessions.zip>Append.nrg' : nero && packaged ? 'G=release.zip>Story.nrg' : localized ? 'G=' + localizedCue
        : packaged ? (binary ? 'G=Media/boot.cue' : 'G=StorySource.zip>Media/boot-source.iso') : '',
      launcher = kind === 'track-zip' ? 'Disc.zip>Media/Story.IMG' :
        kind === 'session-zip' ? 'Sessions.zip>Append.nrg' : nero && packaged ? 'release.zip>Story.nrg' : localized ? localizedCue
        : packaged && binary ? 'Media/boot.cue' : '',
      errors: string[] = [], observations: unknown[] = [], failures: unknown[] = [],
      title = `Boot disc ${backend} ${binary}${edition.suffix}`, canvas = page.locator('#stage canvas[data-window-id]'),
      item = page.locator('.library-game').filter({ has: page.getByRole('heading', { name: title, exact: true }) }),
      { read, clickLink } = kagGameControls(page, observations)
    page.on('pageerror', (error) => errors.push(error.message))
    if (localized || multi) await observeNativePhaseMixer(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const ready = async (stage: 'initial' | 'reopened') => {
      await expect(page.getByText(`story-disc-ready:${drive}:/|Moon disc scene|81`, { exact: true })).toBeVisible({ timeout: 45000 })
      const leave = page.locator('.leave-fullscreen')
      if (await leave.isVisible()) await leave.click()
      await expect.poll(() => read('discState()')).toBe('*choice|2|0|0')
      expect(await read('discBootPaths()')).toBe([
        medium + gameDirectory, workingDirectory, 'game://./savedata/',
        startup, medium + gameDirectory + (kind === 'patched-zip' ? 'patch2.xp3' : 'patch.xp3') + '>first.ks', medium + gameDirectory,
      ].join('|'))
      if (kind.startsWith('udf-damaged') || kind === 'udf-file' || track) {
        const label = await read('Storages.searchCD("KRKR_STORY")')
        const chapter = await read(`Scripts.evalStorage("${drive}:/Routes/開幕.tjs")`)
        observations.push({ stage, label, chapter })
        expect(label).toBe(drive)
        expect(chapter).toBe('42')
      }
      if (patch) {
        expect(await read('f.discEdition')).toBe('translated')
        const imported = 'game://./' + patch.split('>')[0]
        expect(await read('Storages.getPlacedPath("' + imported + '")')).not.toBe(imported)
        await expect(page.locator('#project-status')).toContainText(patch)
      }
      if (kind === 'nested')
        expect(await read('Storages.getPlacedPath("scenario/boot.tjs")')).toBe(workingDirectory + nestedBootEntry)
      expect(await read('System.exeName+"|"+System.getArgument("-disc-edition")'))
        .toBe(medium + gameDirectory + 'story.exe|pressing')
      expect(await read('discBootMapPath')).toBe(medium + gameDirectory + 'msgmap.tjs')
      if (oem) expect(await read('discOemPaths()')).toBe(`${drive}|${medium}表/表.ks|42`)
      if (kind === 'aifc' || kind === 'flac' || nero) {
        await enableGameSound(page)
        expect(await read(`(function(){var music=new CDDASoundBuffer(null);music.open("${drive}:2");music.play();` +
          'var result=[music.status,music.totalTime,music.channels,music.bits].join("|");music.stop();invalidate music;return result;})()'))
          .toBe(nero ? 'play|4000|2|16' : kind === 'aifc' ? 'play|3000|2|16' : 'play|6001|2|32')
      }
      if (multi) {
        const selected = await read(`[Scripts.evalStorage(System.exePath+"Press.tjs"),
          int(Storages.isExistentStorage(System.exePath+"Inherited.tjs")),Storages.searchCD("KRKR_ORIGINAL")].join("|")`)
        observations.push({ stage, selected, drive })
        expect(selected).toBe(binary ? 'enhanced edition|0|' : 'appended chapter|1|')
      }
      if (localized || multi) {
        await enableGameSound(page)
        // Public script playback on the same drive that already supplied the
        // untouched KAG XP3. Keep the object owned by its real game Window.
        expect(await read(`(function(){global.discBootMusic=new CDDASoundBuffer(null);kag.add(global.discBootMusic);` +
          `global.discBootMusic.open("${drive}:${multi && binary ? 1 : 2}");global.discBootMusic.volume=100000;` +
          'global.discBootMusic.looping=true;global.discBootMusic.play();' +
          'return [global.discBootMusic.status,global.discBootMusic.totalTime,global.discBootMusic.channels,global.discBootMusic.bits].join("|");})()'))
          .toBe('play|4000|2|16')
        // Attach only after real play has created the app's mixer. Observe its
        // output; do not provide replacement PCM or alter the playback clock.
        await openPhaseCapture(page)
        await beginPhaseCapture(page, .4)
        const recording = await endPhaseCapture(page), metrics = phaseMetrics(recording)
        await attachPhaseCapture(info, 'mixed-sector-music-' + stage, recording)
        observations.push({ mixedSectorPlayback: stage, drive, metrics })
        expect(metrics).toHaveLength(2)
        const tones = multi ? [[0, 441, .25], [1, 882, .5]] as const : [[0, 440, .25], [1, 660, .125]] as const
        for (const [channel, frequency, amplitude] of tones) {
          const measured = metrics[channel]!
          expect(measured.nonfinite).toBe(0)
          expect(measured.audibleSeconds).toBeGreaterThan(.38)
          expect(Math.abs(measured.spectrum.peakHz - frequency)).toBeLessThanOrEqual(3)
          if (multi) {
            // The recorded square wave loses some energy at resampled edges.
            expect(measured.rms).toBeGreaterThan(amplitude * .94)
            expect(measured.rms).toBeLessThanOrEqual(amplitude + .001)
          } else expect(Math.abs(measured.rms - amplitude / Math.SQRT2)).toBeLessThan(.002)
        }
        expect(await read('(function(){global.discBootMusic.stop();var status=global.discBootMusic.status;' +
          'kag.remove(global.discBootMusic);invalidate global.discBootMusic;global.discBootMusic=void;return status;})()')).toBe('stop')
        await closePhaseCapture(page)
      }
      expect(await read('Storages.getPlacedPath("game://./startup.tjs")')).not.toBe('game://./startup.tjs')
    }, chapter = async (progress: number, visits: number) => {
      await expect.poll(() => read('[discState(),discVisits,discRendered].join("|")'))
        .toBe(`*arrival|2|0|${progress}|${visits}|Moon disc scene ${progress}`)
      expect(await read(oem ? 'Storages.getPlacedPath("表.ks")' : 'Storages.getPlacedPath("story.ks")'))
        .toBe(medium + (oem ? '表/表.ks' : 'routes/story.ks'))
      expect(await read('kag.fore.base.getMainPixel(0,0)')).toBe(String(0x336699))
    }, stop = async () => {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(canvas).toHaveCount(0)
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
    }, backup = async () => {
      await page.locator('#save-format').selectOption('backup')
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export-saves').click()])
      expect(await download.failure()).toBeNull()
      const path = await download.path()
      if (!path) throw new Error('No disc-game save backup returned')
      const bytes = await readFile(path), saved = JSON.parse(bytes.toString()) as { gameId: string; files: Array<{ path: string; base64: string }> },
        slot = saved.files.find((file) => file.path === 'savedata/disc0.kdt')
      if (!slot) throw new Error('Original KAG slot 0 is absent')
      expect(saved.files.every((file) => !file.path.includes('://') && !file.path.includes(':'))).toBe(true)
      if (binary) {
        const script = saved.files.find((file) => file.path === 'savedata/story.cjs')
        expect(script).toBeDefined()
        expect(Buffer.from(script!.base64, 'base64').toString('ascii', 0, 4)).toBe('TJS2')
      }
      expect(typeof saved.gameId).toBe('string')
      expect(saved.gameId).not.toBe('')
      return { bytes, gameId: saved.gameId, slot: Buffer.from(slot.base64, 'base64') }
    }
    try {
      const auto = binary || packaged || udf || kind === 'ccd' || oem || nero || multi || !!patch
      if (auto) await page.locator('#project-mode').selectOption('auto')
      await expect(page.locator('#project-mode')).toHaveValue(auto ? 'auto' : 'collection')
      if (patch) await page.locator('#project-patches').fill(patch)
      if (kind === 'disc' && binary) await page.locator('#entry').fill('D:/DiscGame/data.xp3>startup.tjs')
      if (kind === 'nested') await page.locator('#entry').fill(nestedBootEntry)
      await page.locator('#cdda-discs').fill(mapping)
      if (oem) {
        await expect(page.locator('#disc-name-encoding')).toHaveValue('cp437')
        await page.locator('#disc-name-encoding').selectOption('shift_jis')
      }
      if (localized) {
        await page.locator('#zip-encoding').selectOption(binary ? 'windows-1251' : 'euc-kr')
        await page.locator('#cue-encoding').selectOption(binary ? 'euc-kr' : 'windows-1251')
        await expect(page.locator('#script-encoding')).toHaveValue('auto')
      }
      if (packaged) {
        await page.locator('#project-exe-directory').fill('')
        await page.locator('#project-executable').fill(launcher)
      }
      expect(files.map((file) => file.name)).toEqual(edition.names)
      observations.push({ kind, packaged, sparable: kind === 'udf-sparable', drive, mapping, launcher,
        ...('mixedSectors' in input ? { mixedSectors: input.mixedSectors } : {}),
        files: files.map((file) => ({ name: file.name, bytes: file.buffer.length,
          sha256: createHash('sha256').update(file.buffer).digest('hex') })) })
      const picker = page.locator('#files')
      // The application consumes and clears FileList in its change handler
      // so the player can select the same disc again. Observe the actual
      // selection during dispatch, while the filenames and bytes are present.
      const selection = await picker.evaluateHandle((node) => {
        const input = node as HTMLInputElement
        const selected: { name: string; size: number }[] = []
        input.addEventListener('change', () => {
          for (const file of input.files ?? []) selected.push({ name: file.name, size: file.size })
        }, { capture: true, once: true })
        return selected
      })
      try {
        await picker.setInputFiles(files)
        const selected = await selection.jsonValue()
        observations.push({ selected })
        expect(selected).toEqual(files.map((file) => ({ name: file.name, size: file.buffer.length })))
      } finally { await selection.dispose() }
      await ready('initial')
      if (nero || multi || patch || track || kind === 'udf-file') {
        // A running disc game uses the same public swap controls as a game
        // installed on a hard disk. Its startup binding remains persistent.
        await page.locator('#live-disc summary').click()
        await page.locator('#live-disc-drive').fill(drive)
        await page.locator('#eject-disc').click()
        await expect(page.locator('#live-disc-status')).toHaveText(`${drive} 盘已弹出。`)
        expect(await read('Storages.searchCD("KRKR_STORY")')).toBe('')
        const path = track || kind === 'udf-file' ? (packaged ? launcher : edition.names[0]!)
          : multi ? (packaged ? launcher : 'Append.ccd')
          : patch ? (packaged ? 'Media/boot.cue' : 'boot-source.iso')
          : packaged ? 'release.zip>Story.nrg' : 'Story.nrg'
        await page.locator('#live-disc-path').fill(path)
        await page.locator('#insert-disc').click()
        await expect(page.locator('#live-disc-status')).toHaveText(`${drive} 盘已换入 ${path}`)
        expect(await read('Storages.searchCD("KRKR_STORY")')).toBe(drive)
        expect(await read(`Scripts.evalStorage("${drive}:/Routes/開幕.tjs")`)).toBe('42')
        if (patch) expect(await read('int(Storages.isExistentStorage("edition-id.tjs"))')).toBe('0')
        await page.locator('#reset-disc').click()
        await expect(page.locator('#live-disc-status')).toHaveText(`${drive} 盘已恢复启动时的设置。`)
        expect(await read('Storages.searchCD("KRKR_STORY")')).toBe(drive)
        if (patch) expect(await read('Scripts.evalStorage("edition-id.tjs")')).toBe('translated')
        observations.push({ kind, liveSwap: path, ...(patch && { patch }), ...(nero && { neroLiveSwap: path }), restoredStartupDrive: drive })
        await page.locator('#live-disc summary').click()
      }
      await clickLink(0, '*enter'); await chapter(42, 1)
      await info.attach('disc-first-chapter', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await clickLink(0, '*save'); await chapter(42, 2)
      expect(await read('discSlot()')).toBe('42|*arrival')
      const before = await backup()
      expect(before.slot.toString('utf16le')).toContain('*arrival')
      await clickLink(1, '*change'); await chapter(99, 3)
      await page.locator('#library-title').fill(title); await page.locator('#save-library').click()
      await expect(item).toBeVisible(); await expect(page.locator('#cancel-library')).toBeHidden()
      await stop(); await page.reload()
      if (patch) {
        await expect(item).toContainText('外置补丁：' + patch)
        await page.locator('#project-mode').selectOption('auto')
        await page.locator('#project-patches').fill('Missing.zip')
      }
      if (localized) {
        const preferred = binary ? 'euc-kr' : 'windows-1251'
        const editor = item.getByLabel('无 BOM 的 CUE 文件编码'), save = item.getByRole('button', { name: '保存设置', exact: true })
        await item.locator('summary').click()
        await expect(editor).toHaveValue(preferred)
        for (const setting of ['auto', preferred]) {
          await editor.selectOption(setting)
          await save.click(); await expect(save).toBeEnabled()
          await page.reload(); await item.locator('summary').click()
          await expect(editor).toHaveValue(setting)
        }
        await item.locator('summary').click()
        await page.locator('#cue-encoding').selectOption('utf-8')
        await page.locator('#zip-encoding').selectOption('big5')
      }
      if (packaged) {
        // Reopening the saved game must use its recorded disc binding, rather
        // than the unrelated next-import settings left in the page form.
        await page.locator('#cdda-discs').fill('D=missing-next-import.iso')
      }
      if (oem) {
        // The saved project must retain the primary-directory encoding even
        // when the player chooses a different encoding for the next import.
        await page.locator('#disc-name-encoding').selectOption('cp437')
        await expect(page.locator('#disc-name-encoding')).toHaveValue('cp437')
        observations.push({ nextImportDiscEncoding: 'cp437', savedDiscEncoding: 'shift_jis' })
      }
      await item.getByRole('button', { name: '启动', exact: true }).click()
      await ready('reopened')
      const reopened = await backup()
      expect(reopened.gameId).toBe(before.gameId)
      expect(reopened.slot.equals(before.slot)).toBe(true)
      await clickLink(1, '*load'); await chapter(42, 1)
      expect(await read('discSlot()')).toBe('42|*arrival')
      await info.attach('disc-restored-chapter', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await info.attach('original-disc-bookmark', { body: before.slot, contentType: 'application/octet-stream' })
      observations.push({ gameId: before.gameId, originalSlotSha256: createHash('sha256').update(before.slot).digest('hex'), originalSlotBytes: before.slot.length })
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    for (const finish of [
      () => info.attach('disc-boot-input', { body: JSON.stringify({ ...input.manifest,
        ...('mixedSectors' in input ? { mixedSectors: input.mixedSectors } : {}) }, null, 2), contentType: 'application/json' }),
      () => info.attach('disc-boot-observations', { body: JSON.stringify({ observations, errors }), contentType: 'application/json' }),
      async () => info.attach('disc-boot-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }),
      ...(localized || multi ? [() => closePhaseCapture(page)] : []),
      stop,
    ]) try { await finish() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Original disc boot or cleanup failed', { cause: failures[0] })
  })
}
