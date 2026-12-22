import type { MenuPopupIdentity, MenuSnapshot, MenuView } from '../engine/scene/menus.ts'
import type { WindowView } from '../engine/scene/window.ts'
import { virtualKey } from '../backends/input/browser.ts'
import { isCompositionKey } from '../backends/input/composition.ts'
import { menuPopupOwner, registerMenuPopup } from '../player/menu-popup.ts'
import { menuAccessMatch, menuShortcutMatch } from './menu-access.ts'
import { animateMenuPopup, observeMenuPress, trackPopupButtons } from './game-popup.ts'
import {
  closeMenuBranch, createMenuBarLayout, menuControl as control, menuPage, positionMenuPopup, revealMenuRow,
  revealMenuSelection,
} from './game-menu-layout.ts'

const caption = (text: string) =>
  text
    .split('\t', 1)[0]!
    .replace(/\(&[^)]\)/g, '')
    .replace(/&&|&/g, (marker) => (marker === '&&' ? '&' : ''))
const shortcutHint = (item: MenuView) => item.shortcut || item.caption.split('\t')[1] || ''
// A snapshot can replace a popup with one from another Window before its old
// component renders. Preserve the external focus target across that handoff.
const popupFocusOrigins = new WeakMap<HTMLElement, HTMLElement | null>()
const popupFocusOrigin = (element: Element | null, container: HTMLElement): HTMLElement | null => {
  if (!(element instanceof HTMLElement)) return null
  const overlay = element.closest<HTMLElement>('.game-menu-overlay')
  if (!overlay) return element
  const owner = menuPopupOwner(overlay)
  if (!owner) return null
  // Another game's menu remains open under this one. Return to its actual
  // selection. A handoff inside this desktop keeps the original focus.
  const desktop = owner.canvas.closest('.game-desktop')
  if (desktop && desktop !== container.closest('.game-desktop')) return element
  return popupFocusOrigins.get(overlay) ?? null
}
const canRestoreFocus = (element: HTMLElement) =>
  element.isConnected &&
  (!element.closest('.game-menu-overlay') || !!menuPopupOwner(element)) &&
  !element.closest('[inert], [hidden], [aria-disabled="true"]') &&
  !element.matches(':disabled') &&
  element.getClientRects().length > 0 &&
  getComputedStyle(element).visibility === 'visible'

