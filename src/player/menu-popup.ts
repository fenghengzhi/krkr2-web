import type { MenuPopupIdentity } from '../engine/scene/menus.ts'

// Popups live under document.body, outside the owning Window. Two Players
// can have the very same windowId, requestId and surface epoch.
interface PopupOwner extends MenuPopupIdentity {
  readonly canvas: HTMLCanvasElement
  readonly lifetime: AbortSignal
  readonly touchId?: number
}
const owners = new WeakMap<HTMLElement, PopupOwner>()

export function registerMenuPopup(overlay: HTMLElement, canvas: HTMLCanvasElement,
  { windowId, requestId }: MenuPopupIdentity, lifetime: AbortSignal, touchId?: number): void {
  if (lifetime.aborted) return
  owners.set(overlay, { canvas, windowId, requestId, lifetime, touchId })
}

export function menuPopupOwner(target: EventTarget | null, includeRemoved = false): PopupOwner | undefined {
  if (!(target instanceof Element)) return
  const overlay = target.closest<HTMLElement>('.game-menu-overlay')
  if (!overlay) return
  const owner = owners.get(overlay)
  if (!owner?.canvas.isConnected) return
  // A mouseenter delivered after removal can still name the element that
  // uncovered the canvas. Never reactivate a retired, reinserted overlay.
  if (overlay.isConnected ? owner.lifetime.aborted : !includeRemoved) return
  if (overlay.dataset.windowId === String(owner.windowId) &&
      overlay.dataset.requestId === String(owner.requestId)) return owner
}
