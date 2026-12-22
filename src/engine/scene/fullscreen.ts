import type { Rect } from '../ports/graphics.ts'

export type FullscreenZoom = 'inner' | 'outer' | 'none'
type Size = { width: number; height: number }
const resolutions = ['fsrAuto', 'fsrProportional', 'fsrNearest', 'fsrNoChange'] as const
const zoomNames: readonly FullscreenZoom[] = ['none', 'inner', 'outer']

/** KRKR reads -fsres, -fszoom and -fsbpp on each switch. Unknown resolution
 * and zoom options keep the last selection. An unknown depth requests the
 * current one. The browser supplies its layout viewport as a single mode. */
export class FullscreenOptions {
  private resolution = 0
  private bpp = 0
  private zoom: FullscreenZoom = 'inner'
  select(args: ReadonlyMap<string, string>): FullscreenZoom {
    const depth = args.get('-fsbpp')
    if (depth !== undefined) this.bpp = ['16', '24', '32'].includes(depth) ? Number(depth) : 0
    switch (args.get('-fsres')) {
      case 'auto': this.resolution = 0; break
      case 'prop': case 'proportional': this.resolution = 1; break
      case 'nearest': this.resolution = 2; break
      case 'nochange': this.resolution = 3; break
    }
    switch (args.get('-fszoom')) {
      case 'yes': case 'inner': this.zoom = 'inner'; break
      case 'no': this.zoom = 'none'; break
      case 'outer': this.zoom = 'outer'; break
    }
    return this.resolution === 0 && this.zoom === 'none' ? 'inner' : this.zoom
  }
  // Only a committed switch reports success. A diagnostic query must not
  // mutate the options retained for the next real switch.
  applied(screen: Size, game: Size) {
    return fullscreenReport(screen, game, this.bpp, this.resolution, zoomNames.indexOf(this.zoom), true)
  }
}

function ratio(numer: number, denom: number) {
  let a = numer, b = denom
  while (b) [a, b] = [b, a % b]
  return a ? { numer: numer / a, denom: denom / a } : { numer, denom }
}

function fit(screen: Size, game: Size, mode: FullscreenZoom) {
  if (mode === 'none') return { numer: 1, denom: 1 }
  const horizontal = screen.width / game.width, vertical = screen.height / game.height
  const byWidth = mode === 'inner' ? horizontal < vertical : horizontal > vertical
  const numer = byWidth ? screen.width : screen.height, denom = byWidth ? game.width : game.height
  const scale = numer / denom
  return scale > 1 && scale < 1.034 ? { numer: 1, denom: 1 } : { numer, denom }
}

const dimensions = ({ width, height }: Size) => `Width=${width}, Height=${height}`
const describeMode = (size: Size, depth: number) => `${dimensions(size)}, BitsPerPixel=${depth || 'unspecified'}`

/** WindowImpl.cpp reports candidates to the game log and returns void.
 * The browser offers one real mode: its layout viewport with RGBA8 output.
 * It cannot ask the OS to change resolutions or enumerate driver modes. */
export function fullscreenReport(screen: Size, game: Size, depth: number, resolution: number, zoom: number,
  applied = false): { lines: string[]; important: number } {
  if (resolution === 0 && zoom === 0) zoom = 1
  const lines = [
    '(info) Searching best fullscreen resolution ...',
    '(info) condition: preferred screen mode: ' + describeMode(game, depth),
    '(info) condition: mode: ' + (resolutions[resolution] ?? ''),
    '(info) condition: zoom mode: ' + (zoomNames[zoom] ?? 'none'),
  ]
  const aspect = ratio(screen.width, screen.height), depthBits = 32
  const display = describeMode(screen, depthBits)
  lines.push('(info) environment: default screen mode: ' + display,
    `(info) environment: default screen aspect ratio: ${aspect.numer}:${aspect.denom}`,
    '(info) environment: using browser viewport',
    '(info) environment: available display modes:')
  // Headless sessions without a display must not invent a monitor.
  if (!screen.width || !screen.height) {
    lines.push('(info) result: candidates:')
    return { lines, important: -1 }
  }
  lines.push(`(info)  ${dimensions(screen)}, AspectRatio=${aspect.numer}:${aspect.denom}, BitsPerPixel=${depthBits}`)
  let important = -1
  if (resolution !== 3 && zoom === 0 && (screen.width < game.width || screen.height < game.height)) {
    important = lines.length
    lines.push('(info) Panic! There is no reasonable candidate screen mode provided from the driver ... trying to use the default screen size and color depth ...')
  }
  // An unrecognized nonzero zoom mode follows the outer-fit branch in
  // WindowImpl even though its descriptive name falls back to "none".
  const scale = fit(screen, game, zoomNames[zoom] ?? 'outer'), reduced = ratio(scale.numer, scale.denom)
  const preferredDepth = depth || depthBits
  const rankBpp = (Math.abs((preferredDepth - depthBits) | 0) + (depthBits < preferredDepth ? 1000 : 0)) | 0
  const rankSize = Math.abs((Math.imul(screen.width, screen.height) - Math.imul(game.width, game.height)) | 0) | 0
  const beauty = resolution === 0 && (reduced.numer !== 1 || reduced.denom !== 1) ? 2 : 0
  const candidate = display + `, ZoomNumer=${reduced.numer}, ZoomDenom=${reduced.denom}` +
    `, RankZoomIn=${Number(reduced.numer < reduced.denom)}, RankBPP=${rankBpp}, RankZoomBeauty=${beauty}, RankSize=${rankSize}`
  lines.push('(info) result: candidates:', '(info)  ' + candidate)
  if (applied) lines.push('(info) Trying screen mode: ' + candidate, '(info) Changing screen mode succeeded')
  return { lines, important }
}

/** Center the native-sized ScrollBox, then clip it to the browser viewport.
 * The crop precedes the Layer offset/scroll and is shared by paint and input. */
export function fullscreenLayout(inner: Rect, game: Size, mode: FullscreenZoom = 'inner') {
  if (![inner.width, inner.height, game.width, game.height].every((n) => Number.isSafeInteger(n) && n > 0))
    throw new Error('Fullscreen layout requires nonempty display and game dimensions')
  const zoom = fit(inner, game, mode)
  const width = Math.trunc(game.width * zoom.numer / zoom.denom), height = Math.trunc(game.height * zoom.numer / zoom.denom)
  const x = Math.trunc((inner.width - width) / 2), y = Math.trunc((inner.height - height) / 2)
  const area = { x: inner.x + Math.max(0, x), y: inner.y + Math.max(0, y),
    width: Math.min(inner.width, width), height: Math.min(inner.height, height) }
  // Odd excess pixels are assigned to the right/bottom by native integer division.
  const crop = width > area.width || height > area.height ? { x: Math.max(0, -x), y: Math.max(0, -y) } : undefined
  return { area, zoom, width, height, crop }
}
