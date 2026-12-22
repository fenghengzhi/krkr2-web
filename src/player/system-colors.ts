import { copySystemColorPalette, systemColorCssNames } from '../engine/graphics/system-colors.ts'

/** Capture the actual page's CSS system colors once, before starting its Worker. */
export function sampleSystemColorPalette(canvas: HTMLCanvasElement): readonly number[] {
  return sampleCssColorPalette(canvas, systemColorCssNames, 'Canvas')
}

// CSS Color 4, sample conversions. Display P3 shares the sRGB transfer
// curve and D65 white point. Preserve extended values through the matrix.
function linear(value: number): number {
  const magnitude = Math.abs(value)
  return magnitude <= .04045 ? value / 12.92 : Math.sign(value) * ((magnitude + .055) / 1.055) ** 2.4
}
function encoded(value: number): number {
  if (value <= 0) return 0
  if (value >= 1) return 1
  return value <= .0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - .055
}
function component(token: string, scale = 1): number {
  // Computed color() can serialize a small component in exponent notation.
  if (!/^[+-]?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?%?$/i.test(token)) return NaN
  return token.endsWith('%') ? Number(token.slice(0, -1)) / 100 : Number(token) / scale
}

/** Recreate one opaque sRGB sample from an already resolved CSS color if
 * Canvas2D is unavailable. Leave other color spaces and keywords unresolved. */
export function compositeSystemColor(css: string, backdrop: number): number | undefined {
  const rgb = /^rgba?\(([^()]*)\)$/i.exec(css)
  const profile = /^color\((srgb|srgb-linear|display-p3|display-p3-linear)\s+([^()]*)\)$/i.exec(css)
  if (!rgb && !profile) return
  const space = profile?.[1]?.toLowerCase() ?? 'srgb'
  const body = (rgb?.[1] ?? profile![2]!).trim()
  const comma = !!rgb && body.includes(',')
  const parts = comma ? body.split(/\s*,\s*/) : body.split(/\s*\/\s*/)
  if (comma ? (parts.length < 3 || parts.length > 4) : parts.length > 2) return
  const values = comma ? parts.slice(0, 3) : parts[0]!.split(/\s+/)
  if (values.length !== 3) return
  let [r, g, b] = values.map(value => component(value, rgb ? 255 : 1))
  const alpha = component(parts[comma ? 3 : 1] ?? '1')
  if (![r, g, b].every(Number.isFinite) || !(alpha >= 0 && alpha <= 1)) return
  const p3 = space.startsWith('display-p3'), light = space.endsWith('-linear')
  if (p3 && !(r === g && g === b)) {
    if (!light) { r = linear(r); g = linear(g); b = linear(b) }
    // The two D65 matrices multiplied together, expressed relative to
    // green so that neutral colors stay exactly on the grey axis.
    const red = r - g, blue = b - g
    r = g + 1.22494017628 * red
    b = g - .01963755459 * red + 1.09827360014 * blue
    g -= .04205695471 * red
    if (![r, g, b].every(Number.isFinite)) return
    r = encoded(r); g = encoded(g); b = encoded(b)
  } else if (light) {
    r = encoded(r); g = encoded(g); b = encoded(b)
  }
  const blend = (value: number, shift: number) =>
    Math.round(255 * Math.max(0, Math.min(1, value)) * alpha + ((backdrop >> shift) & 255) * (1 - alpha))
  return (blend(r, 16) << 16) | (blend(g, 8) << 8) | blend(b, 0)
}

/** CSS adapter shared by the fixed system roles and explicit CSS fixture colors. */
export function sampleCssColorPalette(
  canvas: HTMLCanvasElement,
  cssColors: readonly (string | null)[],
  canvasColor: string,
): readonly number[] {
  const document = canvas.ownerDocument,
    view = document.defaultView,
    parent = document.body ?? document.documentElement
  if (!view || !parent) throw new Error('Browser system colors require a page window')
  const probe = document.createElement('span')
  probe.style.cssText =
    'position:fixed;visibility:hidden;pointer-events:none;width:0;height:0;overflow:hidden;'
  probe.style.setProperty('transition', 'none', 'important')
  probe.style.setProperty('animation', 'none', 'important')
  probe.style.setProperty('color-scheme', view.getComputedStyle(canvas).colorScheme, 'important')
  const resolved = new Map<string, string>()
  parent.append(probe)
  try {
    for (const name of [canvasColor, ...cssColors]) {
      if (name === null || resolved.has(name)) continue
      probe.style.removeProperty('color')
      probe.style.setProperty('color', name, 'important')
      if (!probe.style.color) throw new Error(`Browser system color is unavailable: ${name}`)
      const color = view.getComputedStyle(probe).color
      if (!color || systemColorCssNames.some((keyword) => keyword?.toLowerCase() === color.toLowerCase()))
        throw new Error(`Browser system color did not resolve: ${name}`)
      resolved.set(name, color)
    }
    return sampleResolvedPalette(document, resolved, cssColors, canvasColor)
  } finally {
    probe.remove()
  }
}

function sampleResolvedPalette(
  document: Document,
  resolved: ReadonlyMap<string, string>,
  cssColors: readonly (string | null)[],
  canvasColor: string,
): readonly number[] {
  const view = document.defaultView!
  const palette = (flatten: (css: string, background: number) => number) => {
    // Canvas is always first. Only its own transparency exposes Web white.
    const colors = new Map<string, number>()
    for (const [name, css] of resolved)
      colors.set(name, flatten(css, colors.get(canvasColor) ?? 0xffffff))
    return copySystemColorPalette(cssColors.map((name) => name === null ? 0 : colors.get(name)!))
  }

  const sample = document.createElement('canvas')
  sample.width = sample.height = 1
  try {
    const context = sample.getContext('2d', { willReadFrequently: true })
    if (!context) throw new view.DOMException('Cannot create system color canvas', 'InvalidStateError')
    context.globalCompositeOperation = 'source-over'
    return palette((css, backdrop) => {
      context.fillStyle = `#${backdrop.toString(16).padStart(6, '0')}`
      context.fillRect(0, 0, 1, 1)
      context.fillStyle = css
      context.fillRect(0, 0, 1, 1)
      const pixel = context.getImageData(0, 0, 1, 1).data
      if (pixel[3] !== 255)
        throw new view.DOMException('Lost opaque system color backdrop', 'InvalidStateError')
      return (pixel[0]! << 16) | (pixel[1]! << 8) | pixel[2]!
    })
  } catch (error) {
    if (!(error instanceof view.DOMException) ||
        (error.name !== 'InvalidStateError' && error.name !== 'UnknownError')) throw error
    // A failed 1x1 read must not prevent a game from starting. Rebuild every
    // role from the same CSS snapshot, including those read before the loss.
    return palette((css, backdrop) => {
      const color = compositeSystemColor(css, backdrop)
      if (color === undefined) throw error
      return color
    })
  } finally {
    sample.width = sample.height = 0
  }
}
