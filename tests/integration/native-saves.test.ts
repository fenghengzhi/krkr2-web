import test from 'node:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { writeNativeSaves } from '../../src/player/native-saves.ts'
import { kagControlSource, kagFiles } from '../helpers/kag-scenarios.ts'
import { orderRoute } from '../helpers/kag-bookmark-order.ts'
import assert from 'node:assert/strict'
import { MemorySaveStore, type SaveFile } from '../../src/engine/ports/saves.ts'
import { headless } from '../helpers/headless.ts'

for (const binary of [false, true]) test((binary ? 'bytecode' : 'source') +
  ': transfer a live KAG call into a differently spelled data folder and resume it after restart', async () => {
  const oldFolder = 'カ\u3099イト\u3099/', oldSlot = 'セーフ\u3099.KSD', store = new MemorySaveStore()
  const program = `
function saveChapter(){
 var state=kagSavePoint();
 (Dictionary.saveStruct incontextof state)(System.dataPath+"セーブ.ksd");
}
function readChapter(){return Scripts.evalStorage(System.dataPath+"セーブ.ksd");}
function nextChapter(){["next"].save(System.dataPath+"章/next.txt","utf-8");}
`
  const open = (directory: string, saveStore: MemorySaveStore) => headless({
    ...kagFiles, 'controls.tjs': kagControlSource, 'chapter.tjs': program,
    'startup.tjs': 'System.exitOnNoWindowStartup=false;Scripts.execStorage("controls.tjs");' + (binary
      ? 'Scripts.compileStorage("chapter.tjs","reader.cjs",false,true,false);Scripts.execStorage("reader.cjs");'
      : 'Scripts.execStorage("chapter.tjs");'),
  }, { arguments: new Map([['-datapath', '$(exepath)/' + directory]]), saveStore })
  const { session: source } = await open('First release', new MemorySaveStore())
  let selected: SaveFile[]
  try {
    await source.start()
    await source.evaluate('saveChapter()')
    selected = source.exportSaves('data-directory')
    assert.deepEqual(selected.map(row => row.path), ['セーブ.ksd'])
  } finally { await source.stop() }
  const slot = oldFolder + oldSlot, before = new TextEncoder().encode('"existing"')
  await store.commit([{ path: slot, bytes: before }])
  const { session: target } = await open('ガイド', store)
  const route = 'Alice|1|Alice|live|1|Alice|live|finished|0|1'
  try {
    await target.start()
    assert.equal(await target.evaluate('readChapter()'), 'existing')
    target.pause()
    assert.deepEqual(await target.copyVersionSaves(selected, false), { copied: 0, kept: 1 })
    const choice = target.listSaveFiles('data-directory')
    assert.deepEqual(target.exportSaves('data-directory', choice), [{ path: oldSlot, bytes: before }])
    assert.deepEqual(await target.copyVersionSaves(selected, true), { copied: 1, kept: 0 })
    assert.throws(() => target.exportSaves('data-directory', choice), /更改/)
    await target.resume()
    assert.equal(await target.evaluate('kagResumePoint(readChapter())'), route)
    await target.evaluate('nextChapter()')
    const files = target.listSaveFiles('data-directory')
    assert.deepEqual(files.map(row => row.path), [slot, oldFolder + '章/next.txt'])
    assert.deepEqual(target.exportSaves('data-directory', [files[0]!]), [{ path: oldSlot, bytes: selected[0]!.bytes }])
  } finally { await target.stop() }
  const { session: reopened } = await open('ガイド', store)
  try {
    await reopened.start()
    assert.equal(await reopened.evaluate('kagResumePoint(readChapter())'), route)
    assert.equal(await reopened.evaluate('[].load(System.dataPath+"章/next.txt","utf-8")[0]'), 'next')
    assert.deepEqual(reopened.listSaveFiles('data-directory').map(row => row.path), [slot, oldFolder + '章/next.txt'])
  } finally { await reopened.stop() }
})

