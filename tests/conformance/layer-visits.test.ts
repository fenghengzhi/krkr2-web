import assert from 'node:assert/strict'
import test from 'node:test'
import { SceneComposer } from '../../src/engine/scene/composer.ts'
import { LayerTree } from '../../src/engine/scene/layers.ts'

function menu() {
  const tree = new LayerTree(), root = tree.create(0)
  const add = (parent = root) => {
    const id = tree.create(parent)
    tree.set(id, 'visible', 1)
    tree.set(id, 'hitThreshold', 0)
    return id
  }
  return { tree, root, add, story: add(), choice: add(), cover: add() }
}

test('nested forward and reverse visits share removals until the last visitor exits', () => {
  const { tree, root, story, choice, cover, add } = menu()
  const forward = tree.visitChildren(root)
  assert.equal(forward.next().value, story)
  tree.order(story, 2)
  const extra = add()
  const reverse = tree.visitChildren(root, true)
  assert.equal(reverse.next().value, cover)
  tree.reparent(choice, extra)
  assert.deepEqual([...tree.visitChildren(extra)], [choice])
  tree.reparent(choice, root)
  assert.deepEqual(tree.get(root).children, [cover, story, extra, choice])
  assert.deepEqual([...forward], [cover])
  assert.deepEqual([...tree.visitChildren(root)], [story, cover])
  assert.deepEqual([...reverse], [story])
  assert.deepEqual([...tree.visitChildren(root, true)], [choice, extra, story, cover])
})

test('a hit callback can visit new children of its own and a different window immediately', () => {
  const { tree, root, choice, cover, add } = menu()
  const other = tree.create(0, 2), old = add(other)
  const hits = tree.hitCandidates(3, 4, root)
  assert.deepEqual(hits.next().value, { id: cover, x: 3, y: 4 })
  const child = add(cover), next = add(), otherNext = add(other)
  assert.equal(tree.hitTest(3, 4, cover, true)?.id, child)
  assert.equal(tree.hitTest(3, 4, other)?.id, otherNext)
  tree.reparent(old, other)
  assert.equal(tree.hitTest(3, 4, other)?.id, old)
  tree.destroy(child)
  assert.equal(tree.hitTest(3, 4, cover, true)?.id, choice)
  hits.return(undefined)
  assert.equal(tree.hitTest(3, 4, root)?.id, next)
})

for (const withChildren of [true, false]) {
  test(`transition exchange retires both registrations, withChildren=${withChildren}`, () => {
    const { tree, root, story, choice, cover, add } = menu()
    const badge = add(choice)
    const hits = tree.hitCandidates(0, 0, root)
    assert.deepEqual(hits.next().value, { id: cover, x: 0, y: 0 })
    tree.exchange(story, choice, withChildren)
    assert.deepEqual([...tree.visitChildren(root)], [cover])
    assert.equal(tree.hitTest(0, 0, cover, true)?.id, root)
    assert.deepEqual([...hits].map(hit => hit.id), [root])
    assert.deepEqual(tree.get(root).children, [choice, story, cover])
    assert.equal(tree.get(badge).parent, withChildren ? choice : story)
    assert.equal(tree.hitTest(0, 0, cover, true)?.id, withChildren ? story : badge)
  })
}

test('thumbnail, software pixels and individual textures agree across a suspended hit', () => {
  const { tree, root, story, choice, cover } = menu()
  const composer = new SceneComposer(tree), area = { x: 0, y: 0, width: 32, height: 32 }
  for (const [id, color] of [[story, 0xffc83c14], [choice, 0xff208040], [cover, 0xff2060d0]] as const) {
    tree.set(id, 'type', 1)
    tree.fill(id, area, color)
  }
  tree.resize(cover, 16, 32)
  const red = [200, 60, 20], green = [32, 128, 64], blue = [32, 96, 208]
  function check(order: number[], left: number[], right: number[]) {
    const textures = composer.frame(32, 32)
    assert.deepEqual(textures.map(layer => layer.id), [root, ...order])
    const software = composer.frame(32, 32, 0, 0, 1, undefined, 1, undefined, true)
    assert.equal(software.length, 1)
    for (const image of [composer.snapshot(root), composer.piledRegion(root, area).pixels, software[0]!.pixels]) {
      assert.deepEqual([...image.data.slice(8 * 4, 8 * 4 + 3)], left)
      assert.deepEqual([...image.data.slice(24 * 4, 24 * 4 + 3)], right)
    }
  }
  check([story, choice, cover], blue, green)
  const hits = tree.hitCandidates(8, 0, root)
  assert.deepEqual(hits.next().value, { id: cover, x: 8, y: 0 })
  tree.order(story, 2)
  check([story, choice, cover], blue, green)
  tree.reparent(choice, root)
  check([story, cover], blue, red)
  // No changes to the live tree or bitmap revisions between these reads.
  hits.return(undefined)
  check([cover, story, choice], green, green)
})

test('a callback exception closes the visit and destroying a parent retires pending children', () => {
  const { tree, root, story, choice, cover } = menu()
  assert.throws(() => {
    for (const hit of tree.hitCandidates(0, 0, root)) {
      assert.equal(hit.id, cover)
      tree.reparent(story, root)
      throw new Error('callback stopped')
    }
  }, /callback stopped/)
  assert.equal(tree.hitTest(0, 0, root)?.id, story)
  const visit = tree.visitChildren(root)
  assert.equal(visit.next().value, choice)
  tree.destroy(root)
  assert.deepEqual([...visit], [])
  for (const id of [story, choice, cover]) assert.equal(tree.get(id).parent, 0)
})
