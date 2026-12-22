import test from 'node:test'
import assert from 'node:assert/strict'
import { InputController, type InputOperation } from '../../src/engine/input/controller.ts'
import { InputControllers } from '../../src/engine/input/controllers.ts'
import { InputService } from '../../src/engine/input/service.ts'
import { LayerTree } from '../../src/engine/scene/layers.ts'
import { WindowState } from '../../src/engine/scene/window.ts'
import {
  scriptRecord,
  type HostContext,
  type HostReply,
  type ScriptRecord,
  type ScriptObject,
  type ScriptWeakObject,
} from '../../src/engine/script/runtime.ts'

function fixture() {
  const layers = new LayerTree(),
    wa = new WindowState(),
    wb = new WindowState()
  wa.visible = wb.visible = true
  const a = layers.create(0, 101),
    b = layers.create(0, 202)
  layers.get(a).focusable = layers.get(b).focusable = true
  let active = 101
  const controllers = new InputControllers(layers, () => active),
    ca = controllers.create(101, wa),
    cb = controllers.create(202, wb),
    retained: ScriptObject[] = [],
    context: HostContext = {
      retain: (object) => {
        retained.push(object)
        return object
      },
      release: () => {},
      snapshot: () => scriptRecord({}),
    },
    weak = (id: number): ScriptWeakObject => ({ type: 'weak-object', id, runtime: 1 }),
    layer = (id: number) => (layers.has(id) ? weak(1000 + id) : undefined),
    service = new InputService(controllers, context, layer, (id) => (id ? weak(id) : undefined)),
    object = (id: number): ScriptObject => ({ type: 'object', id, runtime: 1 })
  service.host('Input.bind', [object(1), object(2)], context)
  const owners = new Map<string, unknown>()
  const next = (reply: HostReply, unwind = false): ScriptRecord['entries'] => {
    assert.equal(reply.kind, 'invoke')
    if (reply.kind !== 'invoke') throw new Error('Expected an Input operation')
    const result = service.host(unwind ? 'Input.unwind' : 'Input.resume', [reply.args[0]], context)
    assert(!(result instanceof Promise))
    assert.equal(result.kind, 'value')
    if (result.kind !== 'value') throw new Error('Expected an Input step')
    const record = result.value as ScriptRecord
    assert.equal(record.type, 'dictionary')
    if (record.entries.ownership === 1n) {
      const key = String(record.entries.key)
      if (record.entries.target) owners.set(key, record.entries.target)
      else owners.delete(key)
    }
    return record.entries
  }
  const drain = (reply: HostReply) => {
    const events: ScriptRecord['entries'][] = []
    if (reply.kind === 'value') return events
    for (let n = 0; n < 500; n++) {
      const step = next(reply)
      if (step.done === 1n) return events
      if (step.ownership === 0n) events.push(step)
    }
    throw new Error('Input operation did not finish')
  }
  const host = (name: string, args: Parameters<InputService['host']>[1]) => {
    const result = service.host(name, args, context)
    assert(!(result instanceof Promise))
    return result
  }
  return {
    layers,
    a,
    b,
    ca,
    cb,
    controllers,
    service,
    retained,
    owners,
    next,
    drain,
    host,
    active: (id: number) => {
      active = id
    },
  }
}

test('Window input managers keep focus, modal, capture and role ownership independent', () => {
  const f = fixture()
  f.drain(f.host('Input.focus', [BigInt(f.a), 1n, 101n]))
  f.drain(f.host('Input.focus', [BigInt(f.b), 1n, 202n]))
  f.drain(f.host('Input.mode', [BigInt(f.a), 1n]))
  f.drain(f.host('Input.mode', [BigInt(f.b), 1n]))
  for (const windowId of [101, 202])
    f.drain(
      f.service.packet({ type: 'down', windowId, x: 1, y: 1, shift: 8, button: 0, clicks: 0 }),
    )
  assert.deepEqual([f.ca.focused, f.ca.modal, f.ca.capture], [f.a, [f.a], f.a])
  assert.deepEqual([f.cb.focused, f.cb.modal, f.cb.capture], [f.b, [f.b], f.b])
  for (const id of [f.a, f.b])
    for (const role of ['focus', `modal:${id}`, 'capture'])
      assert.equal(f.owners.has(`${id}:${role}`), true, `manager ${id} owns ${role}`)
  // Only the shared pump and its Dictionary are retained by the host service.
  assert.equal(f.retained.length, 2)
})

