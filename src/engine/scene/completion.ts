import { intersect } from '../graphics/bitmap.ts'
import { autoFace, blendPixel, neutralColor, usesAlpha } from '../graphics/blend.ts'
import { blendAlphaRow } from '../graphics/alpha-row.ts'
import { blendAdditiveRow } from '../graphics/additive-row.ts'
import type { Pixels, Rect } from '../ports/graphics.ts'
import type { LayerState, LayerTree } from './layers.ts'

interface Completion {
  pixels: Pixels
  x: number
  y: number
  rect: Rect
  type: number
  opacity: number
}
interface Surface {
  pixels: Pixels
  bounds: Rect
  // A cropped piece of a persistent native layer cache still aligns its
  // scanlines relative to the layer viewport, including when borrowed.
  cacheLeft?: number
}
export interface CompletedTransition {
  pixels: Pixels
  children: boolean
}
export type CompletionTarget = 'snapshot' | 'window' | 'region'
interface Target {
  complete(completion: Completion): void
  borrow(rect: Rect): Surface
}
const displayType = (layer: LayerState) => (layer.type === 6 || layer.type === 7 ? 0 : layer.type)
const nonempty = (rect: Rect) => rect.width > 0 && rect.height > 0

/** Rectangle subtraction retains actual DrawCompleted coverage. A transparent
 * image is still an output; a missing image may produce no output at all. */
function subtract(rect: Rect, other: Rect): Rect[] {
  const area = intersect(rect, other)
  if (!nonempty(area)) return [rect]
  return [
    { x: rect.x, y: rect.y, width: rect.width, height: area.y - rect.y },
    {
      x: rect.x,
      y: area.y + area.height,
      width: rect.width,
      height: rect.y + rect.height - area.y - area.height,
    },
    { x: rect.x, y: area.y, width: area.x - rect.x, height: area.height },
    {
      x: area.x + area.width,
      y: area.y,
      width: rect.x + rect.width - area.x - area.width,
      height: area.height,
    },
  ].filter(nonempty)
}
const difference = (rects: Rect[], others: Rect[]): Rect[] =>
  others.reduce((remaining, other) => remaining.flatMap((rect) => subtract(rect, other)), rects)

function image(rect: Rect, color: number): Pixels {
  const bytes = rect.width * rect.height * 4
  if (bytes > 64 * 1024 * 1024) throw new Error('Composited image exceeds 64 MiB budget')
  const result = { width: rect.width, height: rect.height, data: new Uint8Array(bytes) }
  for (let at = 0; at < bytes; at += 4) {
    result.data[at] = (color >>> 16) & 255
    result.data[at + 1] = (color >>> 8) & 255
    result.data[at + 2] = color & 255
    result.data[at + 3] = (color >>> 24) & 255
  }
  return result
}
function copy(target: Pixels, bounds: Rect, source: Completion): void {
  const area = intersect(bounds, source.rect)
  if (!nonempty(area) || target === source.pixels) return
  for (let y = area.y; y < area.y + area.height; y++) {
    const from = ((y - source.y) * source.pixels.width + area.x - source.x) * 4
    target.data.set(
      source.pixels.data.subarray(from, from + area.width * 4),
      ((y - bounds.y) * target.width + area.x - bounds.x) * 4,
    )
  }
}
function fill(surface: Surface, rect: Rect, color: number, drawn?: Uint8Array): void {
  for (let y = rect.y; y < rect.y + rect.height; y++)
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      const index = (y - surface.bounds.y) * surface.pixels.width + x - surface.bounds.x
      if (drawn?.[index]) continue
      const at = index * 4
      surface.pixels.data[at] = (color >>> 16) & 255
      surface.pixels.data[at + 1] = (color >>> 8) & 255
      surface.pixels.data[at + 2] = color & 255
      surface.pixels.data[at + 3] = (color >>> 24) & 255
    }
}

/** Binder receivers forward completed rectangles. Ordinary receivers blend
 * into their own target first. A snapshot temporarily enables the root cache,
 * whereas a window draw uses the root's actual cache setting. */
