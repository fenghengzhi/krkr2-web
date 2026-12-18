/** Script moves, title bars and Pad grips all follow the original left
 * button. Pointer Events can report its release as a move while another
 * button is still held. A hover without a release cannot confirm a drop. */
export function observeWindowInputLoss(document: Document, signal: AbortSignal, cancel: () => void): void {
  const browser = document.defaultView!
  browser.addEventListener('blur', (event) => {
    // Focusing a menu or an editor inside this document keeps the drag.
    if (event.target === browser) cancel()
  }, { signal })
  browser.addEventListener('pagehide', cancel, { signal })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancel()
  }, { signal })
}

export function releaseWindowPointer(target: HTMLElement, pointer: number): void {
  if (!target.hasPointerCapture(pointer)) return
  try {
    target.releasePointerCapture(pointer)
  } catch (error) {
    // A pending capture can refer to a pointer that has already expired.
    if (!(error instanceof target.ownerDocument.defaultView!.DOMException) ||
        error.name !== 'NotFoundError') throw error
  }
}

/** The owner aborts signal before releasing capture, including on Stop. */
export function captureWindowDrag(target: HTMLElement, pointer: number, signal: AbortSignal,
  move: (event: PointerEvent) => void, finish: (commit: boolean) => void): boolean {
  const document = target.ownerDocument, browser = document.defaultView!
  if (signal.aborted || document.hidden) return false
  const options = { signal, capture: true }
  const track = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return
    event.preventDefault()
    event.stopPropagation()
    if (event.type === 'pointercancel') return finish(false)
    if (!(event.buttons & 1)) {
      if (event.button !== 0) return finish(false)
      move(event)
      if (!signal.aborted) finish(true)
      return
    }
    move(event)
  }
  for (const type of ['pointermove', 'pointerup', 'pointercancel'] as const)
    browser.addEventListener(type, track, options)
  target.addEventListener('lostpointercapture', (event) => {
    // The old canvas's capture loss bubbles through its new owner.
    if (event.target === target && event.pointerId === pointer) finish(false)
  }, options)
  observeWindowInputLoss(document, signal, () => finish(false))
  try {
    target.setPointerCapture(pointer)
  } catch (error) {
    if (error instanceof browser.DOMException && error.name === 'NotFoundError') return false
    throw error
  }
  // The pointer can cease to be active between TJS and the page. Some
  // browsers then ignore setPointerCapture without throwing.
  return target.hasPointerCapture(pointer)
}