test('Window registration releases capture everywhere while preserving focus and modal slots', () => {
  const f = fixture()
  for (const id of [f.a, f.b]) f.drain(f.host('Input.mode', [BigInt(id), 1n]))
  for (const windowId of [101, 202])
    f.drain(
      f.service.packet({ type: 'down', windowId, x: 1, y: 1, shift: 8, button: 0, clicks: 0 }),
    )
  f.controllers.releaseCaptures()
  f.drain(f.host('Input.synchronize', []))
  assert.deepEqual([f.ca.focused, f.ca.modal, f.ca.capture], [f.a, [f.a], 0])
  assert.deepEqual([f.cb.focused, f.cb.modal, f.cb.capture], [f.b, [f.b], 0])
  assert.equal(f.owners.has(`${f.a}:capture`), false)
  assert.equal(f.owners.has(`${f.b}:capture`), false)
  assert.equal(f.owners.has(`${f.a}:focus`), true)
  assert.equal(f.owners.has(`${f.b}:focus`), true)
})

test('retiring Window A drains its owners without releasing Window B roles or keys', () => {
  const f = fixture()
  for (const id of [f.a, f.b]) f.drain(f.host('Input.mode', [BigInt(id), 1n]))
  f.cb.observe({ type: 'keyDown', key: 65, shift: 0 })
  f.active(202)
  f.controllers.remove(101)
  assert.equal(f.controllers.get(101), undefined)
  assert.equal(f.controllers.ownershipPending, true)
  f.drain(f.host('Input.synchronize', []))
  assert.equal(f.controllers.ownershipPending, false)
  assert.equal(
    [...f.owners.keys()].some((key) => key.startsWith(`${f.a}:`)),
    false,
  )
  assert.equal(f.owners.has(`${f.b}:focus`), true)
  assert.equal(f.owners.has(`${f.b}:modal:${f.b}`), true)
  assert.deepEqual([f.cb.focused, f.cb.modal, [...f.cb.keys]], [f.b, [f.b], [65]])
  assert.deepEqual(f.service.packet({ type: 'text', windowId: 101, text: 'late' }), {
    kind: 'value',
    value: undefined,
  })
  assert.notEqual(f.controllers.forLayer(f.a), f.cb)
  assert.throws(() => f.host('Input.focus', [0n, 1n, 101n]), /not registered/)
})

test('a suspended Window callback resolves subsequent target zero events to its captured source', () => {
  const f = fixture(),
    operation = f.service.packet({ type: 'text', windowId: 101, text: 'ab' })
  const first = f.next(operation)
  assert.equal((first.target as ScriptWeakObject).id, 101)
  f.active(202)
  const second = f.next(operation)
  assert.equal(second.method, 'onKeyPress')
  assert.equal((second.target as ScriptWeakObject).id, 101)
  assert.equal(f.next(operation).done, 1n)
  assert.equal(f.retained.length, 2)
})

test('retiring the source Window invalidates its suspended packet without rebinding a replacement', () => {
  const f = fixture(),
    operation = f.service.packet({ type: 'text', windowId: 101, text: 'ab' })
  assert.equal((f.next(operation).target as ScriptWeakObject).id, 101)
  f.controllers.remove(101)
  f.active(202)
  const replacement = f.controllers.create(101, new WindowState())
  assert.notEqual(replacement, f.ca)
  assert.deepEqual(f.drain(operation), [])
  assert.equal(f.next(f.service.packet({ type: 'activate', windowId: 202 })).method, 'onActivate')
})

