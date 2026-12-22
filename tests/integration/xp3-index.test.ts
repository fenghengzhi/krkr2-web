import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import { archiveReader } from '../../src/backends/files/archive-reader.ts'
import { importResources } from '../../src/backends/files/import-resources.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { embedXp3, xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { splitXp3Index, xp3Field, xp3Size } from '../helpers/xp3-index-fixtures.ts'
import { solidBmp } from '../helpers/archive-patch.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected XP3 test runtime')
const createRuntime = await loadHeadlessRuntime(variant)

const script = String.raw`
var win=new Window(),image=new Layer(win,null);
win.visible=true;win.setInnerSize(3,2);image.setSize(3,2);
var path=System.dataPath+"chapter.kdt",loaded=Storages.isExistentStorage(path);
var route=Scripts.evalStorage("chapters/first.tjs");
route+=Scripts.evalStorage("chapters/last.tjs");
image.loadImages("opening.bmp");
var ticket=0x20000000000025;
if(loaded){
 var stored=Scripts.evalStorage(path);
 if(stored.ticket!==ticket || stored.route!==route || stored.color!=image.getMainPixel(1,1))
  throw new Exception("Lost original checkpoint");
}else{
 var bookmark=%[ticket:ticket,route:route,color:image.getMainPixel(1,1)];
 (Dictionary.saveStruct incontextof bookmark)(path,"b");
}
Debug.message("chapter-stream:"+route+":"+int(loaded));
`

// Keep file payloads and segment addresses unchanged. Alternate zlib and
// raw indexes, then split in the middle of a continuation pointer.
function edition(binary: boolean) {
  const files: Record<string, string | Uint8Array> = { 'opening.bmp': solidBmp(0x3765a2), 'chapters/first.tjs': '19' }
  for (let i = 0; i < 72; i++) files['scene/' + i + '.ks'] = 'chapter ' + i
  files['chapters/last.tjs'] = '23'
  files['chapter.tjs'] = script
  files['startup.tjs'] = binary
    ? 'Scripts.compileStorage("chapter.tjs",System.dataPath+"chapter.cjs",false,true,false);Scripts.execStorage(System.dataPath+"chapter.cjs");'
    : 'Scripts.execStorage("chapter.tjs");'
  const raw = xp3Fixture(files, { continuation: true }), prefix = raw.bytes.subarray(0, raw.indexOffsets[0]!)
  const output = [prefix]
  let cursor = prefix.length, cut = 0
  for (const [i, at] of raw.indexOffsets.entries()) {
    const count = Number(raw.bytes.readBigUInt64LE(at + 1)), table = raw.bytes.subarray(at + 9, at + 9 + count)
    const more = i + 1 < raw.indexOffsets.length, encoded = i % 2 ? deflateSync(table) : table
    const part = Buffer.concat([Buffer.from([(more ? 0x80 : 0) | (i % 2)]), xp3Size(encoded.length),
      ...(i % 2 ? [xp3Size(count)] : []), encoded])
    output.push(part)
    cursor += part.length
    if (i === 63) cut = cursor + 3
    if (more) { cursor += 8; output.push(xp3Size(cursor)) }
  }
  const data = embedXp3(Buffer.concat(output), 128)
  return [data.subarray(0, 128 + cut), data.subarray(128 + cut)].map((bytes, i) => ({
    path: 'novel.exe.00' + (i + 1), blob: new Blob([Uint8Array.from(bytes).buffer]),
  })).reverse()
}

for (const binary of [false, true]) {
  test(`${variant}/${binary ? 'compiled' : 'source'}: opening art, chapter and save survive a split executable with 77 mixed XP3 indexes`, { timeout: 60000 }, async () => {
    const files = edition(binary), saveStore = new MemorySaveStore()
    let slot: Uint8Array | undefined
    for (const reopen of [false, true]) {
      const check = async () => {}
      const resources = await importResources(reopen ? [...files].reverse() : files, check, undefined, { lazyArchives: true })
      assert.deepEqual(resources.map(file => file.name), ['novel.exe'])
      const game = await prepareProject(resources, { mode: 'auto' }, archiveReader, check)
      assert.equal(game.project?.directory, 'novel.exe>')
      const { session, logs } = await headless({}, { createRuntime, saveStore, project: game.project })
      try {
        session.mount(game.resources)
        await session.start()
        assert(logs.includes('chapter-stream:42:' + Number(reopen)))
        assert.equal(await session.evaluate('image.getMainPixel(1,1)'), String(0x3765a2))
        assert.equal(await session.evaluate('Storages.getPlacedPath("scene/71.ks")'), 'game://./novel.exe>scene/71.ks')
        assert.equal(await session.evaluate('int(ticket===9007199254741029)'), '1')
        const saves = session.exportSaves(), save = saves.find(row => row.path === 'savedata/chapter.kdt')
        assert(save)
        assert.equal(Buffer.from(save.bytes).toString('ascii', 0, 8), 'KBAD100\0')
        if (binary) assert(saves.some(row => row.path === 'savedata/chapter.cjs' && Buffer.from(row.bytes).toString('ascii', 0, 4) === 'TJS2'))
        if (reopen) assert.deepEqual(save.bytes, slot)
        else slot = Uint8Array.from(save.bytes)
      } finally {
        await session.stop()
        assert(Object.values(session.inspectOwnership()).every(n => n === 0))
      }
    }
  })
}

