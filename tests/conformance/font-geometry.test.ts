import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fontEscapement, fontGeometry } from '../../src/engine/graphics/font.ts'
const reference = JSON.parse(
  readFileSync(new URL('../fixtures/font-geometry/reference.json', import.meta.url), 'utf8'),
) as { coordinates: number[][] }
test('font ascent offsets and advances match 25200 extracted native coordinate cases', () => {
  assert.equal(reference.coordinates.length, 25200)
  for (const [angle, ascent, width, ...expected] of reference.coordinates) {
    const transform = fontGeometry(angle!, ascent!),
      advance = transform.advance(width!)
    assert.deepEqual(
      [transform.ascentX, transform.ascentY, advance.x, advance.y],
      expected,
      `angle=${angle},ascent=${ascent},width=${width}`,
    )
  }
})

test('escapement retains fractional advances and the native angle multiplication order', () => {
  for (const [angle, wx, wy, hx, hy] of [
    [0, 53, 0, 0, 18],
    [300, 45.89934640057525, -26.5, 9, 15.588457268119896],
    [900, 0, -53, 18, 0],
    [2250, -37.47665940288702, 37.47665940288702, -12.727922061357855, -12.727922061357855],
    [2700, 0, 53, -18, 0],
  ] as const) {
    const values = [wx, wy, hx, hy]
    for (const [i, method] of ['getEscWidthX', 'getEscWidthY', 'getEscHeightX', 'getEscHeightY'].entries())
      assert(Math.abs(fontEscapement(method, angle, 53, 18) - values[i]!) < 1e-12, method + '/' + angle)
  }
  for (const [angle, , width, , , dx, dy] of reference.coordinates) {
    const x = fontEscapement('getEscWidthX', angle!, width!, 1)
    const y = fontEscapement('getEscWidthY', angle!, width!, 1)
    assert.equal(Math.trunc(x) || 0, dx, 'horizontal component at ' + angle)
    assert.equal(Math.trunc(y) || 0, dy, 'vertical component at ' + angle)
  }
})
