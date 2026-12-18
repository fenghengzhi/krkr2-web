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

const liveFontSource = String.raw`
var scene=new Window(),baseLayer=new Layer(scene,null),speech=new Layer(scene,baseLayer);
speech.type=ltAlpha;speech.face=dfAlpha;speech.setSize(64,24);speech.setImageSize(64,24);speech.setClip();speech.fillRect(0,0,64,24,0);
var original=speech.font,mirror=new Font(speech),fontData=speech.__fontData;
baseLayer.font.height=23;original.face="sans-serif";original.height=7;
function paintSpeech(){
 var l=global.speech,chars="風ABC",total=0,ink=0;
 if(l.getMaskPixel(0,0)!=0)throw new global.Exception("Expected an empty text layer");
 for(var i=0;i<48;i++){
  if(i==16)global.fontData.height=11;
  if(i==32)global.mirror.height=15;
  var f=l.font,s=chars.substr(i%4,1);
  if(f!==global.original || f.__data!==global.fontData)
    throw new global.Exception("Font binding was replaced");
  total+=f.getTextWidth(s);
  l.drawText(i,0,s,0xffffff,255,true);
  ink+=l.getMaskPixel(i,0);
 }
 return [total,ink,global.baseLayer.font.height,global.mirror.height].join("|");
}
var during=[];
original.finalize=function(){
 global.during.add(global.mirror.height+","+global.speech.__fontData.height);
 if(global.during.count==1)throw new global.Exception("try again");
};
function retireSpeech(){
 try{invalidate global.speech;}catch(error){if(error.message!="try again")throw error;}
 global.original.height=19;
 invalidate global.speech;
 var expired=false;
 try{var v=global.mirror.height;}catch(error){expired=true;}
 return [global.during.join("/"),int(expired),int(isvalid global.original),global.fontData.height].join("|");
}
`

for (const binary of [false, true]) for (const direct of [false, true]) {
  test(`${variant}/${binary ? 'bytecode' : 'source'}/${direct ? 'direct' : 'ordinary'}: live text state survives edits and a failed Layer cleanup`,
    { timeout: 60000 }, async t => {
      const reads = { layers: 0, fonts: 0, slowLayers: 0, slowFonts: 0 }, painted: number[] = []
      const { session } = await headless({
        'speech.tjs': liveFontSource,
        'startup.tjs': binary ?
          'Scripts.compileStorage("speech.tjs","savedata/speech.cjs",false,true,false);Scripts.execStorage("savedata/speech.cjs");' :
          'Scripts.execStorage("speech.tjs");',
      }, {
        graphics: {
          async decode() { throw new Error('Unexpected image') },
          text() { throw new Error('Expected a single glyph') },
          measure(text, font) { return { width: text.length * font.height, height: font.height, ascent: 0 } },
          glyph(_character, font) {
            painted.push(font.height)
            return { left: 0, top: 0, width: 1, height: 1, advance: font.height, coverage: new Uint8Array([255]) }
          },
        },
        createRuntime(handler, control, options) {
          const observe: HostHandler = (operation, args, context) => {
            if (operation === 'Layer.state') reads.slowLayers++
            if (operation === 'Font.state') reads.slowFonts++
            return handler(operation, args, context)
          }
          if (direct) observe.immediateState = (operation, id) => {
            const value = handler.immediateState!(operation, id)
            if (value) reads[operation === 'Layer.state' ? 'layers' : 'fonts']++
            return value
          }
          return create(observe, control, options)
        },
      })
      try {
        await session.start()
        for (const key of Object.keys(reads) as (keyof typeof reads)[]) reads[key] = 0
        const start = performance.now(), result = await session.evaluate('paintSpeech()')
        t.diagnostic(JSON.stringify({ variant, binary, direct, ms: performance.now() - start, ...reads }))
        assert.equal(result, [16 * (7 + 11 + 15), 48 * 255, 23, 15].join('|'))
        assert.deepEqual(painted, [7, 11, 15].flatMap(height => Array(16).fill(height)))
        assert(reads[direct ? 'layers' : 'slowLayers'] >= 96)
        assert(reads[direct ? 'fonts' : 'slowFonts'] >= 96)
        if (direct) assert.equal(reads.slowLayers + reads.slowFonts, 0)
        else assert.equal(reads.layers + reads.fonts, 0)
        const before = { ...reads }
        assert.equal(await session.evaluate('retireSpeech()'), '15,15/19,19|1|0|19')
        // Each cleanup reads through a second live Font and the closing Layer.
        assert(reads.slowLayers >= before.slowLayers + 2)
        assert(reads.slowFonts >= before.slowFonts + 3)
        if (direct) assert(reads.fonts > before.fonts)
      } finally {
        await session.stop()
        assert.equal(session.snapshot().handles, 0)
        assert(Object.values(session.inspectOwnership()).every(value => value === 0))
      }
    })
}

