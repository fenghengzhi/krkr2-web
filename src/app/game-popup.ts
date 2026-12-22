/** Position a game popup and its open submenus in the page's usable viewport.
 * Each submenu has its own scroll area and can open to either side of its row. */
export function positionMenuPopup(panel: HTMLElement, viewport: HTMLElement, x: number, y: number, flags: number): void {
  const width = viewport.clientWidth, height = viewport.clientHeight
  const place = (menu: HTMLElement, left: number, top: number) => {
    menu.style.left = Math.max(0, Math.min(left, width - menu.offsetWidth)) + 'px'
    menu.style.top = Math.max(0, Math.min(top, height - menu.offsetHeight)) + 'px'
  }
  const horizontal = flags & 8 ? 1 : flags & 4 ? 0.5 : 0
  const vertical = flags & 32 ? 1 : flags & 16 ? 0.5 : 0
  place(panel, x - horizontal * panel.offsetWidth, y - vertical * panel.offsetHeight)
  // DOM order visits a parent first, so its final position is available
  // when aligning a grandchild to the corresponding summary row.
  const openedLeft = new Set<HTMLElement>()
  for (const details of panel.querySelectorAll('details[open]')) {
    const row = details.firstElementChild as HTMLElement, submenu = details.lastElementChild as HTMLElement
    if (!row.getClientRects().length) continue
    const group = details.parentElement!, anchor = row.getBoundingClientRect(), parent = group.getBoundingClientRect()
    if (anchor.bottom <= parent.top || anchor.top >= parent.bottom) {
      if (submenu.contains(document.activeElement)) row.focus({ preventScroll: true })
      details.removeAttribute('open')
      continue
    }
    const right = width - parent.right, left = parent.left, size = submenu.offsetWidth
    const toLeft = right < size ? left > right : openedLeft.has(group) && left >= size
    if (toLeft) openedLeft.add(submenu)
    place(submenu, toLeft ? parent.left - size : parent.right, anchor.top)
  }
}

/** TrackPopupMenuEx directions can be combined across axes. A mask keeps
 * the final button rectangles available throughout the reveal. Moving or
 * scaling the panel would also change the coordinates of fixed submenus. */
export function animateMenuPopup(panel: HTMLElement, flags: number, lifetime: AbortSignal): void {
  const horizontal = flags & 0x0c00, vertical = flags & 0x3000
  const x = horizontal === 0x0400 || horizontal === 0x0800
  const y = vertical === 0x1000 || vertical === 0x2000
  const document = panel.ownerDocument, view = document.defaultView
  if (!view || lifetime.aborted || document.hidden || (flags & 0x4000) || (!x && !y) ||
      !panel.childElementCount || typeof panel.animate !== 'function') return
  const motion = view.matchMedia('(prefers-reduced-motion: reduce)')
  if (motion.matches) return
  const mask = {
    maskImage: 'linear-gradient(black, black)',
    maskRepeat: 'no-repeat',
    maskPosition: (horizontal === 0x0800 ? '100%' : '0%') + (vertical === 0x2000 ? ' 100%' : ' 0%'),
  }
  let animation: Animation
  try {
    animation = panel.animate([
      { ...mask, maskSize: (x ? '0%' : '100%') + (y ? ' 0%' : ' 100%') },
      { ...mask, maskSize: '100% 100%' },
    ], { duration: 140, easing: 'ease-in-out' })
  } catch { return } // The menu remains usable without animation support.
  const listeners = new AbortController()
  const stop = () => {
    listeners.abort()
    animation.cancel()
  }
  const options = { signal: listeners.signal }
  lifetime.addEventListener('abort', stop, options)
  animation.addEventListener('finish', stop, options)
  animation.addEventListener('cancel', stop, options)
  motion.addEventListener('change', stop, options)
  document.addEventListener('visibilitychange', stop, options)
  view.addEventListener('resize', stop, options)
  // Never delay a command, key traversal or a submenu until the last paint.
  for (const type of ['pointerdown', 'keydown', 'wheel', 'focusin', 'toggle'])
    panel.addEventListener(type, stop, { ...options, capture: true })
}

interface MenuPress {
  button: 0 | 2
  x: number
  y: number
  touch?: { id: number; canvas: HTMLCanvasElement; dragging: boolean }
}

