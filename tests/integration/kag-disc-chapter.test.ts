import assert from 'node:assert/strict'
import test from 'node:test'
import { readText } from '../../src/backends/files/text-codecs.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import type { SessionDependencies } from '../../src/engine/session.ts'
import { createHeadlessRuntime, headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { chapterDisc, chapterResults, chapterSource, chapterStartup } from '../helpers/kag-disc-chapter.ts'

const variant = process.env.KRKR_DISC_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected disc test runtime')
const createRuntime = variant === 'jspi' ? await loadHeadlessRuntime(variant) : createHeadlessRuntime
const first = chapterDisc('A'), second = chapterDisc('B')
const insert = { kind: 'insert', drive: 'D', cue: 'Story.iso' } as const
const replacement = async () => [{ name: insert.cue, size: second.buffer.length, read: async () => second.buffer }]

function open(binary: boolean, extra: Partial<SessionDependencies> = {}) {
  const delimiter = binary ? '#' : '>'
  return headless({
    'startup.tjs': chapterStartup(binary),
    'reading.tjs': chapterSource.replaceAll('Archive.zip>', 'Archive.zip' + delimiter),
    'Fallback/priority.ks': '[sign disc=local]',
    'Story.iso': first.buffer,
  }, { createRuntime, arguments: new Map([['-arcdelim', delimiter]]),
    cddaDiscs: [{ drive: 'D', cue: 'Story.iso' }], ...extra })
}

for (const binary of [false, true]) {
  const mode = variant + (binary ? '/bytecode' : '/source')
  test(mode + ': local calls finish on the old disc, explicit chapter requests and bookmarks read the inserted one',
    { timeout: 90000 }, async t => {
      const saveStore = new MemorySaveStore()
      let original: Uint8Array | undefined
      for (const reopen of [false, true]) {
        const { session } = await open(binary, { saveStore })
        const read = (expression: string) => session.evaluate(expression)
        try {
          await session.start()
          assert.equal(await read('enterChapter()'), chapterResults.enter)
          // A rejected insertion must not retire the existing chapter.
          await assert.rejects(session.changeDisc({ ...insert, cue: 'absent.iso' }))
          assert.equal(await read('[chapterSign(directBook,directPath),directBook.loads].join("|")'), 'A|1')
          await session.changeDisc(insert, replacement)
          assert.equal(await read('resumeChapter()'), chapterResults.resume)
          assert.equal(await read('changeChapter()'), chapterResults.change)
          assert.equal(await read('Storages.getPlacedPath("priority.ks")'),
            'file://./d/archive.zip' + (binary ? '#' : '>') + 'priority.ks')
          assert.equal(await read('Storages.searchCD("KRKR_SWAP_B")'), 'D')
          if (!reopen) assert.equal(await read('saveChapter(' + binary + ')'), chapterResults.saved)
          assert.equal(await read('restoreChapter()'), 'B|act.ks|*gate|0')
          const saved = session.exportSaves().find(item => item.path === 'savedata/chapter.kdt')?.bytes
          assert(saved?.length)
          if (binary) assert.equal(Buffer.from(saved).toString('ascii', 0, 8), 'KBAD100\0')
          else assert(new TextDecoder('utf-16le').decode(saved).includes('*gate'))
          if (reopen) assert.deepEqual(saved, original)
          else original = saved.slice()
          await session.changeDisc({ kind: 'eject', drive: 'D' })
          assert.equal(await read('emptyDrive()'), chapterResults.empty)
          await session.changeDisc({ kind: 'reset', drive: 'D' })
          assert.equal(await read('resetChapter()'), chapterResults.reset)
          assert.equal(await read('restoreChapter()'), 'A|act.ks|*gate|0')
          assert.deepEqual(session.exportSaves().find(item => item.path === 'savedata/chapter.kdt')?.bytes, original)
          t.diagnostic(JSON.stringify({ reopen, mode, original: first.item.sha256, inserted: second.item.sha256,
            slot: saved.length, source: await read('Storages.getPlacedPath("act.ks")') }))
        } finally { await session.stop() }
        assert.equal(session.snapshot().handles, 0)
        assert(Object.values(session.inspectOwnership()).every(count => count === 0))
      }
    })

  test(mode + ': a suspended read finishes its old text without supplying that text to the next request',
    { timeout: 60000 }, async () => {
      let enter!: () => void, release!: () => void, old = 0, updated = 0
      const reading = new Promise<void>(resolve => { enter = resolve })
      const hold = new Promise<void>(resolve => { release = resolve })
      const { session } = await open(binary, {
        async readText(...args) {
          const source = await readText(...args)
          if (source.startsWith('*gate|Disc A')) { old++; enter(); await hold }
          if (source.startsWith('*gate|Disc B')) updated++
          return source
        },
      })
      let pending: Promise<string> | undefined
      try {
        await session.start()
        pending = session.evaluate('chapterSign(directBook,directPath)')
        await Promise.race([reading, pending.then(() => assert.fail('Read completed before the swap'))])
        await session.changeDisc(insert, replacement)
        release()
        assert.equal(await pending, 'A')
        assert.equal(await session.evaluate('chapterSign(directBook,directPath)'), 'B')
        assert.equal(await session.evaluate('chapterSign(copyBook,directPath)'), 'B')
        assert.equal(await session.evaluate('directBook.loads'), '2')
        assert.deepEqual([old, updated], [1, 1])
      } finally { release(); await pending?.catch(() => {}); await session.stop() }
      assert.equal(session.snapshot().handles, 0)
    })
}

test(variant + ': changing a lower priority drive keeps a live and a shared chapter from the winning drive',
  { timeout: 60000 }, async () => {
    let reads = 0
    const { session } = await open(false, {
      cddaDiscs: [{ drive: 'D', cue: 'Story.iso' }, { drive: 'E', cue: 'Story.iso' }],
      async readText(...args) {
        const source = await readText(...args)
        if (source.startsWith('*gate|Disc ')) reads++
        return source
      },
    })
    try {
      await session.start()
      await session.evaluate('(Storages.addAutoPath("E:/Routes/"),Storages.addAutoPath("D:/Routes/"),1)')
      // The original parser's shared cache retains a rewritten local file
      // until Clear or compaction. Changing either drive must not evict it.
      const local = 'System.dataPath+"local.ks"'
      await session.evaluate('(["[sign disc=initial]"].save(' + local + '),1)')
      assert.equal(await session.evaluate('chapterSign(packedBook,' + local + ')'), 'initial')
      await session.evaluate('(["[sign disc=revised]"].save(' + local + '),1)')
      assert.equal(await session.evaluate('chapterSign(actBook,actPath)'), 'A')
      await session.changeDisc({ ...insert, drive: 'E' }, replacement)
      assert.equal(await session.evaluate('chapterSign(actBook,actPath)'), 'A')
      assert.equal(await session.evaluate('chapterSign(copyBook,actPath)'), 'A')
      assert.equal(await session.evaluate('actBook.loads'), '1')
      assert.equal(reads, 1)
      await session.changeDisc({ kind: 'eject', drive: 'D' })
      assert.equal(await session.evaluate('chapterSign(actBook,actPath)'), 'B')
      assert.equal(await session.evaluate('Storages.getPlacedPath("act.ks")'), 'file://./e/routes/act.ks')
      assert.equal(reads, 2)
      await session.changeDisc({ kind: 'reset', drive: 'D' })
      assert.equal(await session.evaluate('chapterSign(actBook,actPath)'), 'A')
      assert.equal(await session.evaluate('actBook.loads'), '3')
      assert.equal(reads, 3)
      assert.equal(await session.evaluate('chapterSign(packedBook,' + local + ')'), 'initial')
      assert.equal(await session.evaluate('chapterSign(virtualBook,' + local + ')'), 'initial')
      await session.evaluate('(virtualBook.clear(),1)')
      assert.equal(await session.evaluate('chapterSign(packedBook,' + local + ')'), 'initial')
      assert.equal(await session.evaluate('chapterSign(virtualBook,' + local + ')'), 'revised')
      assert.equal(await session.evaluate('packedBook.loads'), '1')
    } finally { await session.stop() }
  })
