/** Closing an ancestor also retires its hidden cascades. Otherwise opening a
 * chapter shelf a second time can leave the old submenus over its first row. */
export function closeMenuBranch(owner: HTMLDetailsElement) {
  for (const child of owner.querySelectorAll<HTMLDetailsElement>('details[open]')) child.open = false
  owner.open = false
}

export const menuControl = (node: HTMLElement): HTMLElement => node instanceof HTMLDetailsElement
  ? node.firstElementChild as HTMLElement : node

// Without the top layer, a transformed game Window is the containing
// block for fixed menus. Convert screen positions to its padding box.
const viewportSpace = { x: 0, y: 0, scale: 1 }
function menuSpace(panel: HTMLElement) {
  if (typeof panel.showPopover === 'function') return viewportSpace
  const owner = panel.closest<HTMLElement>('.game-window')
  if (!owner || !owner.offsetWidth || getComputedStyle(owner).transform === 'none') return viewportSpace
  const frame = owner.getBoundingClientRect(), scale = frame.width / owner.offsetWidth || 1
  return { x: frame.left + owner.clientLeft * scale, y: frame.top + owner.clientTop * scale, scale }
}

/** Only move the list containing the row. Scrolling the whole page or the
 * game's own scrollbox would change the pointer coordinates sent to TJS. */
export function revealMenuRow(group: HTMLElement, row: HTMLElement) {
  const rect = row.getBoundingClientRect(), frame = group.getBoundingClientRect()
  const { scale } = menuSpace(group), top = frame.top + group.clientTop * scale, bottom = top + group.clientHeight * scale
  if (rect.top < top) group.scrollTop -= Math.ceil((top - rect.top) / scale)
  else if (rect.bottom > bottom) group.scrollTop += Math.ceil((rect.bottom - bottom) / scale)
}

export function revealMenuSelection(panel: HTMLElement) {
  const row = panel.ownerDocument.activeElement
  if (row instanceof HTMLElement && row !== panel && panel.contains(row)) {
    const group = row.closest<HTMLElement>('.game-menu-group')
    if (group) revealMenuRow(group, row)
  }
}

/** Count real space, including disabled rows and dividers. Only enabled
 * entries are candidates. A page never wraps back to the other end. */
export function menuPage(group: HTMLElement, rows: HTMLElement[], index: number, step: 1 | -1) {
  const start = menuControl(rows[index]!).getBoundingClientRect(), height = group.clientHeight * menuSpace(group).scale
  let result = rows[index]!
  for (let i = index + step; i >= 0 && i < rows.length; i += step) {
    const row = rows[i]!, rect = menuControl(row).getBoundingClientRect()
    const distance = step === 1 ? rect.bottom - start.top : start.bottom - rect.top
    if (distance > height) {
      if (i === index + step) result = row
      break
    }
    result = row
  }
  return result
}

function place(menu: HTMLElement, viewport: HTMLElement, x: number, y: number, space = viewportSpace) {
  const left = Math.max(0, Math.min(x, viewport.clientWidth - menu.offsetWidth * space.scale))
  const top = Math.max(0, Math.min(y, viewport.clientHeight - menu.offsetHeight * space.scale))
  menu.style.left = (left - space.x) / space.scale + 'px'
  menu.style.top = (top - space.y) / space.scale + 'px'
}

function positionBranches(panel: HTMLElement, viewport: HTMLElement, space = viewportSpace) {
  // DOM order visits a parent first, so its final position is available
  // when aligning a grandchild to the corresponding summary row.
  const openedLeft = new Set<HTMLElement>()
  for (const details of panel.querySelectorAll<HTMLDetailsElement>('details[open]')) {
    const row = menuControl(details), submenu = details.lastElementChild as HTMLElement
    if (!details.open || !row.getClientRects().length) continue
    const group = details.parentElement!, anchor = row.getBoundingClientRect(), parent = group.getBoundingClientRect()
    if (anchor.bottom <= parent.top || anchor.top >= parent.bottom) {
      if (submenu.contains(document.activeElement)) row.focus({ preventScroll: true })
      closeMenuBranch(details)
      continue
    }
    const right = viewport.clientWidth - parent.right, left = parent.left, size = submenu.offsetWidth * space.scale
    const toLeft = right < size ? left > right : openedLeft.has(group) && left >= size
    if (toLeft) openedLeft.add(submenu)
    place(submenu, viewport, toLeft ? parent.left - size : parent.right, anchor.top, space)
  }
}

export function positionMenuPopup(panel: HTMLElement, viewport: HTMLElement, x: number, y: number, flags: number) {
  const horizontal = flags & 8 ? 1 : flags & 4 ? 0.5 : 0
  const vertical = flags & 32 ? 1 : flags & 16 ? 0.5 : 0
  place(panel, viewport, x - horizontal * panel.offsetWidth, y - vertical * panel.offsetHeight)
  positionBranches(panel, viewport)
}

/** A measured Window has a transform, and can have a region clip. Put only
 * the open drop-down in the browser's top layer. It stays in the original
 * details element, retaining its Window, identity, event path and focus. */
export function createMenuBarLayout(bar: HTMLElement) {
  const viewport = bar.ownerDocument.documentElement
  let panel: HTMLElement | undefined, listeners: AbortController | undefined
  const position = () => {
    if (!panel?.isConnected) return
    const owner = panel.parentElement as HTMLDetailsElement
    if (!owner.open) return
    const anchor = menuControl(owner).getBoundingClientRect(), height = viewport.clientHeight
    const above = Math.min(height, anchor.top), below = Math.min(height, height - anchor.bottom)
    const space = menuSpace(panel), limit = Math.floor(height * .7)
    const up = above > below && below < Math.min(limit, (panel.scrollHeight + 2 * panel.clientTop) * space.scale)
    panel.style.maxHeight = Math.floor(Math.min(limit, up ? above : below) / space.scale) + 'px'
    place(panel, viewport, anchor.left, up ? anchor.top - panel.offsetHeight * space.scale : anchor.bottom, space)
    positionBranches(panel, viewport, space)
  }
  const resize = () => {
    position()
    if (panel) revealMenuSelection(panel)
  }
  const track = () => {
    listeners = new AbortController()
    const { signal } = listeners
    window.addEventListener('resize', resize, { signal })
    document.addEventListener('scroll', position, { capture: true, signal })
    const size = new ResizeObserver(resize)
    size.observe(bar)
    const desktop = bar.closest('.game-desktop')
    if (desktop) size.observe(desktop)
    // A script can move or scale its Window without resizing the page.
    const surface = bar.closest('.game-window'), movement = new MutationObserver(position)
    if (surface) movement.observe(surface, { attributes: true, attributeFilter: ['style', 'class'] })
    signal.addEventListener('abort', () => { size.disconnect(); movement.disconnect() }, { once: true })
  }
  return () => {
    const next = bar.querySelector<HTMLElement>(':scope > details[open] > .game-menu-group') ?? undefined
    if (next !== panel) {
      listeners?.abort()
      if (panel?.popover === 'manual' && panel.matches(':popover-open')) panel.hidePopover()
      panel = next
      if (panel) track()
    }
    if (!panel?.isConnected) return
    // Reordering a still-open heading with insertBefore removes it from the
    // top layer. Re-present the same panel before restoring its selection.
    if (typeof panel.showPopover === 'function') {
      if (panel.popover !== 'manual') panel.popover = 'manual'
      if (!panel.matches(':popover-open')) panel.showPopover()
    }
    position()
  }
}
