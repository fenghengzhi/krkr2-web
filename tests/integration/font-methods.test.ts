import assert from 'node:assert/strict'
import test from 'node:test'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { fontMethodCases, fontMethodSource, shadowedFontSource } from '../helpers/font-methods.ts'
import { fontMappingHeightFiles } from '../helpers/font-mapping-height.ts'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import type { FontSelectionRequest } from '../../src/engine/ports/fonts.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown font runtime')
const create = await loadHeadlessRuntime(variant)

for (const binary of [false, true]) for (const direct of [false, true])
  test(`${variant}/${binary ? 'compiled' : 'source'}/${direct ? 'direct' : 'ordinary'}: dialogue fonts follow the actual Layer and method receiver`, { timeout: 60000 }, async () => {
    const calls: string[] = []
    const chapter = String.raw`
System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;
${fontMethodSource}
${shadowedFontSource}
var chapterResult=checkPrivateFont();
function showPicker(){
 speechLayer.font.getList(0);
 speechLayer.font.doUserSelect(0,"Dialogue","Choose a face","Story");
 return speechLayer.font.face;
}
`
    let request: FontSelectionRequest | null = null, enter!: (value: FontSelectionRequest) => void
    const opened = new Promise<FontSelectionRequest>(resolve => { enter = resolve })
    const { session } = await headless({ ...fontMappingHeightFiles(), 'chapter.tjs': chapter, 'startup.tjs': binary
      ? 'Scripts.compileStorage("chapter.tjs","savedata/chapter.cjs",false,true,false);Scripts.execStorage("savedata/chapter.cjs");'
      : 'Scripts.execStorage("chapter.tjs");' }, {
      createRuntime(handler, control, options) {
        const observe: HostHandler = (name, args, context) => {
          if (name.startsWith('Font.')) calls.push(name)
          return handler(name, args, context)
        }
        if (direct) {
          observe.immediateState = handler.immediateState
          observe.immediateWidth = handler.immediateWidth
        }
        return create(observe, control, options)
      },
      graphics: {
        async decode() { throw new Error('Unexpected image decode') },
        text() { throw new Error('Unexpected rasterization') },
        measure: (text, spec) => ({ width: text.length * 7, height: spec.height, ascent: 0 }),
      },
      event(event) {
        if (event.type !== 'font-selection') return
        request = event.request
        if (request) enter(request)
      },
    })
    try {
      await session.start()
      assert.equal(await session.evaluate('chapterResult'), '1,1,1,1,19,25,74,106,74')
      assert.equal(calls.filter(name => name === 'Font.method').length, 11)
      for (const row of fontMethodCases)
        assert.equal(await session.evaluate(`chapterFontObserve("${row.id}")`), row.expected, row.id)
      assert(!calls.includes('Font.select'))
      assert(!calls.includes('Font.list'))
      const pending = session.evaluate('showPicker()')
      const dialog = await Promise.race([opened, pending.then(() => { throw new Error('Selection call did not suspend') })])
      assert.equal(dialog.caption, 'Dialogue')
      assert.equal(dialog.prompt, 'Choose a face')
      assert.equal(dialog.sample, 'Story')
      assert.deepEqual(calls.filter(name => name === 'Font.list' || name === 'Font.select'), ['Font.list', 'Font.select'])
      session.selectFont(dialog.id, 'monospace')
      assert.equal(await pending, 'monospace')
      assert.equal(request, null)
      assert.equal(await session.evaluate('otherLayer.font.face'), 'Other dialogue')
      await session.evaluate('Scripts.exec("invalidate otherLayer;invalidate speechLayer;invalidate fontWindow;")')
      assert.equal(session.inspectOwnership().fontSources, 0)
      assert.equal(session.inspectOwnership().layerSources, 0)
    } finally {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    }
  })
