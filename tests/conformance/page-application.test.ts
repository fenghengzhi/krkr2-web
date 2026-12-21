import test from 'node:test'
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { PageApplicationMonitor } from '../../src/player/page-application.ts'
import type { ApplicationActivation } from '../../src/engine/ports/application.ts'

function fixture(focused = true) {
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window'),
    oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document'),
    frames = new Map<number, FrameRequestCallback>(),
    window = Object.assign(new EventTarget(), {
      requestAnimationFrame(callback: FrameRequestCallback) { frames.set(++serial, callback); return serial },
      cancelAnimationFrame(id: number) { frames.delete(id) },
    }), document = Object.assign(new EventTarget(), {
      visibilityState: 'visible', hasFocus: () => focused, activeElement: {},
    }), values: ApplicationActivation[] = []
  let serial = 0
  Object.defineProperty(globalThis, 'window', { configurable: true, value: window })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document })
  const monitor = new PageApplicationMonitor((value) => values.push(value))
  return { window, document, values, monitor, frames, frame() {
    const callbacks = [...frames.values()]
    frames.clear()
    for (const notify of callbacks) notify(0)
  }, focused(value: boolean) { focused = value }, close() {
    monitor.close()
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow); else Reflect.deleteProperty(globalThis, 'window')
    if (oldDocument) Object.defineProperty(globalThis, 'document', oldDocument); else Reflect.deleteProperty(globalThis, 'document')
  } }
}

// Model the instant the host calls a listener separately from the later
// focus read. Real browser trust and audio are checked by wave-focus.spec.
function notifyDocument(f: ReturnType<typeof fixture>, type: string, target = f.document.activeElement) {
  const listeners = getEventListeners(f.document, type)
  assert.equal(listeners.length, 1)
  listeners[0]({ type, target, isTrusted: true })
}
const turn = () => new Promise<void>(resolve => setTimeout(resolve, 0))

for (const type of ['focusin', 'visibilitychange', 'pageshow', 'resume']) {
  test(type + ' recovers a focus read that settles after returning to the game', async () => {
    const f = fixture(false)
    try {
      if (type === 'pageshow') {
        f.window.dispatchEvent(new Event('pagehide'))
        getEventListeners(f.window, type)[0]({ type, isTrusted: true, target: f.window })
      } else {
        if (type === 'resume') f.document.dispatchEvent(new Event('freeze'))
        notifyDocument(f, type)
      }
      assert.deepEqual(f.values, [{ sequence: 1, active: false }])
      f.focused(true)
      await turn()
      assert.equal(f.values.at(-1)?.active, true)
      f.window.dispatchEvent(new Event('focus'))
      assert.deepEqual(f.values, [{ sequence: 1, active: false }, { sequence: 2, active: true }])
    } finally { f.close() }
  })
}

test('trusted returns can finish after the next task without polling an unfocused tab indefinitely', async () => {
  for (const type of ['visibilitychange', 'focusin', 'resume', 'pageshow']) for (const delay of [1, 2, 3]) {
    const f = fixture(false)
    try {
      if (type === 'pageshow') getEventListeners(f.window, type)[0]({ type, isTrusted: true, target: f.window })
      else notifyDocument(f, type)
      await turn()
      assert.equal(f.frames.size, 1)
      for (let i = 1; i < delay; i++) f.frame()
      assert.deepEqual(f.values, [{ sequence: 1, active: false }])
      f.focused(true)
      f.frame()
      assert.equal(f.frames.size, 0)
      assert.deepEqual(f.values.map(row => row.active), delay > 2 ? [false] : [false, true])
      f.window.dispatchEvent(new Event('focus'))
      assert.deepEqual(f.values, [{ sequence: 1, active: false }, { sequence: 2, active: true }])
    } finally { f.close() }
  }
})

test('a stale restoration frame cannot publish after a later owner, lifecycle change or shutdown', async () => {
  for (const action of ['blur', 'pagehide', 'freeze', 'hidden', 'owner', 'close', 'replacement']) {
    const f = fixture(false)
    try {
      notifyDocument(f, 'focusin')
      await turn()
      const late = [...f.frames.values()][0]!
      assert.equal(typeof late, 'function')
      if (action === 'blur' || action === 'pagehide') f.window.dispatchEvent(new Event(action))
      if (action === 'freeze') f.document.dispatchEvent(new Event('freeze'))
      if (action === 'hidden') f.document.visibilityState = 'hidden'
      if (action === 'owner') f.document.activeElement = {}
      if (action === 'close') f.monitor.close()
      if (action === 'replacement') notifyDocument(f, 'visibilitychange')
      f.focused(true)
      f.frame()
      late(1)
      assert.deepEqual(f.values, [{ sequence: 1, active: false }], action)
      assert.equal(f.frames.size, 0)
      if (action === 'replacement') {
        await turn()
        assert.equal(f.values.at(-1)?.active, true)
      }
    } finally { f.close(); assert.equal(f.frames.size, 0) }
  }
})

