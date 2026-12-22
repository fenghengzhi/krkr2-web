import assert from 'node:assert/strict'
import test from 'node:test'
import { compositeSystemColor } from '../../src/player/system-colors.ts'

test('a lost color sampler composites computed RGB and linear RGB over the saved backdrop', () => {
  for (const [text, expected] of [
    ['rgba(1, 33, 65, 0.5)', 0x688098],
    ['rgb(1 33 65 / 50%)', 0x688098],
    ['rgb(20% 40% 60%)', 0x336699],
    ['color(srgb 2e-1 0.4 6E-1)', 0x336699],
    ['color(srgb-linear 0.5 0.25 1)', 0xbc89ff],
    ['color(srgb-linear 0 .003 1e-6)', 0x000a00],
    ['color(display-p3 1 .5 0)', 0xff7600],
    ['color(display-p3 0.5 0.5 0.5)', 0x808080],
    ['color(display-p3-linear 1 1 1 / 0)', 0xcfdfef],
    ['color(display-p3 1 0 0 / 50%)', 0xe77078],
  ] as const) assert.equal(compositeSystemColor(text, 0xcfdfef), expected, text)
  for (const text of ['CanvasText', 'currentColor', 'transparent', 'var(--brand)', 'lab(14 18 58)',
    'color(xyz 0 1 0)', 'color(display-p3 .1 .3)', 'color(srgb-linear 0 .2 1 / 2)',
    'color(srgb 0 none 1)', 'color(srgb 1 0 0 /)', 'color(srgb 1 0 0 / 1 / 1)', 'rgba(1, ,2, 0)',
    'color(display-p3 1e999 0 1)', 'color(display-p3 1e240 0 1)', 'rgb(0,,0)', 'rgb(0x1 0 0)'])
    assert.equal(compositeSystemColor(text, 0x234567), undefined, text)
})

test('Display P3 primary mixtures follow the independent D65 XYZ conversion before alpha compositing', () => {
  // CSS Color 4 conversion matrices. Use separate XYZ stages, including
  // the sign extension of the P3 curve and clipping at the output device.
  const multiply = (matrix: number[][], input: number[]) =>
    matrix.map(row => row.reduce((sum, factor, i) => sum + factor * input[i]!, 0))
  const toXyz = [[608311 / 1250200, 189793 / 714400, 198249 / 1000160],
    [35783 / 156275, 247089 / 357200, 198249 / 2500400], [0, 32229 / 714400, 5220557 / 5000800]]
  const toRgb = [[12831 / 3959, -329 / 214, -1974 / 3959], [-851781 / 878810, 1648619 / 878810, 36519 / 878810],
    [705 / 12673, -2585 / 12673, 705 / 667]]
  for (const space of ['display-p3', 'display-p3-linear']) for (const alpha of [1, .37, .83]) {
    for (const r of [-.05, .21, .95]) for (const g of [.04, .36, .69]) for (const b of [.13, .74, 1.06]) {
      const input = [r, g, b].map(value => space.endsWith('-linear') ? value : Math.abs(value) <= .04045 ?
        value / 12.92 : Math.sign(value) * Math.pow((Math.abs(value) + .055) / 1.055, 2.4))
      const linear = multiply(toRgb, multiply(toXyz, input))
      const expected = linear.reduce((rgb, value, i) => {
        const unit = Math.max(0, Math.min(1, value))
        const curve = unit <= .0031308 ? unit * 12.92 : 1.055 * Math.pow(unit, 1 / 2.4) - .055
        return rgb * 256 + Math.round(curve * 255 * alpha + [11, 22, 33][i]! * (1 - alpha))
      }, 0)
      const text = `color(${space} ${r} ${g} ${b} / ${alpha})`
      assert.equal(compositeSystemColor(text, 0x0b1621), expected, text)
    }
  }
})