const stillHeld = (event: MouseEvent, press: MenuPress) => !!(event.buttons & (press.button === 0 ? 1 : 2))

const edgeBand = 16
const touchDragDistance = 8

/** An overflowing page can return HTML at the viewport edge even inside
 * a fixed popup (Firefox). Use a point one band inward to identify the
 * exposed list only. A command always requires a direct hit at release. */
function popupScrollEdge(panel: HTMLElement, x: number, y: number) {
  const doc = panel.ownerDocument
  const edgeOf = (hit: Element | null) => {
    const group = hit?.closest<HTMLElement>('.game-menu-group')
    if (!group || !panel.contains(group) || group.scrollHeight <= group.clientHeight) return
    const bounds = group.getBoundingClientRect(), band = Math.min(edgeBand, bounds.height / 5)
    if (x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom) return
    if (y < bounds.top + band && group.scrollTop > 0) return { group, direction: -1 }
    if (y >= bounds.bottom - band && group.scrollTop + group.clientHeight < group.scrollHeight)
      return { group, direction: 1 }
  }
  const hit = doc.elementFromPoint(x, y)
  if (hit !== doc.documentElement) return edgeOf(hit)
  // Never infer a target through another surface, outside the menu, or
  // from a neighbouring submenu whose edge does not contain this point.
  for (const direction of [1, -1]) {
    const edge = edgeOf(doc.elementFromPoint(x, y - direction * edgeBand))
    if (edge?.direction === direction) return edge
  }
}

/** A primary touch produces onMouseDown in the game, but the canvas
 * prevents the browser's compatibility mousedown. Keep capture with the
 * canvas so it can still deliver the original touch and mouse releases. */
function ownsTouch(press: MenuPress, event: PointerEvent): boolean {
  const contact = press.touch
  return !!contact && event.isTrusted && event.isPrimary && event.pointerType === 'touch' &&
    contact.id === event.pointerId && event.target === contact.canvas && contact.canvas.isConnected
}

/** The game may suspend onMouseDown in a popup after the pointer has
 * already moved. Transfer that one held button only to the next popup on
 * this surface. Mouse capture can be released on focus change. */
export function observeMenuPress(canvas: () => HTMLCanvasElement | null) {
  let pending: MenuPress | undefined, watch: AbortController | undefined
  const clear = () => {
    watch?.abort()
    watch = undefined
    pending = undefined
  }
  const observe = (press: MenuPress) => {
    pending = press
    watch = new AbortController()
    const options = { signal: watch.signal, capture: true }
    window.addEventListener('pointercancel', clear, options)
    window.addEventListener('blur', clear, { signal: watch.signal })
    document.addEventListener('visibilitychange', clear, options)
    return options
  }
  const start = (event: MouseEvent) => {
    clear()
    if (!event.isTrusted || document.hidden || !(event.target instanceof HTMLCanvasElement) ||
        event.target !== canvas() || (event.button !== 0 && event.button !== 2)) return
    const press: MenuPress = { button: event.button, x: event.clientX, y: event.clientY }
    const options = observe(press)
    window.addEventListener('mousemove', move => {
      if (!move.isTrusted) return
      if (!stillHeld(move, press)) { clear(); return }
      press.x = move.clientX
      press.y = move.clientY
    }, options)
    window.addEventListener('mouseup', clear, options)
  }
  const startTouch = (event: PointerEvent) => {
    if (!event.isTrusted || event.pointerType !== 'touch') return
    // A second contact cannot inherit the primary finger's press.
    clear()
    if (!event.isPrimary || event.button !== 0 || document.hidden ||
        !(event.target instanceof HTMLCanvasElement) || event.target !== canvas()) return
    const press: MenuPress = { button: 0, x: event.clientX, y: event.clientY,
      touch: { id: event.pointerId, canvas: event.target, dragging: false } }
    const options = observe(press)
    window.addEventListener('pointermove', move => {
      if (!ownsTouch(press, move)) return
      press.x = move.clientX
      press.y = move.clientY
    }, options)
    const finish = (end: PointerEvent) => {
      if (end.isTrusted && end.pointerId === event.pointerId) clear()
    }
    window.addEventListener('pointerup', finish, options)
    window.addEventListener('lostpointercapture', finish, options)
  }
  window.addEventListener('mousedown', start, true)
  window.addEventListener('pointerdown', startTouch, true)
  return {
    take() {
      const held = pending
      clear()
      if (held?.touch && (held.touch.canvas !== canvas() || !held.touch.canvas.isConnected ||
          !held.touch.canvas.hasPointerCapture(held.touch.id))) return
      return held
    },
    clear,
    dispose() {
      clear()
      window.removeEventListener('mousedown', start, true)
      window.removeEventListener('pointerdown', startTouch, true)
    },
  }
}

