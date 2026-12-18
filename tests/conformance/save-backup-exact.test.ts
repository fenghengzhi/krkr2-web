import assert from 'node:assert/strict'
import test from 'node:test'
import { committedSaveSizes, MAX_SAVE_BYTES, MAX_SAVE_FILES, MemorySaveStore, type SaveFile } from '../../src/engine/ports/saves.ts'
import { SaveOverlay } from '../../src/engine/storage/save-overlay.ts'
import { decodeBackup, encodeBackup, openExactBackup, writeBackup } from '../../src/player/save-backup.ts'
import { saveStatusText } from '../../src/app/save-export.ts'

const id = 'game-' + '3'.repeat(64)
const file = (path: string, ...bytes: number[]): SaveFile => ({ path, bytes: Uint8Array.from(bytes) })
const document = (...files: { path: string; base64: string }[]) => new Blob([JSON.stringify({
  format: 'krkr2-web-saves', version: 1, gameId: id, files,
})])

test('browser backup v1 keeps its exact JSON bytes across multiple Base64 blocks and arbitrary final padding', async () => {
  const files = [0, 1, 2, 3, 49151, 49152, 49153, 49154, 196607, 3 * 1024 * 1024 + 1].map(size => ({
    path: '新章🌙/"' + size + '".dat', bytes: Uint8Array.from({ length: size }, (_, i) => (i * 73 + (i >>> 8)) & 255),
  }))
  const reference = document(...files.map(({ path, bytes }) => ({ path, base64: Buffer.from(bytes).toString('base64') })))
  const output = await writeBackup(id, files, () => {})
  assert.equal(output.type, 'application/json')
  assert.equal(await output.text(), await reference.text())
  assert.equal(await encodeBackup(id, files).text(), await reference.text())
  assert.deepEqual(await decodeBackup(id, reference), files)
})

test('same-game selection retains exact keys, snapshots the chosen set and restores files outside the data directory', async () => {
  const original = [file('settings', 3), file('Player/slot.KDT', 7), file('Player/SLOT.kdt', 99),
    file('Player/記録/空'), file('Player/notes', 8)], blob = encodeBackup(id, original)
  await assert.rejects(openExactBackup('other', blob), /另一组游戏/)
  const selected = await openExactBackup(id, blob)
  assert.equal(selected.count, 0)
  assert.equal(selected.fits, false)
  assert.deepEqual(selected.files.map(entry => entry.name), original.map(entry => entry.path))
  for (const i of [0, 1, 3]) selected.set(i, true)
  assert.equal(selected.size, 2)
  const reading = selected.read()
  selected.all(false); selected.set(2, true)
  const restored = await reading
  assert.deepEqual(restored, [original[0], original[1], original[3]])
  assert.deepEqual(await selected.read(), [original[2]])
  const disk = new MemorySaveStore(), game = new SaveOverlay(disk)
  const before = original.map(entry => file(entry.path, 42))
  await disk.commit(before); await game.initialize()
  await game.import(restored)
  const expected = [original[0], original[1], before[2], original[3], before[4]]
  assert.deepEqual(game.export(), expected)
  const reopened = new SaveOverlay(disk)
  await reopened.initialize()
  assert.deepEqual(reopened.export(), expected)
})

test('old JSON whitespace may split both Base64 groups and padding across decoder batches', async () => {
  const payload = Buffer.alloc(150000)
  for (let i = 0; i < payload.length; i++) payload[i] = i % 251
  const text = payload.toString('base64').replace(/.{113}/g, '$&\t\r\n')
  const source = document({ path: 'Old\\data\\../chapter', base64: text },
    { path: 'short', base64: ' '.repeat(65533) + 'YQ=\f=' }, { path: 'unpadded', base64: '/wA' })
  assert.deepEqual(await decodeBackup(id, source), [
    { path: 'Old/chapter', bytes: Uint8Array.from(payload) }, file('short', 97), file('unpadded', 255, 0),
  ])
  for (const base64 of ['A', 'AA=', 'AA===', 'AA==AA==', ' '.repeat(65533) + 'YQ=A', 'a'.repeat(65536) + '!'])
    await assert.rejects(openExactBackup(id, document({ path: 'bad', base64 })), /文件编码/)
  const duplicate = document({ path: 'slot', base64: 'Bw==' }, { path: 'a/../slot', base64: 'Ag==' })
  await assert.rejects(openExactBackup(id, duplicate), /重复/)
  for (const path of ['old.xp3>slot', 'game.xp3>path/../slot'])
    await assert.rejects(openExactBackup(id, document({ path, base64: 'AA==' })), /文件路径/)
  const longKey = 'chapter/'.repeat(520) + 'slot'
  assert.deepEqual(await decodeBackup(id, document({ path: longKey, base64: 'Bw==' })), [file(longKey, 7)])
})

