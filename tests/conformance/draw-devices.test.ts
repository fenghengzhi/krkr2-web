import test from 'node:test'
import assert from 'node:assert/strict'
import { DrawDevices } from '../../src/engine/scene/draw-devices.ts'

const target = (window: number, zoomed = false) => ({ zoomed, main: window === 1 })

test('passthrough manager admission uses the current extension setting without replacing either device', () => {
  const args = new Map<string, string>()
  let resets = 0
  const devices = new DrawDevices(() => { resets++ }, key => args.get(key))
  try {
    devices.attach(1, devices.create('game'), 'game')
    devices.attach(2, devices.create('notes'), 'notes')
    const before = resets
    for (const setting of [undefined, 'no', 'yes', 'YES', 'no']) {
      if (setting) args.set('-webmultiroot', setting)
      if (setting === 'yes') devices.checkAdditionalManager(1)
      else assert.throws(() => devices.checkAdditionalManager(1), /"passthrough" device/)
      assert(devices.attached(1) && devices.attached(2))
      assert.equal(resets, before)
    }
  } finally { devices.dispose() }
})

test('a main Window can request double buffering without changing an unscaled secondary Window', () => {
  const args = new Map([['-usedb', 'yes']]), devices = new DrawDevices(() => {}, name => args.get(name))
  const destination = { x: -13, y: 7, width: 50, height: 20 }
  try {
    const first = devices.create('first'), second = devices.create('second')
    devices.attach(1, first, 'first')
    devices.attach(2, second, 'second')
    const select = (id: number, zoomed = false) => {
      devices.prepare(id, target(id, zoomed))
      return devices.projection(id, zoomed ? { ...destination, width: 75, height: 30 } : destination, 50, 20)
    }
    const expected = { ...destination, sourceWidth: 50, sourceHeight: 20, smooth: true }
    assert.deepEqual(select(1), expected)
    assert.equal(select(2), undefined)
    assert.equal(devices.drawer(first), 4)
    assert.equal(devices.drawer(second), 1)
    args.set('-usedb', 'YES')
    assert.deepEqual(select(1), expected)
    devices.recreate(first, target)
    assert.equal(devices.drawer(first), 1)
    assert.equal(select(1), undefined)
    assert.deepEqual(select(2, true), { ...expected, width: 75, height: 30 })
    assert.equal(devices.drawer(second), 4)
    args.set('-smoothzoom', 'no')
    assert.deepEqual(select(2, true), { ...expected, width: 75, height: 30, smooth: false })
    args.set('-smoothzoom', 'NO')
    assert.deepEqual(select(2, true), { ...expected, width: 75, height: 30 })
    assert.equal(select(2), undefined)
    devices.setPreferred(second, 3)
    assert.equal(select(2), undefined)
    devices.recreate(second, target)
    assert.equal(devices.drawer(second), 3)
    assert.deepEqual(select(2), expected)
    assert.equal(devices.prepare(2, undefined), undefined)
    assert.equal(devices.drawer(second), 0)
    assert.equal(devices.projection(2, destination, 50, 20), undefined)
    devices.detach(1)
    assert.equal(select(1, true), undefined)
  } finally { devices.dispose() }
})

test('draw devices defer backend hints and publish ownership before reentrant output retirement', () => {
  const resets: [number, boolean][] = []
  let retire = false
  const devices = new DrawDevices((window, recreate) => {
    resets.push([window, recreate])
    if (retire) devices.closeWindow(window)
  })
  try {
    // Device objects are not a separate 256-Window budget. Unattached objects
    // cannot consume a renderer's independently enforced surface inventory.
    for (let i = 0; i < 300; i++) devices.create(`unused:${i}`)
    const a = devices.create('a'), b = devices.create('b')
    devices.attach(1, a, 'a'); devices.attach(2, b, 'b')
    assert.equal(devices.drawer(a), 0)
    assert.equal(devices.prepare(1, target(1)), 'accelerated')
    assert.equal(devices.drawer(a), 1)
    devices.setPreferred(a, 1)
    assert.equal(devices.prepare(1, target(1)), 'accelerated')
    devices.recreate(a, target)
    assert.equal(devices.drawer(a), 1)
    assert.equal(devices.prepare(1, target(1)), 'software')
    assert.equal(devices.prepare(1, target(1, true)), 'software')
    assert.equal(devices.drawer(a), 2)
    devices.setPreferred(a, 4)
    assert.equal(devices.prepare(1, target(1, true)), 'software')
    assert.equal(devices.prepare(1, target(1)), 'accelerated')
    assert.equal(devices.drawer(a), 4)
    assert.throws(() => devices.attach(3, a, 'a'), /multiple Web windows/)
    assert.throws(() => devices.attach(3, a, 'forged'), /not owned by this object/)
    const before = resets.length
    devices.attach(1, a, 'a')
    assert.equal(resets.length, before)
    retire = true
    devices.recreate(a, target)
    assert.equal(devices.attached(1), false)
    assert.equal(devices.attached(2), true)
    assert.equal(devices.drawer(a), 0)
    devices.destroy(a); devices.destroy(a)
    assert.throws(() => devices.drawer(a), /invalidated/)
    devices.destroy(b)
    assert.equal(devices.attached(2), false)
  } finally { devices.dispose() }
  assert.throws(() => devices.create('late'), /disposed/)
})

test('recreate uses the current primary even before a frame and clears the type when the primary disappears', () => {
  const devices = new DrawDevices(() => {})
  try {
    const id = devices.create('owner')
    devices.setPreferred(id, 1)
    devices.recreate(id, () => assert.fail('unattached device has no Window'))
    assert.equal(devices.drawer(id), 0)
    devices.attach(1, id, 'owner')
    devices.recreate(id, window => target(window, true))
    assert.equal(devices.drawer(id), 2)
    devices.recreate(id, () => undefined)
    assert.equal(devices.drawer(id), 0)
    for (const [hint, plain, scaled, backend] of [
      [0, 1, 4, 'accelerated'], [1, 1, 2, 'software'], [2, 2, 2, 'software'],
      [3, 3, 3, 'accelerated'], [4, 4, 4, 'accelerated'], [-1, 1, 4, 'accelerated'],
    ] as const) {
      devices.setPreferred(id, hint)
      devices.recreate(id, target)
      assert.equal(devices.drawer(id), plain)
      assert.equal(devices.prepare(1, target(1)), backend)
      assert.equal(devices.prepare(1, target(1, true)), backend)
      assert.equal(devices.drawer(id), scaled)
    }
  } finally { devices.dispose() }
})
