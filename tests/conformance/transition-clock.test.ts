import assert from 'node:assert/strict'
import test from 'node:test'
import { transitionDuration, transitionPhase } from '../../src/engine/graphics/transition-clock.ts'

test('duration has a signed 64-bit input and a two-tick minimum', () => {
  for (const time of [-(1n << 63n), -1n, 0n, 1n, 2n, 1n << 63n])
    assert.equal(transitionDuration(time), 2n)
  assert.equal(transitionDuration(9007199254740993n), 9007199254740993n)
  assert.equal(transitionDuration((1n << 63n) - 1n), 9223372036854775807n)
})

test('adjacent 64-bit clock readings preserve each edge of a 640-column scroll', () => {
  const duration = 22517998136852480n
  for (const start of [0n, 123456789012345678n, (1n << 64n) - 100n]) {
    for (const [offset, column] of [
      [0n, 0], [35184372088831n, 0], [35184372088832n, 1],
      [11258999068426239n, 319], [11258999068426240n, 320],
      [22517998136852479n, 639], [22517998136852480n, 640], [22517998136852481n, 640],
    ] as const)
      assert.equal(transitionPhase(BigInt.asUintN(64, start + offset), start, duration, 640), column)
  }
})

test('elapsed multiplication wraps before division and the result narrows before saturation', () => {
  assert.equal(transitionPhase(-1n, 0n, 1n << 57n, 255), 127)
  assert.equal(transitionPhase(1n << 63n, 0n, 100n, 4), 0)
  assert.equal(transitionPhase((1n << 32n) + 38n, 0n, 255n, 255), 38)
  // A negative narrow result cannot address a Web blend table.
  assert.equal(transitionPhase(1n << 31n, 0n, 255n, 255), 0)
  assert.equal(transitionPhase(2000n, 0n, 100n, 319), 319)
})