test('pending focus recovery cannot outlive the focus owner, a later blur, page freeze or close', async () => {
  for (const action of ['blur', 'pagehide', 'freeze', 'hidden', 'owner', 'close', 'unfocused']) {
    const f = fixture(false)
    try {
      notifyDocument(f, 'focusin')
      f.focused(action !== 'unfocused')
      if (action === 'blur' || action === 'pagehide') f.window.dispatchEvent(new Event(action))
      if (action === 'freeze') f.document.dispatchEvent(new Event('freeze'))
      if (action === 'hidden') f.document.visibilityState = 'hidden'
      if (action === 'owner') f.document.activeElement = {}
      if (action === 'close') f.monitor.close()
      await turn()
      assert.deepEqual(f.values, [{ sequence: 1, active: false }], action)
    } finally { f.close() }
  }
})

test('a game canvas can confirm a missed return only with real input in a visible, focused document', () => {
  for (const type of ['pointerdown', 'keydown']) {
    const f = fixture(false)
    try {
      notifyDocument(f, type)
      f.focused(true)
      f.document.dispatchEvent(new Event(type))
      f.document.visibilityState = 'hidden'
      notifyDocument(f, type)
      assert.deepEqual(f.values, [{ sequence: 1, active: false }])
      f.document.visibilityState = 'visible'
      notifyDocument(f, type, {})
      notifyDocument(f, type, {})
      assert.deepEqual(f.values, [{ sequence: 1, active: false }, { sequence: 2, active: true }])
    } finally { f.close() }
  }
})
test('application observation filters descendant blur and deduplicates visibility/focus transitions independently of controls', () => {
  const f = fixture()
  try {
    const descendant = new Event('blur'); Object.defineProperty(descendant, 'target', { value: {} })
    f.window.dispatchEvent(descendant)
    f.document.dispatchEvent(new Event('focusin'))
    assert.deepEqual(f.values, [{ sequence: 1, active: true }])
    f.focused(false); f.window.dispatchEvent(new Event('blur'))
    f.document.visibilityState = 'hidden'; f.document.dispatchEvent(new Event('visibilitychange'))
    f.document.dispatchEvent(new Event('freeze'))
    f.document.dispatchEvent(new Event('resume'))
    f.document.visibilityState = 'visible'; f.document.dispatchEvent(new Event('visibilitychange'))
    assert.deepEqual(f.values, [{ sequence: 1, active: true }, { sequence: 2, active: false }])
    f.focused(true); f.window.dispatchEvent(new Event('focus'))
    assert.deepEqual(f.values, [{ sequence: 1, active: true }, { sequence: 2, active: false }, { sequence: 3, active: true }])
  } finally { f.close() }
})
test('application observation starts from actual focus and revokes late lifecycle events at close', () => {
  const f = fixture(false)
  try {
    assert.deepEqual(f.values, [{ sequence: 1, active: false }])
    f.focused(true); f.window.dispatchEvent(new Event('pageshow'))
    f.window.dispatchEvent(new Event('pagehide'))
    f.window.dispatchEvent(new Event('focus'))
    assert.deepEqual(f.values, [{ sequence: 1, active: false }, { sequence: 2, active: true }, { sequence: 3, active: false }])
    f.monitor.close()
    f.window.dispatchEvent(new Event('pageshow')); f.window.dispatchEvent(new Event('focus'))
    assert.equal(f.values.length, 3)
  } finally { f.close() }
})

test('a cached page stays inactive through resume and recomputes activation when restored without a window event', () => {
  const f = fixture()
  try {
    f.window.dispatchEvent(new Event('pagehide'))
    f.document.dispatchEvent(new Event('freeze'))
    f.window.dispatchEvent(new Event('focus'))
    f.document.dispatchEvent(new Event('resume'))
    f.document.dispatchEvent(new Event('visibilitychange'))
    assert.deepEqual(f.values.map(value => value.active), [true, false])
    f.window.dispatchEvent(new Event('pageshow'))
    f.window.dispatchEvent(new Event('pageshow'))
    f.document.dispatchEvent(new Event('freeze'))
    f.focused(false)
    f.document.dispatchEvent(new Event('resume'))
    assert.deepEqual(f.values.map(value => value.active), [true, false, true, false])
    f.window.dispatchEvent(new Event('focus'))
    f.focused(true)
    f.window.dispatchEvent(new Event('blur'))
    assert.deepEqual(f.values.map(value => value.active), [true, false, true, false, true, false])
    assert.deepEqual(f.values.map(value => value.sequence), [1, 2, 3, 4, 5, 6])
  } finally { f.close() }
})
