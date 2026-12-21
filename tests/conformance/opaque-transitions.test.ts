import test from 'node:test'
import assert from 'node:assert/strict'
import {
  transitionPixels,
  type TransitionFrame,
} from '../../src/engine/graphics/transition.ts'
import { universalOpacity } from '../../src/engine/graphics/transition-blend.ts'
import { LayerTree } from '../../src/engine/scene/layers.ts'
import { SceneComposer } from '../../src/engine/scene/composer.ts'

const image = (...data: number[]) => ({
  width: data.length / 4,
  height: 1,
  data: Uint8Array.from(data),
})
const frame: TransitionFrame = {
  token: 1,
  destination: 2,
  source: 3,
  destinationType: 1,
  children: false,
  kind: 'crossfade',
  phase: 0.5,
  vague: 64,
  from: 0,
  stay: 0,
}
const blackWhite = image(0, 0, 0, 19, 255, 255, 255, 87)
const whiteBlack = image(255, 255, 255, 203, 0, 0, 0, 61)

test('a main-image transition still composes children at the requested snapshot width', () => {
  const layers = new LayerTree(), root = layers.create(0), after = layers.create(root), tile = layers.create(root)
  const area = { x: 0, y: 0, width: 5, height: 1 }
  for (const id of [root, after, tile]) { layers.resizeImage(id, 5, 1); layers.resize(id, 5, 1) }
  layers.fill(root, area, 0xff000000)
  layers.fill(after, area, 0xff004000)
  layers.fill(tile, area, 0xffc00000)
  layers.bitmap(tile).setPixel(1, 0, 0, 'mask')
  layers.set(tile, 'visible', 1)
  const composer = new SceneComposer(layers, (id) => id === root
    ? { ...frame, destination: root, source: after, phase: 1 } : undefined)
  const full = composer.snapshot(root)
  assert.deepEqual([...full.data.subarray(0, 8)], [191, 0, 0, 255, 0, 64, 0, 255])
  const cropped = composer.snapshot(root, true, { ...area, width: 1 })
  assert.deepEqual([...cropped.data.subarray(0, 4)], [192, 0, 0, 255])
  const region = composer.piledRegion(root, { ...area, width: 1 })
  assert.deepEqual([...region.pixels.data], [192, 0, 0, 255])
})

test('opaque crossfade uses signed /256 arithmetic after the 255-step phase', () => {
  assert.deepEqual(
    [...transitionPixels(blackWhite, whiteBlack, frame).data],
    [126, 126, 126, 0, 128, 128, 128, 0],
  )
  assert.deepEqual(
    [...transitionPixels(image(254, 17, 3, 9), image(1, 250, 250, 99), frame).data],
    [128, 132, 125, 0],
  )
})

test('opaque crossfade preserves complete source pixels at zero and the final phase', () => {
  for (const phase of [0, 0.001])
    assert.deepEqual(
      [...transitionPixels(blackWhite, whiteBlack, { ...frame, phase }).data],
      [...blackWhite.data],
    )
  assert.deepEqual(
    [...transitionPixels(blackWhite, whiteBlack, { ...frame, phase: 1 }).data],
    [...whiteBlack.data],
  )
  assert.deepEqual(
    [...transitionPixels(blackWhite, whiteBlack, { ...frame, phase: 1 / 255, pixelPhase: 1 }).data],
    [0, 0, 0, 0, 254, 254, 254, 0],
  )
  assert.deepEqual(
    [
      ...transitionPixels(blackWhite, whiteBlack, { ...frame, phase: 254 / 255, pixelPhase: 254 })
        .data,
    ],
    [253, 253, 253, 0, 1, 1, 1, 0],
  )
})

test('opaque universal distinguishes the strict copy threshold from opacity 255', () => {
  const levels = [94, 95, 127, 158, 159],
    before = image(...levels.flatMap(() => [0, 0, 0, 19])),
    after = image(...levels.flatMap(() => [255, 255, 255, 203])),
    rule = image(...levels.flatMap((level) => [level, level, level, 255]))
  assert.deepEqual(
    [...transitionPixels(before, after, { ...frame, kind: 'universal', rule }).data],
    [255, 255, 255, 203, 254, 254, 254, 0, 127, 127, 127, 0, 3, 3, 3, 0, 0, 0, 0, 19],
  )
  assert.equal(universalOpacity(64, 64, 0), 255)
  assert.equal(universalOpacity(65, 64, 0), 256)
})

test('zero-vague universal performs a strict threshold copy without division', () => {
  assert.equal(universalOpacity(127, 0, 126), 256)
  assert.equal(universalOpacity(127, 0, 127), -1)
  assert.equal(universalOpacity(127, 0, 128), -1)
})

