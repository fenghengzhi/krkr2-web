import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { headless } from '../helpers/headless.ts'
import { scriptsFixture, reentrantScriptsFixture } from '../helpers/scripts-fixture.ts'
import { MemorySaveStore, type SaveFile } from '../../src/engine/ports/saves.ts'
import type { EngineSession } from '../../src/engine/session.ts'

const debug = { arguments: new Map([['-debug', 'yes']]) }
// The console evaluates one expression; explicitly use script mode for statements.
const execute = (session: EngineSession, source: string) =>
  session.evaluate(`Scripts.exec(${JSON.stringify(source)},"test-commands.tjs")`)
const bytes = (files: SaveFile[], name: string) => {
  const file = files.find((file) => file.path === name)
  assert(file, 'Missing output ' + name)
  return file.bytes
}
const text = (hex: string, prefix = '', suffix = '') =>
  Buffer.concat([Buffer.from(prefix), Buffer.from(hex, 'hex'), Buffer.from(suffix)])
function debugPositions(bytes: Uint8Array) {
  const data = Buffer.from(bytes)
  const objects = 12 + data.readUInt32LE(16)
  assert.equal(data.toString('ascii', objects, objects + 4), 'OBJS')
  const count = data.readUInt32LE(objects + 12),
    positions: number[] = []
  let offset = objects + 16
  for (let i = 0; i < count; i++) {
    assert.equal(data.toString('ascii', offset, offset + 4), 'TJS2')
    const size = data.readUInt32LE(offset + 4),
      start = offset + 8
    const entries = data.readUInt32LE(start + 12 * 4)
    for (let entry = 0; entry < entries; entry++)
      positions.push(data.readUInt32LE(start + 13 * 4 + entries * 4 + entry * 4))
    offset += size + 8
  }
  assert.equal(offset, bytes.length)
  return positions
}

test('Scripts has native class/method, coercion, reflection and missing-member behavior', async () => {
  const { session, logs } = await headless(scriptsFixture, debug)
  try {
    await session.start()
    assert(logs.includes('native-scripts-ready'))
    assert.equal(
      Buffer.from(bytes(session.exportSaves(), 'savedata/native.cjs').subarray(0, 4)).toString(),
      'TJS2',
    )
  } finally {
    await session.stop()
  }
})

test('nested successful and failed compilation preserves outer class metadata in a fresh VM', async () => {
  const { session, logs } = await headless(reentrantScriptsFixture)
  let output: Uint8Array
  try {
    await session.start()
    assert(logs.includes('reentrant-scripts-ready'))
    output = bytes(session.exportSaves(), 'savedata/outer-reentrant.cjs')
  } finally {
    await session.stop()
  }
  const fresh = await headless({
    'startup.tjs': 'var sourceRuns=0;Scripts.execStorage("outer.cjs");',
    'outer.cjs': output!,
  })
  try {
    await fresh.session.start()
    assert.equal(await fresh.session.evaluate('outerResult'), '84')
    assert.equal(await fresh.session.evaluate('sourceRuns'), '1')
  } finally {
    await fresh.session.stop()
  }
})

test('a fresh VM constructs a game class whose base comes from a qualified name in exported bytecode', async () => {
  const source = `
    class GamePanel { var label; function GamePanel(value){label=value;} function describe(){return label;} }
    var sceneTypes=%[panels:%[base:GamePanel]];
    class HistoryPanel extends global.sceneTypes.panels.base {
      function HistoryPanel(){super.GamePanel("history");}
    }
    var panel=new HistoryPanel();
  `
  const original = await headless({ 'panel.tjs': source, 'startup.tjs': 'Scripts.execStorage("panel.tjs");' })
  let binaries: SaveFile[]
  try {
    await original.session.start()
    assert.equal(await original.session.evaluate('panel.describe()'), 'history')
    for (const debug of [false, true])
      await original.session.evaluate(`Scripts.compileStorage("panel.tjs","savedata/panel-${debug}.cjs",false,${debug},false)`)
    binaries = original.session.exportSaves()
  } finally { await original.session.stop() }

  for (const debug of [false, true]) {
    const fresh = await headless({
      'startup.tjs': 'Scripts.execStorage("panel.cjs");',
      'panel.cjs': bytes(binaries, `savedata/panel-${debug}.cjs`),
    })
    try {
      await fresh.session.start()
      assert.equal(await fresh.session.evaluate('[panel.describe(),int(panel instanceof "GamePanel")].join(",")'), 'history,1')
    } finally { await fresh.session.stop() }
  }
})

