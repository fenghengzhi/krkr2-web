import assert from 'node:assert/strict'
import test from 'node:test'
import { attachGameFileDrop, gameDirectoryPicker, gameDropFiles } from '../../src/app/game-file-drop.ts'
import { BlobSource } from '../../src/backends/files/blob-source.ts'
import { gameIdentity } from '../../src/player/game-identity.ts'
import { captureDrop, enumerateDrop } from '../../src/player/drop-files.ts'

test('the native folder picker requires secure same-origin access and permits inherited about:blank origins', async () => {
  const chosen = {} as FileSystemDirectoryHandle, calls: unknown[] = [], origin = 'https://game.example',
    top = { origin }, context = { isSecureContext: true, origin, location: { origin: 'null' },
      top, parent: top, frameElement: { hasAttribute: () => false },
      showDirectoryPicker(options: unknown) { calls.push([this, options]); return Promise.resolve(chosen) } }
  const pick = () => gameDirectoryPicker(context as unknown as Window)
  const selected = pick(); assert(selected); assert.equal(calls.length, 0)
  assert.equal(await selected(), chosen)
  assert.deepEqual(calls, [[context, { mode: 'read' }]])
  context.isSecureContext = false; assert.equal(pick(), undefined); context.isSecureContext = true
  context.origin = 'null'; assert.equal(pick(), undefined); context.origin = origin
  top.origin = 'https://other.example'; assert.equal(pick(), undefined); top.origin = origin
  context.frameElement.hasAttribute = () => true
  assert(pick(), 'A sandbox retaining the same non-opaque origin remains eligible')
  const blockedTop = { get origin(): never { throw new DOMException('Cross origin', 'SecurityError') } }
  assert.equal(gameDirectoryPicker({ ...context, top: blockedTop } as unknown as Window), undefined)
  assert.equal(gameDirectoryPicker({ ...context, showDirectoryPicker: undefined } as unknown as Window), undefined)
  assert.equal(calls.length, 1, 'Ineligible pages use FileList without attempting or retrying the native dialog')
})

test('the directory picker acquires during the gesture, preserves empty folders, and ignores canceled or late selections', async () => {
  const file = new File(['original game'], 'data.xp3'), errors: unknown[] = [], statuses: string[] = [],
    loads: Array<{ paths: string[]; directories?: string[] }> = [], root = new EventTarget(),
    empty = { name: 'Chapters', kind: 'directory' as const, async *values() {} },
    handle = { name: 'Release', kind: 'directory' as const, async *values() {
      yield { name: file.name, kind: 'file' as const, async getFile() { return file } }
      yield empty
    } } as unknown as FileSystemDirectoryHandle
  let available = true, calls = 0, finish!: (handle: FileSystemDirectoryHandle) => void
  const card = attachGameFileDrop(root as unknown as HTMLElement, { available: () => available,
    async load(files, directory, directories) {
      assert.equal(directory, true); assert.equal(files[0]!.blob, file)
      loads.push({ paths: files.map(row => row.path), directories })
    }, status: message => statuses.push(message), error: error => errors.push(error) })
  try {
    const held = new Promise<FileSystemDirectoryHandle>(resolve => { finish = resolve }),
      waiting = card.chooseDirectory(() => { calls++; return held })
    assert.equal(calls, 1, 'The picker is called before returning from the button handler')
    card.cancel(); await waiting
    finish(handle); await Promise.resolve()
    assert.deepEqual(loads, []); assert.deepEqual(errors, []); assert.equal(statuses.at(-1), '')
    await card.chooseDirectory(() => Promise.reject(new DOMException('User canceled', 'AbortError')))
    assert.deepEqual(loads, []); assert.deepEqual(errors, []); assert.equal(statuses.at(-1), '')
    await card.chooseDirectory(() => Promise.resolve(handle))
    assert.deepEqual(loads, [{ paths: ['data.xp3'], directories: ['Chapters'] }])
    const denied = new DOMException('Folder permission denied', 'NotAllowedError')
    await card.chooseDirectory(() => Promise.reject(denied))
    assert.deepEqual(errors, [denied]); assert.equal(statuses.at(-1), denied.message)
    const readCanceled = new DOMException('Directory read interrupted', 'AbortError'),
      unreadable = { name: 'Release', kind: 'directory', async *values() { throw readCanceled } } as unknown as FileSystemDirectoryHandle
    await card.chooseDirectory(() => Promise.resolve(unreadable))
    assert.deepEqual(errors, [denied, readCanceled], 'An error after native selection is not a picker cancel')
    available = false
    await card.chooseDirectory(() => { throw new Error('Unavailable picker was invoked') })
    assert.deepEqual(errors, [denied, readCanceled]); assert.equal(loads.length, 1)
  } finally { card.dispose() }
})

