import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_SAVE_BYTES, MAX_SAVE_FILES } from '../../src/engine/ports/saves.ts'
import { createVersionSelection, saveSpellingHints } from '../../src/app/save-file-selection.ts'
import { findSaveDirectory, selectedVersionSaves, versionSaveDirectory } from '../../src/engine/storage/native-save-paths.ts'
import { createSaveDirectory, openNativeSaveZip } from '../../src/player/native-saves.ts'
import { encodeBackup, openSaveBackup } from '../../src/player/save-backup.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { saveBackupParts } from '../helpers/split-zip.ts'

test('file choices fit the selected bytes even in a large game backup and validate before reading any member', async () => {
  const reads: number[] = []
  const archive = createSaveDirectory('distribution', Array.from({ length: MAX_SAVE_FILES + 1 }, (_, i) => ({
    name: 'data/' + (i ? 'slot' + i + '.bmp' : 'movie.mpg'), size: i ? 1 : MAX_SAVE_BYTES,
    async read() { reads.push(i); return Uint8Array.of(i) },
  })), () => {})
  const selection = archive.select('data/')
  assert.equal(selection.count, 0)
  assert.equal(selection.fits, false)
  await assert.rejects(selection.read(), /没有存档/)
  selection.all(true)
  assert.equal(selection.count, MAX_SAVE_FILES + 1)
  assert.equal(selection.fits, false)
  await assert.rejects(selection.read(), /数量/)
  selection.all(false); selection.set(0, true); selection.set(1, true)
  assert.equal(selection.size, MAX_SAVE_BYTES + 1)
  await assert.rejects(selection.read(), /总量/)
  assert.deepEqual(reads, [])
  selection.set(0, false); selection.set(1, true); selection.set(MAX_SAVE_FILES, true)
  assert.equal(selection.size, 2); assert.equal(selection.count, 2)
  assert.equal(selection.fits, true)
  assert.throws(() => selection.set(0.5, true), /无效/)
  assert.throws(() => selection.set(MAX_SAVE_FILES + 1, true), /无效/)
  const pending = selection.read()
  selection.all(false); selection.set(2, true)
  assert.deepEqual(await pending, [
    { path: 'slot1.bmp', bytes: Uint8Array.of(1) },
    { path: 'slot' + MAX_SAVE_FILES + '.bmp', bytes: Uint8Array.of(MAX_SAVE_FILES) },
  ])
  assert.deepEqual(reads, [1, MAX_SAVE_FILES])
  assert.equal(archive.select('data/').count, 0)
})

for (const format of ['zip', 'zipx', 'bytes'] as const)
  test(format + ' can recover one slot across volumes while skipping an unrelated corrupt member', async () => {
    const broken = member('data/Preferences.tjs', 'broken'), slot = Uint8Array.of(66, 77, 0, 0xff, 7)
    const packed = distributionZip([member('Data/Book/01.bmp', slot), { ...broken, crc: (broken.crc ^ 1) >>> 0 },
      member('DATA/Book/02.bmp', 'leave this one'), member('Data.old/Book/01.bmp', 'other directory')])
    const files = saveBackupParts(packed, format).map(part => new File([Uint8Array.from(part.bytes)], part.path))
    let active = true
    const archive = await openNativeSaveZip(files, () => { if (!active) throw new Error('retired') })
    const choice = archive.select('Data/')
    assert.deepEqual(choice.files.map(row => row.name), ['Book/01.bmp', 'Preferences.tjs', 'Book/02.bmp'])
    choice.set(0, true)
    assert.deepEqual(await choice.read(), [{ path: 'Book/01.bmp', bytes: slot }])
    choice.set(1, true)
    await assert.rejects(choice.read(), /CRC32/)
    choice.set(1, false)
    assert.deepEqual(await choice.read(), [{ path: 'Book/01.bmp', bytes: slot }])
    active = false
    await assert.rejects(choice.read(), /retired/)
  })

test('matching old backup names remain separate choices and cannot overwrite each other within a transaction', async () => {
  const backup = encodeBackup('old', [
    { path: 'a/saves/slot.kdt', bytes: Uint8Array.of(1) },
    { path: 'a/saves/SLOT.kdt', bytes: Uint8Array.of(2) },
    { path: 'a/saves/empty.txt', bytes: new Uint8Array() },
    { path: 'a/saves.old/slot.kdt', bytes: Uint8Array.of(3) },
  ])
  const archive = await openSaveBackup(new File([backup], 'old.json'))
  assert.equal(archive.gameId, 'old')
  const selection = archive.select('a/saves/')
  selection.all(true); await assert.rejects(selection.read(), /重复/)
  selection.set(0, false)
  assert.deepEqual(await selection.read(), [
    { path: 'SLOT.kdt', bytes: Uint8Array.of(2) }, { path: 'empty.txt', bytes: new Uint8Array() },
  ])
  selection.set(1, false)
  assert.equal(selection.fits, true); assert.equal(selection.size, 0)
  assert.deepEqual(await selection.read(), [{ path: 'empty.txt', bytes: new Uint8Array() }])
  await assert.rejects(archive.read('a/saves/'), /重复/)
})