test('native exec/eval and storage calls preserve exact caller frames without bootstrap wrappers', async () => {
  const { session } = await headless(
    {
      'startup.tjs': [
        'function caller(){',
        '  Scripts.exec("global.direct=Scripts.getTraceString();","inline.tjs","40");',
        '  global.loaded=Scripts.evalStorage("folder/trace.tjs");',
        '}',
        'caller();',
        'var unnamed=Scripts.eval("Scripts.getTraceString()",void,void);',
      ].join('\n'),
      'folder/trace.tjs': 'Scripts.getTraceString()',
    },
    debug,
  )
  try {
    await session.start()
    assert.equal(
      await session.evaluate('direct'),
      'inline.tjs(41)[(top level script) global] <-- startup.tjs(2)[(function) caller] <-- startup.tjs(5)[(top level script) global]',
    )
    assert.equal(
      await session.evaluate('loaded'),
      'trace.tjs(1)[(top level script) global] <-- startup.tjs(3)[(function) caller] <-- startup.tjs(5)[(top level script) global]',
    )
    assert.match(
      await session.evaluate('unnamed'),
      /^anonymous@0x0x[0-9a-f]+\(1\)\[\(top level script\) global\] <-- startup.tjs\(6\)\[\(top level script\) global\]$/,
    )
  } finally {
    await session.stop()
  }
})

test('compileStorage honors result, debug and expression flags and does not execute while compiling', async () => {
  const { session } = await headless(
    {
      'startup.tjs': 'var executed=0;',
      'expression.tjs': '(global.executed+=1,42)',
      'program.tjs': 'global.executed+=1;',
      'trace.tjs': '\n\nScripts.getTraceString()',
    },
    debug,
  )
  try {
    await session.start()
    let executed = 0
    for (const expression of [false, true])
      for (const result of [false, true])
        for (const outputDebug of [false, true]) {
          const output = `savedata/flags-${Number(expression)}${Number(result)}${Number(outputDebug)}.cjs`
          await session.evaluate(
            `Scripts.compileStorage("${expression ? 'expression' : 'program'}.tjs","${output}",${result},${outputDebug},${expression})`,
          )
          assert.equal(await session.evaluate('executed'), String(executed))
          const value = await session.evaluate(`Scripts.evalStorage("${output}")`)
          if (expression) assert.equal(value, result ? '42' : 'undefined')
          assert.equal(await session.evaluate('executed'), String(++executed))
          assert.equal(
            Buffer.from(bytes(session.exportSaves(), output).subarray(0, 4)).toString(),
            'TJS2',
          )
        }
    for (const outputDebug of [false, true]) {
      await session.evaluate(
        `Scripts.compileStorage("trace.tjs","savedata/trace.cjs",true,${outputDebug},true)`,
      )
      const positions = debugPositions(bytes(session.exportSaves(), 'savedata/trace.cjs'))
      if (outputDebug) assert(positions.length > 0 && positions.some((position) => position >= 2))
      else assert.deepEqual(positions, [])
      // Native bytecode stores character positions but no original line table.
      assert.match(
        await session.evaluate('Scripts.evalStorage("savedata/trace.cjs")'),
        /^trace.cjs\(1\)/,
      )
    }
  } finally {
    await session.stop()
  }
})

test('compileStorage preserves unread inputs and truncates an opened output on compilation failure', async () => {
  const store = new MemorySaveStore()
  await store.commit([{ path: 'savedata/output.cjs', bytes: Buffer.from('old-output') }])
  const { session } = await headless(
    { 'startup.tjs': 'var caught=0;', 'bad.tjs': 'function {' },
    { saveStore: store },
  )
  try {
    await session.start()
    await execute(
      session,
      'try{Scripts.compileStorage("absent.tjs","savedata/output.cjs");}catch(e){caught++;}',
    )
    assert.equal(
      Buffer.from(bytes(session.exportSaves(), 'savedata/output.cjs')).toString(),
      'old-output',
    )
    await execute(
      session,
      'try{Scripts.compileStorage("bad.tjs","savedata/output.cjs");}catch(e){caught++;}',
    )
    assert.equal(bytes(session.exportSaves(), 'savedata/output.cjs').length, 0)
    assert.equal(bytes(await store.load(), 'savedata/output.cjs').length, 0)
    await execute(
      session,
      'try{Scripts.compileStorage("bad.tjs","data.xp3>out.cjs");}catch(e){caught++;}',
    )
    assert.equal(await session.evaluate('caught'), '3')
    assert(!session.exportSaves().some((file) => file.path.includes('>')))
  } finally {
    await session.stop()
  }
})

