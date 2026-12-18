import assert from 'node:assert/strict'
import test from 'node:test'
import { captureWindowDrag, releaseWindowPointer } from '../../src/app/window-drag.ts'

// Deterministic event orderings only. The browser suite supplies real capture.
function drag(accept: 'capture' | 'ignore' | 'expired' | 'unexpected' = 'capture') {
  const browser = Object.assign(new EventTarget(), { DOMException })
  const document = Object.assign(new EventTarget(), { defaultView: browser, hidden: false })
  const controller = new AbortController(), events: string[] = []
  let owner = 0
  const target = Object.assign(new EventTarget(), {
    ownerDocument: document,
    setPointerCapture(id: number) {
      if (accept === 'expired') throw new DOMException('past contact', 'NotFoundError')
      if (accept === 'unexpected') throw new DOMException('inactive', 'InvalidStateError')
      if (accept === 'capture') owner = id
    },
    hasPointerCapture(id: number) { return owner === id },
    releasePointerCapture(id: number) { assert.equal(id, owner); owner = 0 },
  }) as unknown as HTMLElement
  const finish = (commit: boolean) => {
    controller.abort()
    releaseWindowPointer(target, 19)
    events.push(commit ? 'commit' : 'cancel')
  }
  const start = (cancelOnMove = false) => {
    const captured = captureWindowDrag(target, 19, controller.signal, event => {
      events.push('move ' + event.clientX)
      if (cancelOnMove) finish(false)
    }, finish)
    if (!captured) finish(false)
    return captured
  }
  const pointer = (type: string, x: number, button: number, buttons: number, id = 19) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { pointerId: id, button, buttons, clientX: x })
    return !browser.dispatchEvent(event)
  }
  const loss = (id: number) => target.dispatchEvent(Object.assign(new Event('lostpointercapture'), { pointerId: id }))
  return { document, browser, target, start, pointer, loss, events, owner: () => owner, stop: () => finish(false) }
}

test('a left release with a second button held commits once at the release point', () => {
  for (const other of [2, 4, 8, 16]) {
    const d = drag()
    assert(d.start())
    assert.equal(d.owner(), 19)
    d.loss(20)
    assert(!d.pointer('pointercancel', 1, -1, 0, 20))
    assert(!d.pointer('pointerup', 2, 0, 0, 20))
    assert(d.pointer('pointermove', 12, -1, 1))
    assert(d.pointer('pointermove', 13, 0, other))
    assert.equal(d.owner(), 0)
    assert(!d.pointer('pointermove', 29, -1, other))
    assert(!d.pointer('pointerup', 31, 2, 0))
    d.loss(19)
    assert.deepEqual(d.events, ['move 12', 'move 13', 'commit'])
  }
})

test('a secondary release keeps a left drag alive and a revoked preview cannot be committed', () => {
  const d = drag()
  d.start()
  d.pointer('pointermove', 1, 2, 3)
  d.pointer('pointermove', 2, 2, 1)
  assert.equal(d.owner(), 19)
  d.pointer('pointerup', 3, 0, 0)
  assert.deepEqual(d.events, ['move 1', 'move 2', 'move 3', 'commit'])
  const stopped = drag()
  stopped.start(true)
  stopped.pointer('pointerup', 18, 0, 0)
  assert.deepEqual(stopped.events, ['move 18', 'cancel'])
})

for (const reason of ['blur', 'pagehide', 'hidden', 'cancel', 'capture', 'hover', 'other-up', 'stop'] as const)
  test('an interrupted window drag discards its preview and ignores further input after ' + reason, () => {
    const d = drag()
    assert(d.start())
    d.document.dispatchEvent(new Event('visibilitychange'))
    const blur = new Event('blur')
    Object.defineProperty(blur, 'target', { value: d.target })
    d.browser.dispatchEvent(blur)
    d.pointer('pointermove', 44, -1, 1)
    assert.equal(d.owner(), 19)
    switch (reason) {
      case 'blur': case 'pagehide': d.browser.dispatchEvent(new Event(reason)); break
      case 'hidden': d.document.hidden = true; d.document.dispatchEvent(new Event('visibilitychange')); break
      case 'capture': d.loss(19); break
      case 'cancel': d.pointer('pointercancel', 1, -1, 0); break
      case 'hover': d.pointer('pointermove', 80, -1, 0); break
      case 'other-up': d.pointer('pointerup', 81, 1, 0); break
      case 'stop': d.stop(); break
    }
    assert.equal(d.owner(), 0)
    assert(!d.pointer('pointerup', 48, 0, 0))
    d.loss(19)
    assert.deepEqual(d.events, ['move 44', 'cancel'])
    const next = drag()
    assert(next.start())
    next.pointer('pointerup', 1, 0, 0)
    assert.deepEqual(next.events, ['move 1', 'commit'])
  })

test('a missing pointer cannot begin a drag and unrelated capture errors stay observable', () => {
  for (const mode of ['ignore', 'expired', 'hidden'] as const) {
    const d = drag(mode === 'hidden' ? 'capture' : mode)
    d.document.hidden = mode === 'hidden'
    assert(!d.start())
    assert.equal(d.owner(), 0)
    assert(!d.pointer('pointerup', 2, 0, 0))
    assert.deepEqual(d.events, ['cancel'])
  }
  const d = drag('unexpected')
  try { assert.throws(() => d.start(), { name: 'InvalidStateError' }) }
  finally { d.stop() }
})
