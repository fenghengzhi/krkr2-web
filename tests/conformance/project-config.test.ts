import test from 'node:test'
import assert from 'node:assert/strict'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { readProjectConfig } from '../../src/engine/system/project-config.ts'
import { findProjectExecutable } from '../../src/engine/storage/project.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { projectIdentity } from '../../src/player/game-identity.ts'
import { localLauncherConfigs } from '../../src/player/launcher-configs.ts'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { readText } from '../../src/backends/files/text-codecs.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { embedXp3, xp3Fixture } from '../helpers/xp3-fixtures.ts'

const project = { directory: 'Game/Data/', executableDirectory: 'Game/' }
const file = (name: string, bytes: Uint8Array = new Uint8Array()): Resource => ({ name, size: bytes.length, read: async () => bytes })
const ascii = (name: string, value: string) => file(name, new TextEncoder().encode(value))
const reader = { saved: () => undefined, decode: (bytes: Uint8Array) => readText(bytes, '', 'shift_jis', 'plain'),
  check: () => {}, warn: (message: string) => assert.fail(message) }

test('launcher choices use only installed sibling names that round-trip through the project selector', () => {
  const collection = { mode: 'collection' } as const, auto = { mode: 'auto' } as const
  const paths = [
    'Game/Story.EXE', 'Game/STORY.CF', 'Game/Story.cf', 'Game/Setup.exe', 'Game/sEtUp.CF',
    'Game/Other.exe', 'Game/OTHER.cf', 'Game/other.CF', 'Game/savedata/Other.cfu',
    'Else/Hint.cf', 'Game/Hint.exe', 'Game/Cover.exe', 'Game/Cover.exe.cf',
    'Disc.exe>Book.exe', 'Disc.exe>Book.cf', 'odd\\...\\Story.exe', 'odd\\...\\Story.cf',
    'New\nLine.exe', 'New\nLine.cf', '../Up.exe', '../Up.cf', 'Backup/Game.exe', 'Backup/Game.cf',
  ]
  const files = paths.map(path => ({ path }))
  const setup = { executable: 'Game/Setup.exe', config: 'Game/sEtUp.CF' }
  const story = { executable: 'Game/Story.EXE', config: 'Game/Story.cf' }
  assert.deepEqual(localLauncherConfigs(files, collection), [
    { executable: 'Backup/Game.exe', config: 'Backup/Game.cf' }, setup, story,
  ])
  assert.deepEqual(localLauncherConfigs(files, auto, project), [setup, story])
  assert.deepEqual(localLauncherConfigs(files, { mode: 'root', ...project }, project), [])
  assert.deepEqual(localLauncherConfigs(files, { ...auto, executable: 'Story.exe' }, project), [])
  assert.deepEqual(localLauncherConfigs(files, auto, { ...project, directory: 'Game/Story.EXE>' }), [])
  assert.deepEqual(localLauncherConfigs(files, auto, { ...project, bootDisc: 'game.iso' }), [])
  assert.deepEqual(localLauncherConfigs(files.slice(0, 3), auto, project), [])
  const installed = [...files.map(({ path }) => file(path)), { ...file('Game/Hint.cf'), aliasOf: 'Else/Hint.cf' }]
  assert.deepEqual(localLauncherConfigs(installed, auto, { ...project, distribution: 'Box.zip>Game.zip' }),
    [setup, story].map(({ executable, config }) => ({
      executable: 'Box.zip>Game.zip>' + executable, config: 'Box.zip>Game.zip>' + config,
    })))
})

test('launcher hints and the running game select the same Japanese configuration beside the executable', async t => {
  const archive = createSessionArchiveReader()
  t.after(() => archive.dispose())
  const folder = 'ゲーム/', dir = folder.normalize('NFD'), player = 'プレイヤー',
    program = dir + player.normalize('NFD') + '.exe', config = dir + player + '.CF',
    alias = dir + player.normalize('NFD') + '.cf', aliasOf = 'other.xp3>' + alias,
    installed = [ascii(program, 'MZ inert'), ascii(config, 'datapath=$(exepath)/Slots\r\nchapter=main'),
      ascii(dir + 'Slots/' + player + '.cfu', 'route=continue'), ascii(dir + 'Setup.exe', 'utility'),
      ascii(dir + 'data/startup.tjs', '42'), ascii(folder + 'other.txt', 'different tree'),
      ascii(folder + player.normalize('NFD') + '.cf', 'chapter=wrong-folder'),
      ascii(aliasOf, 'chapter=alias'), { ...ascii(alias, 'chapter=alias'), aliasOf }]
  const hint = { mode: 'auto' as const, executableDirectory: dir }
  const choices = (files: Resource[]) => localLauncherConfigs(files, hint, { directory: dir + 'data/', executableDirectory: dir })
  assert.deepEqual(choices(installed), [{ executable: program, config }])
  const launch = await prepareProject(installed, { ...hint, executable: player + '.EXE' }, archive, async () => {})
  assert.deepEqual(launch.project, { directory: dir + 'data/', executableDirectory: dir, executable: 'game://./' + program })
  const settings = (files: Resource[]) => readProjectConfig(launch.project!, files, new Map(), reader)
  const loaded = await settings(installed)
  assert.equal(loaded?.dataDirectory, dir + 'Slots/')
  assert.equal(loaded?.arguments.get('-chapter'), 'main')
  assert.equal(loaded?.arguments.get('-route'), 'continue')
  const missing = installed.filter(file => file.name !== config)
  assert.deepEqual(choices(missing), [])
  assert.equal((await settings(missing))?.arguments.has('-chapter'), false)

  const ambiguous = [...installed, ascii(dir + player + '.cf', 'chapter=other')]
  assert.deepEqual(choices(ambiguous), [])
  await assert.rejects(settings(ambiguous), /Ambiguous engine configuration/)
  const sameSpelling = dir + player.normalize('NFD') + '.CF'
  const preferred = [...ambiguous, ascii(sameSpelling, 'chapter=case')]
  assert.deepEqual(choices(preferred), [{ executable: program, config: sameSpelling }])
  assert.equal((await settings(preferred))?.arguments.get('-chapter'), 'case')
})