test('textEncoding controls script, native text, KAG and compile reads while BOM and explicit modes win', async () => {
  const { session } = await headless({
    'startup.tjs': 'var initialEncoding=Scripts.textEncoding;',
    'sjis.tjs': text('93fa967b8cea', 'var japanese="', '";'),
    'gbk.txt': text('d6d0cec4'),
    'gbk.ks': text('d6d0cec4'),
    'gbk-expression.tjs': text('d6d0cec4', '"', '"'),
    'bom.tjs': Buffer.from('\ufeff"😀"'),
    'double-bom.txt': Buffer.from('\ufeff\ufefftext'),
    'utf8.tjs': '"日本語😀"',
  })
  try {
    await session.start()
    assert.equal(await session.evaluate('initialEncoding'), 'UTF-8')
    for (const alias of ['SJIS', 'shiftjis', 'shift_jis', 'shift-jis']) {
      await execute(session, `Scripts.textEncoding="${alias}";Scripts.execStorage("sjis.tjs");`)
      assert.equal(await session.evaluate('japanese'), '日本語')
      assert.equal(await session.evaluate('Scripts.textEncoding'), alias)
    }
    await execute(session, 'Scripts.textEncoding="GBK";var lines=[].load("gbk.txt");')
    assert.equal(await session.evaluate('lines[0]'), '中文')
    await execute(
      session,
      'var parser=new KAGParser();parser.debugLevel=tkdlNone;parser.loadScenario("gbk.ks");',
    )
    assert.equal(
      await session.evaluate('parser.getNextTag().text+parser.getNextTag().text'),
      '中文',
    )
    await session.evaluate(
      'Scripts.compileStorage("gbk-expression.tjs","savedata/chinese.cjs",true,false,true)',
    )
    assert.equal(await session.evaluate('Scripts.evalStorage("savedata/chinese.cjs")'), '中文')
    assert.equal(await session.evaluate('Scripts.evalStorage("bom.tjs")'), '😀')
    assert.equal(await session.evaluate('[].load("double-bom.txt")[0]'), '\ufefftext')
    assert.equal(await session.evaluate('Scripts.evalStorage("utf8.tjs","utf-8")'), '日本語😀')
    await execute(
      session,
      'var rejected=false;try{Scripts.textEncoding="unsupported";}catch(e){rejected=true;}',
    )
    assert.equal(await session.evaluate('rejected'), '1')
    assert.equal(await session.evaluate('Scripts.textEncoding'), 'unsupported')
    assert.equal(await session.evaluate('[].load("gbk.txt")[0]'), '中文')
    await session.evaluate('Scripts.textEncoding="UTF8";')
    assert.equal(await session.evaluate('Scripts.evalStorage("utf8.tjs")'), '日本語😀')
  } finally {
    await session.stop()
  }
})

