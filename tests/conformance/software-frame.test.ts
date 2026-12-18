import assert from 'node:assert/strict'
import test from 'node:test'
import { SoftwareFrame } from '../../src/backends/render/software-frame.ts'
import type { FrameLayer } from '../../src/engine/ports/graphics.ts'

type Pixel = [number, number, number, number]
const empty: Pixel = [8, 10, 15, 255]
const red: Pixel = [255, 0, 0, 255], green: Pixel = [0, 255, 0, 255], blue: Pixel = [0, 0, 255, 255]
const plane = (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) })
function layer(width: number, colors: Pixel[], fields: Partial<FrameLayer> = {}): FrameLayer {
  const height = colors.length / width, rectangle = { width, height, x: 0, y: 0 }
  return { ...rectangle, type: 1, id: 1, revision: 1, opacity: 1, clip: { ...rectangle }, source: { ...rectangle },
    pixels: { width, height, data: Uint8Array.from(colors.flat()) }, ...fields }
}
const pixels = (output: ReturnType<typeof plane>, expected: Pixel[]) =>
  assert.deepEqual([...output.data], expected.flat())

test('software output clears each Window, ignores opaque masks and blends straight and additive alpha in order', () => {
  const frame = new SoftwareFrame(), out = plane(4, 1)
  const base = layer(4, Array<Pixel>(4).fill([0, 0, 100, 0]))
  const glass = layer(4, [[255,0,0,128],[255,0,0,255],[193,8,9,0],[0,0,0,0]], { type: 2 })
  const group = layer(4, [[20,6,0,0],[60,80,50,0],[0,64,0,255],[8,0,20,128]], { type: 12, opacity: .5 })
  frame.draw(out, [base, glass, group])
  pixels(out, [[138,3,50,255], [255,40,25,255], [0,32,50,255], [4,0,85,255]])
  assert.deepEqual([...base.pixels.data], Array(4).fill([0,0,100,0]).flat())
  frame.draw(out, [base, layer(4, Array<Pixel>(4).fill([200,100,50,0]), { opacity: .5 })])
  pixels(out, Array<Pixel>(4).fill([100,50,75,255]))
  frame.draw(out, [])
  pixels(out, [empty, empty, empty, empty])
})

test('source rectangles, parent clipping and unaligned pixel views preserve one-to-one atlas offsets', () => {
  const frame = new SoftwareFrame(), out = plane(4, 2)
  const strip = layer(5, [green,red,blue,red,green, green,blue,red,blue,green], {
    x: -1, width: 4, clip: { x: 0, y: 0, width: 2, height: 2 },
    source: { x: 1, y: 0, width: 4, height: 2 },
  })
  const expected = [blue, red, empty, empty, red, blue, empty, empty]
  frame.draw(out, [strip])
  pixels(out, expected)
  strip.pixels.data = Uint8Array.of(0, ...strip.pixels.data).subarray(1)
  frame.draw(out, [strip])
  pixels(out, expected)
  strip.clip.width = 4
  strip.x = 0
  strip.source.x = -1
  frame.draw(out, [strip])
  pixels(out, [green, green, red, blue, green, green, blue, red])
})

test('projection filters the composite once, clamps both edges, clips scrolling and keeps upright rows', () => {
  const frame = new SoftwareFrame(), out = plane(4, 2)
  const background = layer(2, [red,red])
  const overlay = layer(3, [green,blue,green], { type: 2, x: 1, width: 1,
    source: { x: 1, y: 0, width: 1, height: 1 } })
  const scale = { x: 0, y: 0, width: 4, height: 2, sourceWidth: 2, sourceHeight: 1, smooth: true }
  frame.draw(out, [background, overlay], scale)
  const row: Pixel[] = [red, [191,0,64,255], [64,0,191,255], blue]
  pixels(out, [...row, ...row])
  frame.draw(out, [background, overlay], { ...scale, x: -1, y: 1 })
  pixels(out, [empty, empty, empty, empty, ...row.slice(1), empty])
  frame.draw(out, [background, overlay], { ...scale, smooth: false })
  pixels(out, [red,red,blue,blue,red,red,blue,blue])
  frame.draw(out, [layer(2, [red,green,blue,[0,0,0,255]])], { ...scale, sourceHeight: 2, width: 1, height: 1 })
  pixels(out, [[64,64,64,255],empty,empty,empty,empty,empty,empty,empty])
  frame.releasePrimary()
  frame.draw(out, [layer(1, [red, blue])], { ...scale, sourceWidth: 1, sourceHeight: 2, smooth: false,
    width: 2147483647, x: -2147483645 })
  pixels(out, [red,red,empty,empty, blue,blue,empty,empty])
  frame.draw(out, [], scale)
  pixels(out, Array<Pixel>(8).fill(empty))
  assert.throws(() => frame.draw(out, [background], { ...scale, sourceWidth: 4097 }), /dimensions/)
  assert.throws(() => frame.draw({ ...out, width: 3 }, [background]), /image data/)
})

test('direct dialogue spans match general sampling at every mask value and across cropped atlas rows', () => {
  const frame = new SoftwareFrame(), stride = 263, rows = 4
  const ink = Array.from({ length: stride * rows }, (_, i): Pixel =>
    [(i * 37) & 255, (i * 11) & 255, 255 - ((i * 17) & 255), i & 255])
  const base = layer(262, Array.from({ length: 262 * rows }, (_, i): Pixel =>
    [33, (i * 3) & 255, (i * 5) & 255, 0]))
  // The transparent first sample has non-zero RGB. Another is zero in
  // every channel. Each subsequent row starts at a different alpha value.
  ink[stride + 3] = [11, 22, 33, 0]
  ink[stride + 4] = [0, 0, 0, 0]
  for (const type of [2, 12]) {
    const panel = layer(stride, ink, { type, x: -1, y: -1, width: 261, height: 4,
      clip: { x: 1, y: 0, width: 258, height: 3 }, source: { x: 1, y: 0, width: 261, height: 4 } })
    const original = panel.pixels.data
    const storage = new Uint8Array(original.length + 8).fill(71)
    storage.set(original, 4)
    const aligned = storage.subarray(4, 4 + original.length)
    const unaligned = Uint8Array.of(71, ...original).subarray(1)
    panel.pixels.data = aligned
    const direct = plane(262, rows), general = plane(262, rows)
    frame.draw(direct, [base, panel])
    assert.deepEqual([...direct.data.slice(4, 8)], type === 2 ? [33, 3, 5, 255] : [44, 25, 38, 255])
    assert.deepEqual([...direct.data.slice(8, 12)], [33, 6, 10, 255])
    assert.deepEqual(panel.pixels.data, original)
    panel.pixels.data = unaligned
    frame.draw(general, [base, panel])
    assert.deepEqual(direct.data, general.data)
    for (const smooth of [false, true]) {
      const projection = { x: -7, y: 1, width: 274, height: 5, sourceWidth: 262, sourceHeight: rows, smooth }
      frame.draw(general, [base, panel], projection)
      panel.pixels.data = aligned
      frame.draw(direct, [base, panel], projection)
      assert.deepEqual(direct.data, general.data)
      panel.pixels.data = unaligned
    }
  }
})
