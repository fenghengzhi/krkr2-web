import test from 'node:test'
import assert from 'node:assert/strict'
import { MenuService } from '../../src/engine/scene/menu-items.ts'
import { MenuTree } from '../../src/engine/scene/menus.ts'
import type { WindowService } from '../../src/engine/scene/windows.ts'
import type { ScriptObject, ScriptRuntime } from '../../src/engine/script/runtime.ts'

function fixture() {
  const live = new Set<number>()
  let serial = 0
  const object = (): ScriptObject => ({ type: 'object', id: ++serial, runtime: 1 })
  const runtime: Partial<ScriptRuntime> = {
    observe(owner) {
      live.add(owner.id)
      return { ...owner, type: 'weak-object' }
    },
    unobserve(owner) { assert(live.delete(owner.id)) },
  }
  const tree = new MenuTree(), menus = new MenuService(runtime as ScriptRuntime, tree, {} as WindowService, () => {})
  const create = (caption: string, hasOwner = true) => menus.create(object(), caption, hasOwner)
  const order = (parent: number) => menus.order(parent).items
  return { create, menus, tree, order, live }
}

test('an ownerless command can return a selection and recycle its registration when the script releases it', async () => {
  const { tree, menus, create, order, live } = fixture()
  const parent = create('Bookmarks'), child = create('Next', false), leaf = menus.get(child)
  tree.setRoot(menus.get(parent).view, 1)
  menus.insert(parent, child)
  assert.equal(menus.byView(leaf.view), leaf)
  assert.equal(leaf.hasScriptOwner, false)
  const popup = tree.beginPopup(menus.get(parent).view, 256, 8, 9)!
  tree.choose(leaf.view, 1, popup.popup.requestId)
  assert.equal(await popup.result, leaf.view)
  assert.equal(popup.selectedCommand, tree.command(leaf.view))
  tree.releasePopup(popup.popup)
  assert.deepEqual(menus.finish(child), { type: 'array', items: [menus.get(parent).owner, 0n] })
  assert.equal(menus.byView(leaf.view), undefined)
  assert.deepEqual(order(parent), [])
  assert.equal(tree.snapshot(1).root?.children.length, 0)
  menus.insert(parent, create('Continue'))
  assert.deepEqual(order(parent), [0n])
  menus.dispose()
  assert.equal(live.size, 0)
})

test('rebuilding the same chapter menu beyond 65536 registrations keeps only active entries', () => {
  const { create, menus, order, live } = fixture()
  const parent = create('Chapters'), fixed = create('Title'), choice = create('Next'), last = create('Credits')
  const record = menus.get(parent)
  menus.insert(parent, fixed)
  menus.insert(parent, choice)
  menus.insert(parent, last)
  for (let i = 0; i < 65537; i++) {
    menus.remove(parent, choice)
    menus.insert(parent, choice, 0)
  }
  assert.equal(menus.count, 4)
  assert.equal(record.children.size, 3)
  assert.equal(record.freeSlots.length, 0)
  assert.deepEqual(order(parent), [0n, 2n, 1n])
  assert.equal(menus.index(choice), 0)
  assert.equal(menus.index(fixed), 1)
  assert.equal(menus.index(last), 2)
  const cleanup = menus.invalidate(record.id)
  assert.deepEqual(cleanup, { type: 'array', items: [0n, 2n, 1n] })
  assert.equal(live.size, 4)
  menus.dispose()
  assert.equal(live.size, 0)
})

test('failed moves, removal from a closing menu and retry preserve registration ownership', () => {
  const { create, menus, order, live } = fixture()
  const from = create('Routes'), to = create('History'), a = create('A'), b = create('B'), c = create('C')
  const first = menus.get(from), second = menus.get(to)
  menus.insert(from, a)
  menus.insert(from, b)
  menus.insert(to, c)
  menus.remove(to, c)
  assert.throws(() => menus.insert(to, a, 2), /Invalid menu insertion index/)
  assert.equal(menus.get(a).parent, first)
  assert.deepEqual(order(from), [0n, 1n])
  assert.deepEqual(order(to), [])
  assert.deepEqual(menus.insert(to, a), { type: 'array', items: [0n, first.owner, 0n] })
  menus.insert(from, c)
  assert.deepEqual(order(from), [1n, 0n])
  assert.equal(menus.get(a).parent, second)
  menus.invalidate(first.id)
  menus.remove(from, c)
  assert.throws(() => menus.insert(from, a), /during invalidation/)
  menus.releaseSlot(first.id, 0)
  menus.releaseSlot(first.id, 0)
  menus.abort(first.id)
  menus.insert(from, a)
  menus.insert(from, c)
  assert.deepEqual(order(from), [1n, 0n, 2n])
  assert.deepEqual(order(to), [])
  const retry = menus.invalidate(first.id)
  assert.deepEqual(retry, { type: 'array', items: [1n, 0n, 2n] })
  for (const slot of [1, 0, 2]) menus.releaseSlot(first.id, slot)
  assert.equal(first.freeSlots.length, 0)
  assert.deepEqual(order(from), [])
  for (const child of [a, b, c]) assert.equal(menus.get(child).parent, undefined)
  menus.dispose()
  assert.equal(live.size, 0)
})