test('one dropped release directory has the same nested paths, Blob ownership and save identity as the folder picker', async () => {
  const files = [
    { path: '合集/Novel/data.xp3', blob: new Blob(['original game']) },
    { path: '合集/Novel/extras/prompt #1.tjs', blob: new Blob(['"chapter"']) },
    { path: '合集/Novel/Empty.dat', blob: new Blob([]) },
  ]
  const selected = gameDropFiles({ roots: [{ name: 'Release', kind: 'directory' }], entries: [
    { root: 0, path: '', kind: 'directory' }, { root: 0, path: 'Empty', kind: 'directory' },
    { root: 0, path: '合集', kind: 'directory' }, { root: 0, path: '合集/Novel', kind: 'directory' },
    ...files.map((file) => ({ root: 0, path: file.path, kind: 'file' as const, source: file.blob })),
  ] })
  assert.equal(selected.directory, true)
  assert.deepEqual(selected.files, files)
  assert.deepEqual(selected.directories, ['Empty'], 'Only directories not already implied by the actual file paths need persistence')
  selected.files.forEach((file, i) => assert.equal(file.blob, files[i]!.blob))
  const resources = (entries: typeof files) => entries.map(({ path, blob }) => ({ path, source: new BlobSource(blob) }))
  assert.equal(await gameIdentity(resources(selected.files)), await gameIdentity(resources(files)))
})

test('multiple dropped roots retain sibling directories and a standalone XP3 retains the file picker path', () => {
  const main = new Blob(['main']), patch = new Blob(['patch']), scene = new Blob(['scene'])
  const selected = gameDropFiles({ roots: [{ name: 'data.xp3', kind: 'file' }, { name: 'Extras', kind: 'directory' },
    { name: 'patch.xp3', kind: 'file' }, { name: 'Savedata', kind: 'directory' }], entries: [
    { root: 0, path: '', kind: 'file', source: main }, { root: 1, path: '', kind: 'directory' },
    { root: 1, path: 'Empty', kind: 'directory' },
    { root: 1, path: 'Routes/開幕.tjs', kind: 'file', source: scene },
    { root: 2, path: '', kind: 'file', source: patch },
    { root: 3, path: '', kind: 'directory' },
  ] })
  assert.equal(selected.directory, true)
  assert.deepEqual(selected.files.map((file) => file.path), ['data.xp3', 'Extras/Routes/開幕.tjs', 'patch.xp3'])
  assert.deepEqual(selected.files.map((file) => file.blob), [main, scene, patch])
  assert.deepEqual(selected.directories, ['Extras/Empty', 'Savedata'])
  const merged = gameDropFiles({ roots: [{ name: 'Release', kind: 'directory' }, { name: 'Release', kind: 'directory' }], entries: [
    { root: 0, path: '', kind: 'directory' }, { root: 0, path: 'Empty', kind: 'directory' },
    { root: 0, path: 'data.xp3', kind: 'file', source: main },
    { root: 1, path: '', kind: 'directory' }, { root: 1, path: 'Empty', kind: 'directory' },
    { root: 1, path: 'patch.xp3', kind: 'file', source: patch },
  ] })
  assert.deepEqual(merged, { directory: true, directories: ['Release/Empty'],
    files: [{ path: 'Release/data.xp3', blob: main }, { path: 'Release/patch.xp3', blob: patch }] })
  assert.deepEqual(gameDropFiles({ roots: [{ name: 'data.xp3', kind: 'file' }], entries: [
    { root: 0, path: '', kind: 'file', source: main },
  ] }), { directory: false, files: [{ path: 'data.xp3', blob: main }] })
})

test('empty directories and colliding dropped files report an import error without reading file contents', () => {
  const blob = new Blob(['unchanged'])
  blob.arrayBuffer = async () => { throw new Error('Import mapping must not read the payload') }
  assert.throws(() => gameDropFiles({ roots: [{ name: 'Release', kind: 'directory' }],
    entries: [{ root: 0, path: '', kind: 'directory' }] }), /没有可读取/)
  assert.throws(() => gameDropFiles({ roots: [{ name: 'same.xp3', kind: 'file' }, { name: 'same.xp3', kind: 'file' }], entries: [
    { root: 0, path: '', kind: 'file', source: blob }, { root: 1, path: '', kind: 'file', source: blob },
  ] }), /重复/)
  assert.throws(() => gameDropFiles({
    roots: [{ name: 'Routes', kind: 'file' }, { name: 'Routes', kind: 'directory' }], entries: [
      { root: 0, path: '', kind: 'file', source: blob },
      { root: 1, path: '', kind: 'directory' },
    ],
  }), /重复/)
  assert.equal(gameDropFiles({ roots: [{ name: 'again.xp3', kind: 'file' }], entries: [
    { root: 0, path: '', kind: 'file', source: blob },
  ] }).files[0]!.blob, blob)
})

test('whole-game imports admit hundreds of loose files while Window file-drop keeps its default root limit', async () => {
  const files = Array.from({ length: 301 }, (_, i) => new File(['file ' + i], i + '.txt')),
    transfer = { items: [], files, types: ['Files'] } as unknown as DataTransfer
  assert.throws(() => captureDrop(transfer), /top-level item budget/)
  const captured = captureDrop(transfer, 10000)
  await assert.rejects(enumerateDrop(captured, { signal: new AbortController().signal }), /Invalid captured drop/)
  const tree = await enumerateDrop(captured, { signal: new AbortController().signal, rootLimit: 10000 }), selected = gameDropFiles(tree)
  assert.equal(selected.directory, false)
  assert.equal(selected.files.length, 301)
  assert.deepEqual(selected.files.map((file) => file.path), files.map((file) => file.name))
  selected.files.forEach((file, i) => assert.equal(file.blob, files[i]))
})