test('Layer input uses its manager Window and explicit Window focus queries ignore active changes', () => {
  const f = fixture()
  f.active(202)
  f.drain(f.host('Input.focus', [BigInt(f.a), 1n]))
  assert.equal(f.ca.focused, f.a)
  assert.equal(f.cb.focused, 0)
  const focused = f.host('Input.get', [0n, 'focusedLayer', 101n])
  assert.equal(focused.kind, 'value')
  if (focused.kind === 'value') assert.equal((focused.value as ScriptWeakObject).id, 1000 + f.a)
  f.drain(f.host('Input.focus', [BigInt(f.b), 1n, 101n]))
  assert.equal(f.ca.focused, f.a, 'another Window cannot become this Window focusedLayer')
  f.drain(f.host('Input.focus', [0n, 1n, 101n]))
  assert.equal(f.ca.focused, 0)
})

test('keyState treats its first argument as a key code even when it collides with a Layer id', () => {
  const f = fixture()
  f.active(202)
  // Virtual key 1 also denotes the left mouse button. Supply the physical
  // snapshot directly so a zero modifier mask does not release it first.
  f.cb.keys.add(f.a)
  assert.deepEqual(f.host('Input.get', [BigInt(f.a), 'keyState']), { kind: 'value', value: 1n })
  f.controllers.resetTransient()
  assert.deepEqual(f.host('Input.get', [BigInt(f.a), 'keyState']), { kind: 'value', value: 0n })
})

test('detaching an inactive Window primary uses its manager and keeps the active Window focused', () => {
  const f = fixture()
  for (const id of [f.a, f.b]) f.drain(f.host('Input.focus', [BigInt(id), 1n]))
  f.active(202)
  const events = f.drain(f.service.detach(f.a, () => f.layers.destroy(f.a), true))
  assert.equal(
    events.some((event) => event.method === 'onBlur'),
    true,
  )
  assert.equal(f.ca.focused, 0)
  assert.equal(f.cb.focused, f.b)
  assert.equal(f.owners.has(`${f.a}:focus`), false)
  assert.equal(f.owners.has(`${f.b}:focus`), true)
})

test('an undisplayed primary in the same Window owns its focus, modal tree and next button', () => {
  const f = fixture(), page = f.layers.create(0, 101), panel = f.layers.create(page)
  const left = f.layers.create(panel), right = f.layers.create(panel)
  for (const id of [left, right]) {
    const button = f.layers.get(id)
    button.visible = button.focusable = button.joinFocusChain = true
  }
  f.drain(f.host('Input.focus', [BigInt(f.a), 1n]))
  f.drain(f.host('Input.mode', [BigInt(panel), 1n]))
  const staged = f.controllers.forLayer(panel)
  assert.notEqual(staged, f.ca)
  assert.equal(staged.root(), page)
  assert.equal(staged.focused, left)
  assert.deepEqual(staged.modal, [panel])
  assert.equal(staged.enabled(page), false)
  assert.equal(f.ca.enabled(f.a), true)
  assert.equal(f.ca.focused, f.a)
  assert.deepEqual(f.ca.modal, [])
  f.drain(f.host('Input.focus', [BigInt(right), 1n, 101n]))
  assert.equal(f.ca.focused, f.a, 'Window focus cannot jump to an undisplayed manager')
  assert.equal(staged.focused, left)
  assert.deepEqual(f.controllers.values(), [f.ca, f.cb])
  f.drain(f.host('Input.moveFocus', [1n, BigInt(page)]))
  assert.equal(staged.focused, right)
  assert.equal(f.ca.focused, f.a)
  assert.deepEqual([...f.owners.keys()].sort(), [`${f.a}:focus`, `${page}:focus`, `${page}:modal:${panel}`].sort())
  f.ca.keys.add(16)
  f.ca.shift = 1
  const oldEpoch = f.ca.ownershipEpoch
  f.drain(f.service.detach(f.a, () => f.layers.destroy(f.a), true))
  assert.equal(f.controllers.get(101), staged)
  assert.equal(f.controllers.active, staged)
  assert.equal(f.ca.root(), 0, 'old callbacks cannot see the new primary')
  assert.equal(staged.focused, right)
  assert.deepEqual(staged.modal, [panel])
  assert(staged.keys.has(16))
  assert.equal(staged.shift, 1)
  assert(f.ca.ownershipEpoch > oldEpoch)
  assert(!f.owners.has(`${f.a}:focus`))
  f.drain(f.host('Input.moveFocus', [0n, BigInt(left)]))
  assert.equal(staged.focused, left)
  f.controllers.clearWindow(101)
  f.drain(f.host('Input.synchronize', []))
  assert.deepEqual(staged.modal, [])
  assert.equal(staged.focused, 0)
  assert.equal(f.owners.size, 0)
})

