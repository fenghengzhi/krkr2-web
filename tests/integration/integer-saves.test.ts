import assert from 'node:assert/strict'
import test from 'node:test'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { binaryHeader } from '../helpers/binary-scripts.ts'
import { headless } from '../helpers/headless.ts'
import { directiveCases, directiveScript, integerCases, integerEdges, integerSaveValues, integerScript, integerStartup } from '../helpers/integer-saves.ts'
import { shiftCases, shiftScript } from '../helpers/integer-shifts.ts'

const compact = [
  ['-33', 'd0df'], ['-32', 'e0'], ['-1', 'ff'], ['0', '00'], ['127', '7f'], ['128', 'cc80'],
  ['255', 'ccff'], ['256', 'cd0001'], ['-129', 'd17fff'], ['-32769', 'd2ff7fffff'],
  ['-2147483649', 'd3ffffff7fffffffff'], ['2147483648', 'ce00000080'], ['4294967296', 'cf0000000001000000'],
  ['-9223372036854775808', 'd30000000000000080'], ['9223372036854775807', 'cfffffffffffffff7f'],
] as const

const checks = String.raw`
function integerErrors(){
 var zeros=0,zero=0,a=-9223372036854775808;
 try{a \= zero;}catch(e){zeros++;}
 try{a %= zero;}catch(e){zeros++;}
 var text="1234567890123456789",invalid=%[],bad=0;
 try{text *= invalid;}catch(e){bad++;}
 try{text -= invalid;}catch(e){bad++;}
 try{text <<= invalid;}catch(e){bad++;}
 try{text |= invalid;}catch(e){bad++;}
 return [zeros,a,bad,typeof text,text].join("|");
}
function integerSelf(){
 var x=1.5,y="12",z="2",n="3",sh="1",bits="5";
 x+=x;y*=y;z-=z;n&=n;sh<<=sh;bits^=bits;
 return [typeof x,int(x),y,z,n,sh,bits].join("|");
}
function integerConstants(){
 return [(-9223372036854775808 \ -1),(-9223372036854775808 % -1),(1<<64),(-1>>>65)].join("|");
}
`
const groups = [
  ['values', 'routeNumbers()', integerCases],
  ['switches', 'routeChoices()', directiveCases],
  ['edges', 'routeLimits(-9223372036854775808)', integerEdges],
  ['shifts', 'shiftResults()', shiftCases],
] as const

for (const bytecode of [false, true]) {
  const mode = bytecode ? 'bytecode' : 'source'
  test(mode + ': route arithmetic keeps the same integer types and bits after reloading text and KBAD in a new VM', async () => {
    const saveStore = new MemorySaveStore()
    const files = { 'startup.tjs': integerStartup(bytecode), 'route.tjs': integerScript + directiveScript,
      'shift-forms.tjs': shiftScript, 'legacy.bin': new Uint8Array([...binaryHeader, 0x92, 0xd0, 0xe0, 0xd0, 0xff]) }
    for (const reopening of [false, true]) {
      const { session } = await headless(files, { saveStore })
      try {
        await session.start()
        if (!reopening) {
          await session.evaluate(`Scripts.exec(${JSON.stringify(integerStartup(bytecode, 'shift-forms'))})`)
          for (const [prefix, call, rows] of groups)
            assert.equal(await session.evaluate(`routeWrite(System.dataPath+"${prefix}",${call},true)`), String(rows.length))
          await session.evaluate(`(function(){[${compact.map(([x]) => x).join(',')}].saveStruct(System.dataPath+"small.bin","b");return 1;})()`)
        }
        const saves = new Map(session.exportSaves().map(item => [item.path, item.bytes]))
        if (bytecode) assert.equal(Buffer.from(saves.get('savedata/route.cjs')!).toString('ascii', 0, 4), 'TJS2')
        if (bytecode) assert.equal(Buffer.from(saves.get('savedata/shift-forms.cjs')!).toString('ascii', 0, 4), 'TJS2')
        assert.deepEqual(Buffer.from(saves.get('savedata/small.bin')!), Buffer.concat([
          binaryHeader, Buffer.from([0x9f]), Buffer.from(compact.map(([, hex]) => hex).join(''), 'hex'),
        ]))
        assert.equal(await session.evaluate('routeCheck(Scripts.evalStorage("legacy.bin"))'), '-32,-1')
        assert.equal(await session.evaluate('routeCheck(Scripts.evalStorage(System.dataPath+"small.bin"))'),
          compact.map(([text]) => text).join(','))
        for (const [prefix, , rows] of groups) {
          const expected = rows.map(row => String(row.value))
          for (const suffix of ['.tjs', '-restored.tjs', '.bin']) {
            const name = prefix + suffix, bytes = saves.get('savedata/' + name)
            assert(bytes?.length, name)
            if (suffix !== '.bin')
              assert.deepEqual(integerSaveValues(new TextDecoder('utf-16le').decode(bytes)), expected, name)
            assert.equal(await session.evaluate(`routeCheck(Scripts.evalStorage(System.dataPath+"${name}"))`),
              expected.join(','), name)
          }
        }
      } finally { await session.stop() }
      assert.equal(session.snapshot().handles, 0)
    }
  })

  test(mode + ': a malformed conditional or zero divisor aborts compilation and the next chapter still runs', async () => {
    const bad = ['@set(x=1%0)', '@if(1/0)\n@endif', '@set(broken=1', '@if(1', '@if(0)', '@if(0) @set(inner=(2+3)']
    const invalid = Object.fromEntries(bad.map((code, i) => [`bad${i}.tjs`, 'global.partial=true;\n' + code]))
    const source = `
      @set(minimum = 0x80000000)
      @if((minimum / -1) < 0 && (minimum % -1) == 0)
        global.chapter="river";
      @endif
    `
    const { session } = await headless({ ...invalid, 'startup.tjs': 'System.exitOnNoWindowStartup=false;var partial=false,chapter="";',
      'route.tjs': source })
    try {
      await session.start()
      for (let i = 0; i < bad.length; ++i) {
        const call = bytecode
          ? `Scripts.compileStorage("bad${i}.tjs",System.dataPath+"failed.cjs",false,true,false)`
          : `Scripts.execStorage("bad${i}.tjs")`
        const message = await session.evaluate(`(function(){try{${call};return "accepted";}catch(e){return e.message;}})()`)
        assert.match(message, /conditional compiling expression/i, bad[i])
        assert.equal(await session.evaluate('int(partial)'), '0')
        // compileStorage opens its output after reading the source and
        // closes that empty stream when the parser rejects the chapter.
        const failed = session.exportSaves().find(row => row.path === 'savedata/failed.cjs')
        assert.equal(failed?.bytes.length, bytecode ? 0 : undefined)
      }
      await session.evaluate(`Scripts.exec(${JSON.stringify(integerStartup(bytecode))})`)
      assert.equal(await session.evaluate('chapter'), 'river')
    } finally { await session.stop() }
  })

  test(mode + ': compound assignments read both operands before replacing an aliased or invalid value', async () => {
    const { session } = await headless({ 'startup.tjs': integerStartup(bytecode), 'route.tjs': checks })
    try {
      await session.start()
      assert.equal(await session.evaluate('integerSelf()'), 'Real|3|144|0|3|2|0')
      assert.equal(await session.evaluate('integerErrors()'), '2|-9223372036854775808|4|String|1234567890123456789')
      assert.equal(await session.evaluate('integerConstants()'), '-9223372036854775808|0|0|0')
      assert.equal(await session.evaluate('17+25'), '42')
    } finally { await session.stop() }
  })
}