/** A popup owns a single drag. A normal left click stays with the browser.
 * For a drag across controls the browser clicks their common ancestor, so
 * activate the actual release row ourselves after rechecking the hit. */
export function trackPopupButtons(overlay: HTMLElement, panel: HTMLElement, flags: number, signal: AbortSignal,
  enter: (owner: HTMLElement) => void, dismiss: () => void, held?: MenuPress): void {
  const listeners = { signal }
  const accepted = (button: number): button is 0 | 2 => button === 0 || (button === 2 && !!(flags & 2))
  let press = held && accepted(held.button) ? held : undefined
  let origin: HTMLElement | undefined, row: HTMLElement | undefined
  let expanded: HTMLElement | undefined
  let scrolled = false, suppressClick: HTMLElement | undefined
  let scrolling: { group: HTMLElement; direction: number; timer: number } | undefined
  const highlight = (next?: HTMLElement) => {
    if (row === next) return
    row?.removeAttribute('data-drag-target')
    row = next
    row?.setAttribute('data-drag-target', '')
  }
  const stopScrolling = () => {
    if (scrolling) window.clearTimeout(scrolling.timer)
    scrolling = undefined
  }
  const setScrolled = (value: boolean) => {
    if (scrolled === value) return
    scrolled = value
    panel.toggleAttribute('data-drag-scrolled', value)
  }
  const clear = () => {
    stopScrolling()
    press = undefined
    origin = undefined
    expanded = undefined
    setScrolled(false)
    suppressClick = undefined
    highlight()
  }
  // Track wheel and keyboard scrolling too. When the list comes back to
  // the pressed button, the browser can generate a native click even
  // though the player has not moved to confirm the row again.
  const movedList = () => {
    setScrolled(true)
    highlight()
  }
  panel.addEventListener('scroll', event => {
    if (!press || !(event.target instanceof HTMLElement) || !event.target.matches('.game-menu-group')) return
    // A scroll event may follow a real move onto the newly visible row.
    // Do not discard a target that was chosen after the layout changed.
    if (row && event.target.contains(row) && !row.contains(document.elementFromPoint(press.x, press.y))) movedList()
  }, { signal, capture: true })
  // Holding a drag at the edge reveals chapters outside the scroll clip.
  // Only scroll the list directly under the pointer, including submenus
  // that are positioned outside the parent list. A scroll alone never
  // authorizes a new row. The player has to move onto it.
  const edge = () => {
    if (!press || !overlay.isConnected || document.hidden) return
    if (press.touch && (!press.touch.canvas.isConnected || !press.touch.canvas.hasPointerCapture(press.touch.id))) return
    return popupScrollEdge(panel, press.x, press.y)
  }
  const scroll = () => {
    const next = edge()
    if (!next || !scrolling || scrolling.group !== next.group || scrolling.direction !== next.direction) {
      stopScrolling()
      return
    }
    const before = next.group.scrollTop
    next.group.scrollTop += 14 * next.direction
    if (next.group.scrollTop === before) { stopScrolling(); return }
    movedList()
    scrolling.timer = window.setTimeout(scroll, 50)
  }
  const trackEdge = () => {
    const next = edge()
    if (next && scrolling && next.group === scrolling.group && next.direction === scrolling.direction) return
    stopScrolling()
    if (next) scrolling = { ...next, timer: window.setTimeout(scroll, 300) }
  }
  const target = (event: MouseEvent) => {
    if (!event.isTrusted || !overlay.isConnected || document.hidden) return
    // The game canvas can still hold pointer capture. The release must be
    // over the same live row even if a Timer has rebuilt the menu.
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('button,summary')
    if (hit && panel.contains(hit) && !hit.matches(':disabled,[aria-disabled="true"]')) return hit
  }
  overlay.addEventListener('contextmenu', event => event.preventDefault(), listeners)
  overlay.addEventListener('dragstart', event => {
    if (press && event.target instanceof Node && panel.contains(event.target)) event.preventDefault()
  }, listeners)
  overlay.addEventListener('click', event => {
    const blocked = suppressClick
    suppressClick = undefined
    if (blocked && event.isTrusted && event.detail && event.target instanceof Node && blocked.contains(event.target)) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    // A heading opened during a left drag is already expanded when the
    // browser sends the ordinary click back to that same summary.
    if (expanded && event.isTrusted && event.detail && event.target === expanded) event.preventDefault()
    expanded = undefined
  }, { signal, capture: true })
  overlay.addEventListener('click', event => {
    if (event.button === 0 && event.target === overlay && overlay.isConnected) dismiss()
  }, listeners)
  overlay.addEventListener('mousedown', event => {
    clear()
    if (!accepted(event.button)) return
    if (event.button === 2 && event.target === overlay && overlay.isConnected) { dismiss(); return }
    origin = target(event)
    if (!origin) return
    press = { button: event.button, x: event.clientX, y: event.clientY }
    highlight(origin)
  }, listeners)
  const move = (event: MouseEvent) => {
    if (!press || !event.isTrusted) return
    if (press.touch) {
      if (!(event instanceof PointerEvent) || !ownsTouch(press, event)) return
      // Allow for finger jitter. Measure from the point where the popup
      // took over, even if the finger moved before the menu was visible.
      if (!press.touch.dragging && Math.hypot(event.clientX - press.x, event.clientY - press.y) < touchDragDistance) return
      press.touch.dragging = true
    }
    // Layout can generate another mousemove without a physical move.
    // Use the same CSS pixel as the corresponding mouse down/up events.
    const x = Math.floor(event.clientX), y = Math.floor(event.clientY)
    if (x === press.x && y === press.y) return
    if (!press.touch && !stillHeld(event, press)) { clear(); return }
    press.x = x
    press.y = y
    setScrolled(false)
    const item = target(event)
    highlight(item)
    if (item && item.parentElement instanceof HTMLDetailsElement && !item.parentElement.open) {
      if (item === origin && press.button === 0) expanded = item
      enter(item.parentElement)
    }
    trackEdge()
  }
  // A drag onto a clipped button may lose its compatibility mousemove.
  // Observe the actual mouse before dispatch to the row. Coordinates
  // deduplicate the subsequent mousemove and any scroll-induced retarget.
  window.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse' || press?.touch && event.pointerType === 'touch') move(event)
  }, { signal, capture: true })
  window.addEventListener('mousemove', move, listeners)
  window.addEventListener('blur', clear, listeners)
  window.addEventListener('pointercancel', clear, { signal, capture: true })
  document.addEventListener('visibilitychange', clear, listeners)
  signal.addEventListener('abort', clear, { once: true })
  const release = (event: MouseEvent) => {
    if (!press || event.button !== press.button) return
    // Pointer capture can send mouseup and click back to the pressed
    // button even after a different surface moved over it. Apply the
    // same live hit check to a native click and a cross-row drag.
    const selected = row && target(event) === row ? row : undefined
    const nativeClick = event.button === 0 && !!selected && selected === origin
    const keepOpen = nativeClick && selected === expanded ? expanded : undefined
    const blocked = event.button === 0 && !selected ? origin : undefined
    clear()
    suppressClick = blocked
    expanded = keepOpen
    if (!selected || nativeClick) return
    if (selected instanceof HTMLButtonElement) selected.click()
    else enter(selected.parentElement!)
  }
  window.addEventListener('mouseup', event => { if (!press?.touch) release(event) }, listeners)
  if (held?.touch) {
    // A touch beginning on an already visible menu stays with native
    // tapping and scrolling. Only the original canvas contact can drag.
    const capture = { signal, capture: true }
    window.addEventListener('pointerdown', event => {
      if (press?.touch && event.isTrusted) clear()
    }, capture)
    window.addEventListener('lostpointercapture', event => {
      if (event.isTrusted && event.pointerId === press?.touch?.id) clear()
    }, capture)
    window.addEventListener('pointerup', event => {
      if (!event.isTrusted || !press?.touch || event.pointerId !== press.touch.id) return
      if (event.button === 0 && ownsTouch(press, event)) release(event)
      else clear()
    }, capture)
  }
}