for (const binary of [false, true]) test(`${binary ? 'bytecode' : 'source'}: original save files follow the configured System.dataPath across two game directories`, async () => {
  const store = new MemorySaveStore()
  const open = (root: string) => headless({
    [root + 'content-data/startup.tjs']: binary
      ? 'Scripts.compileStorage("reader.tjs",System.exePath+"reader.cjs",false,true,false);Scripts.execStorage(System.exePath+"reader.cjs");'
      : 'Scripts.execStorage("reader.tjs");',
    [root + 'content-data/reader.tjs']: 'System.exitOnNoWindowStartup=false;Storages.addAutoPath(System.exePath+"content-data/");function loadSlot(){return Scripts.evalStorage(System.dataPath+"章/Slot.ksd");}',
    [root + 'content-data/copied.ksd']: '"unrelated AutoPath asset"',
    [root + 'User Saves/章/Desktop.ksd']: '"desktop chapter 41"',
  }, { project: { directory: root + 'content-data/', executableDirectory: root },
    arguments: new Map([['-datapath', '$(exepath)/User Saves']]), saveStore: store })
  const first = (await open('Edition A/')).session
  const original = new TextEncoder().encode('"chapter 7"')
  let exported: SaveFile[]
  try {
    await first.importSaves([{ path: '章/Slot.ksd', bytes: original }], 'data-directory')
    await first.start()
    assert.equal(await first.evaluate('loadSlot()'), 'chapter 7')
    await first.evaluate('["keep"].save(System.exePath+"outside.txt")')
    exported = first.exportSaves('data-directory')
    assert.deepEqual(exported, [{ path: '章/Slot.ksd', bytes: original }])
    const chosen = first.listSaveFiles('data-directory')
    assert.deepEqual(chosen.map(row => [row.path, row.name]), [['Edition A/User Saves/章/Slot.ksd', '章/Slot.ksd']])
    assert.deepEqual(first.exportSaves('data-directory', chosen), exported)
    const gallery = first.listSaveFiles().find(row => row.path.endsWith('/outside.txt'))!
    assert.throws(() => first.exportSaves('data-directory', [gallery]), /更改/)
    await assert.rejects(first.importSaves(exported, 'data-directory'), /Pause/)
    const incoming = ['章/slot.KSD', '章/DESKTOP.ksd', '章/copied.ksd'].map((path) =>
      ({ path, bytes: new TextEncoder().encode('"copied chapter 7"') }))
    let reads = 0, finish!: (files: SaveFile[]) => void
    const delayed = () => { reads++; return new Promise<SaveFile[]>(resolve => { finish = resolve }) }
    await assert.rejects(first.copyVersionSaves(delayed, true), /暂停/)
    assert.equal(reads, 0)
    first.pause()
    const interrupted = first.copyVersionSaves(delayed, true)
    assert.equal(reads, 1)
    first.resume()
    first.pause()
    finish(incoming)
    await assert.rejects(interrupted, /暂停/)
    assert.deepEqual(first.exportSaves('data-directory'), exported)
    assert.equal((await store.load()).some(file => file.path.endsWith('/copied.ksd')), false)
    assert.deepEqual(await first.copyVersionSaves(async () => incoming, false), { copied: 1, kept: 2 })
    assert.equal(first.exportSaves('data-directory').some((file) => /desktop\.ksd$/i.test(file.path)), false,
      'Keeping an imported file must not publish an unnecessary browser override')
    await first.resume()
    assert.equal(await first.evaluate('loadSlot()'), 'chapter 7')
    assert.equal(await first.evaluate('Scripts.evalStorage(System.dataPath+"章/desktop.ksd")'), 'desktop chapter 41')
    assert.equal(await first.evaluate('Scripts.evalStorage(System.dataPath+"章/copied.ksd")'), 'copied chapter 7')
    await first.pause()
    assert.deepEqual(await first.copyVersionSaves(incoming, true), { copied: 3, kept: 0 })
    await first.resume()
    assert.equal(await first.evaluate('loadSlot()'), 'copied chapter 7')
    assert.throws(() => first.exportSaves('data-directory', chosen), /更改/)
    assert.equal(first.exportSaves('all', [gallery])[0]?.path, gallery.path)
    const changed = first.listSaveFiles('data-directory').filter(row => row.name === '章/Slot.ksd')
    assert.deepEqual(first.exportSaves('data-directory', changed), [{ path: '章/Slot.ksd', bytes: incoming[0]!.bytes }])
    assert.equal(await first.evaluate('Scripts.evalStorage(System.dataPath+"章/Desktop.ksd")'), 'copied chapter 7')
  } finally { await first.stop() }
  const second = (await open('Edition B/')).session
  try {
    assert.deepEqual(second.exportSaves('data-directory'), [])
    await second.importSaves(exported, 'data-directory')
    await second.start(); assert.equal(await second.evaluate('loadSlot()'), 'chapter 7')
    assert(second.exportSaves().some((entry) => entry.path === 'Edition A/outside.txt'))
  } finally { await second.stop() }
})