// Literal game bytes, independent of the browser's decoder. C3 A9 is also
// legal UTF-8, so initial Western text cannot use the automatic UTF-8 probe.
for (const [scriptEncoding, hex, title] of [
  ['big5', 'a4a4a4e5', '中文'], ['gbk', 'd6d0cec4', '中文'],
  ['windows-1252', 'c3a9', 'Ã©'], ['shift_jis', '93fa967b', '日本'],
  ['euc-kr', 'b0a18141', '가갂'], ['windows-1251', 'c4e8f1ea', 'Диск'],
  ['windows-1250', 'a3f3649f', 'Łódź'], ['windows-1254', 'ddf064fd72', 'İğdır'],
  ['utf-8', 'e99baa', '雪'],
] as const) {
  test(`load ${scriptEncoding} startup, chapter and compiled scripts before a game sets its decoder`, async () => {
    const { session } = await headless({
      'startup.tjs': text(hex, 'var opening="', '";var gameParser=new KAGParser();gameParser.loadScenario("first.ks");'),
      'first.ks': text(hex), 'title.txt': text(hex),
      'chapter.tjs': text(hex, '"', '"'), 'japanese.tjs': text('93fa967b', '"', '"'),
      'unicode.tjs': Buffer.from('\ufeff"🎮"', 'utf16le'), 'explicit.tjs': '"🎮"',
    }, { scriptEncoding })
    try {
      await session.start()
      assert.equal(await session.evaluate('opening'), title)
      assert.equal(await session.evaluate(Array.from(title, () => 'gameParser.getNextTag().text').join('+')), title)
      assert.equal(await session.evaluate('[].load("title.txt")[0]'), title)
      await session.evaluate('Scripts.compileStorage("chapter.tjs",System.dataPath+"chapter.cjs",true,false,true)')
      assert.equal(await session.evaluate('Scripts.evalStorage(System.dataPath+"chapter.cjs")'), title)
      assert.equal(await session.evaluate('Scripts.evalStorage("explicit.tjs","utf-8")'), '🎮')
      assert.equal(await session.evaluate('Scripts.evalStorage("unicode.tjs")'), '🎮')
      if (scriptEncoding === 'windows-1250' || scriptEncoding === 'windows-1254') {
        await execute(session, `var playerEncodingRejected=false;try{Scripts.textEncoding=${JSON.stringify(scriptEncoding)};}catch(e){playerEncodingRejected=true;}`)
        assert.equal(await session.evaluate('playerEncodingRejected'), '1', 'Player settings do not extend the stock Scripts setter')
        assert.equal(await session.evaluate('Scripts.textEncoding'), scriptEncoding)
        assert.equal(await session.evaluate('Scripts.evalStorage("chapter.tjs")'), title, 'Rejected setter preserves the launch decoder')
      }
      await execute(session, 'Scripts.textEncoding="SJIS";')
      assert.equal(await session.evaluate('Scripts.evalStorage("japanese.tjs")'), '日本')
      assert.equal(session.snapshot().scriptEncoding, scriptEncoding, 'restart uses the original launch preference')
    } finally { await session.stop() }
  })
}

for (const cancelled of [false, true])
  test(`compileStorage ${cancelled ? 'cancels' : 'resumes'} a suspended warning without executing source`, async () => {
    let entered!: () => void, release!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { session } = await headless({
      'startup.tjs':
        'var observerVisits=0,finished=0;Debug.addLoggingHandler(function(line){if(line.indexOf("warning-source.tjs")>=0)Scripts.execStorage("gate.tjs");});',
      'warning-source.tjs': 'var compiledValue=0;if(compiledValue=1){}',
    })
    const source = Buffer.from('observerVisits++;')
    session.mount([
      {
        name: 'gate.tjs',
        size: source.length,
        read: async () => {
          entered()
          await gate
          return source
        },
      },
    ])
    let settled = false
    try {
      await session.start()
      const pending = execute(
        session,
        'Scripts.compileStorage("warning-source.tjs","savedata/warning.cjs");finished=1;',
      ).then(
        (value) => {
          settled = true
          return value
        },
        (error: unknown) => {
          settled = true
          return error
        },
      )
      await started
      session.pause()
      release()
      await delay(20)
      assert.equal(settled, false)
      if (cancelled) {
        await session.stop()
        assert.match(String(await pending), /cancelled/)
        assert.equal(bytes(session.exportSaves(), 'savedata/warning.cjs').length, 0)
      } else {
        session.resume()
        await pending
        assert.equal(await session.evaluate('finished+observerVisits'), '2')
        assert.equal(await session.evaluate('typeof global.compiledValue'), 'undefined')
        assert.equal(
          Buffer.from(
            bytes(session.exportSaves(), 'savedata/warning.cjs').subarray(0, 4),
          ).toString(),
          'TJS2',
        )
      }
    } finally {
      release()
      await session.stop()
    }
  })

test('compiled files are critical game writes and remain exportable after a persistence failure', async () => {
  class Store extends MemorySaveStore {
    override async commit(): Promise<void> {
      throw new Error('compiler-store-quota')
    }
  }
  const { session } = await headless(
    {
      'startup.tjs': 'Scripts.compileStorage("source.tjs","savedata/file.cjs",true,false,true);',
      'source.tjs': '6*7',
    },
    { saveStore: new Store() },
  )
  try {
    await assert.rejects(session.start(), /compiler-store-quota/)
    assert.equal(
      Buffer.from(bytes(session.exportSaves(), 'savedata/file.cjs').subarray(0, 4)).toString(),
      'TJS2',
    )
    assert(session.snapshot().pendingSaves > 0)
  } finally {
    await session.stop().catch(() => {})
  }
})
