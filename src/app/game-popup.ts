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

/** Track the mouse buttons accepted by a single MenuItem.popup request. */
export function trackPopupButtons(overlay: HTMLElement, panel: HTMLElement, flags: number, signal: AbortSignal,
  enter: (owner: HTMLElement) => void, dismiss: () => void): void {
  const listeners = { signal }
  overlay.addEventListener('contextmenu', (event) => event.preventDefault(), listeners)
  overlay.addEventListener('click', (event) => {
    if (event.button === 0 && event.target === overlay && overlay.isConnected) dismiss()
  }, listeners)
  if (!(flags & 2)) return
  let rightRow: HTMLElement | undefined
  const target = (event: MouseEvent) => {
    if (!overlay.isConnected || !(event.target instanceof Element)) return
    // A game opening the popup in onMouseDown can still own pointer capture.
    // Track the visible row underneath that pointer during the drag.
    let hit: Element | null = event.target
    if (!overlay.contains(hit)) {
      if (!event.isTrusted || !hit.matches('canvas[data-window-id]')) return
      hit = document.elementFromPoint(event.clientX, event.clientY)
    }
    const row = hit?.closest<HTMLElement>('button,summary')
    if (row && panel.contains(row) && !row.matches(':disabled,[aria-disabled="true"]')) return row
  }
  overlay.addEventListener('mousedown', (event) => {
    if (event.button !== 2) return
    rightRow = target(event)
    if (event.target === overlay && overlay.isConnected) dismiss()
  }, listeners)
  window.addEventListener('mousemove', (event) => {
    rightRow = event.buttons & 2 ? target(event) : undefined
  }, listeners)
  window.addEventListener('blur', () => { rightRow = undefined }, listeners)
  window.addEventListener('mouseup', (event) => {
    if (event.button !== 2) return
    const row = rightRow
    rightRow = undefined
    // Opening a menu under a stationary, already-held button does not select
    // an item until a press or drag has actually reached it in this request.
    if (!row || target(event) !== row) return
    if (row instanceof HTMLButtonElement) row.click()
    else enter(row.parentElement!)
  }, listeners)
}
