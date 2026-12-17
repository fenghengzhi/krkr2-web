import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import type { VideoCommand } from '../../src/engine/ports/video.ts'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { readScript } from '../../src/backends/files/text-codecs.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { headless } from '../helpers/headless.ts'
import { launcherExpected, launcherFiles, launcherTraceSource } from '../helpers/launcher-map.ts'
import { launchExpected, launcherStory, sceneExpected } from '../helpers/launcher-story.ts'
import { LifetimeVideoBackend } from '../helpers/video-lifetime-backend.ts'
import { labelOrderFiles } from '../helpers/wave-label-order.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const game = { directory: 'game/', executableDirectory: '' }
const project = { directory: 'Release/data.xp3>', executableDirectory: 'Release/' }
const keepOpen = 'System.exitOnNoWindowStartup=false;'
for (const binary of [false, true]) {
  const mode = binary ? 'bytecode' : 'source'
  test(mode + ': launcher mapping, user delimiter, auto paths and project switch match the SDK control', async (t) => {
    const { session } = await headless({
      ...launcherFiles(), 'krkr.exe': 'launcher', 'krkr.cf': 'arcdelim=!\r\n', 'savedata/krkr.cfu': 'arcdelim=#more\r\n',
      'game/probe.tjs': launcherTraceSource,
      'game/startup.tjs': keepOpen + (binary
        ? 'Scripts.compileStorage("probe.tjs",System.dataPath+"probe.cjs",false,true,false);Scripts.execStorage(System.dataPath+"probe.cjs");'
        : 'Scripts.execStorage("probe.tjs");') + 'var traceResult=launcherTrace();',
    }, { project: game })
    t.after(() => session.stop())
    await session.start()
    assert.equal(await session.evaluate('traceResult'), launcherExpected)
    assert.equal(await session.evaluate('Storages.getFullPath("story.xp3#start.tjs")'), 'game://./game/story.xp3#start.tjs')
    assert.equal(await session.evaluate('Storages.getPlacedPath("story.xp3>start.tjs")'), '')
    assert.equal(await session.evaluate('Storages.isExistentStorage("story.xp3>start.tjs")'), '0')
    assert.equal(await session.evaluate(`(function(){
      var blocked=0;
      System.assignMessage("TVPCannotWriteToArchive","archive-locked");
      System.assignMessage("TVPCannotGetLocalName","no-local:%1");
      try{["bad"].save("story.xp3#start.tjs");}catch(e){if(e.message=="archive-locked")blocked++;}
      try{["bad"].saveStruct("story.xp3#end","b");}catch(e){if(e.message=="archive-locked")blocked++;}
      try{var path=Storages.getLocalName("story.xp3#end");}catch(e){if(e.message=="no-local:story.xp3#end")blocked++;}
      try{["bad"].save("story.xp3>start.tjs");}catch(e){blocked++;}
      return blocked+"|"+Scripts.evalStorage("story.xp3#start.tjs");})()`), '4|42')
    assert(!session.exportSaves().some(file => /[>#]/.test(file.path)))
  })

  test(mode + ': branch, short script name, image planes and serialized KAG bookmark survive reopening', async () => {
    const saveStore = new MemorySaveStore(), files = launcherStory(binary)
    for (const reopening of [false, true]) {
      const { session } = await headless(files, { project, saveStore })
      try {
        await session.start()
        assert.equal(await session.evaluate('launchState()'), launchExpected)
        if (reopening) {
          assert.equal(await session.evaluate('routeAction(3)'), sceneExpected('east'))
        } else {
          assert.equal(await session.evaluate('routeAction(0)'), sceneExpected('east'))
          assert.equal(await session.evaluate('routeAction(1)'), sceneExpected('east'))
          assert.equal(await session.evaluate('routeAction(2)'), sceneExpected('west'))
          assert.equal(await session.evaluate(`(function(){
            System.assignMessage("TVPCannotOpenStorage","missing:%1");
            try{sprite.loadImages(System.exePath+"routes.xp3#absent.png");}
            catch(e){return e.message;}return "no error";})()`), 'missing:game://./Release/routes.xp3#absent.png')
        }
        const saved = session.exportSaves()
        assert(saved.some(file => file.path === 'Release/savedata/route.kdt'))
        if (binary) assert.equal(Buffer.from(saved.find(file => file.path === 'Release/savedata/play.cjs')!.bytes).toString('ascii', 0, 4), 'TJS2')
      } finally { await session.stop() }
      assert.equal(session.snapshot().handles, 0)
    }
  })
}

test('host delimiter wins and stays private while another project uses literal # and default >', async (t) => {
  const files = { 'Story.exe': 'launcher', 'Story.cf': 'arcdelim=#', 'game/startup.tjs': keepOpen,
    'game/story.xp3': xp3Fixture({ 'route.tjs': '7' }).bytes, 'game/story.xp3#route.tjs': '19' }
  const custom = await headless(files, { project: game, arguments: new Map([['-arcdelim', '!more']]) })
  t.after(() => custom.session.stop())
  const standard = await headless(files, { project: game, arguments: new Map([['-arcdelim', '>']]) })
  t.after(() => standard.session.stop())
  await custom.session.start(); await standard.session.start()
  assert.equal(await custom.session.evaluate('Scripts.evalStorage("story.xp3!route.tjs")'), '7')
  assert.equal(await standard.session.evaluate('Scripts.evalStorage("story.xp3>route.tjs")'), '7')
  for (const { session } of [custom, standard])
    assert.equal(await session.evaluate('Scripts.evalStorage("story.xp3#route.tjs")'), '19')
  const resources = custom.session.snapshot().resources
  await assert.rejects(custom.session.commitDroppedResources({
    roots: [{ name: 'archive!chapter', kind: 'directory' }], entries: [{ root: 0, path: '', kind: 'directory' }],
  }, () => true), /delimiter/)
  assert.equal(custom.session.snapshot().resources, resources)
})

test('video parameters and the WAVE loop sidecar use the same script archive address', async () => {
  const clock = new AudioClock(), output: number[] = [],
    audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, left => output.push(...left), 1000),
    bytes = readFileSync(new URL('../fixtures/video/colors.mp4', import.meta.url)),
    video = new class extends LifetimeVideoBackend {
      opened?: Extract<VideoCommand, { op: 'open' }>
      override async command(command: VideoCommand) {
        if (command.op === 'open') this.opened = command
        return super.command(command)
      }
    }(),
    { session } = await headless({ 'Story.exe': 'launcher', 'Story.cf': 'arcdelim=#',
      'game/startup.tjs': 'var win=new Window(),movie=new VideoOverlay(win),music=new WaveSoundBuffer(null);' +
        'movie.open("extra.xp3#colors.mp4?route=1");movie.pause();music.open("extra.xp3#label-order.wav");',
      'game/extra.xp3': xp3Fixture({ ...labelOrderFiles(), 'colors.mp4': bytes }, { compressed: true }).bytes,
    }, { project: game, video, audio, now: () => clock.now, schedule: clock.schedule })
  try {
    await session.start()
    assert(video.opened)
    assert.equal(video.opened.name, 'extra.xp3#colors.mp4?route=1')
    assert(video.opened.bytes instanceof Uint8Array)
    assert.deepEqual(Buffer.from(video.opened.bytes), bytes)
    assert.equal(await session.evaluate('music.labels.chorus.samplePosition'), '1000')
    await session.evaluate('(music.samplePosition=music.labels.chorus.samplePosition,music.play(),0)')
    await settleAudioPages(audio); output.length = 0
    clock.advance(20); await session.idle()
    assert.deepEqual(output, Array(20).fill(.25))
  } finally { await session.stop() }
})

test('an installed map takes precedence over a same-name save and cannot be supplied by it', async (t) => {
  const saveStore = new MemorySaveStore()
  await saveStore.commit([{ path: 'msgmap.tjs', bytes: Buffer.from('throw new Exception("overlay map");') }])
  for (const installed of [false, true]) {
    const { session } = await headless({ 'Story.exe': 'launcher', 'game/startup.tjs': keepOpen,
      ...(installed ? { 'msgmap.tjs': 'System.setArgument("-language","loaded");' } : {}) }, { project: game, saveStore })
    t.after(() => session.stop())
    await session.start()
    assert.equal(await session.evaluate('System.getArgument("-language")===void?"absent":System.getArgument("-language")'),
      installed ? 'loaded' : 'absent')
  }
})

test('disabled, unselected and unrelated maps cannot replace the startup script', async (t) => {
  const trap = 'throw new Exception("unexpected map");', startup = keepOpen + 'var done=1;'
  const setups: { project?: typeof game; files: Record<string, string> }[] = [
    { project: game, files: { 'Story.exe': '-- TVPSystemSecurityOptions disablemsgmap(1):forcedataxp3(0):acceptfilenameargument(0) --' } },
    { project: game, files: { 'Other/Story.exe': 'in another directory' } },
    { project: undefined, files: { 'Story.exe': 'collection', 'startup.tjs': startup } },
  ]
  for (const setup of setups) {
    const { session } = await headless({ 'msgmap.tjs': trap, 'game/msgmap.tjs': trap,
      'game/startup.tjs': startup, ...setup.files }, { project: setup.project })
    t.after(() => session.stop())
    await session.start()
    assert.equal(await session.evaluate('done'), '1')
  }
})

test('a failed or terminated map does not enter the main game', async () => {
  for (const script of ['System.terminate();', 'throw new Exception("broken language map");']) {
    const { session, logs } = await headless({ 'Story.exe': 'launcher', 'msgmap.tjs': script,
      'game/startup.tjs': 'Debug.message("entered startup");' }, { project: game })
    try {
      if (script.startsWith('throw')) await assert.rejects(session.start(), /broken language map/)
      else await session.start()
      assert(!logs.includes('entered startup'))
    } finally { await session.stop() }
  }
})

test('stopping during a suspended map decode retires startup before the provider replies', { timeout: 15000 }, async () => {
  let entered!: () => void, release!: () => void
  const reading = new Promise<void>(resolve => { entered = resolve }),
    held = new Promise<void>(resolve => { release = resolve })
  let decodes = 0
  const { session, logs } = await headless({ 'Story.exe': 'launcher', 'msgmap.tjs': 'Debug.message("late map");',
    'game/startup.tjs': 'Debug.message("late startup");' }, { project: game,
    async decodeScript(bytes, mode, encoding) {
      decodes++; entered(); await held
      return readScript(bytes, mode, encoding)
    } })
  const result = assert.rejects(session.start(), /Execution cancelled/)
  try {
    await reading
    await session.stop()
    await result
  } finally { release(); await session.stop() }
  assert.equal(decodes, 1)
  assert.equal(session.snapshot().handles, 0)
  assert(!logs.some(line => line === 'late map' || line === 'late startup'))
})