export function completeLayer(
  layers: LayerTree,
  id: number,
  transitioned: ReadonlyMap<number, CompletedTransition>,
  requested?: Rect,
  targetKind: CompletionTarget = 'snapshot',
): Pixels {
  const root = layers.get(id),
    viewport = { x: 0, y: 0, width: root.width, height: root.height },
    bounds = targetKind === 'region' && requested ? intersect(viewport, requested) : viewport,
    result = image(bounds, neutralColor(root.type)),
    // Cropping changes storage offsets only. The paired alpha kernels and
    // opaque children borrowing this surface still align to the layer origin.
    output: Surface = { pixels: result, bounds, cacheLeft: 0 }

  const visibleChildren = (ids: readonly number[]) =>
    ids.map(id => layers.get(id)).filter(child => child.visible && child.renderOpacity > 0)
  const draw = (
    layer: LayerState,
    x: number,
    y: number,
    requested: Rect,
    target: Target,
    forcedCache?: Surface,
  ): void => {
    const viewport = { x, y, width: layer.width, height: layer.height },
      rect = intersect(viewport, requested)
    if (!nonempty(rect)) return
    // CreateExposedRegion computes geometry from current registrations.
    // Draw uses SafeLock and may still be inside a previous child visit.
    const type = displayType(layer),
      opacity = layer.renderOpacity,
      transition = transitioned.get(layer.id),
      main = transition && !transition.children ? transition.pixels : layer.bitmap?.readPixels,
      children = visibleChildren(layer.children),
      order = layers.drawOrder(layer),
      drawing = order === layer.children ? children : visibleChildren(order),
      childRects = children.map((child) =>
        intersect(viewport, {
          x: x + child.left,
          y: y + child.top,
          width: child.width,
          height: child.height,
        }),
      ),
      color = type === 1 ? layer.neutralColor : neutralColor(layer.type)

    if (transition?.children) {
      target.complete({ pixels: transition.pixels, x, y, rect, type, opacity })
      return
    }
    const own = (area: Rect, sink: (completion: Completion) => void) => {
      if (main) {
        // After a failed load the old display rectangle can extend past
        // the new scanlines. Clip the source before either copying it into
        // a cache or delivering its rows to the parent's blending method.
        const left = x + layer.imageLeft, top = y + layer.imageTop
        const covered = intersect(area, { x: left, y: top, width: main.width, height: main.height })
        if (nonempty(covered)) sink({ pixels: main, x: left, y: top, rect: covered, type, opacity })
      } else if (type === 1)
        sink({ pixels: image(area, color), x: area.x, y: area.y, rect: area, type, opacity })
    }
    const drawChildren = (area: Rect, destination: Target) => {
      for (const child of drawing) draw(child, x + child.left, y + child.top, area, destination)
    }
    const compose = (area: Rect, cached: boolean, destination?: Surface) => {
      // An uncached Binder never sends its temporary overlapped image. Its
      // children forward directly; the Binder's own image is exposed-only.
      if (type === 0 && !cached) {
        drawChildren(area, target)
        return
      }
      // Native totalopaque uses GetDrawTargetBitmap instead of a temporary.
      // Preserve that identity: the parent's completion then skips both its
      // blend and DrawnRegion update, including the cached no-main fill below.
      const surface: Surface = destination ?? (!cached && type === 1 && opacity === 255
          ? target.borrow(area)
          : { pixels: image(area, color), bounds: area, cacheLeft: cached ? viewport.x : area.x }),
        { pixels, bounds } = surface,
        drawn = !main && type !== 0 ? new Uint8Array(pixels.width * pixels.height) : undefined
      if (main) own(area, (source) => copy(pixels, bounds, source))
      else fill(surface, area, color)
      const receive: Target =
        type === 0
          ? target
          : {
              borrow: () => surface,
              complete: (source) => {
                if (source.pixels === pixels) return
                const covered = intersect(area, source.rect),
                  face = autoFace(type),
                  hold = usesAlpha(type) && ![1, 2, 12].includes(source.type)
                if (source.type === 2 && face === 1) {
                  if (drawn) fill(surface, covered, color, drawn)
                  for (let py = covered.y; py < covered.y + covered.height; py++) {
                    const x = covered.x - bounds.x, first = (py - bounds.y) * pixels.width + x
                    blendAlphaRow(pixels.data, first * 4, source.pixels.data,
                      ((py - source.y) * source.pixels.width + covered.x - source.x) * 4,
                      covered.x - (surface.cacheLeft ?? bounds.x), covered.width, source.opacity)
                    drawn?.fill(1, first, first + covered.width)
                  }
                  return
                }
                if (source.type === 12 && (face === 1 || (face === 4 && source.opacity === 255))) {
                  // A new same-format area is assigned directly. Only the
                  // already drawn spans enter the stock additive Blt kernel.
                  const direct = !!drawn && source.type === type && source.opacity === 255
                  if (drawn && !direct) fill(surface, covered, color, drawn)
                  for (let py = covered.y; py < covered.y + covered.height; py++) {
                    let px = covered.x
                    while (px < covered.x + covered.width) {
                      const first = (py - bounds.y) * pixels.width + px - bounds.x,
                        copy = !!direct && !drawn![first]
                      let end = covered.x + covered.width
                      if (direct) {
                        end = px + 1
                        while (end < covered.x + covered.width && (!drawn![first + end - px]) === copy) end++
                      }
                      const from = ((py - source.y) * source.pixels.width + px - source.x) * 4, width = end - px
                      if (copy) pixels.data.set(source.pixels.data.subarray(from, from + width * 4), first * 4)
                      else blendAdditiveRow(pixels.data, first * 4, source.pixels.data, from,
                        px - (surface.cacheLeft ?? bounds.x), width, source.opacity, face, hold)
                      drawn?.fill(1, first, first + width)
                      px = end
                    }
                  }
                  return
                }
                for (let py = covered.y; py < covered.y + covered.height; py++)
                  for (let px = covered.x; px < covered.x + covered.width; px++) {
                    const index = (py - bounds.y) * pixels.width + px - bounds.x,
                      at = index * 4,
                      from = ((py - source.y) * source.pixels.width + px - source.x) * 4
                    if (drawn && !drawn[index] && source.type === type && source.opacity === 255)
                      pixels.data.set(source.pixels.data.subarray(from, from + 4), at)
                    else {
                      // A borrowed opaque write did not enter DrawnRegion.
                      // Native initializes that still-new area again before
                      // its first blending message, even if Binder then skips
                      // the pixel operation itself.
                      if (drawn && !drawn[index]) {
                        pixels.data[at] = (color >>> 16) & 255
                        pixels.data[at + 1] = (color >>> 8) & 255
                        pixels.data[at + 2] = color & 255
                        pixels.data[at + 3] = (color >>> 24) & 255
                      }
                      if (source.type !== 0)
                        blendPixel(
                          pixels.data,
                          at,
                          source.pixels.data,
                          from,
                          source.type,
                          face,
                          source.opacity,
                          hold,
                        )
                    }
                    if (drawn) drawn[index] = 1
                  }
              },
            }
      drawChildren(area, receive)
      if (cached && !main) fill(surface, area, color, drawn)
      target.complete({ pixels, x: bounds.x, y: bounds.y, rect: area, type, opacity })
    }
    // Draw bypasses the layer cache for a divisible main-image transition.
    // Its exposed and child-covered rectangles are completed separately.
    if ((forcedCache || layer.cached) && !transition) {
      // Cached Binder children send their messages first, then their own
      // cache is sent. At the root the cache and raw target are the same image.
      compose(rect, true, forcedCache)
      return
    }
    if (!children.length) {
      own(rect, target.complete)
      return
    }

    let exposed: Rect[], overlapped: Rect[]
    if (main) {
      overlapped = []
      const intersecting = childRects.filter(nonempty)
      if (children.length > 30 && intersecting.length) {
        // Native TVP_EXPOSED_UNITE_LIMIT counts even offscreen seen children.
        // Only the part within viewport is observable by this draw request.
        const left = Math.min(...intersecting.map((rect) => rect.x)),
          top = Math.min(...intersecting.map((rect) => rect.y)),
          right = Math.max(...intersecting.map((rect) => rect.x + rect.width)),
          bottom = Math.max(...intersecting.map((rect) => rect.y + rect.height))
        overlapped = [{ x: left, y: top, width: right - left, height: bottom - top }]
      } else
        for (const childRect of intersecting)
          overlapped.push(...difference([childRect], overlapped))
      exposed = difference([viewport], overlapped)
    } else {
      // A sole matching, fully opaque child can transfer directly through an
      // image-less ordinary parent. Other regions use the parent's own format.
      exposed =
        children.length < 10
          ? children.flatMap((child, index) =>
              displayType(child) === type && child.renderOpacity === 255 && nonempty(childRects[index]!)
                ? difference(
                    [childRects[index]!],
                    childRects.filter((_, other) => other !== index),
                  )
                : [],
            )
          : []
      overlapped = difference([viewport], exposed)
    }
    for (const region of overlapped) {
      const area = intersect(region, rect)
      if (nonempty(area)) compose(area, false)
    }
    for (const region of exposed) {
      const area = intersect(region, rect)
      if (!nonempty(area)) continue
      if (main) own(area, target.complete)
      else drawChildren(area, target)
    }
  }
  draw(
    root,
    0,
    0,
    requested ?? bounds,
    {
      complete: (source) => copy(result, bounds, source),
      borrow: () => output,
    },
    targetKind === 'window' ? undefined : output,
  )
  return result
}
