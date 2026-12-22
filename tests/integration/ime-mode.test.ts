import assert from 'node:assert/strict'
import test from 'node:test'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { imeExpected, imeSource } from '../helpers/ime-mode.ts'
import { postedInputSource } from '../helpers/window-post-input.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected VM')
const createRuntime = await loadHeadlessRuntime(variant)

for (const binary of [false, true]) for (const control of [true, false])
  test(`${variant}/${binary ? 'bytecode' : 'source'}: Window and Layer IME values and composition with controlime=${control}`, async t => {
    const { session, events } = await headless({
      'startup.tjs': binary
        ? 'Scripts.compileStorage("modes.tjs","savedata/modes.cjs",false,true,false);Scripts.execStorage("savedata/modes.cjs");'
        : 'Scripts.execStorage("modes.tjs");',
      'modes.tjs': `System.setArgument("-controlime","${control ? 'yes' : 'no'}");\n` + postedInputSource + imeSource,
    }, { createRuntime })
    t.after(async () => {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every(n => n === 0))
    })
    await session.start()
    const windowId = Number(await session.evaluate('postedA.__windowId'))
    const current = async () => {
      await session.idle()
      const view = events.flatMap(event => event.type === 'window-input' && event.windowId === windowId ? [event.input] : []).at(-1)
      assert(view?.keyboardRoute)
      assert.equal(view.controlIme, control)
      assert.equal(view.keyboardRoute.windowId, windowId)
      assert.equal(view.keyboardRoute.imeMode, view.imeMode)
      return view.keyboardRoute
    }
    for (const [id, expected] of Object.entries(imeExpected))
      assert.equal(await session.evaluate(`imeReadback("${id}",postedA,postedRoot,postedButton)`), expected, id)
    const unknown = await current()
    assert.equal(unknown.imeMode, 0)
    assert.equal(await session.evaluate('(postedButton.imeMode=31,postedButton.imeMode)'), '31')
    assert.deepEqual(await current(), unknown)
    assert.equal(await session.evaluate('(postedButton.imeMode=imHira,postedButton.imeMode)'), '6')
    const first = await current()
    assert.equal(first.imeMode, 6)
    assert.equal(await session.evaluate('(postedA.imeMode=imClose,postedRoot.imeMode=imKata,postedA.imeMode)'), '0')
    assert.deepEqual(await current(), first)
    assert.equal(await session.evaluate('(postedButton.imeMode=imChinese,postedButton.imeMode)'), '9')
    const changed = await current()
    assert.equal(changed.imeMode, 9)
    assert.equal(changed.inputRevision, first.inputRevision)
    assert.equal(changed.revision === first.revision, !control)
    // The old event payload is a snapshot, including when the same edit
    // survives a change that the player asked the engine to ignore.
    assert.equal(first.imeMode, 6)
    await session.evaluate('postedTrace.clear()')
    const submit = (revision: number, text: string) =>
      session.acceptInput({ type: 'text', windowId, keyboardRouteRevision: revision, text })
    const pending = submit(first.revision, '雪')
    assert.equal(pending.status, control ? 'ignored' : 'accepted')
    await pending.completion
    await submit(changed.revision, '花').completion
    assert.equal(await session.evaluate('postedTrace.join("|")'), control ? 'A:T:花' : 'A:T:雪|A:T:花')
    await session.evaluate('postedRoot.focus()')
    const next = await current()
    assert.equal(next.imeMode, 8)
    assert.notEqual(next.focused, changed.focused)
    assert.notEqual(next.revision, changed.revision)
    assert.equal(submit(changed.revision, '遅').status, 'ignored')
    if (binary) assert.equal(Buffer.from(session.exportSaves().find(file =>
      file.path === 'savedata/modes.cjs')!.bytes).toString('ascii', 0, 4), 'TJS2')
  })