test('a surviving menu button can take focus and keys between parents without becoming a pointer target', () => {
  const f = fixture(), oldPage = f.layers.create(f.a), button = f.layers.create(oldPage)
  const nextPage = f.layers.create(f.a), item = f.layers.get(button)
  item.visible = item.focusable = item.useAttention = true
  item.left = 4
  item.top = 7
  item.attentionLeft = 2
  item.attentionTop = 3
  f.layers.get(nextPage).left = 8
  f.layers.get(nextPage).top = 5
  const focus = () => f.drain(f.host('Input.focus', [BigInt(button), 1n]))
  assert.deepEqual(focus(), [], 'A hidden parent prevents focus')
  f.drain(f.service.detach(oldPage, () => f.layers.destroy(oldPage), true))
  assert.equal(item.parent, 0)
  assert(!f.ca.visible(button))
  assert(!f.ca.order().includes(button))
  assert(f.ca.focusable(button))
  assert(!f.cb.focusable(button))
  f.drain(f.host('Input.mode', [BigInt(nextPage), 1n]))
  assert(!f.ca.enabled(button))
  assert.deepEqual(focus(), [])
  f.drain(f.host('Input.mode', [BigInt(nextPage), 0n]))
  f.drain(f.host('Input.focus', [BigInt(button), 1n, 202n]))
  assert.equal(f.cb.focused, 0)
  assert.deepEqual(focus().map(event => event.method), ['onBeforeFocus', 'onFocus'])
  const lease = f.owners.get(`${f.a}:focus`) as ScriptWeakObject
  assert.equal(lease.id, 1000 + button)
  const point = () => [f.ca.view().attentionX, f.ca.view().attentionY]
  assert.deepEqual(point(), [6, 10])
  const move = f.drain(f.service.packet({ type: 'move', x: 15, y: 16, button: 0, shift: 0, clicks: 0, windowId: 101 }))
  assert(!move.some(event => (event.target as ScriptWeakObject).id === lease.id))
  const targets = () => f.drain(f.service.packet({ type: 'keyDown', key: 13, shift: 0, windowId: 101 }))
    .filter(e => e.method === 'onKeyDown').map(e => (e.target as ScriptWeakObject).id)
  assert.deepEqual(targets(), [101, lease.id])
  f.layers.reparent(button, nextPage)
  assert(f.ca.visible(button))
  assert.deepEqual(targets(), [101, lease.id])
  assert.equal(f.owners.get(`${f.a}:focus`), lease)
  assert.deepEqual(point(), [6, 10], 'Join alone does not send a new attention sample')
  f.ca.attentionChanged(button)
  assert.deepEqual(point(), [14, 15])
})

test('an unparented modal button and its focus are retired with the owning manager', () => {
  const f = fixture(), panel = f.layers.create(f.a), button = f.layers.create(panel)
  f.layers.get(button).focusable = true
  f.drain(f.service.detach(panel, () => f.layers.detach(panel), true))
  f.layers.get(panel).visible = f.layers.get(panel).focusable = true
  assert(!f.ca.focusable(panel), 'The former parent lost its own manager during invalidation')
  f.drain(f.host('Input.mode', [BigInt(button), 1n]))
  assert.equal(f.ca.focused, button)
  assert.deepEqual(f.ca.modal, [button])
  assert(!f.ca.enabled(f.a))
  assert(f.cb.enabled(f.b))
  f.drain(f.service.change(() => { f.layers.get(f.a).left++ }, f.ca))
  assert.deepEqual(f.ca.modal, [button])
  assert.equal(f.owners.size, 2)
  const events = f.drain(f.service.detach(f.a, () => f.layers.destroy(f.a), true))
  assert.equal(events.filter(event => event.method === 'onBlur').length, 1)
  assert.equal(f.controllers.active.root(), 0)
  f.drain(f.host('Input.synchronize', []))
  assert.equal(f.owners.size, 0)
  assert(!f.controllers.forLayer(button).focusable(button))
})

