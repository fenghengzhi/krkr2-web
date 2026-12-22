import { isCompositionKey } from '../backends/input/composition.ts'

/** A desktop can change its fullscreen Window without leaving fullscreen.
 * The document owns scrolling and the unconsumed Escape key across all
 * desktops embedded on that page. */
type Desktop = { stage: HTMLElement; escape(event: KeyboardEvent): void }

function occupyViewport(document: Document) {
  const browser = document.defaultView!, style = document.body.style
  const desktops = new Set<Desktop>()
  // The page can use different values and priorities on the two axes.
  const axes = ['overflow-x', 'overflow-y'].map(property => ({
    property, value: style.getPropertyValue(property), priority: style.getPropertyPriority(property),
  }))
  for (const { property, priority } of axes) style.setProperty(property, 'hidden', priority)

  const keydown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || isCompositionKey(event) ||
        event.repeat) return
    const active = [...desktops].reverse().filter(({ stage }) => stage.isConnected)
    if (!active.length) return
    // A focused control belongs to its own desktop. An unaddressed Escape
    // (for example after clicking the page) follows the actual page stack.
    // Do not pass through a blocked owner to a different game.
    for (const node of event.composedPath()) {
      const focused = active.find(({ stage }) => stage === node)
      if (focused) return focused.escape(event)
      if (node instanceof Element && node.classList.contains('game-desktop')) return
    }
    if (active.length === 1) return active[0]!.escape(event)
    for (const hit of document.elementsFromPoint(browser.innerWidth / 2, browser.innerHeight / 2)) {
      const front = active.find(({ stage }) => stage.contains(hit))
      if (front) return front.escape(event)
    }
  }
  browser.addEventListener('keydown', keydown)
  return {
    desktops,
    release() {
      browser.removeEventListener('keydown', keydown)
      for (const { property, value, priority } of axes) {
        // Do not overwrite a change made by the embedding page.
        if (style.getPropertyValue(property) === 'hidden' && style.getPropertyPriority(property) === priority)
          style.setProperty(property, value, priority)
      }
    },
  }
}

const pages = new WeakMap<Document, ReturnType<typeof occupyViewport>>()

export function enterGameFullscreen(stage: HTMLElement, escape: Desktop['escape']): () => void {
  const document = stage.ownerDocument, desktop = { stage, escape }
  const page = pages.get(document) ?? occupyViewport(document)
  pages.set(document, page)
  page.desktops.add(desktop)
  return () => {
    if (!page.desktops.delete(desktop) || page.desktops.size) return
    pages.delete(document)
    page.release()
  }
}