test('Stop or resume can retire one large browser save during export, indexing or selective decode', async () => {
  const files = [{ path: 'chapter', bytes: new Uint8Array(1024 * 1024) }]
  const blob = encodeBackup(id, files), reason = new Error('Retired game')
  let remaining = Infinity
  const active = () => { if (--remaining <= 0) throw reason }
  const selected = await openExactBackup(id, blob, active)
  selected.all(true)
  for (const work of [() => writeBackup(id, files, active), () => openExactBackup(id, blob, active), () => selected.read()]) {
    remaining = 7
    await assert.rejects(work(), error => error === reason)
  }
})

test('an exact restore accounts for saves written by another tab and never publishes a rejected batch', async () => {
  const disk = new MemorySaveStore(), stale = new SaveOverlay(disk)
  await stale.initialize()
  const full = Array.from({ length: MAX_SAVE_FILES }, (_, i) => file('other/' + i, 4))
  await disk.commit(full)
  await assert.rejects(stale.import([file('other/0', 8), file('local', 2)]), /文件数量限制/)
  assert.deepEqual(stale.export(), [])
  assert.deepEqual(await disk.load(), full)
  await stale.import([file('other/0', 8)])
  assert.deepEqual(stale.export(), [file('other/0', 8)])
  assert.equal((await disk.load()).length, MAX_SAVE_FILES)
  const large = new Uint8Array(MAX_SAVE_BYTES)
  let applied = false
  const bounded = new SaveOverlay({ load: async () => [], close() {}, commit: async () => { throw new Error('Unconditional write') },
    async update(plan) {
      plan([{ path: 'other', bytes: large }])
      applied = true
    } })
  await assert.rejects(bounded.import([file('slot', 7)]), /64 MiB/)
  assert.equal(applied, false)
  assert.deepEqual(bounded.export(), [])
  await bounded.import([file('slot', 7), file('other', 1)])
  assert.equal(applied, true)
  assert.deepEqual(bounded.export(), [file('slot', 7), file('other', 1)])
})

test('selective export retains exact keys and rejects duplicate, forged, out-of-scope or superseded selections', async () => {
  const disk = new MemorySaveStore(), saves = new SaveOverlay(disk)
  const upper = file('Game/Data/章/Slot.KDT', 7), lower = file('game/data/章/Slot.KDT', 9)
  const notes = file('Game/Data/notes.txt', 5), gallery = file('Game/gallery', 11)
  await saves.import([upper, lower, notes, gallery])
  const all = saves.exportIndex(), folder = saves.exportIndex('Game/Data/')
  assert.deepEqual(folder.map(({ name, path, size }) => [name, path, size]), [
    ['章/Slot.KDT', upper.path, 1], ['章/Slot.KDT', lower.path, 1], ['notes.txt', notes.path, 1],
  ])
  assert(!all.some(entry => 'bytes' in entry))
  const selected = saves.export('', [all[1]!, all[3]!])
  assert.deepEqual(selected, [lower, gallery])
  selected[0]!.bytes.fill(0)
  assert.deepEqual(saves.export('Game/Data/', [folder[1]!]), [file('章/Slot.KDT', 9)])
  assert.throws(() => saves.export('Game/Data/', [folder[0]!, folder[1]!]), /重复/)
  assert.throws(() => saves.export('', []), /请选择/)
  assert.throws(() => saves.export('', [all[0]!, all[0]!]), /更改/)
  assert.throws(() => saves.export('', [{ ...all[0]!, name: '../other' }]), /更改/)
  assert.throws(() => saves.export('Game/Data/', [all[3]!]), /更改/)
  assert.throws(() => saves.export('', [folder[2]!]), /更改/)
  saves.write(notes.path, Uint8Array.of(21))
  assert.deepEqual(saves.export('', [all[0]!, all[3]!]), [upper, gallery])
  assert.throws(() => saves.export('', [all[0]!, all[2]!]), /更改/)
  await saves.import([file(upper.path, 99)])
  assert.throws(() => saves.export('Game/Data/', [folder[0]!]), /更改/)
  assert.deepEqual(saves.export('Game/Data/', [folder[1]!]), [file('章/Slot.KDT', 9)])
  const fromDisk = await disk.load()
  assert.deepEqual(fromDisk, [file(upper.path, 99), lower, file(notes.path, 21), gallery])
})