test('choosing an edition then its launcher uses the installed options and retains the project on reopen', async t => {
  const archive = createSessionArchiveReader(), checkpoint = async () => {}
  t.after(() => archive.dispose())
  const inner = distributionZip([
    member('Story/Play.exe', 'MZ story'), member('Story/PLAY.CF', 'chapter=bonus=PORT\r\ndatapath=$(exepath)/Slots'),
    member('Story/Slots/Play.cfu', 'chapter=continue=PORT'),
    member('Story/Config.exe', 'MZ tool'), member('Story/Config.cf', 'chapter=tools'),
    member('Story/data/startup.tjs', '1'), member('Story/data/Play.cf', 'chapter=wrong'),
  ])
  const wrapper = distributionZip([
    member('Full.zip', inner), member('Trial.zip', distributionZip([member('data/startup.tjs', '2')])),
  ])
  const files = [file('Editions.zip', wrapper), ascii('Play.cf', 'chapter=outer')]
  const choice = { mode: 'auto' as const, executable: 'Editions.zip>Full.zip' }
  const edition = await prepareProject(files, choice, archive, checkpoint)
  assert(edition.project)
  assert.equal(await readProjectConfig(edition.project, edition.resources, new Map(), reader), undefined)
  const choices = localLauncherConfigs(edition.resources, choice, edition.project)
  assert.deepEqual(choices, [
    { executable: 'Editions.zip>Full.zip>Story/Config.exe', config: 'Editions.zip>Full.zip>Story/Config.cf' },
    { executable: 'Editions.zip>Full.zip>Story/Play.exe', config: 'Editions.zip>Full.zip>Story/PLAY.CF' },
  ])
  const target = { ...choice, executable: choices[1]!.executable }
  const selected = await prepareProject(files, target, archive, checkpoint)
  assert.equal(selected.project?.executable, 'game://./Story/Play.exe')
  assert.deepEqual(localLauncherConfigs(selected.resources, target, selected.project), [])
  const reopened = await prepareProject(files, { mode: 'root', ...selected.project! }, archive, checkpoint)
  assert.deepEqual(reopened.project, selected.project)
  for (const mounted of [selected, reopened]) {
    const config = await readProjectConfig(mounted.project!, mounted.resources, new Map(), reader)
    assert.equal(config?.dataDirectory, 'Story/Slots/')
    assert.equal(config?.commandLine.get('-chapter'), 'continue=PORT')
    assert.equal(config?.commandLine.get('-chapter=bonus'), 'PORT')
  }
  const base = 'game-' + '4'.repeat(64)
  assert.equal(await projectIdentity(base, selected.project), await projectIdentity(base, edition.project))
})

test('an explicit launcher survives a frozen project reopen alongside an installer, keeping the existing save identity', async () => {
  const reader = createSessionArchiveReader(), files = [file('Game/Install.exe'), file('Game/Story.EXE'), file('Game/Data/startup.tjs')]
  try {
    const location = { mode: 'root' as const, ...project }, base = 'game-' + '0'.repeat(64)
    const auto = (await prepareProject(files, location, reader, async () => {})).project!
    assert.equal(findProjectExecutable(files, auto), undefined)
    const chosen = (await prepareProject(files, { ...location, executable: 'story.exe' }, reader, async () => {})).project!
    assert.equal(chosen.executable, 'game://./Game/Story.EXE')
    const reopened = (await prepareProject(files, { mode: 'root', ...chosen }, reader, async () => {})).project!
    assert.deepEqual(reopened, chosen)
    assert.equal(findProjectExecutable(files, reopened), 'Game/Story.EXE')
    assert.equal(await projectIdentity(base, chosen), await projectIdentity(base, project))
  } finally { reader.dispose() }
})

