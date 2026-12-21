import assert from 'node:assert/strict'
import test from 'node:test'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { floatingTickets, fullscreenBookmark } from '../helpers/fullscreen-bookmark.ts'
import { returnFiles, tripResult } from '../helpers/kag-return-frames.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected Window VM')
const createRuntime = await loadHeadlessRuntime(variant)

async function fixture(binary: boolean, saveStore = new MemorySaveStore(), source = fullscreenBookmark) {
  const harness = await headless({
    ...returnFiles,
    'startup.tjs': binary
      ? 'Scripts.compileStorage("journey.tjs","savedata/journey.cjs",false,true,false);Scripts.execStorage("savedata/journey.cjs");'
      : 'Scripts.execStorage("journey.tjs");',
    'journey.tjs': source,
  }, { createRuntime, saveStore, graphics: {
    decode: async () => { throw new Error('Unexpected image') },
    // Text rendering is exercised with the actual backend in the browser.
    measure: (text, font) => ({ width: text.length * 8, height: Math.abs(font.height) }),
    text: () => ({ width: 8, height: 12, data: new Uint8Array(8 * 12 * 4).fill(255) }),
  } })
  const { session, logs, events } = harness, pending: Promise<unknown>[] = []
  const track = <T>(work: Promise<T>) => {
    pending.push(work.catch(() => {}))
    return work
  }
  const view = (caption: string) => {
    const item = session.snapshot().windows?.find(row => row.view.caption === caption)
    assert(item, caption)
    return item
  }
  const key = (caption: string, key: number) => {
    const admission = session.acceptInput({ type: 'keyDown', windowId: view(caption).id, key, shift: 0 })
    track(admission.completion)
    return admission
  }
  const waiting = async (depth: number, operation: Promise<unknown>) => {
    const deadline = Date.now() + 10000
    let ended = false
    void operation.then(() => { ended = true }, () => { ended = true })
    while (session.inspectOwnership().modalScopes !== depth || session.inspectOwnership().modalWaits !== 1) {
      if (ended) {
        await operation
        assert.fail('Unexpected modal return')
      }
      assert(Date.now() < deadline, JSON.stringify({ depth, logs, state: session.inspectOwnership() }))
      await new Promise(resolve => setTimeout(resolve, 1))
    }
  }
  const open = async (fullscreen: boolean) => {
    const opening = track(session.evaluate('beginBooking(' + Number(fullscreen) + ')'))
    await waiting(1, opening)
    const parent = key('Select ticket', 66)
    assert.equal(parent.status, 'accepted')
    await waiting(2, parent.completion)
    return { opening, slot: parent.completion }
  }
  const stop = async () => {
    await session.stop()
    await Promise.all(pending)
    assert(Object.values(session.inspectOwnership()).every(n => n === 0))
  }
  try {
    await session.start()
    await session.idle()
  } catch (error) { await stop(); throw error }
  return {
    ...harness, view, key, open, stop, track,
    activationCount: () => events.filter(e => e.type === 'window-activate').length,
    top: () => events.flatMap(e => e.type === 'application-stay-on-top' ? [e.value] : []),
  }
}

