import { expect, type Page } from '@playwright/test'

/** Read the rendered link rectangle without changing selection or calling a game handler. */
export async function kagGameLinkPoint(read: (expression: string) => Promise<string>, index: number, target: string) {
  const geometry = `(function(){var m=kag.current,l=m.links[${index}];
      if(l===void || l===null)return "";
      var x=l.x[0]+(l.w[0]>>1),y=l.y[0]+(l.h[0]>>1),root=m;
      if(!l.fixed[0]){x+=m.lineLayerOriginX+m.getLineLayerLeftOffset();y+=m.lineLayerOriginY+m.getLineLayerTopOffset();}
      for(var p=m;p!==null;p=p.parent){x+=p.left;y+=p.top;root=p;}
      return [x,y,l.w[0],l.h[0],l.target,int(m.selProcessLock),root.width,root.height,int(m.selClickLock)].join("|");})()`
  // Registering the hyperlink and painting its first text run occur on
  // different KAG steps. Click only the measured rectangle of this target.
  let fields: string[] = []
  await expect.poll(async () => {
    fields = (await read(geometry)).split('|')
    return [fields[4], fields[5], Number(fields[2]) > 0, Number(fields[3]) > 0]
  }, { message: `Wait for the rendered link ${target}` }).toEqual([target, '0', true, true])
  expect(fields).toHaveLength(9)
  expect(fields[4]).toBe(target)
  expect(fields[5]).toBe('0')
  const x = Number(fields[0]), y = Number(fields[1]), width = Number(fields[2]), height = Number(fields[3]),
    primaryWidth = Number(fields[6]), primaryHeight = Number(fields[7])
  expect(primaryWidth).toBeGreaterThan(0); expect(primaryHeight).toBeGreaterThan(0)
  expect(width).toBeGreaterThan(0); expect(height).toBeGreaterThan(0)
  expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(primaryWidth)
  expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThan(primaryHeight)
  return { x, y, width, height, primaryWidth, primaryHeight, locked: fields[8] }
}

/** A real pointer approach is required by stock MessageLayer.selClickLock.
 * endHyperLink locks newly drawn choices until the pointer moves more than
 * three layer pixels. Approach from another point in the visible primary,
 * preserving that protection when successive pages reuse a link's position. */
export function kagGameLinkClick(page: Page, read: (expression: string) => Promise<string>, observations: unknown[]) {
  const canvas = page.locator('#stage canvas[data-window-id]')
  return async (index: number, target: string, drag?: { beforeRelease(): Promise<void> }) => {
    const action = drag ? 'release-outside' : 'click'
    const { x, y, width, height, primaryWidth, primaryHeight, locked } = await kagGameLinkPoint(read, index, target)
    const approach = x >= 8 ? { x: x - 8, y: y }
      : x + 8 < primaryWidth ? { x: x + 8, y: y }
        : y >= 8 ? { x: x, y: y - 8 }
          : { x: x, y: Math.min(y + 8, primaryHeight - 1) }
    await canvas.scrollIntoViewIfNeeded({ timeout: 5000 })
    const box = await canvas.boundingBox()
    if (!box) throw new Error('Game canvas has no visible bounds')
    observations.push({ click: target, action, x, y, width, height, primary: [primaryWidth, primaryHeight],
      lockedBeforeApproach: locked, approach, box })
    await canvas.hover({ position: { x: approach.x * box.width / primaryWidth, y: approach.y * box.height / primaryHeight }, timeout: 5000 })
    await canvas.hover({ position: { x: x * box.width / primaryWidth, y: y * box.height / primaryHeight }, timeout: 5000 })
    // findLink only reads the original province maps; it cannot clear the
    // click lock. Require the approached point to select this very link.
    await expect.poll(() => read(`(function(){var m=kag.current,l=m.links[${index}],
      x=l.x[0]+(l.w[0]>>1),y=l.y[0]+(l.h[0]>>1);
      if(!l.fixed[0]){x+=m.lineLayerOriginX+m.getLineLayerLeftOffset();y+=m.lineLayerOriginY+m.getLineLayerTopOffset();}
      return [int(m.selClickLock),m.findLink(x,y),l.target].join("|");})()`), { timeout: 5000 }).toBe(`0|${index}|${target}`)
    const currentBox = await canvas.boundingBox()
    if (!currentBox) throw new Error('Game canvas has no visible bounds after hover')
    const position = { x: x * currentBox.width / primaryWidth, y: y * currentBox.height / primaryHeight }
    if (!drag) return canvas.click({ position, timeout: 5000 })
    await canvas.hover({ position, timeout: 5000 })
    const releaseX = await canvas.evaluate(element => {
      const box = element.getBoundingClientRect()
      if (box.right + 8 < document.documentElement.clientWidth) return Math.ceil(box.right) + 6
      if (box.left >= 8) return Math.floor(box.left) - 6
      throw new Error('No space to release the link outside the canvas')
    })
    const samples = await canvas.evaluateHandle(element => {
      if (!(element instanceof HTMLCanvasElement)) throw new Error('Missing KAG canvas')
      const events: { type: string; trusted: boolean; inside: boolean; x: number; y: number }[] = []
      const observe = (event: MouseEvent) => {
        const box = element.getBoundingClientRect()
        const x = event.clientX - box.left, y = event.clientY - box.top
        events.push({ type: event.type, trusted: event.isTrusted, x, y,
          inside: x >= 0 && y >= 0 && x < box.width && y < box.height })
      }
      element.addEventListener('mousedown', observe, { once: true, passive: true })
      window.addEventListener('mouseup', observe, { once: true, passive: true, capture: true })
      return events
    })
    try {
      await page.mouse.down()
      try {
        // Stock MessageLayer processes a link in internalOnMouseDown.
        // Observe the game while the real button is held, before either
        // the pointer leaves the canvas or an up/click could be sent.
        await drag.beforeRelease()
        await page.mouse.move(releaseX, currentBox.y + position.y)
      }
      finally { await page.mouse.up() }
      const events = await samples.jsonValue()
      observations.push({ releaseOutside: target, events })
      expect(events.map(event => [event.type, event.trusted, event.inside]))
        .toEqual([['mousedown', true, true], ['mouseup', true, false]])
    } finally { await samples.dispose() }
  }
}

