import assert from 'node:assert/strict'
import test from 'node:test'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { consoleAnswer, consoleFiles, consoleGame } from '../helpers/kag-console.ts'
import { chapterResults, compareChapterLog, kagErrorScene } from '../helpers/kag-error-scene.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected VM')
const createRuntime = await loadHeadlessRuntime(variant)

for (const binary of [false, true]) {
  const mode = variant + '/' + (binary ? 'bytecode' : 'source')
  test(mode + ': both KAG error chapters resume and match the recorded Windows frames after compact',
    { timeout: 90000 }, async t => {
      const { files, source } = kagErrorScene(binary)
      const { session } = await headless({ ...files, 'startup.tjs': source }, { createRuntime })
      t.after(async () => {
        await session.stop()
        assert(Object.values(session.inspectOwnership()).every(count => count === 0))
      })
      await session.start()
      const windowId = Number(await session.evaluate('episodeWindow.__windowId'))
      for (const [index, expected] of chapterResults.entries()) {
        await session.input({ type: 'down', windowId, x: 120, y: 64, button: 0, shift: 8, clicks: 0 })
        await session.input({ type: 'up', windowId, x: 120, y: 64, button: 0, shift: 0, clicks: 1 })
        await session.idle()
        assert.equal(await session.evaluate('chapter'), String(index + 1))
        assert.equal(await session.evaluate('report'), expected)
        assert.equal(session.inspectOwnership().kagOperations, 0)
        assert.equal(session.inspectOwnership().kagParsers, 0)
      }
      const saves = session.exportSaves()
      if (binary) assert(saves.some(item => item.path === 'savedata/kag-controls.cjs'))
      const log = saves.find(item => item.path === 'savedata/krkr.console.log')
      assert(log)
      compareChapterLog(log.bytes, binary)
    })

  test(mode + ': nested KAG native errors report the suspended game call once and resume its catch', async () => {
    const { session } = await headless(consoleFiles(binary), { createRuntime })
    try {
      await session.start()
      assert.equal(await session.evaluate('playDiagnostic()'), consoleAnswer)
      const bytes = session.exportSaves().find(item => item.path === 'savedata/krkr.console.log')?.bytes
      assert(bytes)
      const log = new TextDecoder('utf-16le').decode(bytes)
      assert.doesNotMatch(log, /krkr2-web\/kag\.tjs/)
      const rows = log.split(/\r?\n/).map(row => row.replace(/^\d\d:\d\d:\d\d /, ''))
      const headers = rows.filter(row => row.startsWith('==== An exception'))
      assert.equal(headers.length, 3)
      assert.equal(await session.evaluate('notices.join("|")'), headers.join('|'))
      for (const [i, method] of ['callLabel', 'getNextTag', 'assign'].entries()) {
        const header = headers[i], start = rows.indexOf(header)
        const match = /^==== An exception occured at story\.(tjs|cjs)\((\d+)\)\[\(function\) (\w+)\], VM ip = (\d+) ====$/.exec(header)
        assert(match, header)
        assert.equal(match[1], binary ? 'cjs' : 'tjs')
        assert.equal(match[3], i === 0 ? 'onScenarioLoaded' : 'readScene')
        assert.equal(rows[start + 1], '-- Disassembled VM code --')
        const source = consoleGame.split('\n').findIndex(line => line.includes('try{' + method + '('))
        assert(source >= 0)
        assert.equal(Number(match[2]), binary ? 1 : source + 1)
        assert.equal(rows[start + 2], binary ? '#(1) Bytecode.' : '#(' + match[2] + ') ' + consoleGame.split('\n')[source])
        const dump = rows.indexOf('-- Register dump --', start + 1)
        if (binary) assert.equal(dump, start + 4)
        const op = /^(\d{8}) calld %0, %-2\.\*(\d+)\((%\d+)?\)\t\/\/ \*\2 = \(string\)"(\w+)"$/.exec(rows[dump - 1])
        assert(op, rows[dump - 1])
        assert.equal(Number(op[1]), Number(match[4]))
        assert.equal(op[4], method)
        const end = rows.indexOf('-'.repeat(header.length), dump + 1)
        assert(end > dump + 1)
        const registers = rows.slice(dump + 1, end).join('  ')
        assert.match(registers, /%0=\(void\)/)
        if (i === 2) assert(registers.includes(op[3] + '=(int)42'))
      }
      assert.equal(session.inspectOwnership().kagOperations, 0)
      assert.equal(session.inspectOwnership().kagParsers, 0)
      assert.equal(await session.evaluate('6*7'), '42')
    } finally {
      await session.stop()
      assert.equal(session.snapshot().handles, 0)
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    }
  })
}