test('a suspended focus callback cannot retarget a newly exposed manager in the same Window', () => {
  const f = fixture(), page = f.layers.create(0, 101)
  f.layers.get(page).focusable = true
  f.drain(f.host('Input.focus', [BigInt(page), 1n]))
  const old = f.host('Input.focus', [BigInt(f.a), 1n])
  assert.equal(f.next(old).method, 'onBeforeFocus')
  f.drain(f.service.detach(f.a, () => f.layers.destroy(f.a), true))
  assert.deepEqual(f.drain(old), [])
  assert.equal(f.controllers.active.focused, page)
  assert.deepEqual([...f.owners.keys()], [`${page}:focus`])
  f.drain(f.service.detach(page, () => f.layers.destroy(page), true))
  assert.equal(f.controllers.active.root(), 0)
  assert.equal(f.owners.size, 0)
  const replacement = f.layers.create(0, 101)
  f.layers.get(replacement).focusable = true
  f.drain(f.host('Input.focus', [BigInt(replacement), 1n]))
  assert.equal(f.controllers.active.focused, replacement)
  assert.deepEqual([...f.owners.keys()], [`${replacement}:focus`])
})

test('removing a staged tree releases only its owners, including across a primary exchange', () => {
  const f = fixture(), other = f.layers.create(0, 101), replacement = f.layers.create(other)
  const later = f.layers.create(0, 101)
  f.layers.get(replacement).visible = true
  f.layers.get(replacement).focusable = true
  f.layers.get(later).focusable = true
  f.drain(f.host('Input.focus', [BigInt(f.a), 1n]))
  f.drain(f.host('Input.focus', [BigInt(later), 1n]))
  const staged = f.controllers.forLayer(other)
  f.layers.exchange(other, replacement, false)
  assert.equal(staged.root(), replacement)
  assert.equal(f.controllers.forLayer(replacement), staged)
  f.drain(f.host('Input.focus', [BigInt(replacement), 1n]))
  assert.equal(staged.focused, replacement)
  f.drain(f.service.detach(later, () => f.layers.destroy(later), true))
  assert(!f.owners.has(`${later}:focus`))
  assert.equal(f.controllers.active, f.ca)
  assert.equal(f.ca.focused, f.a)
  f.controllers.remove(101)
  f.drain(f.host('Input.synchronize', []))
  assert.equal(f.owners.size, 0)
  assert.equal(f.controllers.ownershipPending, false)
  assert.equal(staged.focused, 0)
  assert.deepEqual(f.controllers.values(), [f.cb])
})

test('focusNext uses its Layer manager even when another Window is active', () => {
  const f = fixture(),
    next = f.layers.create(f.a)
  f.layers.get(next).visible = f.layers.get(next).focusable = true
  f.drain(f.host('Input.focus', [BigInt(f.a), 1n]))
  f.active(202)
  f.drain(f.host('Input.moveFocus', [1n, BigInt(f.a)]))
  assert.equal(f.ca.focused, next)
  assert.equal(f.cb.focused, 0)
})

test('epoch invalidation suppresses stale callbacks while preserving cooperative cleanup invokes', () => {
  const f = fixture(),
    callback: ScriptObject = { type: 'object', id: 70, runtime: 1 }
  function* work(): InputOperation {
    try {
      yield { target: 0, method: 'onActivate', args: [] }
      yield { target: 0, method: 'onDeactivate', args: [] }
    } finally {
      yield { kind: 'invoke', callback, args: [], unwind: true }
    }
    return undefined
  }
  const operation = f.service.start(work(), f.ca, { guard: 'packet' })
  assert.equal(f.next(operation).method, 'onActivate')
  f.ca.clear()
  const cleanup = f.next(operation)
  assert.equal(cleanup.direct, 1n)
  assert.equal(cleanup.target, callback)
  assert.equal(f.next(operation).done, 1n)
})