/** Route checks can issue hundreds of observations. Subscribe before
 * pressing the real console button so a fast response doesn't incur a
 * locator polling interval. The visible numbered reply remains mandatory. */
export async function readGameConsole(page: Page, expression: string, prefix: string, budget: number, focus = true) {
  await expect(page.locator('#evaluate')).toBeEnabled()
  const sent = Date.now()
  const reply = await page.evaluate(async ({ source, prefix, budget, focus }) => {
    const input = document.querySelector<HTMLInputElement>('#expression')!,
      button = document.querySelector<HTMLButtonElement>('#evaluate')!,
      logs = document.querySelector('#logs')!, start = performance.now()
    if (button.disabled) throw new Error('Game observation console is not ready')
    if (focus) input.focus({ preventScroll: true })
    input.value = source
    const pending: { observer?: MutationObserver; timer?: number } = {}
    try {
      return await new Promise<{ value: string; latency: number }>((resolve, reject) => {
        pending.observer = new MutationObserver(records => {
          for (const record of records) for (const child of record.addedNodes) {
            const line = child instanceof HTMLParagraphElement ? child.querySelector('span')?.textContent : undefined
            if (line?.startsWith(prefix)) resolve({ value: line.slice(prefix.length), latency: performance.now() - start })
          }
        })
        pending.observer.observe(logs, { childList: true })
        pending.timer = window.setTimeout(() => {
          const status = document.querySelector<HTMLElement>('#console-wait')
          const progress = status?.dataset.progress ?? (status?.textContent || 'no outstanding command')
          reject(new Error('Missing game console reply ' + prefix + ' ' + progress))
        }, budget)
        button.click()
      })
    } finally { pending.observer?.disconnect(); window.clearTimeout(pending.timer) }
  }, { prefix, budget, focus, source: `${JSON.stringify(prefix)}+string(Scripts.eval(${JSON.stringify(expression)}))` })
  const output = page.locator('#logs p span').filter({ hasText: new RegExp('^' + prefix) }).last()
  await expect(output).toBeVisible({ timeout: Math.max(1, budget - (Date.now() - sent)) })
  return reply
}

/** Inspect the active KAG game and click its actual rendered link rectangles. */
export function kagGameControls(page: Page, observations: unknown[], options: { firstReadTimeout?: number } = {}) {
  let sequence = 0
  const read = async (expression: string, keep = false, focus = true) => {
    const prefix = `kag-game-read-${++sequence}:`, began = Date.now(),
      budget = sequence === 1 ? options.firstReadTimeout ?? 5000 : 5000,
      sample = { prefix, expression, budget, began }, retain = keep || observations.length < 160
    // A route timeout can end the assertion with a request still in flight.
    // Mark it before sending, and retain errors even past the normal cap.
    if (retain) observations.push(sample)
    try {
      const { value, latency } = await readGameConsole(page, expression, prefix, budget, focus)
      Object.assign(sample, { value, replyMs: latency, elapsedMs: Date.now() - began })
      return value
    } catch (error) {
      Object.assign(sample, { error: String(error), elapsedMs: Date.now() - began })
      if (!retain) observations.push(sample)
      throw error
    }
  }
  const clickLink = kagGameLinkClick(page, read, observations)
  return { read, clickLink }
}
