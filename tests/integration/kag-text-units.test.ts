import assert from 'node:assert/strict'
import test from 'node:test'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { textUnitExpected, textUnitFiles, textUnitSource } from '../helpers/kag-text-units.ts'
import type { HostHandler } from '../../src/engine/script/runtime.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected text VM')
const create = await loadHeadlessRuntime(variant)
const dialogue = '風は東へ向かう。ABC 123 '.repeat(64)
const source = textUnitSource + String.raw`
var unitWindow=new Window(),unitLayer=new Layer(unitWindow,null),unitReader=new UnitParser();
unitLayer.setSize(187,60);unitLayer.name="speech";unitLayer.neutralColor=0xffbc1234;
function unitReadLine(){
 var p=global.unitReader,l=global.unitLayer,held,order,text="",positions=0,widths=0;
 p.loadScenario("units-long.ks");
 for(var i=0;i<2048;i++){
  var row=p.getNextTag();
  if(row===void)throw new Exception("Missing end of dialogue");
  if(row.tagname=="done")return [text,positions,widths,l.name,l.neutralColor].join("|");
  if(i==0){held=row;order=row.taglist;}
  if(row!==held || row.taglist!==order || row.text.length!=1 || row.user!==void ||
     row.taglist.join(",")!="tagname,text" || p.curLine!=0 || p.curPos!=i+1)
   throw new Exception("Bad live text at "+i);
  text+=row.text;positions+=p.curPos;widths+=l.width;row.user=i;
  if(i==312)l.width=193;
 }
 throw new Exception("Excess dialogue");
}
`

for (const binary of [false, true]) for (const route of ['ordinary', 'direct', 'resume-through-host']) {
  test(`${variant}/${binary ? 'bytecode' : 'source'}/${route}: every KAG text unit keeps the live tag, cursor and layer width`,
    { timeout: 90000 }, async t => {
      const calls = { prepared: 0, characters: 0, width: 0, cursor: 0, slowSteps: 0, slowReads: 0 }
      const { session } = await headless({ ...textUnitFiles,
        'units-long.ks': dialogue + '[done]\n', 'units.tjs': source,
        'startup.tjs': binary ?
          'Scripts.compileStorage("units.tjs","savedata/units.cjs",false,true,false);Scripts.execStorage("savedata/units.cjs");' :
          'Scripts.execStorage("units.tjs");',
      }, {
        createRuntime(handler, control, options) {
          const observe: HostHandler = (operation, args, context) => {
            if (operation === 'KAG.step') calls.slowSteps++
            if (operation === 'Layer.get' || operation === 'KAG.get') calls.slowReads++
            return handler(operation, args, context)
          }
          if (route !== 'ordinary') observe.immediateInteger = (operation, id, key) => {
            if (route === 'resume-through-host' && operation === 'KAG.step' && key !== 0) return
            const result = handler.immediateInteger!(operation, id, key)
            if (result !== undefined) {
              if (operation === 'KAG.step') {
                if (key === 0) calls.prepared++
                else calls.characters++
              } else if (operation === 'Layer.get' && key === 'width') calls.width++
              else if (operation === 'KAG.get' && key === 'curPos') calls.cursor++
            }
            return result
          }
          return create(observe, control, options)
        },
      })
      try {
        await session.start()
        for (const name of Object.keys(calls) as (keyof typeof calls)[]) calls[name] = 0
        const start = performance.now(), actual = await session.evaluate('unitReadLine()'), n = dialogue.length
        t.diagnostic(JSON.stringify({ variant, binary, route, units: n, ms: performance.now() - start, ...calls }))
        assert.equal(actual, [dialogue, n * (n + 1) / 2, 313 * 187 + (n - 313) * 193, 'speech', 0xffbc1234].join('|'))
        if (route === 'ordinary') {
          assert.equal(calls.prepared, 0)
          assert(calls.slowSteps >= n && calls.slowReads >= 3 * n)
        } else {
          assert(calls.prepared >= n - 3)
          assert(calls.cursor >= 2 * n - 3 && calls.width >= n - 2)
          if (route === 'direct') {
            assert(calls.characters >= n - 3)
            assert(calls.slowSteps < 8 && calls.slowReads < 8)
          } else {
            assert.equal(calls.characters, 0)
            assert(calls.slowSteps >= n)
          }
        }
        for (const [id, expected] of Object.entries(textUnitExpected))
          assert.equal(await session.evaluate(`textUnitObserve("${id}")`), expected, id)
        if (binary) assert.equal(Buffer.from(session.exportSaves().find(row =>
          row.path === 'savedata/units.cjs')!.bytes).toString('ascii', 0, 4), 'TJS2')
      } finally {
        await session.stop()
        assert.equal(session.snapshot().handles, 0)
        assert(Object.values(session.inspectOwnership()).every(value => value === 0))
      }
    })
}
