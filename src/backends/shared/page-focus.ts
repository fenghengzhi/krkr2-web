/** The browser can freeze or cache a still-visible document and restore it
 * without a corresponding window focus event. Sample both signals together.
 * An editor or game surface giving up keyboard focus is not a window blur. */
export interface PageFocus {
  hidden: boolean
  active: boolean
}

export function observePageFocus(
  options: { signal: AbortSignal; capture?: boolean },
  receive: (state: PageFocus, event?: Event) => void,
): void {
  let away = false, frozen = false, active = false
  let pending: (() => void) | undefined
  const hidden = () => away || frozen || document.hidden || document.visibilityState === 'hidden'
  const cancel = () => {
    pending?.()
    pending = undefined
  }
  // A visible tab or embedded document can report its former focus state
  // through the task following event dispatch. Give the browser at most
  // two visible frames to finish restoring the document. Never request
  // focus or supersede a later blur, control change, freeze or teardown.
  const reconcile = (event: Event) => {
    const owner = event.type === 'focusin' ? event.target : undefined
    let frame: number | undefined, remaining = 2
    const stop = () => {
      clearTimeout(timer)
      if (frame !== undefined) window.cancelAnimationFrame(frame)
    }
    const sample = () => {
      if (pending !== stop) return
      pending = undefined
      if (options.signal.aborted || active || hidden() ||
          (owner !== undefined && owner !== document.activeElement)) return
      if (!document.hasFocus()) {
        if (remaining > 0 && typeof window.requestAnimationFrame === 'function') {
          remaining--
          pending = stop
          frame = window.requestAnimationFrame(sample)
        }
        return
      }
      active = true
      receive({ hidden: false, active: true }, event)
    }
    pending = stop
    const timer = setTimeout(sample, 0)
  }
  const observe = (event?: Event) => {
    if (options.signal.aborted) return
    let focused: boolean | undefined
    switch (event?.type) {
      case 'focus':
      case 'blur':
        if (event.target !== window) return
        // In an embedded player hasFocus() may still describe the previous
        // focus owner while the window event is being delivered.
        focused = event.type === 'focus'
        break
      case 'focusin':
        // A returned frame may regain document focus without a matching
        // window focus notification. Confirm both the actual focus owner
        // and the document before reconciling a missed return. Never infer
        // deactivation from an individual control's blur or focusout.
        if (active || !event.isTrusted || !event.target || event.target !== document.activeElement || hidden()) return
        if (!document.hasFocus()) {
          cancel()
          reconcile(event)
          return
        }
        focused = true
        break
      case 'pointerdown':
      case 'keydown':
        // A canvas need not receive keyboard focus. A real interaction can
        // confirm the return even if no control received a focusin event.
        if (active || !event.isTrusted || hidden() || !document.hasFocus()) return
        focused = true
        break
      case 'pagehide':
        away = true
        break
      case 'pageshow':
        away = frozen = false
        break
      case 'freeze':
        frozen = true
        break
      case 'resume':
        frozen = false
        break
    }
    cancel()
    const invisible = hidden()
    active = !invisible && (focused ?? document.hasFocus())
    if (event?.isTrusted && !invisible && !active && focused === undefined) reconcile(event)
    receive({ hidden: invisible, active }, event)
  }
  options.signal.addEventListener('abort', cancel, { once: true })
  for (const type of ['blur', 'focus', 'pagehide', 'pageshow'])
    window.addEventListener(type, observe, options)
  for (const type of ['visibilitychange', 'freeze', 'resume', 'focusin', 'pointerdown', 'keydown'])
    document.addEventListener(type, observe, options)
  observe()
}
