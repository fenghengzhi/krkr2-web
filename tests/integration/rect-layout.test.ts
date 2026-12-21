import assert from 'node:assert/strict'
import test from 'node:test'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { rectLayoutChecks, rectLayoutSource } from '../helpers/rect-layout.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown rectangle runtime')
const create = await loadHeadlessRuntime(variant)

for (const binary of [false, true]) for (const direct of [false, true])
  test(`${variant}/${binary ? 'compiled' : 'source'}/${direct ? 'direct' : 'ordinary'}: native rectangle storage, bound operands and independent glyph results`, { timeout: 60000 }, async () => {
    const samples: string[] = [], failures: unknown[] = []
    let queries = 0
    const { session, events } = await headless({
      'boxes.tjs': rectLayoutSource + String.raw`
var captionWindow=new Window(),captionLayer=new Layer(captionWindow,null),caption;
captionLayer.font.height=20;
function layoutText(){
 global.caption=makeCaption(global.captionLayer);
 return [boxText(global.caption.original),boxText(global.caption.area),global.caption.metadata].join("|");
}
function retainedBox(){
 var r=global.caption.area;
 invalidate global.captionLayer;
 global.caption.original.clear();
 var result=boxText(r);
 invalidate r;
 return result+"|"+int(isvalid r);
}
`,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("boxes.tjs","savedata/boxes.cjs",false,true,false);Scripts.execStorage("savedata/boxes.cjs");'
        : 'Scripts.execStorage("boxes.tjs");',
    }, {
      createRuntime(handler, control, options) {
        const observe: typeof handler = (operation, args, context) => {
          if (operation === 'Font.bounds') queries++
          return handler(operation, args, context)
        }
        if (direct) {
          observe.immediateState = handler.immediateState
          observe.immediateWidth = handler.immediateWidth
        }
        return create(observe, control, options)
      },
      graphics: {
        async decode() { throw new Error('Unexpected decoder call') },
        text() { throw new Error('A measurement must not paint text') },
        measureGlyph(character) {
          samples.push(character)
          return { left: 0, top: 2, right: 8, bottom: 16, advance: 10 }
        },
      },
    })
    try {
      await session.start()
      if (binary) assert(session.exportSaves().some(file => file.path === 'savedata/boxes.cjs'))
      for (const { call, expected } of rectLayoutChecks)
        assert.equal(await session.evaluate(call), expected, call)
      assert.equal(queries, 1, 'only the used query on an imageless layer entered the host')
      assert.deepEqual(samples, [])
      assert.equal(await session.evaluate('layoutText()'), '0,2,18,16|16,14,28,28|chapter-7')
      assert.equal(queries, 2)
      assert.deepEqual(samples, ['A', 'V'])
      assert.equal(await session.evaluate('retainedBox()'), '16,14,28,28|0')
      assert.deepEqual(events.filter(event => event.type === 'log' && event.level === 'error'), [])
    } catch (error) { failures.push(error) }
    try {
      await session.stop()
      assert.equal(session.snapshot().handles, 0)
      assert.equal(session.snapshot().bitmapBytes, 0)
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Caption boxes or cleanup failed', { cause: failures[0] })
  })

test(`${variant}: glyph bounds, font lists and a cancelled selector detach only their own shared bitmap`, { timeout: 60000 }, async () => {
  let opened!: (id: number) => void
  const ready = new Promise<number>(resolve => { opened = resolve })
  const { session } = await headless({ 'startup.tjs': String.raw`
var w=new Window(),root=new Layer(w,null);root.hasImage=false;
var paper=new Layer(w,root),ink=new Layer(w,root),catalog=new Layer(w,root),picker=new Layer(w,root);
paper.setImageSize(8,4);paper.setMainPixel(0,0,0x113355);
ink.assignImages(paper);catalog.assignImages(paper);picker.assignImages(paper);
ink.font.height=16;catalog.font.height=17;picker.font.height=18;
function ignoredBounds(){ink.font.getGlyphDrawRect("A");}
function enumerateFonts(){(ink.font.getList incontextof catalog.font)(0);}
` }, {
    createRuntime: create,
    event(event) {
      if (event.type === 'font-selection' && event.request) opened(event.request.id)
    },
    graphics: {
      async decode() { throw new Error('Unexpected decode') },
      text() { throw new Error('Unexpected text drawing') },
      measureGlyph() { return { left: 1, top: 1, right: 7, bottom: 4, advance: 7 } },
    },
  })
  const plane = 8 * 4 * 4, failures: unknown[] = []
  try {
    await session.start()
    const initial = session.snapshot().bitmapBytes
    assert.equal(initial, plane)
    await session.evaluate('ignoredBounds()')
    assert.equal(session.snapshot().bitmapBytes, initial)
    assert.equal(await session.evaluate('ink.font.getGlyphDrawRect("A").width'), '6')
    assert.equal(session.snapshot().bitmapBytes, initial + plane)
    await session.evaluate('enumerateFonts()')
    assert.equal(session.snapshot().bitmapBytes, initial + 2 * plane)
    await session.evaluate('enumerateFonts()')
    assert.equal(session.snapshot().bitmapBytes, initial + 2 * plane)
    const choice = session.evaluate('picker.font.doUserSelect(0,"Select","Choose a face","A")')
    const id = await Promise.race([ready, choice.then(() => { throw new Error('Missing font picker') })])
    const during = session.snapshot().bitmapBytes
    session.selectFont(id, null)
    assert.equal(await choice, '0')
    assert.equal(during, initial + 3 * plane)
    assert.equal(session.snapshot().bitmapBytes, during)
    assert.equal(await session.evaluate('[ink.getMainPixel(0,0),catalog.getMainPixel(0,0),picker.getMainPixel(0,0),paper.getMainPixel(0,0)].join(",")'),
      Array(4).fill(0x113355).join(','))
  } catch (error) { failures.push(error) }
  try {
    await session.stop()
    assert.equal(session.snapshot().bitmapBytes, 0)
    assert(Object.values(session.inspectOwnership()).every(value => value === 0))
  } catch (error) { failures.push(error) }
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, 'Shared caption images or cleanup failed', { cause: failures[0] })
})
