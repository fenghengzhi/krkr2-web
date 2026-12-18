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
        if (active || !event.isTrusted || event.target !== document.activeElement ||
            away || frozen || !document.hasFocus()) return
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
    const hidden = away || frozen || document.hidden || document.visibilityState === 'hidden'
    active = !hidden && (focused ?? document.hasFocus())
    receive({ hidden, active }, event)
  }
  for (const type of ['blur', 'focus', 'pagehide', 'pageshow'])
    window.addEventListener(type, observe, options)
  for (const type of ['visibilitychange', 'freeze', 'resume', 'focusin'])
    document.addEventListener(type, observe, options)
  observe()
}