for (const binary of [false, true]) {
  const mode = variant + (binary ? '/bytecode' : '/source')
  for (const fullscreen of [true, false]) {
    test(mode + (fullscreen ? ' fullscreen' : ' windowed') + ' preserves nested save selection, binary ticket and KAG callers across application focus', { timeout: 60000 }, async () => {
      const saveStore = new MemorySaveStore(), f = await fixture(binary, saveStore)
      const { session, view, logs } = f
      try {
        const { opening, slot } = await f.open(fullscreen)
        const activations = f.activationCount(), full = Number(fullscreen)
        const check = (visible: boolean) => {
          const root = view('Station'), select = view('Select ticket'), confirm = view('Confirm ticket')
          assert.equal(root.view.fullScreen, fullscreen)
          assert.equal(root.view.visible, true)
          assert.deepEqual([root, select, confirm].map(row => row.view.blocked), [true, true, false])
          assert.deepEqual([root, select, confirm].map(row => row.view.modalDepth), [0, 1, 2])
          for (const item of [select, confirm]) {
            assert.equal(item.view.visible, visible)
            assert.equal(item.view.hiddenForApplication, !visible)
          }
          assert.equal(session.snapshot().activeWindow, confirm.id)
          assert.equal(session.inspectOwnership().modalScopes, 2)
          assert.equal(f.activationCount(), activations)
        }
        check(true)
        const away = session.acceptApplicationActivation({ active: false, sequence: 1 })
        check(!fullscreen)
        await away.completion
        const hidden = Number(!fullscreen), awayTrace = ['away', full, hidden, hidden, 1, 2].join(',')
        assert(logs.includes('booking:' + awayTrace), JSON.stringify(logs))
        assert.equal(session.acceptApplicationActivation({ active: true, sequence: 1 }).status, 'ignored')
        check(!fullscreen)
        if (fullscreen) assert.equal(f.key('Confirm ticket', 67).status, 'ignored')
        assert.equal(f.key('Select ticket', 66).status, 'ignored')
        assert(!session.exportSaves().some(row => row.path === 'savedata/journey.kdt'))
        const back = session.acceptApplicationActivation({ active: true, sequence: 2 })
        check(true)
        await back.completion
        const backTrace = ['back', full, 1, 1, 1, 2].join(',')
        assert(logs.includes('booking:' + backTrace))
        assert.equal(f.key('Select ticket', 66).status, 'ignored')
        await f.key('Confirm ticket', 67).completion
        await slot
        assert.equal(await opening, ['slot', awayTrace, backTrace, 'saved', 'confirmed', 'same-call'].join('|'))
        await session.idle()
        assert.equal(session.inspectOwnership().modalScopes, 0)
        assert.equal(view('Station').view.fullScreen, false)
        assert.equal(view('Select ticket').view.visible, false)
        assert.equal(view('Confirm ticket').view.visible, false)
        assert.deepEqual(f.top(), [true, true, false])
        assert.equal(await session.evaluate('[System.stayOnTop,bookingReturn,bookingResult].join("|")'), '0|1|' + tripResult)
        const file = session.exportSaves().find(row => row.path === 'savedata/journey.kdt')
        assert(file)
        assert.equal(Buffer.from(file.bytes).toString('ascii', 0, 8), 'KBAD100\0')
      } finally { await f.stop() }
      const reopened = await fixture(binary, saveStore)
      try {
        assert.equal(await reopened.session.evaluate('System.stayOnTop'), '0')
        assert.equal(await reopened.session.evaluate('reopenBooking()'), tripResult)
      } finally { await reopened.stop() }
    })
  }

  test(mode + ' Stop revokes a paused fullscreen choice before its queued callback can save or restore it', { timeout: 60000 }, async () => {
    const f = await fixture(binary)
    try {
      await f.open(true)
      f.session.pause()
      const away = f.session.acceptApplicationActivation({ active: false, sequence: 1 })
      f.track(away.completion)
      assert.equal(f.view('Select ticket').view.hiddenForApplication, true)
      assert.equal(f.view('Confirm ticket').view.hiddenForApplication, true)
      assert.equal(f.session.inspectOwnership().modalScopes, 2)
    } finally { await f.stop() }
    assert.equal(f.session.acceptApplicationActivation({ active: true, sequence: 2 }).status, 'ignored')
    assert(!f.logs.some(line => line.startsWith('booking:') || line.startsWith('booking-finished:')))
    assert(!f.session.exportSaves().some(row => row.path === 'savedata/journey.kdt'))
  })

  test(mode + ' floating windows raise independently of keyboard ownership, application priority and registration order', { timeout: 60000 }, async () => {
    const f = await fixture(binary, undefined, floatingTickets)
    const { view, session } = f
    try {
      const desk = view('Desk').id, original = session.snapshot().windows?.map(row => row.id)
      await session.activateWindow(desk)
      await session.idle()
      const route = () => f.events.flatMap(event => event.type === 'window-input' && event.windowId === desk
        ? [event.input.keyboardRoute] : []).at(-1)
      const count = f.activationCount(), before = route()
      assert(before)
      assert(view('First').view.stackOrder! < view('Last').view.stackOrder!)
      assert.equal(await session.evaluate('(ticketDesk.focusable=false,ticketFirst.focusable=true,ticketFirst.focusable=false,ticketFirst.bringToFront(),System.stayOnTop=true,0)'), '0')
      await session.idle()
      assert(view('First').view.stackOrder! > view('Last').view.stackOrder!)
      assert.deepEqual(route(), before)
      assert.equal(view('First').view.stayOnTop, false)
      assert.equal(session.snapshot().activeWindow, desk)
      assert.equal(f.activationCount(), count)
      assert.deepEqual(f.top(), [true])
      await f.key('Desk', 65).completion
      assert.equal(await session.evaluate('ticketKeys.join("|")'), 'Desk:65')
      assert.equal(await session.evaluate('(ticketLast.stayOnTop=true,System.stayOnTop=false,ticketLast.stayOnTop)'), '1')
      assert.deepEqual(f.top(), [true, false])
      assert.deepEqual(session.snapshot().windows?.map(row => row.id), original)
      assert.equal(session.snapshot().activeWindow, desk)
      assert.equal(f.activationCount(), count)
      await session.input({ type: 'deactivate', windowId: desk })
      await session.activateWindow(desk)
      assert.notEqual(session.snapshot().activeWindow, desk)
    } finally { await f.stop() }
  })
}