test('a single loose combined executable uses its own XP3 ahead of data/ while an ordinary EXE uses the loose game', async () => {
  const archives = createSessionArchiveReader(), loose = file('Data/startup.tjs')
  try {
    for (const [bytes, directory] of [
      [embedXp3(xp3Fixture({ 'startup.tjs': '42' }).bytes), 'Story.exe>'],
      [Uint8Array.of(77, 90), 'Data/'],
    ] as const) {
      const selected = await prepareProject([file('Story.exe', bytes), loose], { mode: 'auto' }, archives, async () => {})
      assert.equal(selected.project?.directory, directory)
      assert.equal(findProjectExecutable(selected.resources, selected.project!), 'Story.exe')
    }
  } finally { archives.dispose() }
})

test('configuration reads only matching loose paths, decodes Windows Japanese and ignores archive member aliases', async () => {
  const unused = (name: string): Resource => ({ name, size: 0, read: async () => { throw new Error('unrelated read: ' + name) } })
  const files = [unused('Game/Story.exe'), unused('Tools/Other.exe'), unused('Game/Data/Story.cfu'),
    { ...unused('Game/Story.cf'), aliasOf: 'Game/data.xp3>Story.cf' },
    file('Game/STORY.CF', Uint8Array.of(...new TextEncoder().encode('name='), 0x82, 0xa0)),
    ascii('Game/savedata/Story.cfu', 'flag')]
  const result = await readProjectConfig(project, files, new Map(), reader)
  assert.equal(result?.arguments.get('-name'), 'あ')
  assert.equal(result?.arguments.get('-flag'), 'yes')
  assert.equal(result?.dataDirectory, 'Game/savedata/')
})

test('qualified launch options see duplicates across host, profile, default and embedded configuration', async () => {
  const at = 512 * 1024, image = Buffer.alloc(at + 1044)
  image.write('XOPT_EMBED_AREA_', at, 'ascii')
  image.writeUInt32LE(1024, at + 16)
  image.write('route=opening=embedded\r\nroute=extra=embedded\r\nroute=hidden=embedded\r\n', at + 20, 'ascii')
  const files = [
    file('Game/Story.exe', image),
    ascii('Game/Story.cf', 'route=opening=default\r\nroute=bonus=default\r\nroute=extra=default'),
    ascii('Game/savedata/Story.cfu', 'route=continue=user\r\nroute=bonus=user\r\nroute=bonus=alternate'),
  ]
  const result = await readProjectConfig(project, files, new Map([['-route', 'continue=host']]), reader)
  assert(result)
  const { commandLine, arguments: settings } = result
  assert.equal(settings.get('-route'), 'continue=host')
  assert.equal(commandLine.get('-route=continue'), 'host')
  assert.equal(commandLine.get('-route=continue=user'), 'yes')
  assert.equal(commandLine.get('-route=opening'), 'default')
  assert.equal(commandLine.get('-route=bonus'), 'user')
  assert.equal(commandLine.get('-route=bonus=alternate'), 'yes')
  assert.equal(commandLine.get('-route=bonus=default'), 'yes')
  assert.equal(commandLine.get('-route=extra'), 'default')
  assert.equal(commandLine.get('-route=hidden'), 'embedded')
  commandLine.set('-route=extra', 'custom')
  assert.equal(commandLine.get('-route=extra=embedded'), 'yes')
  assert.equal(commandLine.get('-route=extra=default'), undefined)
  assert.equal(settings.get('-route'), 'continue=host')
  commandLine.set('-route=new', 'chapter')
  assert.equal(settings.get('-route'), 'new=chapter')
  assert.equal(commandLine.get('-route=continue'), 'host')
})

test('optional configuration read errors are reported, cancellation and ambiguous paths stop startup', async () => {
  const errors: string[] = [], files = [file('Game/Story.exe'), { ...file('Game/Story.cf'), read: async () => { throw new Error('read failed') } }]
  const result = await readProjectConfig(project, files, new Map(), { ...reader, warn: (error) => errors.push(error) })
  assert.match(errors.join('\n'), /Story.cf.*read failed/)
  assert.equal(result?.arguments.size, 0)
  let cancelled = false
  await assert.rejects(readProjectConfig(project, [files[0]!, { ...files[1]!, read: async () => {
    cancelled = true; throw new Error('cancelled read')
  } }], new Map(), { ...reader, check() { if (cancelled) throw new Error('stopped') } }), /stopped/)
  await assert.rejects(readProjectConfig(project, [files[0]!, file('Game/STORY.cf'), file('Game/Story.CF')],
    new Map(), reader), /Ambiguous engine configuration/)
})

test('a legacy whole-file-only launcher still honors external and user settings without reading the large image', async () => {
  const warnings: string[] = []
  const launcher: Resource = { name: 'Game/Story.exe', size: 96 * 1024 * 1024,
    read: async () => { throw new Error('Unexpected whole executable read') } }
  const result = await readProjectConfig(project, [launcher,
    ascii('Game/Story.cf', 'datapath=$(exepath)/Profiles\r\nroute=default'),
    ascii('Game/Profiles/Story.cfu', 'route=user'),
  ], new Map(), { ...reader, warn: (message) => warnings.push(message) })
  assert.equal(result?.dataDirectory, 'Game/Profiles/')
  assert.equal(result?.arguments.get('-route'), 'user')
  assert.equal(warnings.length, 1)
  assert.match(warnings[0]!, /Game\/Story\.exe.*range/)
})