const skipPage = String.raw`
var tripWindow=new Window(),line=new Layer(tripWindow,null);
var reader=new KAGParser(),clock=new Timer(null),f=line.font;
reader.debugLevel=tkdlNone;reader.ignoreCR=true;
line.setSize(128,24);line.setImageSize(128,24);line.setClip();
f.height=12;f.face="Absent,serif";clock.interval=0;clock.enabled=true;
function skipPage(){
 var p=global.reader,t=global.clock,font=global.f,box=global.line,data=font.__data,sum=0,seen="";
 p.loadScenario("speed.ks");
 for(var i=0;i<64;i++){
  var unit=p.getNextTag();
  if(unit===void || unit.tagname!="ch")throw new Exception("Missing dialogue");
  var ch=unit.text;
  if(i==32)data.height=16;
  sum+=font.getTextWidth(ch);
  box.drawText(i,0,ch,0xffffff,255,true);
  seen+=ch;t.interval=0;
 }
 var height=font.getTextHeight("B");
 t.interval=25;t.interval=0;
 return [sum,seen,height,p.getNextTag().tagname,int(t.interval),t.enabled].join("|");
}
`

for (const binary of [false, true]) for (const direct of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}/${direct ? 'direct' : 'ordinary'}: repeated zero waits and resolved widths preserve the fast-forward page`,
    { timeout: 60000 }, async t => {
      const counts = { cached: 0, widths: 0, repeated: 0, intervals: 0 }, faces = new Set<string>()
      const widths = new Map<string, number>(), story = 'AB'.repeat(32)
      const { session } = await headless({
        'skip.tjs': skipPage, 'speed.ks': story + '[done]',
        'startup.tjs': binary
          ? 'Scripts.compileStorage("skip.tjs","savedata/skip.cjs",false,true,false);Scripts.execStorage("savedata/skip.cjs");'
          : 'Scripts.execStorage("skip.tjs");',
      }, {
        graphics: {
          async decode() { throw new Error('Unexpected image') },
          text() { throw new Error('Expected a single glyph') },
          hasFont(name) { return name === 'serif' },
          measure(text, font) {
            faces.add(font.face)
            const width = text ? font.height + (text === 'B' ? 3 : 1) : 0
            widths.set([font.face, font.height, text].join('/'), width)
            return { width, height: font.height, ascent: 0 }
          },
          cachedAdvance(ch, font) { return widths.get([font.face, font.height, ch].join('/')) },
          glyph(_character, font) {
            return { left: 0, top: 0, width: 1, height: 1, advance: font.height, coverage: new Uint8Array([255]) }
          },
        },
        createRuntime(handler, control, options) {
          const observe: HostHandler = (operation, args, context) => {
            if (operation === 'Events.set' && args[1] === 'interval') counts.intervals++
            if (operation === 'Font.width') counts.widths++
            return handler(operation, args, context)
          }
          observe.immediateState = handler.immediateState
          observe.immediateInteger = (operation, id, key) => {
            if (!direct && operation === 'Events.set') return
            const value = handler.immediateInteger!(operation, id, key)
            if (operation === 'Events.set' && value === 1) counts.repeated++
            return value
          }
          if (direct) observe.immediateWidth = (...args) => {
            const width = handler.immediateWidth!(...args)
            if (width !== undefined) counts.cached++
            return width
          }
          return create(observe, control, options)
        },
      })
      try {
        await session.start()
        counts.intervals = counts.widths = counts.cached = counts.repeated = 0
        const start = performance.now(), value = await session.evaluate('skipPage()')
        t.diagnostic(JSON.stringify({ variant, binary, direct, ms: performance.now() - start, ...counts }))
        assert.equal(value, [1024, story, 16, 'done', 0, 1].join('|'))
        assert.deepEqual([...faces], ['serif'])
        assert.equal(counts.cached + counts.widths, 64)
        assert.equal(counts.repeated + counts.intervals, 66)
        if (direct) {
          assert(counts.cached >= 56 && counts.widths >= 4)
          assert(counts.repeated >= 60 && counts.intervals >= 2)
        } else assert.deepEqual(counts, { cached: 0, widths: 64, repeated: 0, intervals: 66 })
        assert.equal(session.inspectOwnership().kagOperations, 0)
      } finally {
        await session.stop()
        assert.equal(session.snapshot().handles, 0)
        assert(Object.values(session.inspectOwnership()).every(value => value === 0))
      }
    })