test('generic rendering generators keep callbacks when input transient state resets', () => {
  const f = fixture()
  function* paint(): InputOperation {
    yield { target: f.a, method: 'onPaint', args: [] }
    yield { target: f.a, method: 'onPaint', args: [] }
    return undefined
  }
  const operation = f.service.start(paint(), f.ca)
  assert.equal(f.next(operation).method, 'onPaint')
  f.ca.resetTransient()
  assert.equal(f.next(operation).method, 'onPaint')
  assert.equal(f.next(operation).done, 1n)
})

test('removal during before-focus cannot restart modal or hover ownership on a retired manager', () => {
  const f = fixture(),
    operation = f.host('Input.mode', [BigInt(f.a), 1n])
  assert.equal(f.next(operation).method, 'onBeforeFocus')
  f.controllers.remove(101)
  f.active(202)
  assert.deepEqual(f.drain(operation), [])
  assert.deepEqual([f.ca.focused, f.ca.modal, f.ca.hover, f.ca.capture], [0, [], 0, 0])
  assert.equal(f.ca.ownershipPending, false)
  assert.equal(f.controllers.ownershipPending, false)
  assert.equal(f.owners.size, 0)
})

test('reset before the first resume cancels queued packet and focus state changes', () => {
  const f = fixture(),
    packet = f.service.packet({
      type: 'down',
      windowId: 101,
      x: 1,
      y: 1,
      shift: 8,
      button: 0,
      clicks: 0,
    }),
    focus = f.host('Input.focus', [BigInt(f.a), 1n])
  f.ca.resetTransient()
  assert.deepEqual(f.drain(packet), [])
  assert.deepEqual(f.drain(focus), [])
  assert.deepEqual([f.ca.focused, f.ca.hover, f.ca.capture], [0, 0, 0])
  assert.equal(f.owners.size, 0)
})

for (const interruptedCallback of ['onBlur', 'onFocus'])
  test(`transient reset during ${interruptedCallback} preserves committed focus ownership`, () => {
    const f = fixture(),
      child = f.layers.create(f.a)
    f.layers.get(child).visible = f.layers.get(child).focusable = true
    f.drain(f.host('Input.focus', [BigInt(f.a), 1n]))
    const operation = f.host('Input.focus', [BigInt(child), 1n])
    assert.equal(f.next(operation).method, 'onBeforeFocus')
    assert.equal(f.next(operation).method, 'onBlur')
    if (interruptedCallback === 'onFocus') assert.equal(f.next(operation).method, 'onFocus')
    assert.equal(f.ca.focused, child, 'focus commits before blur/focus notifications')
    f.ca.resetTransient()
    assert.deepEqual(f.drain(operation), [])
    assert.equal(f.ca.focused, child)
    assert.equal((f.owners.get(`${f.a}:focus`) as ScriptWeakObject).id, 1000 + child)
    f.drain(f.host('Input.focus', [BigInt(f.a), 1n]))
    assert.equal((f.owners.get(`${f.a}:focus`) as ScriptWeakObject).id, 1000 + f.a)
  })

for (const interruptAt of ['ownership', 'search']) for (const child of [false, true])
  test(`transient reset during modal removal at ${interruptAt} completes its manager transaction (${child ? 'wrap' : 'single'})`, () => {
    const f = fixture()
    if (child) {
      const decoration = f.layers.create(f.a)
      f.layers.get(decoration).visible = true
      f.layers.get(decoration).focusable = false
    }
    f.drain(f.host('Input.mode', [BigInt(f.a), 1n]))
    assert.equal(f.owners.has(`${f.a}:modal:${f.a}`), true)
    const operation = f.host('Input.mode', [BigInt(f.a), 0n]),
      drop = f.next(operation)
    assert.equal(drop.ownership, 1n)
    assert.equal(drop.key, `${f.a}:modal:${f.a}`)
    assert.equal(drop.target, null)
    if (interruptAt === 'search') assert.equal(f.next(operation).method, 'onSearchNextFocusable')
    f.ca.resetTransient()
    assert.equal(f.ca.focused, f.a)
    assert.equal((f.owners.get(`${f.a}:focus`) as ScriptWeakObject).id, 1000 + f.a)
    const events = f.drain(operation)
    assert.deepEqual(f.ca.modal, [])
    assert.equal(f.owners.has(`${f.a}:modal:${f.a}`), false)
    // LayerManager::RemoveModeFrom always calls SetFocusTo, including a
    // null next neighbor. A decoration lets the search wrap to the root.
    assert.equal(f.ca.focused, child ? f.a : 0)
    assert.equal(events.filter(event => event.method === 'onBlur').length, child ? 0 : 1)
    if (child) assert.equal((f.owners.get(`${f.a}:focus`) as ScriptWeakObject).id, 1000 + f.a)
    else assert.equal(f.owners.has(`${f.a}:focus`), false)
  })