test('cancellation while a selected file is being read cannot hand off a partial save', async () => {
  let resumed = false
  const archive = createSaveDirectory('saves', [
    { name: 'slot.bmp', size: 1, async read() { resumed = true; return Uint8Array.of(7) } },
    { name: 'state.ksd', size: 1, async read() { throw new Error('Read beyond cancellation') } },
  ], () => { if (resumed) throw new Error('resumed') })
  const choice = archive.select('')
  choice.all(true)
  await assert.rejects(choice.read(), /resumed/)
  const bad = createSaveDirectory('saves', [{ name: 'slot.bmp', size: 1, async read() { return new Uint8Array() } }], () => {})
  await assert.rejects(bad.read(''), /大小/)
})

test('cross-edition selection keeps exact source keys and cuts directory prefixes at actual separators', () => {
  // Lowercasing capital dotted I expands one source character to two.
  const paths = ['İ/Save/Book/Slot.kdt', 'i\u0307/save/book/SLOT.KDT', 'İ/Save.old/Book/Slot.kdt',
    'İ/Save/Notes/player.txt', 'İ/Save/empty.dat', 'İ/Preferences.txt']
  const directory = 'i\u0307/SAVE/', files = createVersionSelection(paths, directory),
    selected = () => selectedVersionSaves(versionSaveDirectory(directory), files.paths())
  assert.equal(files.count, 0)
  assert.throws(selected, /请选择/)
  assert.deepEqual(files.files.map(file => file.name), ['Book/Slot.kdt', 'book/SLOT.KDT', 'Notes/player.txt', 'empty.dat'])
  files.set(1, true)
  files.set(1, true)
  assert.equal(files.count, 1)
  assert(!files.has(0))
  assert.deepEqual([...selected()], [paths[1]])
  files.all(true)
  assert.equal(files.count, 4)
  assert.throws(selected, /重复/)
  files.set(1, false)
  const snapshot = files.paths()
  files.all(false)
  assert.equal(files.count, 0)
  assert.deepEqual([...selectedVersionSaves(versionSaveDirectory(directory), snapshot)], [paths[0], paths[3], paths[4]])
  assert.deepEqual(createVersionSelection(paths, '').files.map(file => file.name), paths)
})

test('identical-looking slot labels retain stable hints after sorting and filtering', () => {
  const a = '🌙/カ\u3099イド.txt', b = '🌙/ガイド.txt'
  const hints = saveSpellingHints([a, b, 'Ａ', 'A', 'A', 'a'])
  assert.equal(hints.size, 2)
  assert.equal(hints.get(a), '（1/2 · U+30AB U+3099）')
  assert.equal(hints.get(b), '（2/2 · U+30AC U+30A4）')
  assert.deepEqual(saveSpellingHints([b, b, a]), hints)
})

test('a release profile selects one physical folder and binds the choice to its exact Unicode spelling', () => {
  const root = 'İ/ガギ/', first = 'i\u0307/カ\u3099ギ/', second = 'İ/ガキ\u3099/'
  const paths = [first + '01.ksd', 'İ/カ\u3099ギ/map/02.ksd', 'İ/ガギ.old/other', 'other/ガギ/different']
  for (const dir of [first, 'İ/カ\u3099ギ/']) {
    assert.equal(findSaveDirectory(root, [dir, ...paths]), dir)
    const files = createVersionSelection(paths, dir)
    files.all(true)
    assert.deepEqual(files.paths(), paths.slice(0, 2))
    assert.throws(() => selectedVersionSaves(versionSaveDirectory(dir), [root + '01.ksd']), /来源存档目录/)
  }
  for (const list of [[first, second], [second, first]]) {
    assert.equal(findSaveDirectory(root, list), null)
    assert.equal(findSaveDirectory(root, [...list, root.toLowerCase()]), root.toLowerCase())
    assert.equal(findSaveDirectory(root, [...list, root.toLowerCase(), root]), root)
    assert.equal(findSaveDirectory(first, list), first)
  }
  assert.equal(findSaveDirectory('', paths), '')
  assert.equal(findSaveDirectory('İ/ｶﾞｷﾞ/', paths), undefined)
  assert.equal(findSaveDirectory(root, ['İ/ガギ', 'İ/ガギ.old/01.ksd', 'somewhere/' + root + '01.ksd']), undefined)
})

test('cross-edition copy rejects stale directory selections and ambiguous targets before opening files', () => {
  const relative = versionSaveDirectory('Data/')
  for (const dir of ['Data', 'Data/../', 'Data//', 'Archive.xp3>', 'game://./Data/'])
    assert.throws(() => versionSaveDirectory(dir))
  for (const names of [['Data/'], ['data.old/a'], ['data/s', 'outside/a'], ['Data/a', 'Data/a'],
    ['Data/A', 'DATA/a/b'], ['Data/A', 'Data/a'], ['Data/../a'], ['Data/a>b'], ['Data//x'], ['Data/c:/slot']])
    assert.throws(() => selectedVersionSaves(relative, names))
  assert.throws(() => selectedVersionSaves(relative, Array(MAX_SAVE_FILES + 1).fill('Data/A')), /数量/)
  assert.deepEqual([...selectedVersionSaves(relative, ['DATA/日本語/01.kdt', 'data/02.kdt'])],
    ['DATA/日本語/01.kdt', 'data/02.kdt'])
})
