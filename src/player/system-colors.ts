import { copySystemColorPalette, systemColorCssNames } from '../engine/graphics/system-colors.ts'

/** Capture the actual page's CSS system colors once, before starting its Worker. */
export function sampleSystemColorPalette(canvas: HTMLCanvasElement): readonly number[] {
  return sampleCssColorPalette(canvas, systemColorCssNames, 'Canvas')
}

// Only consume computed, in-gamut sRGB. Do not reinterpret arbitrary CSS,
// wide-gamut values, or unresolved system keywords as RGB bytes.
function compositeSrgb(css: string, backdrop: number): number | undefined {
  const legacy = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(css)
  const parts = legacy ?? /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)$/i.exec(css)
  if (!parts) return
  const alpha = Number(parts[4] ?? 1)
  if (!(alpha >= 0 && alpha <= 1)) return
  let color = 0
  for (let i = 1; i <= 3; i++) {
    const channel = Number(parts[i]) * (legacy ? 1 : 255)
    if (!(channel >= 0 && channel <= 255)) return
    const background = (backdrop >> ((3 - i) * 8)) & 255
    color = (color << 8) | Math.round(channel * alpha + background * (1 - alpha))
  }
  return color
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
      const color = compositeSrgb(css, backdrop)
      if (color === undefined) throw error
      return color
    })
  } finally {
    sample.width = sample.height = 0
  }
}