test('stationary pointer checks are per Window and use unsigned tick subtraction', () => {
  const f = fixture()
  for (const windowId of [101, 202]) {
    f.drain(f.service.packet({ type: 'move', windowId, x: 1, y: 1, shift: 2, button: 0, clicks: 0 }))
  }
  assert(!f.ca.pointerCheckDue(1000))
  assert(f.ca.pointerCheckDue(1001))
  assert(!f.ca.pointerCheckDue(2001))
  assert(f.cb.pointerCheckDue(2001))
  assert(!f.cb.pointerCheckDue(2002))
  assert(f.ca.pointerCheckDue(0xfffffff0))
  assert(!f.ca.pointerCheckDue(984))
  assert(f.ca.pointerCheckDue(985))
  const events = f.drain(f.service.start(f.ca.recheckPointer(), f.ca, { guard: 'packet' }))
  assert.deepEqual(events.map(event => event.method), ['onHitTest'])
  assert.equal(f.ca.shift, 2)
  f.ca.resetTransient()
  assert(!f.ca.pointerCheckDue(2100))
  assert(f.cb.pointerCheckDue(3100))
})

test('a structural change defers entry and a suspended pointer check cannot reacquire hover after Window removal', () => {
  const f = fixture()
  // ForceMouseRecheck uses the last delivered primary sample, not an assigned
  // physical point. Establish it while the tree cannot yet receive hover.
  f.layers.get(f.a).visible = false
  f.drain(f.service.packet({ type: 'move', windowId: 101, x: 1, y: 1, shift: 0, button: 0, clicks: 0 }))
  let changed = 0
  const change = f.service.change(() => {
    changed++
    f.layers.get(f.a).visible = true
  }, f.ca)
  assert.deepEqual(f.drain(change), [])
  assert.equal(f.ca.hover, 0)
  assert(f.ca.pointerCheckDue(1050))
  const operation = f.service.start(f.ca.recheckPointer(), f.ca, { guard: 'packet' })
  let reachedEnter = false
  for (let n = 0; n < 20; n++) {
    const step = f.next(operation)
    assert.notEqual(step.done, 1n)
    if (step.method === 'onMouseEnter') {
      reachedEnter = true
      break
    }
  }
  assert.equal(reachedEnter, true)
  f.controllers.remove(101)
  f.active(202)
  assert.deepEqual(f.drain(operation), [])
  assert.equal(changed, 1)
  assert.deepEqual([f.ca.focused, f.ca.modal, f.ca.hover, f.ca.capture], [0, [], 0, 0])
  assert.equal(f.ca.ownershipPending, false)
  assert.equal(f.owners.size, 0)
})

test('pre-Window and legacy single-controller adapters expose independent safe input state', () => {
  const layers = new LayerTree(),
    controllers = new InputControllers(layers, () => 999)
  assert.equal(controllers.active.root(), 0)
  assert.equal(controllers.active.sourceWindowId, 0)
  assert.deepEqual(controllers.values(), [])
  const window = new WindowState(),
    controller = new InputController(
      layers,
      () => window,
      () => 101,
    ),
    legacy = InputControllers.single(controller)
  assert.equal(legacy.active, controller)
  assert.equal(legacy.forLayer(777), controller)
})