test('packed grayscale rules address the same rows, tiles and ramp endpoints as color rules', () => {
  const width = 35, height = 18
  const picture = (seed: number) => ({ width, height,
    data: Uint8Array.from({ length: width * height * 4 }, (_, i) => (i * seed + 27) & 255) })
  const before = picture(157), after = picture(39)
  for (const [w, h] of [[16, 16], [48, 25]] as const) {
    const plane = Uint8Array.from({ length: w * h }, (_, i) => i & 255)
    const expanded = Uint8Array.from([...plane].flatMap(key => [key, key, key, 255]))
    for (const destinationType of [1, 2, 12]) for (const vague of [0, 1, 64, 511, 512, 65535]) {
      const maximum = 255 + vague
      for (const pixelPhase of [0, 1, 127, Math.trunc(maximum / 2), maximum - 1, maximum]) {
        const shared: TransitionFrame = { ...frame, kind: 'universal', destinationType, vague,
          phase: pixelPhase / maximum, pixelPhase }
        const actual = transitionPixels(before, after, { ...shared,
          rule: { width: w, height: h, mode: 'grayscale', data: plane } })
        const expected = transitionPixels(before, after, { ...shared, rule: { width: w, height: h, data: expanded } })
        assert.deepEqual(actual.data, expected.data, [w, h, destinationType, vague, pixelPhase].join('/'))
      }
    }
  }
  assert.throws(() => transitionPixels(before, after, { ...frame, kind: 'universal',
    rule: { width: 2, height: 2, mode: 'grayscale', data: Uint8Array.of(1, 2, 3) } }), /rule size/)
})

test('universal switches from source copies to unconditional table blending at vague 512', () => {
  assert.equal(universalOpacity(543, 511, 31), 256)
  assert.equal(universalOpacity(543, 511, 32), 255)
  assert.equal(universalOpacity(544, 512, 31), 255)
  assert.equal(universalOpacity(544, 512, 32), 255)
  assert.equal(universalOpacity(32, 512, 32), 0)
  assert.equal(universalOpacity(65500, 65535, 255), 254)
})

test('opaque universal retains tiled rule lookup and exact final copies', () => {
  const rule = image(127, 127, 127, 255)
  assert.deepEqual(
    [...transitionPixels(blackWhite, whiteBlack, { ...frame, kind: 'universal', rule }).data],
    [127, 127, 127, 0, 127, 127, 127, 0],
  )
  assert.deepEqual(
    [
      ...transitionPixels(blackWhite, whiteBlack, { ...frame, kind: 'universal', rule, phase: 1 })
        .data,
    ],
    [...whiteBlack.data],
  )
})

test('transition kernels select the captured destination display type independently of pixel alpha', () => {
  for (const destinationType of [0, 1, 3, 4, 5, 8, 9, 10, 11, 2, 12, ...Array.from({ length: 16 }, (_, i) => i + 13)]) {
    const output = transitionPixels(image(0, 0, 0, 255), image(255, 255, 255, 255), { ...frame, destinationType })
    // At phase 127 the original straight-alpha table weights the incoming
    // RGB by 168/256. AddAlpha applies 127/256 to all four stored channels.
    const expected = destinationType === 12 ? [126, 126, 126, 255]
      : destinationType === 2 || destinationType >= 13 ? [167, 167, 167, 255] : [126, 126, 126, 0]
    assert.deepEqual([...output.data], expected, `display type ${destinationType}`)
  }
})

for (const children of [false, true])
  test(`opaque ${children ? 'subtree' : 'main-image'} composition ignores source masks and normalizes display alpha`, () => {
    const layers = new LayerTree(),
      root = layers.create(0),
      destination = layers.create(root),
      source = layers.create(root)
    for (const id of [root, destination, source]) {
      layers.resizeImage(id, 1, 1)
      layers.resize(id, 1, 1)
    }
    layers.set(destination, 'type', 1)
    layers.set(destination, 'visible', 1)
    layers.fill(destination, { x: 0, y: 0, width: 1, height: 1 }, 0x13000000)
    layers.fill(source, { x: 0, y: 0, width: 1, height: 1 }, 0x01ffffff)
    // A seen child counts even outside the copy rectangle. Otherwise native
    // Complete returns the untransitioned full MainImage directly.
    const completionChild = layers.create(destination)
    layers.resizeImage(completionChild, 1, 1)
    layers.resize(completionChild, 1, 1)
    layers.position(completionChild, 1, 0)
    layers.set(completionChild, 'visible', 1)
    const composer = new SceneComposer(layers, (id) =>
      id === destination ? { ...frame, destination, source, children } : undefined,
    )
    assert.deepEqual([...composer.snapshot(destination).data], [126, 126, 126, 0])
    const displayed = composer.frame(1, 1).find((layer) => layer.id === -destination)
    assert(displayed)
    assert.deepEqual([...displayed.pixels.data], [126, 126, 126, 255])
  })
