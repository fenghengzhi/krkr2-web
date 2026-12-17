import type { WindowView } from '../engine/scene/window.ts'
import type { WindowRegion } from '../engine/scene/window-region.ts'
import { WindowRegionClip } from './window-region.ts'
import type { WindowMoveRequest, WindowMoveMessage } from '../engine/ports/window-move.ts'
import type { WindowGeometry, WindowGeometryRequest, WindowGeometryScroll } from '../engine/ports/window-geometry.ts'
import { copyWindowGeometry } from '../engine/scene/window-geometry.ts'
import { measureWindowGeometry } from './window-geometry.ts'
import './game-windows.css'

export interface WindowHostView extends WindowView {
  stayOnTop?: boolean
  minWidth?: number
  minHeight?: number
  maxWidth?: number
  maxHeight?: number
}

type WindowHostIdentity = { windowId: number; surfaceEpoch: number }
export type WindowHostAction = WindowHostIdentity &
  (
    | { type: 'activate' | 'close' | 'exitFullScreen' | 'popupHide' | 'geometry' }
    | { type: 'move'; left: number; top: number }
    | { type: 'resize'; width: number; height: number }
  )

export interface GameWindowSurface extends WindowHostIdentity {
  readonly canvas: HTMLCanvasElement
  readonly element: HTMLElement
  readonly menu: HTMLElement
  /** Canvas, video slot and BrowserInput's textarea share this positioned parent. */
  readonly content: HTMLElement
  readonly videoPlane: HTMLElement
}

export interface GameWindows {
  /** Repeated attachment is idempotent; a retired or superseded epoch has no canvas. */
  attach(windowId: number, surfaceEpoch: number): HTMLCanvasElement | undefined
  detach(windowId: number, surfaceEpoch: number): void
  /** Supply the epoch when forwarding asynchronous protocol events. */
  update(windowId: number, view: WindowHostView, active: boolean, surfaceEpoch?: number): void
  /** Region events target a live surface; the player replays on replacement. */
  setRegion(windowId: number, revision: number, region: WindowRegion | null, surfaceEpoch: number): void
  measureGeometry(request: WindowGeometryRequest, surfaceEpoch: number, signal: AbortSignal): Promise<WindowGeometry>
  subscribeGeometryScroll(listener: (observation: WindowGeometryScroll) => void): () => void
  beginMove(request: WindowMoveRequest, surfaceEpoch: number,
    publish: (message: WindowMoveMessage) => void, signal: AbortSignal): Promise<void>
  get(windowId: number, surfaceEpoch?: number): GameWindowSurface | undefined
  /** Whether this exact surface is actually placed in the viewport. */
  isFullscreen(windowId: number, surfaceEpoch: number): boolean
  dispose(): void
}

interface WindowElement extends GameWindowSurface {
  readonly abort: AbortController
  readonly observer: ResizeObserver
  readonly scrollbox: HTMLElement
  readonly scrollSpace: HTMLElement
  scrollSequence: number
  presentedScroll?: WindowGeometry['scroll'] & { revision: number }
  readonly body: HTMLElement
  readonly title: HTMLElement
  readonly close: HTMLButtonElement
  readonly leaveFullscreen: HTMLButtonElement
  readonly resize: HTMLElement
  readonly primary: boolean
  readonly region: WindowRegionClip
  view: WindowHostView
  active: boolean
  order: number
  fullscreenOrder: number
  fullscreenSuppressed: boolean
  gesture?: () => void
  preview?: { left: number; top: number; width: number; height: number }
  scriptMove?: boolean
  /** A script can detach the sole responsive surface into the page desktop. */
  floatingScale?: number
  floatingSpace?: HTMLElement
}

const defaultView = (): WindowHostView => ({
  width: 800,
  height: 600,
  left: 0,
  top: 0,
  caption: 'krkr2-web',
  visible: false,
  borderStyle: 2,
  innerSunken: false,
  showScrollBars: true,
  focusable: true,
  fullScreen: false,
  layerLeft: 0,
  layerTop: 0,
  zoomNumer: 1,
  zoomDenom: 1,
  mouseCursorState: 0,
})

/** Page-local windows own DOM only. Surface identity never retains a script object.
 * The player closes input/video controllers before detaching their DOM surface. */