// An incompressible extension keeps the second read pending after an
// apparently complete File. The script must never see that provisional name.
function slowIndex() {
  const { prefix, table } = splitXp3Index(xp3Fixture({ 'chapter.tjs': '42' }).bytes)
  const extra = Buffer.alloc(4 * 65536)
  let seed = 127
  for (let i = 0; i < extra.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    extra[i] = seed >>> 24
  }
  const plain = Buffer.concat([table, xp3Field('xtra', extra)]), packed = deflateSync(plain)
  return { bytes: Buffer.concat([prefix, Buffer.from([1]), xp3Size(packed.length), xp3Size(plain.length), packed]),
    body: prefix.length + 17 }
}

test(variant + ': a script can catch an invalid index trailer and retry after the volume is restored', { timeout: 60000 }, async () => {
  const { session } = await headless({ 'startup.tjs': 'System.exitOnNoWindowStartup=false;' }, { createRuntime })
  const { bytes, body } = slowIndex(), damaged = Buffer.from(bytes)
  damaged[damaged.length - 1]! ^= 1
  let volume = damaged, opens = 0, payloadReads = 0
  try {
    session.mount([{ name: 'book.xp3', size: bytes.length, archiveAliases: false,
      async read() { throw new Error('Whole archive read') },
      source: { size: bytes.length, async read(start, length) {
        if (start === body) opens++
        if (start === 19) payloadReads++
        return volume.subarray(start, start + length)
      } },
    }])
    await session.start()
    const read = () => session.evaluate(`(function(){
      System.assignMessage("TVPUncompressionFailed","index-failed");
      try{return Scripts.evalStorage("book.xp3>chapter.tjs");}catch(e){return e.message;}
    })()`)
    assert.equal(await read(), 'index-failed')
    assert.deepEqual([opens, payloadReads], [1, 0])
    volume = bytes
    assert.equal(await read(), '42')
    assert.equal(await read(), '42')
    assert.equal(opens, 2)
    assert(payloadReads > 0)
  } finally { await session.stop() }
})

test(variant + ': stopping a script midway through indexing never resumes a cancelled archive or publishes its entries', { timeout: 60000 }, async () => {
  const { session, logs } = await headless({ 'startup.tjs': 'System.exitOnNoWindowStartup=false;' }, { createRuntime })
  const { bytes, body } = slowIndex(), reads: number[] = []
  let release!: () => void, entered!: () => void
  const gate = new Promise<void>(resolve => { release = resolve }), waiting = new Promise<void>(resolve => { entered = resolve })
  try {
    session.mount([{ name: 'book.xp3', size: bytes.length, archiveAliases: false,
      async read() { throw new Error('Whole archive read') },
      source: { size: bytes.length, async read(start, length) {
        assert(length <= 65536)
        reads.push(start)
        if (start === body + 65536) { entered(); await gate }
        return bytes.subarray(start, start + length)
      } },
    }])
    await session.start()
    const reading = session.evaluate('Debug.message("indexed:"+Scripts.evalStorage("book.xp3>chapter.tjs"))')
    await Promise.race([waiting, reading.then(() => assert.fail('Published the first File before the end of the index'))])
    const failure = assert.rejects(reading, /cancel|disposed|stopped/i)
    const before = reads.slice()
    await session.stop()
    release()
    await failure
    await new Promise<void>(resolve => setImmediate(resolve))
    assert.deepEqual(reads, before)
    assert.equal(logs.includes('indexed:42'), false)
    assert.equal(session.snapshot().resources, 0)
    assert(Object.values(session.inspectOwnership()).every(n => n === 0))
  } finally { release(); await session.stop() }
})
