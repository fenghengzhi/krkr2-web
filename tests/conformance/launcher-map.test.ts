import assert from 'node:assert/strict'
import test from 'node:test'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { launcherAllowsMessageMap } from '../../src/engine/system/embedded-config.ts'
import { readProjectConfig } from '../../src/engine/system/project-config.ts'
import { StorageResolver } from '../../src/engine/storage/resolver.ts'
import { ScriptStoragePaths, parseStoragePath, storageWritePath } from '../../src/engine/storage/public-path.ts'

const security = (flag: number) => Buffer.from(
  '-- TVPSystemSecurityOptions disablemsgmap(' + flag + '):forcedataxp3(0):acceptfilenameargument(0) --\0')
const file = (name: string, contents: Buffer = Buffer.alloc(0)): Resource =>
  ({ name, size: contents.length, read: async () => contents })
const project = { directory: 'Game/data.xp3>', executableDirectory: 'Game/' }
const reader = { saved: () => undefined, decode: async (bytes: Uint8Array) => Buffer.from(bytes).toString(),
  check() {}, warn(message: string) { assert.fail(message) } }

test('only a selected executable can load its own installed message map, regardless of config overrides', async () => {
  const launcher = file('Game/Story.exe', security(0)), map = file('Game/MsgMap.TJS'),
    alias = { ...file('Game/msgmap.tjs'), aliasOf: 'Game/data.xp3>msgmap.tjs' },
    decoys = [file('Game/data.xp3>msgmap.tjs'), alias, file('Other/msgmap.tjs'), file('Game/savedata/msgmap.tjs')],
    read = (files: Resource[]) => readProjectConfig(project, files, new Map([['-disablemsgmap', '0']]), {
      ...reader, saved: name => name === 'Game/msgmap.tjs' ? file(name) : undefined,
    })
  assert.equal((await read([launcher, map, ...decoys]))?.messageMap, map)
  assert.equal((await read([launcher, ...decoys]))?.messageMap, undefined)
  assert.equal((await read([file(launcher.name, security(1)), map]))?.messageMap, undefined)
  assert.equal((await read([file(launcher.name, security(1)), map, file('Game/MSGMAP.TJS')]))?.messageMap, undefined)
  assert.equal(await read([map]), undefined)
  assert.equal(await read([launcher, file('Game/Other.exe'), map]), undefined)
  await assert.rejects(read([launcher, map, file('Game/MSGMAP.TJS')]), /Ambiguous engine configuration/)
})

test('message-map flags span pages, stop at 4 MiB and never buffer a large combined game', async () => {
  const limit = 4 * 1024 * 1024, page = 65536, size = limit * 64
  for (const [at, allowed] of [[page - 9, false], [limit - security(1).length, false], [limit, true]] as const) {
    const bytes = Buffer.alloc(limit + 256)
    security(0).copy(bytes, 32); security(1).copy(bytes, at)
    const resource: Resource = { name: 'Story.exe', size, read: async () => assert.fail('unexpected whole read'),
      source: { size, async read(offset, length) {
        assert(length <= page && offset + length <= limit)
        return bytes.subarray(offset, offset + length)
      } } }
    assert.equal(await launcherAllowsMessageMap(resource, {}), allowed)
    let checks = 0
    await assert.rejects(launcherAllowsMessageMap(resource, { checkpoint() { if (++checks === 3) throw new Error('stopped') } }), /stopped/)
    const warnings: string[] = []
    assert.equal(await launcherAllowsMessageMap({ ...resource, source: undefined }, { warn: text => warnings.push(text) }), false)
    assert.match(warnings.join(''), /range source/)
  }
})

test('script archive delimiters preserve drives, storage boundaries and ordinary punctuation in default sessions', () => {
  const stock = new ScriptStoragePaths()
  assert.equal(stock.fromScript('extra#v2.xp3>intro?1'), 'extra#v2.xp3>intro?1')
  const letter = new ScriptStoragePaths('g')
  assert.equal(letter.fromScript('game://./a.xp3gb'), 'game://./a.xp3>b')
  assert.equal(letter.toScript('file://./g/a.xp3>b'), 'file://./g/a.xp3gb')
  for (const delimiter of ['#', '!', '$', '|', '@', '※']) {
    const custom = new ScriptStoragePaths(delimiter + 'unused')
    for (const prefix of ['game://./', 'file://./d/', 'D:\\', '/']) {
      const path = prefix + 'tale.xp3' + delimiter + 'first.ks'
      assert.equal(custom.fromScript(path), prefix + 'tale.xp3>first.ks')
      assert.equal(custom.toScript(prefix + 'tale.xp3>first.ks'), path)
    }
    const root = 'tale.xp3' + delimiter
    assert.throws(() => custom.fromScript('tale.xp3>chapter.ks'))
    assert.throws(() => custom.toScript(root + 'bad>chapter.ks'))
    assert.throws(() => parseStoragePath(custom.fromScript(root + '../slot')), /escapes/)
    assert.throws(() => parseStoragePath(custom.fromScript(root + root + 'slot')), /Nested/)
    assert.throws(() => storageWritePath(custom.fromScript(root + 'slot')), /read-only/)
  }
  for (const name of ['/', '\\', ':', '.', '\0', '\n', '😀']) assert.throws(() => new ScriptStoragePaths(name))
})

test('changing back to the game directory survives failed initialization and retains absolute AutoPaths', async (t) => {
  const storage = new StorageResolver('Game/data.xp3>', false)
  t.after(() => storage.dispose())
  await assert.rejects(storage.inLauncherDirectory('Game/', async () => {
    storage.addAutoPath('i18n/')
    assert.deepEqual(storage.candidates('labels.tjs'), ['Game/labels.tjs', 'Game/i18n/labels.tjs'])
    throw new Error('map failed')
  }), /map failed/)
  assert.deepEqual(storage.candidates('labels.tjs'), ['Game/data.xp3>labels.tjs', 'Game/i18n/labels.tjs'])
})
