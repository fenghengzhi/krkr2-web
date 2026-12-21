import test from 'node:test'
import assert from 'node:assert/strict'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { readProjectConfig } from '../../src/engine/system/project-config.ts'
import { findProjectExecutable } from '../../src/engine/storage/project.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { projectIdentity } from '../../src/player/game-identity.ts'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { readText } from '../../src/backends/files/text-codecs.ts'
import { embedXp3, xp3Fixture } from '../helpers/xp3-fixtures.ts'

const project = { directory: 'Game/Data/', executableDirectory: 'Game/' }
const file = (name: string, bytes: Uint8Array = new Uint8Array()): Resource => ({ name, size: bytes.length, read: async () => bytes })
const ascii = (name: string, value: string) => file(name, new TextEncoder().encode(value))
const reader = { saved: () => undefined, decode: (bytes: Uint8Array) => readText(bytes, '', 'shift_jis', 'plain'),
  check: () => {}, warn: (message: string) => assert.fail(message) }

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