export function createGameMenus(
  container: HTMLElement,
  canvas: () => HTMLCanvasElement | null,
  choose: (id: number, popup?: MenuPopupIdentity, shortcutEvent?: KeyboardEvent) => void,
  dismiss: (popup?: MenuPopupIdentity) => void,
  options: { active?: () => boolean; windowView?: () => WindowView | undefined;
    /** Actual presented menu loop, independent of Window.mouseCursorState. */
    opened?: (opened: boolean) => void } = {},
) {
  let current: MenuSnapshot = {},
    running = false,
    eventDisabled = false,
    dimensions = { width: 800, height: 600 }
  let overlay: HTMLDivElement | undefined
  let popupPanel: HTMLElement | undefined
  let popupRequest: number | undefined
  let popupListeners: AbortController | undefined
  let modal = false
  let disposed = false
  let menuOpened = false
  let barFocus: HTMLElement | null | undefined
  let altTarget: EventTarget | undefined
  const cancelAlt = () => { altTarget = undefined }
  const itemViews = new WeakMap<HTMLElement, MenuView>()
  const rememberBarFocus = () => {
    if (!container.contains(document.activeElement)) barFocus = popupFocusOrigin(document.activeElement, container)
  }
  const barExpanded = () => !container.hidden && !!bar.querySelector(':scope > details[open]')
  const publishOpened = () => {
    layoutBar()
    const expanded = barExpanded(), next = !disposed && !modal && running && !document.hidden &&
      (!!overlay || (!eventDisabled && (expanded || (barFocus !== undefined && container.contains(document.activeElement)))))
    if (next === menuOpened) return
    menuOpened = next
    options.opened?.(next)
  }
  // toggle does not bubble. Capturing it observes native pointer/keyboard
  // details activation as well as nested and programmatic open changes.
  const toggled = (event: Event) => {
    if (!(event.target instanceof HTMLDetailsElement)) return
    if (event.target.open) closePeers(event.target)
    else closeMenuBranch(event.target)
    publishOpened()
  }
  container.addEventListener('toggle', toggled, true)
  container.addEventListener('pointerdown', rememberBarFocus, true)
  const closeBar = (restore = true) => {
    cancelAlt()
    const inside = container.contains(document.activeElement) || document.activeElement === document.body,
      previous = barFocus
    for (const details of container.querySelectorAll('details')) details.open = false
    barFocus = undefined
    publishOpened()
    if (restore && inside && previous && canRestoreFocus(previous)) previous.focus({ preventScroll: true })
  }
  const leaveBar = (event: Event) => {
    cancelAlt()
    const target = event.target
    if (overlay || (barFocus === undefined && !menuOpened) || !(target instanceof Element) ||
        container.contains(target)) return
    const owner = target.closest('.game-window, .game-menu-overlay')
    if (owner && (event.type === 'pointerdown' || !owner.contains(container))) closeBar(false)
  }
  const removePopup = (restoreFocus = true) => {
    const previous = overlay && popupFocusOrigins.get(overlay),
      restore = restoreFocus && overlay?.contains(document.activeElement)
    popupListeners?.abort()
    popupListeners = undefined
    if (overlay) {
      popupFocusOrigins.delete(overlay)
      overlay.remove()
    }
    overlay = undefined
    popupPanel = undefined
    popupRequest = undefined
    if (restore && previous && canRestoreFocus(previous)) previous.focus({ preventScroll: true })
  }
  const select = (id: number, shortcutEvent?: KeyboardEvent) => {
    if (disposed || modal || !running || document.hidden || (eventDisabled && !current.popup))
      return
    closeBar()
    choose(id, current.popup, shortcutEvent)
  }
  // A snapshot can arrive while a menu is open or a pointer is held down.
  // Keep each item's DOM node so updates preserve focus and pending clicks.
  const groups = new WeakMap<HTMLElement, Map<number, HTMLElement>>()
  const groupElement = () => {
    const group = document.createElement('div')
    group.className = 'game-menu-group'
    return group
  }
  const text = (element: Element, value: string) => {
    if (element.textContent !== value) element.textContent = value
  }
  const build = (
    group: HTMLElement,
    items: MenuView[],
    enabled = true,
    popup?: MenuPopupIdentity,
  ) => {
    let nodes = groups.get(group)
    if (!nodes) groups.set(group, (nodes = new Map()))
    const visible = new Set<number>()
    let index = 0
    for (const item of items) {
      if (!item.visible) continue
      visible.add(item.id)
      const active = !modal && enabled && item.enabled && running && (!!popup || !eventDisabled)
      const kind = item.caption === '-' ? 'HR' : item.children.length ? 'DETAILS' : 'BUTTON'
      let node = nodes.get(item.id)
      if (node?.tagName !== kind) {
        node?.remove()
        node = document.createElement(kind.toLowerCase())
        nodes.set(item.id, node)
        if (kind === 'DETAILS') {
          const details = node as HTMLDetailsElement, summary = document.createElement('summary')
          summary.addEventListener('click', (event) => {
            // Dragging over this same row may have opened it already.
            if (event.defaultPrevented) return
            event.preventDefault()
            if (summary.getAttribute('aria-disabled') === 'true' || !details.isConnected ||
                group.closest('details:not([open])') ||
                (popup ? !popupPanel?.contains(details) : !container.contains(details) || current.popup)) return
            if (!details.open) enter(details)
            else if (group === bar) closeBar()
            else {
              closeMenuBranch(details)
              focus(details)
              publishOpened()
            }
          })
          node.append(summary, groupElement())
        } else if (kind === 'BUTTON') {
          ;(node as HTMLButtonElement).type = 'button'
          node.append(document.createElement('span'), document.createElement('kbd'))
          node.addEventListener('click', (event) => {
            // Removed popup panels and retired windows may still have queued
            // browser events or external element references. A retired panel
            // must not select against a replacement request, even if reattached.
            const target = event.currentTarget as HTMLElement
            if (event.button !== 0 || !target.isConnected || nodes?.get(item.id) !== target ||
                target.matches(':disabled') || target.closest('details:not([open])')) return
            if (
              popup
                ? current.popup?.requestId !== popup.requestId ||
                  current.popup?.windowId !== popup.windowId ||
                  !popupPanel?.contains(target)
                : !!current.popup || !container.contains(target)
            )
              return
            select(item.id)
          })
        }
      }
      if (kind === 'DETAILS') {
        const details = node as HTMLDetailsElement,
          summary = details.firstElementChild!
        text(summary, caption(item.caption))
        summary.setAttribute('aria-disabled', String(!active))
        if (!active && details.open) closeMenuBranch(details)
        build(details.lastElementChild as HTMLElement, item.children, active, popup)
      } else if (kind === 'BUTTON') {
        const button = node as HTMLButtonElement
        button.disabled = !active
        text(
          button.firstElementChild!,
          `${item.checked ? (item.radio ? '● ' : '✓ ') : ''}${caption(item.caption)}`,
        )
        if (item.checked || item.radio) button.setAttribute('aria-pressed', String(item.checked))
        else button.removeAttribute('aria-pressed')
        const key = shortcutHint(item)
        const hint = button.lastElementChild as HTMLElement
        hint.hidden = !key
        text(hint, key)
      }
      itemViews.set(node, item)
      if (group.children[index] !== node) group.insertBefore(node, group.children[index] ?? null)
      index++
    }
    for (const [id, node] of nodes) {
      if (visible.has(id)) continue
      node.remove()
      nodes.delete(id)
    }
  }
  // A popup is a separate presentation of the submenu. Keep the hidden
  // bar unchanged and still respect disabled ancestors for all input.
  const popupView = (item: MenuView | undefined, id: number, enabled = true): MenuView | undefined => {
    if (!item) return
    enabled = enabled && item.enabled
    if (item.id === id) return { ...item, visible: true, enabled }
    for (const child of item.children) {
      const found = popupView(child, id, enabled)
      if (found) return found
    }
  }
  const bar = groupElement()
  const layoutBar = createMenuBarLayout(bar)
  const menuPress = observeMenuPress(canvas)
  const windowId = canvas()?.dataset.windowId
  if (windowId !== undefined) container.dataset.windowId = windowId
  container.replaceChildren(bar)
  const entries = (group: HTMLElement): HTMLElement[] => [...group.children].filter((node): node is HTMLElement =>
    node instanceof HTMLElement && (node instanceof HTMLDetailsElement
      ? node.firstElementChild?.getAttribute('aria-disabled') === 'false'
      : node instanceof HTMLButtonElement && !node.disabled))
  const closePeers = (node: HTMLElement) => {
    for (const sibling of node.parentElement?.children ?? [])
      if (sibling !== node && sibling instanceof HTMLDetailsElement && sibling.open) closeMenuBranch(sibling)
  }
  const focus = (node: HTMLElement) => {
    closePeers(node)
    const target = control(node), group = node.parentElement!
    target.focus({ preventScroll: true })
    if (group !== bar) revealMenuRow(group, target)
  }
  const enter = (node: HTMLElement, last = false) => {
    if (!(node instanceof HTMLDetailsElement)) { focus(node); return }
    closePeers(node)
    if (node.parentElement !== bar) revealMenuRow(node.parentElement!, control(node))
    node.open = true; publishOpened()
    if (popupPanel?.contains(node)) positionPopup()
    const children = entries(node.lastElementChild as HTMLElement)
    focus((last ? children.at(-1) : children[0]) ?? node)
  }
  const activate = (node: HTMLElement, event: KeyboardEvent) => {
    if (node instanceof HTMLDetailsElement) enter(node)
    else {
      const item = itemViews.get(node)
      if (item) select(item.id, event)
    }
  }
  const focusedItem = (): HTMLElement | undefined => {
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || (!container.contains(active) && !popupPanel?.contains(active))) return
    if (active instanceof HTMLButtonElement) return active
    if (active.tagName === 'SUMMARY' && active.parentElement instanceof HTMLDetailsElement) return active.parentElement
  }
  const rememberSelection = () => {
    const active = document.activeElement
    const root = popupPanel?.contains(active) ? popupPanel : bar.contains(active) ? bar : undefined
    if (!root) return
    // A script can rebuild the open menu during a timer or a modal wait.
    // Moving an existing node with insertBefore can also drop DOM focus.
    const path: { group: HTMLElement; id: number; index: number; visible: boolean }[] = []
    for (let node = focusedItem(); node;) {
      const group: HTMLElement | null = node.parentElement, item = itemViews.get(node)
      if (!group || !item) return
      const frame = group.getBoundingClientRect(), row = control(node).getBoundingClientRect()
      path.push({ group, id: item.id, index: entries(group).indexOf(node),
        visible: group !== bar && row.top >= frame.top && row.bottom <= frame.bottom })
      if (group === root) break
      node = group.parentElement instanceof HTMLDetailsElement ? group.parentElement : undefined
    }
    return () => {
      if (disposed || modal || !running || document.hidden || !root.isConnected || root.closest('[inert]')) return
      if (root === bar ? container.hidden || eventDisabled || current.popup || options.active?.() === false
        : root !== popupPanel) return
      // A different window or an input that gained focus owns the keyboard.
      if (document.activeElement && document.activeElement !== active && document.activeElement !== document.body) return
      for (const { group, id, index, visible } of path) {
        if (!root.contains(group) || group.closest('details:not([open])')) continue
        const rows = entries(group)
        if (!rows.length) continue
        const retained = rows.findIndex(entry => itemViews.get(entry)?.id === id)
        const at = retained >= 0 ? retained : Math.min(Math.max(0, index), rows.length - 1)
        const row = rows[at]!
        if (control(row) !== document.activeElement || at !== index) focus(row)
        // Inserting disabled entries leaves the enabled index unchanged.
        // Keep a visible choice in view without fighting manual scrolling.
        else if (visible) revealMenuRow(group, control(row))
        return
      }
      if (root === popupPanel) {
        // An empty popup can be populated later and must still accept Escape.
        const first = entries(root)[0]
        if (first) focus(first)
        else root.focus({ preventScroll: true })
      } else {
        const previous = barFocus
        closeBar(false)
        if (previous && canRestoreFocus(previous)) previous.focus({ preventScroll: true })
      }
    }
  }
  const positionPopup = () => {
    const popup = current.popup
    if (!overlay || !popupPanel || !popup) return
    const bounds = canvas()?.getBoundingClientRect() ?? container.getBoundingClientRect(),
      view = options.windowView?.(), geometry = view?.geometry,
      outer = container.closest<HTMLElement>('.game-window')?.getBoundingClientRect()
    let x = bounds.left + popup.x * bounds.width / Math.max(1, dimensions.width),
      y = bounds.top + popup.y * bounds.height / Math.max(1, dimensions.height)
    if (geometry?.platform === 'dom' && outer) {
      const sx = outer.width / geometry.outer.width, sy = outer.height / geometry.outer.height
      // Windowed popup arguments use Form client coordinates. Fullscreen
      // has a separate menu-owner Form represented by the visible menu bar.
      if (view?.fullScreen && !container.hidden) {
        const owner = container.getBoundingClientRect()
        x = owner.left + (container.clientLeft + popup.x) * sx
        y = owner.top + (container.clientTop + popup.y) * sy
      } else {
        x = outer.left + (geometry.client.x + popup.x) * sx
        y = outer.top + (geometry.client.y + popup.y) * sy
      }
    }
    positionMenuPopup(popupPanel, overlay, x, y, popup.flags)
  }
  const render = () => {
    if (disposed) return
    const restoreSelection = rememberSelection()
    const visible = current.root?.visible && current.root.children.some((item) => item.visible)
    container.hidden = !visible
    build(bar, visible ? current.root!.children : [], current.root?.enabled)
    const popup = current.popup,
      menu = popup && popupView(current.root, popup.id)
    if (running && !modal && popup && menu) {
      const fresh = !overlay || popupRequest !== popup.requestId
      let dragging = false
      if (fresh) {
        if (barExpanded() || barFocus !== undefined) closeBar()
        const previous = popupFocusOrigin(document.activeElement, container)
        removePopup(false)
        overlay = document.createElement('div')
        popupFocusOrigins.set(overlay, previous)
        overlay.className = 'game-menu-overlay'
        overlay.dataset.windowId = String(popup.windowId)
        overlay.dataset.requestId = String(popup.requestId)
        popupListeners = new AbortController()
        const listeners = { signal: popupListeners.signal }
        const source = canvas(), held = menuPress.take()
        if (source) registerMenuPopup(overlay, source, popup, listeners.signal, held?.touch?.id)
        window.addEventListener('resize', () => {
          positionPopup()
          if (popupPanel) revealMenuSelection(popupPanel)
        }, listeners)
        document.addEventListener('scroll', positionPopup, { ...listeners, capture: true })
        popupRequest = popup.requestId
        popupPanel = groupElement()
        popupPanel.tabIndex = -1
        popupPanel.classList.add('game-menu-popup')
        dragging = !!held
        trackPopupButtons(overlay, popupPanel, popup.flags, listeners.signal, enter, () => dismiss(popup), held)
        overlay.append(popupPanel)
        document.body.append(overlay)
      }
      const panel = popupPanel!
      build(panel, menu.children, menu.enabled, popup)
      panel.setAttribute('aria-label', caption(menu.caption))
      positionPopup()
      if (fresh) {
        const first = entries(panel)[0]
        if (first) focus(first)
        else panel.focus({ preventScroll: true })
        if (!dragging && panel === popupPanel && popupListeners)
          animateMenuPopup(panel, popup.flags, popupListeners.signal)
      }
    } else {
      // A child modal owns focus. Its parent's popup may still be unwinding
      // in the engine, but must no longer cover or cancel the child in the DOM.
      removePopup(!modal)
    }
    if (!visible || !running || eventDisabled || modal) closeBar(!modal)
    else if (barExpanded()) layoutBar()
    restoreSelection?.()
    publishOpened()
  }
  const keydown = (event: KeyboardEvent) => {
    if (event.key !== 'Alt' || event.ctrlKey || event.metaKey || event.shiftKey || isCompositionKey(event) ||
        event.getModifierState('AltGraph') || event.defaultPrevented) cancelAlt()
    if (disposed || modal) return
    if (event.defaultPrevented || isCompositionKey(event)) return
    if (event.target instanceof Element) {
      // A native dialog can cover a menu belonging to a different player.
      // This capture listener runs before that dialog sees its own Escape.
      if (event.target.closest('.game-clipboard, .game-help, .game-system-dialog')) return
      // Window listeners run in registration order, not in focus order.
      // A matching shortcut in a different Window must not win a popup key.
      const targetPopup = event.target.closest('.game-menu-overlay')
      if (targetPopup && targetPopup !== overlay) return
      const desktop = event.target.closest('.game-desktop')
      if (desktop && desktop !== container.closest('.game-desktop')) return
      if (overlay && !targetPopup && !desktop && event.key === 'Escape') {
        // The console may have acquired focus. Cancel only the frontmost
        // popup in that case and leave focus on the console.
        const top = document.elementsFromPoint(0, 0).find(node =>
          node.matches('.game-menu-overlay') && menuPopupOwner(node))
        if (top && top !== overlay) return
      }
    }
    const popupTarget = event.target instanceof Node && !!popupPanel?.contains(event.target),
      barTarget = event.target instanceof Node && container.contains(event.target),
      gameTarget = event.target === canvas() || (event.target instanceof HTMLTextAreaElement &&
        event.target.classList.contains('game-text-input') && event.target.parentElement === canvas()?.parentElement)
    if (current.popup && !overlay) return
    if (event.repeat && (popupTarget || barTarget) && (event.key === 'Enter' || event.key === ' ')) {
      // Choosing a row may restore an underlying popup on another player.
      // A held activation key must not also choose its highlighted chapter.
      event.preventDefault()
      return
    }
    if (event.key === 'Escape' && (current.popup || barTarget || barExpanded())) {
      // A script can show a popup on a window which did not own keyboard
      // activation. Its blocking request must still accept cancellation.
      if (!current.popup && (options.active?.() === false || (!gameTarget && !barTarget))) return
      if (event.repeat) { event.preventDefault(); return }
      const node = focusedItem(), parent = node?.parentElement?.parentElement
      if (parent instanceof HTMLDetailsElement) {
        event.preventDefault(); closeMenuBranch(parent); focus(parent); publishOpened(); return
      }
      const owned = !!node || [...container.querySelectorAll('details')].some((item) => item.open)
      closeBar()
      if (owned) event.preventDefault()
      if (current.popup) {
        event.preventDefault()
        dismiss(current.popup)
      }
      return
    }
    if (
      (options.active?.() === false && !popupTarget) ||
      !running ||
      document.hidden ||
      (eventDisabled && !popupTarget) ||
      event.target instanceof HTMLInputElement ||
      (event.target instanceof HTMLTextAreaElement &&
        !(
          event.target.classList.contains('game-text-input') &&
          event.target.parentElement === canvas()?.parentElement
        )) ||
      (event.target instanceof HTMLElement && event.target.isContentEditable)
    )
      return
    const key = virtualKey(event), shift = (event.shiftKey ? 1 : 0) | (event.altKey ? 2 : 0) | (event.ctrlKey ? 4 : 0)
    // Caption text after a tab remains a display hint, independent of a
    // registered shortcut. Esc/Del/PgUp use their Win32 keys rather than DOM names.
    const matches = (item: MenuView): boolean => menuShortcutMatch(item.shortcut, key, shift, event.metaKey)
    const visit = (item: MenuView): MenuView | undefined => {
      if (!item.enabled || !item.visible || item.caption === '-') return
      if (!item.children.length && matches(item)) return item
      for (const child of item.children) {
        const found = visit(child)
        if (found) return found
      }
    }
    const shortcutRoot = current.popup ? popupView(current.root, current.popup.id) : current.root,
      item = shortcutRoot && visit(shortcutRoot)
    if (item) {
      event.preventDefault()
      select(item.id, event)
      return
    }
    // Win32/VCL captions declare access keys independently of shortcuts.
    // Ctrl+Alt (including AltGr), composition and host text fields retain
    // their ordinary input route; no browser accesskey attribute is installed.
    if (event.ctrlKey || event.metaKey || event.getModifierState('AltGraph')) return
    if (!gameTarget && !popupTarget && !barTarget) return
    if (event.key === 'Alt') {
      // Stock WindowForm passes SC_KEYMENU to VCL (and its separated menu
      // container). Win32 activates the bar when an unchorded Alt is released:
      // https://learn.microsoft.com/en-us/windows/win32/inputdev/wm-syskeyup
      if (!event.repeat && !event.shiftKey && !current.popup && current.root?.visible &&
          current.root.enabled && entries(bar).length) altTarget = event.target ?? undefined
      return
    }
    if (!current.popup && event.altKey && event.key.length === 1 && current.root?.visible && current.root.enabled) {
      const top = entries(bar)
      let currentTop = focusedItem()
      while (currentTop && currentTop.parentElement !== bar) {
        const parent = currentTop.parentElement?.parentElement
        currentTop = parent instanceof HTMLDetailsElement ? parent : undefined
      }
      const match = menuAccessMatch(top.map((node) => itemViews.get(node)!.caption), event.key, top.indexOf(currentTop!))
      if (!match) return
      event.preventDefault(); rememberBarFocus()
      const node = top[match.index]!
      if (match.unique) activate(node, event); else focus(node)
      publishOpened()
      return
    }
    if (event.altKey || event.shiftKey) return
    let node = focusedItem()
    if (!current.popup && event.key === 'F10' && current.root?.visible && current.root.enabled && entries(bar).length) {
      event.preventDefault()
      if (node) closeBar()
      else { rememberBarFocus(); focus(entries(bar)[0]!); publishOpened() }
      return
    }
    if (!node) return
    const group = node.parentElement!, siblings = entries(group), index = siblings.indexOf(node), topLevel = group === bar
    if (index < 0) return
    const move = (step: number) => focus(siblings[(index + step + siblings.length) % siblings.length]!)
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(node, event); return }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault(); focus((event.key === 'Home' ? siblings[0] : siblings.at(-1))!); return
    }
    if (!topLevel && (event.key === 'PageUp' || event.key === 'PageDown')) {
      event.preventDefault()
      focus(menuPage(group, siblings, index, event.key === 'PageUp' ? -1 : 1))
      return
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      if (topLevel) enter(node, event.key === 'ArrowUp')
      else move(event.key === 'ArrowUp' ? -1 : 1)
      return
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      if (event.key === 'ArrowRight' && !topLevel && node instanceof HTMLDetailsElement) { enter(node); return }
      const parent = group.parentElement
      if (event.key === 'ArrowLeft' && !topLevel && parent instanceof HTMLDetailsElement && parent.parentElement !== bar) {
        closeMenuBranch(parent); focus(parent); publishOpened()
        return
      }
      // Right from a leaf in a cascading menu advances to the next menu-bar
      // item. Walk its whole ancestry; a standalone popup has no bar ancestor.
      let currentTop: HTMLElement | undefined = topLevel ? node : parent ?? undefined
      while (currentTop && currentTop.parentElement !== bar) {
        const owner: HTMLElement | null | undefined = currentTop.parentElement?.parentElement
        currentTop = owner instanceof HTMLDetailsElement ? owner : undefined
      }
      if (!currentTop) return
      const top = entries(bar), at = top.findIndex((item) => item === currentTop)
      if (at >= 0) {
        const next = top[(at + (event.key === 'ArrowLeft' ? -1 : 1) + top.length) % top.length]!
        if (topLevel) focus(next)
        else {
          // Returning to a heading starts at its first entry.
          if (next instanceof HTMLDetailsElement) closeMenuBranch(next)
          enter(next); publishOpened()
        }
      }
      return
    }
    if (event.key.length === 1) {
      const match = menuAccessMatch(siblings.map((item) => itemViews.get(item)!.caption), event.key, index)
      if (!match) return
      event.preventDefault(); node = siblings[match.index]!
      if (match.unique) activate(node, event); else focus(node)
    }
  }
  const keyup = (event: KeyboardEvent) => {
    if (event.key !== 'Alt') return
    const target = altTarget
    cancelAlt()
    if (!target || event.target !== target || document.activeElement !== target || event.defaultPrevented ||
        isCompositionKey(event) || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.getModifierState('AltGraph') || disposed || modal || !running || document.hidden || eventDisabled ||
        options.active?.() === false || current.popup || !current.root?.visible || !current.root.enabled || !entries(bar).length)
      return
    event.preventDefault()
    if (focusedItem()) closeBar()
    else { rememberBarFocus(); focus(entries(bar)[0]!); publishOpened() }
  }
  window.addEventListener('keydown', keydown, { capture: true })
  window.addEventListener('keyup', keyup, { capture: true })
  window.addEventListener('pointerdown', leaveBar, { capture: true })
  window.addEventListener('blur', cancelAlt)
  document.addEventListener('focusin', leaveBar)
  document.addEventListener('visibilitychange', cancelAlt)
  return {
    dispose() {
      if (disposed) return
      disposed = true
      menuPress.dispose()
      window.removeEventListener('keydown', keydown, { capture: true })
      window.removeEventListener('keyup', keyup, { capture: true })
      window.removeEventListener('pointerdown', leaveBar, { capture: true })
      window.removeEventListener('blur', cancelAlt)
      document.removeEventListener('focusin', leaveBar)
      document.removeEventListener('visibilitychange', cancelAlt)
      container.removeEventListener('toggle', toggled, true)
      container.removeEventListener('pointerdown', rememberBarFocus, true)
      closeBar(false)
      container.replaceChildren()
      container.hidden = true
      removePopup()
      const popup = current.popup
      current = {}
      publishOpened()
      if (popup) dismiss(popup)
    },
    modal(active: boolean) {
      if (disposed) return
      if (modal !== active) {
        modal = active
        if (active) menuPress.clear()
        render()
      }
    },
    update(menus: MenuSnapshot) {
      if (disposed) return
      current = menus
      render()
    },
    state(active: boolean, width = 800, height = 600, disabled = false) {
      if (disposed) return
      const changed = running !== active || eventDisabled !== disabled
      running = active
      if (!active) menuPress.clear()
      eventDisabled = disabled
      dimensions = { width, height }
      if (changed || current.popup) render()
    },
  }
}