export function createGameWindows(
  stage: HTMLElement,
  initialCanvas: HTMLCanvasElement,
  onAction: (action: WindowHostAction) => void,
): GameWindows {
  const document = stage.ownerDocument,
    browser = document.defaultView!,
    abort = new AbortController(),
    windows = new Map<number, WindowElement>(),
    epochs = new Map<number, { epoch: number; retired: boolean }>(),
    pending = new Map<number, { view: WindowHostView; active: boolean; surfaceEpoch?: number }>()
  const scrollListeners = new Set<(observation: WindowGeometryScroll) => void>()
  let disposed = false,
    initialUsed = false,
    order = 0,
    fullscreenOrder = 0,
    fullscreen: WindowElement | undefined,
    bodyOverflow: string | undefined
  let pointer: { id: number; x: number; y: number; buttons: number } | undefined
  let moving: WindowElement | undefined
  stage.classList.add('game-desktop')
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const)
    browser.addEventListener(type, (event) => {
      if (!event.isTrusted || !event.isPrimary || disposed) return
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY,
        buttons: type === 'pointercancel' ? 0 : event.buttons }
    }, { signal: abort.signal, capture: true, passive: true })

  const live = (surface: WindowElement) =>
    !disposed &&
    windows.get(surface.windowId) === surface &&
    epochs.get(surface.windowId)?.epoch === surface.surfaceEpoch &&
    !epochs.get(surface.windowId)?.retired
  const interactive = (surface: WindowElement) =>
    live(surface) && surface.view.visible && !surface.view.blocked
  const emit = (
    surface: WindowElement,
    action:
      | { type: 'activate' | 'close' | 'exitFullScreen' | 'popupHide' | 'geometry' }
      | { type: 'move'; left: number; top: number }
      | { type: 'resize'; width: number; height: number },
  ) => {
    if (live(surface))
      onAction({ ...action, windowId: surface.windowId, surfaceEpoch: surface.surfaceEpoch })
  }
  const domGeometry = (surface: WindowElement) => {
    const geometry = surface.view.geometry
    return geometry?.platform === 'dom' && geometry.surfaceEpoch === surface.surfaceEpoch ? geometry : undefined
  }
  const fit = (surface: WindowElement) => {
    const geometry = domGeometry(surface)
    if (geometry) {
      const embedded = windows.size === 1 && surface.primary && surface.floatingScale === undefined,
        full = fullscreen === surface,
        width = surface.preview?.width ?? geometry.outer.width,
        height = surface.preview?.height ?? geometry.outer.height,
        scale = full ? 1 : surface.floatingScale ?? (embedded ? Math.min(1, stage.clientWidth / width) : 1)
      surface.element.style.transform = `scale(${Math.max(0, scale)})`
      surface.element.style.transformOrigin = '0 0'
      surface.element.style.marginBottom = embedded && !full ? `${height * scale - height}px` : ''
      surface.region.project()
      return
    }
    if (fullscreen !== surface) {
      surface.content.style.width = ''
    } else {
      // Fit the actual element box. Letterboxing inside canvas would break pointer,
      // IME and video mappings, which all use its CSS dimensions and offsets.
      const width = Math.min(
        surface.body.clientWidth,
        (surface.body.clientHeight * surface.view.width) / surface.view.height,
      )
      surface.content.style.width = `${Math.max(0, width)}px`
    }
    surface.region.project()
  }
  const layout = (surface: WindowElement) => {
    const { element, canvas, view } = surface,
      geometry = surface.preview ?? view,
      embedded = windows.size === 1 && surface.primary && surface.floatingScale === undefined,
      isFullscreen = fullscreen === surface
    const measured = domGeometry(surface)
    element.classList.toggle('game-window-measured', !!measured)
    element.hidden = !view.visible
    element.inert = !!view.blocked
    element.setAttribute('aria-disabled', String(!!view.blocked))
    element.classList.toggle('game-window-embedded', embedded)
    element.classList.toggle('game-window-active', surface.active)
    element.classList.toggle('game-window-sunken', view.innerSunken)
    element.classList.toggle('game-window-fullscreen', isFullscreen)
    element.dataset.border = String(view.borderStyle)
    element.dataset.active = String(surface.active)
    element.dataset.focusable = String(view.focusable)
    element.dataset.blocked = String(!!view.blocked)
    element.dataset.zoom = `${view.zoomNumer}/${view.zoomDenom}`
    element.style.setProperty('--game-window-width', `${geometry.width}px`)
    element.style.width = !isFullscreen && surface.floatingScale !== undefined
      ? `${geometry.width * surface.floatingScale}px` : ''
    element.style.setProperty('--game-window-left', `${geometry.left}px`)
    element.style.setProperty('--game-window-top', `${geometry.top}px`)
    surface.title.textContent = view.caption
    element.setAttribute('aria-label', view.caption || '游戏窗口')
    canvas.setAttribute('aria-label', view.caption ? `游戏画布：${view.caption}` : '游戏画布')
    canvas.tabIndex = view.focusable && view.visible && !view.blocked ? 0 : -1
    surface.close.tabIndex = view.focusable && !view.blocked ? 0 : -1
    surface.leaveFullscreen.tabIndex = view.focusable && !view.blocked ? 0 : -1
    surface.close.disabled = !!view.blocked
    surface.leaveFullscreen.disabled = !!view.blocked
    if (measured) {
      const { client, viewport, scroll, scrollbars, paintBox } = measured,
        box = (element: HTMLElement, x: number, y: number, width: number, height: number) => {
          element.style.left = `${x}px`; element.style.top = `${y}px`
          element.style.width = `${width}px`; element.style.height = `${height}px`
        }
      element.style.width = `${geometry.width}px`
      element.style.height = `${geometry.height}px`
      surface.menu.style.top = isFullscreen ? `${surface.title.parentElement!.offsetHeight}px` : ''
      box(surface.body, client.x - element.clientLeft, client.y - element.clientTop, client.width, client.height)
      box(surface.scrollbox, viewport.x - client.x, viewport.y - client.y,
        viewport.width + scrollbars.vertical, viewport.height + scrollbars.horizontal)
      surface.scrollbox.style.overflow = view.showScrollBars ? 'auto' : 'hidden'
      // Hidden scrollbars have zero measured range. An oversized spacer
      // otherwise keeps overflow:hidden programmatically scrollable.
      const useRange = !view.showScrollBars || measured.fullscreenCrop,
        spaceWidth = useRange ? viewport.width + scroll.maxX
          : Math.max(viewport.width, paintBox.x - viewport.x + scroll.x + paintBox.width),
        spaceHeight = useRange ? viewport.height + scroll.maxY
          : Math.max(viewport.height, paintBox.y - viewport.y + scroll.y + paintBox.height)
      surface.scrollSpace.style.width = `${spaceWidth}px`
      surface.scrollSpace.style.height = `${spaceHeight}px`
      const previousScroll = surface.presentedScroll
      // A native DOM scroll is visible before its scroll event and Worker
      // observation round-trip. Repeated Window state must not write the old
      // position over it. New coordinates, bounds or a measured revision are
      // still authoritative, including script-driven geometry resets.
      // display:none reports a zero offset and ignores scroll writes. Defer
      // the measured offset until the scrollbox has a layout box again.
      if (!view.visible) surface.presentedScroll = undefined
      else if (!previousScroll || previousScroll.revision !== measured.revision ||
          previousScroll.x !== scroll.x || previousScroll.y !== scroll.y ||
          previousScroll.maxX !== scroll.maxX || previousScroll.maxY !== scroll.maxY) {
        if (surface.scrollbox.scrollLeft !== scroll.x) surface.scrollbox.scrollLeft = scroll.x
        if (surface.scrollbox.scrollTop !== scroll.y) surface.scrollbox.scrollTop = scroll.y
        surface.presentedScroll = { ...scroll, revision: measured.revision }
      }
      box(surface.content, 0, 0, viewport.width, viewport.height)
      canvas.style.aspectRatio = `${viewport.width} / ${viewport.height}`
      surface.content.style.overflow = 'hidden'
      element.dataset.geometryRevision = String(measured.revision)
    } else {
      surface.presentedScroll = undefined
      canvas.style.aspectRatio = `${geometry.width} / ${geometry.height}`
      surface.content.style.overflow = view.showScrollBars ? 'auto' : 'hidden'
    }
    // Game zoom transforms layers in the renderer; responsive CSS does not
    // change logical size and must never report a Window.resize by itself.
    surface.leaveFullscreen.hidden = !isFullscreen
    // Keep the legacy exit selector unique even when several windows exist.
    surface.leaveFullscreen.classList.toggle('leave-fullscreen', isFullscreen)
    surface.resize.hidden = embedded || isFullscreen || ![2, 5].includes(view.borderStyle)
    fit(surface)
  }
  const synchronize = () => {
    const previous = fullscreen,
      candidates = [...windows.values()].filter(
        (surface) =>
          surface.view.fullScreen && surface.view.visible && !surface.fullscreenSuppressed,
      )
    fullscreen = candidates.sort((a, b) => b.fullscreenOrder - a.fullscreenOrder)[0]
    if (previous !== fullscreen) for (const surface of windows.values()) surface.gesture?.()
    if (previous && previous !== fullscreen && live(previous) && previous.view.fullScreen) {
      previous.fullscreenSuppressed = true
      emit(previous, { type: 'exitFullScreen' })
    }
    if (fullscreen && bodyOverflow === undefined) {
      bodyOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    } else if (!fullscreen && bodyOverflow !== undefined) {
      if (document.body.style.overflow === 'hidden') document.body.style.overflow = bodyOverflow
      bodyOverflow = undefined
    }
    stage.classList.toggle('game-desktop-multiple', windows.size > 1)
    stage.classList.toggle('game-desktop-fullscreen', !!fullscreen)
    stage.classList.toggle('window-fullscreen', !!fullscreen)
    // These describe the sole surface for existing single-window consumers;
    // each floating window remains responsible for its own appearance.
    const sole = windows.size === 1 ? windows.values().next().value : undefined
    if (sole?.primary && sole.floatingScale === undefined) sole.gesture?.()
    stage.classList.toggle('window-sunken', !!sole?.view.innerSunken)
    if (sole) stage.dataset.border = String(sole.view.borderStyle)
    else delete stage.dataset.border
    const stack = [...windows.values()].sort(
      (a, b) =>
        Number(!!b.view.blocked) - Number(!!a.view.blocked) ||
        Number(a === fullscreen) - Number(b === fullscreen) ||
        Number(!!a.view.stayOnTop) - Number(!!b.view.stayOnTop) ||
        a.order - b.order,
    )
    for (const [index, surface] of stack.entries()) {
      // The fullscreen desktop can outlive page scrolling. A modal above its
      // blocked owner shares the viewport origin. Cancel any pointer preview
      // before changing coordinate systems; unblocking restores page layout.
      const position =
        fullscreen?.view.blocked && !surface.view.blocked && fullscreen !== surface ? 'fixed' : ''
      if (surface.element.style.position !== position) {
        surface.gesture?.()
        surface.element.style.position = position
      }
      surface.element.style.zIndex = String(index + 1)
      layout(surface)
    }
  }
  const apply = (surface: WindowElement, view: WindowHostView, active: boolean) => {
    const gestureProperties = [
      'left',
      'top',
      'width',
      'height',
      'borderStyle',
      'minWidth',
      'minHeight',
      'maxWidth',
      'maxHeight',
      'fullScreen',
    ] as const
    if (
      !view.visible ||
      !view.focusable ||
      !!view.blocked !== !!surface.view.blocked ||
      gestureProperties.some((property) =>
        !(surface.scriptMove && (property === 'left' || property === 'top')) &&
        view[property] !== surface.view[property])
    )
      surface.gesture?.()
    if (view.fullScreen && !surface.view.fullScreen) {
      surface.fullscreenOrder = ++fullscreenOrder
      surface.fullscreenSuppressed = false
    } else if (!view.fullScreen) surface.fullscreenSuppressed = false
    if (active && !surface.active) surface.order = ++order
    surface.view = { ...view, ...(view.geometry ? { geometry: copyWindowGeometry(view.geometry) } : {}) }
    surface.active = active
    synchronize()
  }
  const activate = (surface: WindowElement) => {
    if (interactive(surface) && surface.view.focusable && !surface.active)
      emit(surface, { type: 'activate' })
  }
  const gesture = (surface: WindowElement, event: PointerEvent, resizing: boolean) => {
    if (
      !interactive(surface) ||
      event.button !== 0 ||
      fullscreen === surface ||
      // Responsive embedded playback has a fixed page origin. Script position
      // remains intact and becomes the DOM position only in floating mode.
      (windows.size === 1 && surface.primary && surface.floatingScale === undefined) ||
      surface.view.borderStyle === 0 ||
      (resizing && ![2, 5].includes(surface.view.borderStyle))
    )
      return
    event.preventDefault()
    event.stopPropagation()
    surface.gesture?.()
    const target = event.currentTarget as HTMLElement,
      pointer = event.pointerId,
      start = { ...surface.view },
      origin = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop },
      bounds = (domGeometry(surface) ? surface.element : surface.canvas).getBoundingClientRect(),
      sx = bounds.width ? start.width / bounds.width : 1,
      sy = bounds.height ? start.height / bounds.height : 1,
      gestureAbort = new AbortController(),
      options = { signal: gestureAbort.signal, capture: true }
    let complete = false
    const finish = (commit: boolean) => {
      if (complete) return
      complete = true
      const result = surface.preview
      surface.preview = undefined
      surface.gesture = undefined
      gestureAbort.abort()
      surface.element.classList.remove('game-window-dragging')
      try {
        if (target.hasPointerCapture(pointer)) {
          try {
            target.releasePointerCapture(pointer)
          } catch (error) {
            // Pending capture ownership does not prove that the browser still
            // has an active pointer. Only this release's expired-id result is
            // terminal cleanup; unrelated API errors must remain observable.
            if (
              !(error instanceof (browser as Window & typeof globalThis).DOMException) ||
              error.name !== 'NotFoundError'
            )
              throw error
          }
        }
      } catch (error) {
        if (live(surface)) layout(surface)
        throw error
      }
      if (!live(surface)) return
      if (commit && result && interactive(surface)) {
        if (resizing) {
          surface.view = { ...surface.view, width: result.width, height: result.height }
          emit(surface, { type: 'resize', width: result.width, height: result.height })
        } else {
          surface.view = { ...surface.view, left: result.left, top: result.top }
          emit(surface, { type: 'move', left: result.left, top: result.top })
        }
      }
      layout(surface)
    }
    surface.gesture = () => finish(false)
    surface.element.classList.add('game-window-dragging')
    const move = (next: PointerEvent) => {
      if (next.pointerId !== pointer) return
      if (!interactive(surface)) return finish(false)
      next.preventDefault()
      next.stopPropagation()
      const dx = next.clientX - origin.x + stage.scrollLeft - origin.left,
        dy = next.clientY - origin.y + stage.scrollTop - origin.top,
        bounded = (value: number, min = 0, max = 0) =>
          Math.max(1, min, Math.min(max || 4096, Math.round(value)))
      surface.preview = resizing
        ? {
            left: start.left,
            top: start.top,
            width: bounded(start.width + dx * sx, start.minWidth, start.maxWidth),
            height: bounded(start.height + dy * sy, start.minHeight, start.maxHeight),
          }
        : {
            left: Math.round(start.left + dx),
            top: Math.round(start.top + dy),
            width: start.width,
            height: start.height,
          }
      layout(surface)
    }
    browser.addEventListener('pointermove', move, options)
    browser.addEventListener(
      'pointerup',
      (next) => {
        if (next.pointerId !== pointer) return
        move(next)
        finish(true)
      },
      options,
    )
    browser.addEventListener(
      'pointercancel',
      (next) => {
        if (next.pointerId === pointer) finish(false)
      },
      options,
    )
    // Only losing the browser window cancels a captured gesture. Capturing
    // descendant blur would also cancel it when a menu or textarea loses focus.
    browser.addEventListener('blur', () => finish(false), {
      signal: gestureAbort.signal,
      capture: false,
    })
    target.addEventListener('lostpointercapture', () => finish(false), options)
    try {
      target.setPointerCapture(pointer)
    } catch {
      finish(false)
    }
  }
  const remove = (surface: WindowElement) => {
    surface.gesture?.()
    surface.abort.abort()
    surface.observer.disconnect()
    surface.region.dispose()
    surface.floatingSpace?.remove()
    windows.delete(surface.windowId)
    surface.element.remove()
    if (fullscreen === surface) fullscreen = undefined
  }
  const node = <T extends keyof HTMLElementTagNameMap>(tag: T, className: string) => {
    const element = document.createElement(tag)
    element.className = className
    return element
  }
  browser.addEventListener(
    'keydown',
    (event) => {
      if (
        event.key !== 'Escape' ||
        event.isComposing ||
        event.defaultPrevented ||
        moving ||
        !fullscreen ||
        !interactive(fullscreen)
      )
        return
      event.preventDefault()
      emit(fullscreen, { type: 'exitFullScreen' })
    },
    { signal: abort.signal },
  )
  browser.addEventListener('resize', () => {
    if (fullscreen && live(fullscreen) && domGeometry(fullscreen))
      emit(fullscreen, { type: 'resize', width: browser.innerWidth, height: browser.innerHeight })
    for (const surface of windows.values()) fit(surface)
  }, { signal: abort.signal })
  return {
    async measureGeometry(request, surfaceEpoch, signal) {
      const surface = windows.get(request.windowId)
      if (!surface || !live(surface) || surface.surfaceEpoch !== surfaceEpoch)
        throw new Error('Window geometry surface is unavailable')
      return measureWindowGeometry(stage, request, surfaceEpoch, signal)
    },
    subscribeGeometryScroll(listener) {
      scrollListeners.add(listener)
      return () => { scrollListeners.delete(listener) }
    },
    beginMove(request, surfaceEpoch, publish, signal) {
      const surface = windows.get(request.windowId)
      if (!surface || !live(surface) || surface.surfaceEpoch !== surfaceEpoch)
        return Promise.reject(new Error('Window move surface is unavailable'))
      if (moving) return Promise.reject(new Error('A Window move is already active'))
      if (signal.aborted) return Promise.resolve()
      if (surface.view.fullScreen || fullscreen === surface)
        return Promise.reject(new Error('A fullscreen Window cannot be moved'))
      surface.gesture?.()
      // User32 SC_MOVE+2 returns immediately without entering its move loop
      // when the left button is up (both hosted Windows reference systems).
      // No page observation likewise cannot establish a held left button.
      if (!pointer || !(pointer.buttons & 1)) {
        publish({ type: 'commit', requestId: request.requestId, windowId: request.windowId,
          sequence: 1, left: request.left, top: request.top })
        return Promise.resolve()
      }
      const observed = { ...pointer }, start = { ...surface.view },
        previousScale = surface.floatingScale,
        origin = { x: observed.x, y: observed.y, left: stage.scrollLeft, top: stage.scrollTop },
        bounds = surface.element.getBoundingClientRect(), desktop = stage.getBoundingClientRect(),
        embedded = windows.size === 1 && surface.primary && previousScale === undefined,
        left = embedded ? Math.round(bounds.left - desktop.left - stage.clientLeft + stage.scrollLeft) : start.left,
        top = embedded ? Math.round(bounds.top - desktop.top - stage.clientTop + stage.scrollTop) : start.top,
        local = new AbortController(), options = { signal: local.signal, capture: true }
      let sequence = 0, complete = false, frame: number | undefined,
        position = { left, top }, changed = false, keyboardX = 0, keyboardY = 0
      const send = (message: { type: 'update' | 'commit'; left: number; top: number } | { type: 'cancel' }) =>
        publish({ ...message, requestId: request.requestId, windowId: request.windowId, sequence: ++sequence })
      if (!interactive(surface)) {
        send({ type: 'cancel' })
        return Promise.resolve()
      }
      return new Promise<void>((resolve, reject) => {
        const finish = (commit: boolean, notify = true, failure?: unknown) => {
          if (complete) return
          complete = true
          if (frame !== undefined) browser.cancelAnimationFrame(frame)
          local.abort()
          signal.removeEventListener('abort', cancelled)
          surface.gesture = undefined
          surface.scriptMove = false
          surface.preview = undefined
          moving = undefined
          surface.element.classList.remove('game-window-dragging')
          if (!commit) {
            surface.floatingScale = previousScale
            if (embedded) {
              surface.floatingSpace?.remove()
              surface.floatingSpace = undefined
            }
          }
          surface.view = { ...surface.view, left: commit ? position.left : start.left,
            top: commit ? position.top : start.top }
          const errors: unknown[] = failure === undefined ? [] : [failure]
          try {
            if (surface.element.hasPointerCapture(observed.id)) {
              try { surface.element.releasePointerCapture(observed.id) }
              catch (error) {
                if (!(error instanceof (browser as Window & typeof globalThis).DOMException) ||
                    error.name !== 'NotFoundError') throw error
              }
            }
          } catch (error) { errors.push(error) }
          try {
            if (live(surface)) layout(surface)
            if (notify && !signal.aborted) send(commit ? { type: 'commit', ...position } : { type: 'cancel' })
          } catch (error) { errors.push(error) }
          if (errors.length) reject(errors.length === 1 ? errors[0] : new AggregateError(errors, 'Window move cleanup failed'))
          else resolve()
        }
        const cancelled = () => finish(false, false)
        const consume = (event: Event) => { event.preventDefault(); event.stopPropagation() }
        const preview = () => {
          if (complete) return
          surface.preview = { ...position, width: start.width, height: start.height }
          layout(surface)
          changed = true
          if (frame === undefined) frame = browser.requestAnimationFrame(() => {
            frame = undefined
            if (complete || !changed) return
            changed = false
            try { send({ type: 'update', ...position }) }
            catch (error) { finish(false, false, error) }
          })
        }
        const move = (event: PointerEvent) => {
          if (event.pointerId !== observed.id || complete) return
          consume(event)
          position = {
            left: Math.round(left + keyboardX + event.clientX - origin.x + stage.scrollLeft - origin.left),
            top: Math.round(top + keyboardY + event.clientY - origin.y + stage.scrollTop - origin.top),
          }
          preview()
        }
        try {
          surface.scriptMove = true
          moving = surface
          if (embedded) {
            surface.floatingScale = (domGeometry(surface) ? bounds.width : surface.canvas.getBoundingClientRect().width) / start.width || 1
            // Preserve the responsive surface's former flow extent while it
            // becomes absolute. Otherwise the desktop/page can collapse under
            // the pointer and clip the same-size window during its first move.
            const space = document.createElement('div')
            space.className = 'game-window-flow-space'
            space.setAttribute('aria-hidden', 'true')
            space.style.cssText = `width:1px;height:${bounds.height}px;pointer-events:none;visibility:hidden`
            surface.floatingSpace = space
            stage.insertBefore(space, surface.element)
          }
          surface.gesture = () => finish(false)
          surface.element.classList.add('game-window-dragging')
          signal.addEventListener('abort', cancelled, { once: true })
          browser.addEventListener('pointermove', move, options)
          browser.addEventListener('pointerup', (event) => {
            if (event.pointerId !== observed.id) return
            move(event)
            finish(true)
          }, options)
          browser.addEventListener('pointercancel', (event) => {
            if (event.pointerId === observed.id) { consume(event); finish(false) }
          }, options)
          browser.addEventListener('keydown', (event) => {
            if (event.isComposing) return
            consume(event)
            if (event.key === 'Escape') finish(false)
            else if (event.key === 'Enter') finish(true)
            // CSS-pixel keyboard adjustment is a Web desktop adaptation.
            else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
              const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0,
                dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
              keyboardX += dx; keyboardY += dy
              position = { left: position.left + dx, top: position.top + dy }
              preview()
            }
          }, options)
          browser.addEventListener('blur', () => finish(false), { signal: local.signal })
          surface.element.addEventListener('lostpointercapture', (event) => {
            // Releasing the game's canvas capture can deliver its queued loss
            // after this ancestor has acquired the same pointer. That event
            // bubbles through us but does not revoke the host move's capture.
            if (event.target === surface.element && event.pointerId === observed.id) finish(false)
          }, options)
          // These compatibility events follow pointer events separately. Keep
          // them out of game callbacks, while allowing an external host control
          // (including an accessibility/programmatic Stop click) to cancel the
          // suspended script through the application's normal handler.
          for (const type of ['mousedown', 'mousemove', 'mouseup', 'click', 'dblclick'])
            browser.addEventListener(type, (event) => {
              const popup = event.target instanceof Element
                ? event.target.closest<HTMLElement>('.game-menu-overlay[data-window-id][data-request-id]') : null,
                owner = popup ? windows.get(Number(popup.dataset.windowId)) : undefined
              // Owned popups are mounted on body to escape stage clipping.
              if ((event.target instanceof Node && stage.contains(event.target)) || (owner && live(owner)))
                consume(event)
            }, options)
          browser.addEventListener('keyup', consume, options)
          if (observed.buttons) surface.element.setPointerCapture(observed.id)
          preview()
        } catch (error) { finish(false, false, error) }
      })
    },
    attach(windowId, surfaceEpoch) {
      if (disposed) return
      const known = epochs.get(windowId)
      if (known && (surfaceEpoch < known.epoch || (surfaceEpoch === known.epoch && known.retired)))
        return
      const buffered = pending.get(windowId)
      if (buffered?.surfaceEpoch !== undefined && surfaceEpoch < buffered.surfaceEpoch) return
      const existing = windows.get(windowId)
      if (existing?.surfaceEpoch === surfaceEpoch) return existing.canvas
      if (existing) remove(existing)
      epochs.set(windowId, { epoch: surfaceEpoch, retired: false })
      const primary = !initialUsed,
        canvas = primary ? initialCanvas : document.createElement('canvas'),
        element = node('section', 'game-window'),
        header = node('div', 'game-window-header'),
        title = node('span', 'game-window-title'),
        close = node('button', 'game-window-close'),
        leaveFullscreen = node('button', 'game-window-leave-fullscreen'),
        menu = node('div', 'game-window-menu'),
        body = node('div', 'game-window-body'),
        scrollbox = node('div', 'game-window-scrollbox'),
        scrollSpace = node('div', 'game-window-scroll-space'),
        content = node('div', 'game-window-content'),
        videoPlane = node('div', 'game-window-video-plane'),
        resize = node('div', 'game-window-resize'),
        surfaceAbort = new AbortController()
      initialUsed = true
      canvas.classList.add('game-window-canvas')
      element.dataset.windowId = String(windowId)
      element.dataset.surfaceEpoch = String(surfaceEpoch)
      canvas.dataset.windowId = String(windowId)
      canvas.dataset.surfaceEpoch = String(surfaceEpoch)
      element.setAttribute('role', 'group')
      close.type = 'button'
      close.textContent = '×'
      close.setAttribute('aria-label', '关闭游戏窗口')
      leaveFullscreen.type = 'button'
      leaveFullscreen.textContent = '退出全屏'
      leaveFullscreen.hidden = true
      menu.hidden = true
      resize.setAttribute('aria-hidden', 'true')
      header.append(title, leaveFullscreen, close)
      content.append(canvas, videoPlane)
      scrollSpace.append(content)
      scrollbox.append(scrollSpace)
      body.append(scrollbox)
      element.append(header, menu, body, resize)
      stage.append(element)
      const surface: WindowElement = {
        windowId,
        surfaceEpoch,
        canvas,
        element,
        menu,
        content,
        videoPlane,
        abort: surfaceAbort,
        observer: new ResizeObserver(() => {
          fit(surface)
          const geometry = domGeometry(surface)
          if (geometry && live(surface) && surface.view.visible && !surface.view.fullScreen &&
              Math.min(geometry.outer.height, element.clientTop + header.offsetHeight +
                (menu.hidden ? 0 : menu.offsetHeight)) !== geometry.client.y)
            emit(surface, { type: 'geometry' })
        }),
        body,
        scrollbox,
        scrollSpace,
        scrollSequence: 0,
        title,
        close,
        leaveFullscreen,
        resize,
        primary,
        region: new WindowRegionClip(stage, element, canvas, () => surface.preview ?? surface.view),
        view: defaultView(),
        active: false,
        order: ++order,
        fullscreenOrder: 0,
        fullscreenSuppressed: false,
      }
      windows.set(windowId, surface)
      surface.observer.observe(stage)
      surface.observer.observe(header)
      surface.observer.observe(menu)
      // Embedders without measured Window geometry may resize the canvas in
      // CSS. Reproject their outer region clip when that displayed scale
      // changes; measured surfaces still keep the clip in outer logical units.
      surface.observer.observe(canvas)
      scrollbox.addEventListener('scroll', () => {
        const geometry = domGeometry(surface)
        if (!live(surface) || !geometry || !surface.view.visible || surface.view.blocked) return
        const x = Math.max(0, Math.min(geometry.scroll.maxX, Math.round(scrollbox.scrollLeft))),
          y = Math.max(0, Math.min(geometry.scroll.maxY, Math.round(scrollbox.scrollTop)))
        if (x === geometry.scroll.x && y === geometry.scroll.y) return
        const observation: WindowGeometryScroll = { windowId, surfaceEpoch,
          baseRevision: geometry.revision, sequence: ++surface.scrollSequence, x, y }
        for (const listener of [...scrollListeners]) listener(observation)
      }, { signal: surfaceAbort.signal })
      const options = { signal: surfaceAbort.signal }
      element.addEventListener('pointerdown', (event) => {
        // Native WM_NCL/RBUTTONDOWN precedes chrome activation/dragging.
        // Canvas down has its own engine Form prelude and must not double-post.
        if (interactive(surface) && (event.button === 0 || event.button === 2) &&
            event.target instanceof Node && !content.contains(event.target))
          emit(surface, { type: 'popupHide' })
        activate(surface)
      }, {
        ...options,
        capture: true,
      })
      element.addEventListener('focusin', () => activate(surface), options)
      header.addEventListener(
        'pointerdown',
        (event) => {
          if ((event.target as Element).closest('button')) {
            if (!surface.view.focusable) event.preventDefault()
            return
          }
          gesture(surface, event, false)
        },
        options,
      )
      resize.addEventListener('pointerdown', (event) => gesture(surface, event, true), options)
      // Chrome clicks never become a canvas click or bubble into game key bindings.
      for (const control of [header, resize]) {
        for (const type of ['mousedown', 'mouseup', 'click', 'dblclick', 'keydown', 'keyup'])
          control.addEventListener(
            type,
            (event) => {
              if ((event as KeyboardEvent).key !== 'Escape') event.stopPropagation()
            },
            options,
          )
      }
      close.addEventListener(
        'click',
        () => {
          if (interactive(surface)) emit(surface, { type: 'close' })
        },
        options,
      )
      leaveFullscreen.addEventListener(
        'click',
        () => {
          if (interactive(surface)) emit(surface, { type: 'exitFullScreen' })
        },
        options,
      )
      pending.delete(windowId)
      if (
        buffered &&
        (buffered.surfaceEpoch === undefined || buffered.surfaceEpoch === surfaceEpoch)
      )
        apply(surface, buffered.view, buffered.active)
      else synchronize()
      return canvas
    },
    detach(windowId, surfaceEpoch) {
      if (disposed) return
      const known = epochs.get(windowId)
      if (known && surfaceEpoch < known.epoch) return
      epochs.set(windowId, { epoch: surfaceEpoch, retired: true })
      const buffered = pending.get(windowId)
      if (buffered?.surfaceEpoch === undefined || buffered.surfaceEpoch <= surfaceEpoch)
        pending.delete(windowId)
      const surface = windows.get(windowId)
      if (surface) remove(surface)
      synchronize()
    },
    update(windowId, view, active, surfaceEpoch) {
      if (disposed) return
      const known = epochs.get(windowId)
      if (
        known &&
        (surfaceEpoch === undefined
          ? known.retired
          : surfaceEpoch < known.epoch || (surfaceEpoch === known.epoch && known.retired))
      )
        return
      const buffered = pending.get(windowId)
      if (
        surfaceEpoch !== undefined &&
        buffered?.surfaceEpoch !== undefined &&
        surfaceEpoch < buffered.surfaceEpoch
      )
        return
      const surface = windows.get(windowId)
      // A future view does not remove live input/video controllers. Only an
      // explicit attach/detach lifecycle may replace their DOM parent.
      if (surface && (surfaceEpoch === undefined || surfaceEpoch === surface.surfaceEpoch))
        apply(surface, view, active)
      else pending.set(windowId, { view: { ...view }, active, surfaceEpoch })
    },
    setRegion(windowId, revision, region, surfaceEpoch) {
      const surface = windows.get(windowId)
      if (!surface || !live(surface) || surface.surfaceEpoch !== surfaceEpoch) return
      surface.region.set(revision, region)
    },
    get(windowId, surfaceEpoch) {
      const surface = windows.get(windowId)
      return surface && (surfaceEpoch === undefined || surface.surfaceEpoch === surfaceEpoch)
        ? surface
        : undefined
    },
    isFullscreen(windowId, surfaceEpoch) {
      return (
        !disposed && fullscreen?.windowId === windowId && fullscreen.surfaceEpoch === surfaceEpoch
      )
    },
    dispose() {
      if (disposed) return
      disposed = true
      scrollListeners.clear()
      abort.abort()
      for (const surface of windows.values()) remove(surface)
      // Launch installs this canvas before reading startup.tjs. Stop can
      // finish while the archive is still opening, before any Window owns it.
      if (initialCanvas.parentElement === stage) initialCanvas.remove()
      pending.clear()
      epochs.clear()
      synchronize()
      stage.classList.remove(
        'game-desktop',
        'game-desktop-multiple',
        'game-desktop-fullscreen',
        'window-fullscreen',
        'window-sunken',
      )
    },
  }
}