for (const mode of ['source', 'bytecode']) test(`${mode}: export a Web-written thumbnail and live KAG bookmark for the original Windows engine`, async () => {
  const program = `
var win=new Window(),image=new Layer(win,null);win.add(image);
image.setImageSize(2,1);image.setMainPixel(0,0,0x010203);image.setMainPixel(1,0,0x040506);
var slot=System.dataPath+"Slot.bmp";image.saveLayerImage(slot,"bmp24");
var previous=%[chapter:"previous"];(Dictionary.saveStruct incontextof previous)(slot,"o62");
// A thumbnail and its appended bookmark share one Windows file, even when
// the game spells the slot differently while overwriting it.
image.setMainPixel(0,0,0x123456);image.setMainPixel(1,0,0xabcdef);
image.saveLayerImage(System.dataPath+"sLOT.BMP","bmp24");
var checkpoint=kagSavePoint(),orderOwner=new OrderParser();
checkpoint.seat=orderSeed(orderOwner);invalidate orderOwner;
(Dictionary.saveStruct incontextof checkpoint)(System.dataPath+"SLOT.bmp","o62");
`
  const { session } = await headless({ ...kagFiles, 'controls.tjs': kagControlSource, 'export.tjs': program,
    'startup.tjs': 'System.exitOnNoWindowStartup=false;Scripts.execStorage("controls.tjs");' + (mode === 'source'
      ? 'Scripts.execStorage("export.tjs");' : 'Scripts.compileStorage("export.tjs","export.cjs",false,true,false);Scripts.execStorage("export.cjs");') })
  try {
    await session.start()
    const files = session.exportSaves('data-directory')
    assert.deepEqual(files.map((f) => f.path), ['Slot.bmp'])
    const slot = Buffer.from(files[0]!.bytes)
    assert.equal(slot.toString('ascii', 0, 2), 'BM'); assert.equal(slot.readUInt32LE(2), 62)
    assert.deepEqual([...slot.subarray(54, 62)], [0x56, 0x34, 0x12, 0xef, 0xcd, 0xab, 0, 0])
    assert(slot.length > 62)
    assert.equal(await session.evaluate('kagResumePoint(Scripts.evalStorage(slot,"o62"))'), 'Alice|1|Alice|live|1|Alice|live|finished|0|1')
    assert.equal(await session.evaluate('orderReadSlot(Scripts.evalStorage(slot,"o62"))'), orderRoute)
    const zip = Buffer.from(await (await writeNativeSaves(files)).arrayBuffer())
    const dir = resolve('out/ci/web-native-saves')
    await mkdir(dir, { recursive: true })
    const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
    await writeFile(resolve(dir, mode + '.zip'), zip)
    await writeFile(resolve(dir, mode + '.json'), JSON.stringify({
      commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT, mode,
      zipSha256: sha(zip), file: 'Slot.bmp', fileSha256: sha(slot), bytes: slot.length,
    }, null, 2))
  } finally { await session.stop() }
})