test('the player distinguishes pending progress and logs even when a game writes the log path', async () => {
  const disk = new MemorySaveStore(), overlay = new SaveOverlay(disk)
  const status = () => saveStatusText({ saveFiles: overlay.count, pendingSaves: overlay.pending,
    pendingGameSaves: overlay.pendingGameWrites })
  const log = 'savedata/krkr.console.log'
  overlay.writeDiagnostic(log, Uint8Array.of(1))
  assert.equal(status(), '共 1 个文件。仅有 1 个日志文件待写入。可先导出备份。')
  overlay.write('savedata/slot', Uint8Array.of(2))
  overlay.writeDiagnostic('other/krkr.console.log', Uint8Array.of(3))
  assert.equal(status(), '共 3 个文件。游戏存档有 1 个等待保存，另有 2 个日志文件待写入。可先导出备份。')
  overlay.write(log, Uint8Array.of(4))
  overlay.writeDiagnostic(log, Uint8Array.of(4, 5))
  assert.equal(status(), '共 3 个文件。游戏存档有 2 个等待保存，另有 1 个日志文件待写入。可先导出备份。')
  assert.deepEqual(overlay.export(), [file(log, 4, 5), file('savedata/slot', 2), file('other/krkr.console.log', 3)])
  await overlay.flush()
  assert.match(status(), /^3 个存档文件，已保存/)
  assert.deepEqual(await disk.load(), overlay.export())
  overlay.write('savedata/slot', Uint8Array.of(6))
  assert.match(status(), /^3 个存档文件，1 个等待保存。/)
})

test('ordinary writes cannot strand a backup above the file limit, including a concurrent commit from a second session', async () => {
  const disk = new MemorySaveStore(), stale = new SaveOverlay(disk)
  const initial = Array.from({ length: MAX_SAVE_FILES - 1 }, (_, i) => file('chapter/' + i, 7))
  await disk.commit(initial)
  await stale.initialize()
  const latest = file('latest', 88)
  await disk.commit([latest])
  stale.write('chapter/0', Uint8Array.of(11))
  stale.write('pending', Uint8Array.of(22))
  assert.throws(() => stale.write('overflow', Uint8Array.of(33)), /数量/)
  assert.throws(() => stale.writeDiagnostic('game.log', new Uint8Array()), /数量/)
  assert.equal(stale.count, MAX_SAVE_FILES)
  await assert.rejects(stale.flush(), /数量/)
  assert.equal(stale.pending, 2)
  assert.equal(stale.hasPendingGameWrites, true)
  assert.deepEqual(await disk.load(), [...initial, latest])
  const pending = stale.exportIndex().filter(entry => entry.path === 'pending')
  assert.deepEqual(stale.export('', pending), [file('pending', 22)])
  const other = new SaveOverlay(disk)
  await other.initialize()
  other.write('chapter/0', Uint8Array.of(42))
  await other.flush()
  assert.equal(other.pending, 0)
  assert.deepEqual((await disk.load())[0], file('chapter/0', 42))
})

test('the combined write size is checked after replacements and legacy oversized profiles can shrink', () => {
  const sizes = new Map([['large', MAX_SAVE_BYTES], ['empty', 0]])
  assert.throws(() => committedSaveSizes(sizes, [file('empty', 5)]), /64 MiB/)
  assert.equal(sizes.get('empty'), 0)
  assert.deepEqual([...committedSaveSizes(sizes, [file('empty', 5), file('large', 1)])],
    [['large', 1], ['empty', 1]])
  const oversized = new Map([['older', MAX_SAVE_BYTES + 500], ['current', 9]])
  assert.throws(() => committedSaveSizes(oversized, [file('another', 9)]), /64 MiB/)
  assert.equal(committedSaveSizes(oversized, [file('current', 7)]).get('current'), 1)
})

test('ordinary writes also observe space reserved by an uncommitted import', async () => {
  const initial = Array.from({ length: MAX_SAVE_FILES - 1 }, (_, i) => file('chapter/' + i, 1))
  let entered!: () => void, release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve }), started = new Promise<void>(resolve => { entered = resolve })
  const saves = new SaveOverlay({ load: async () => initial, async commit() { entered(); await gate }, close() {} })
  await saves.initialize()
  const importing = saves.import([file('slot', 7)])
  await started
  try {
    assert.throws(() => saves.write('extra', new Uint8Array()), /数量/)
    saves.write('slot', Uint8Array.of(8))
  } finally { release() }
  await importing
  assert.equal(saves.pending, 1)
  assert.equal(saves.count, MAX_SAVE_FILES)
  assert.deepEqual(saves.get('slot'), Uint8Array.of(8))
})
