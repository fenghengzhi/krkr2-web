import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'vite'
import type { MenuPopupIdentity, MenuView } from '../../src/engine/scene/menus.ts'

interface MenuHostAction {
  type: 'choose' | 'dismiss'
  windowId: number
  id?: number
  popup?: MenuPopupIdentity
}

interface MenuModalHost {
  popup(windowId: number, requestId: number, placement?: { x: number; y: number; flags: number }): void
  clearPopup(windowId: number): void
  blocked(windowId: number, value: boolean): void
  fontSelection(value: boolean): void
  active(windowId: number): void
  shortcut(windowId: number, value: string): void
  hiddenPopup(windowId: number, request: number, enabled: boolean): void
  cascades(windowId: number, chapters?: number, nested?: number): void
  chapters(windowId: number, popup: number | null, order: number[], disabled?: number[]): void
  actions(): MenuHostAction[]
  escapes(): { target: string; prevented: boolean }[]
  focusChanges(): string[]
  clearObservations(): void
}

declare global {
  interface Window {
    menuModalHost: MenuModalHost
  }
}

const bundles = new Map<string, string>()
let styles: string
test.beforeAll(async () => {
  styles = await readFile(resolve('src/app/styles.css'), 'utf8')
  for (const [name, entry] of [
    ['windows', 'tests/helpers/modal-window-host.ts'],
    ['menus', 'src/app/game-menus.ts'],
  ] as const) {
    const result = await build({
      configFile: false,
      publicDir: false,
      logLevel: 'error',
      build: {
        write: false,
        minify: false,
        lib: { entry: resolve(entry), formats: ['es'], fileName: () => `${name}.mjs` },
      },
    })
    const output = (Array.isArray(result) ? result : [result]).flatMap((item) =>
      'output' in item ? item.output : [],
    )
    if (!output.some((item) => item.type === 'chunk' && item.isEntry))
      throw new Error(`Missing menu modal host ${name} bundle`)
    for (const item of output) {
      if (item.type === 'chunk') bundles.set(item.fileName, item.code)
      else if (item.fileName.endsWith('.css'))
        styles +=
          '\n' +
          (typeof item.source === 'string' ? item.source : new TextDecoder().decode(item.source))
    }
  }
})

async function launch(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/menu-modal-host/**', (route) => {
    const path = new URL(route.request().url()).pathname.slice('/menu-modal-host/'.length)
    if (path === 'index.html')
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta charset="utf-8"><title>Menu modal host</title>
          <link rel="stylesheet" href="/menu-modal-host/styles.css">
          <button id="before-windows">Before windows</button>
          <button id="after-windows">After windows</button>`,
      })
    if (path === 'styles.css') return route.fulfill({ contentType: 'text/css', body: styles })
    const body = bundles.get(path)
    if (body === undefined) return route.fulfill({ status: 404, body: `Missing ${path}` })
    return route.fulfill({ contentType: 'text/javascript', body })
  })
  await page.goto('/menu-modal-host/index.html')
  await page.evaluate(async () => {
    const windowsUrl = '/menu-modal-host/windows.mjs',
      menusUrl = '/menu-modal-host/menus.mjs',
      windows = (await import(windowsUrl)) as typeof import('../helpers/modal-window-host.ts'),
      { createGameMenus } = (await import(menusUrl)) as typeof import('../../src/app/game-menus.ts')
    window.modalWindowHost = windows.installModalWindowHost()
    const views = new Map<number, ReturnType<typeof createGameMenus>>(),
      roots = new Map<number, MenuView>(),
      actions: MenuHostAction[] = [],
      escapes: { target: string; prevented: boolean }[] = [],
      focusChanges: string[] = []
    let active = 11,
      fontSelecting = false
    const node = (id: number, caption: string, children: MenuView[] = []): MenuView => ({
      id,
      caption,
      children,
      enabled: true,
      visible: true,
      checked: false,
      radio: false,
      shortcut: '',
    })
    for (const windowId of [11, 22]) {
      const element = document.querySelector<HTMLElement>(
          `.game-window[data-window-id="${windowId}"]`,
        )!,
        canvas = element.querySelector<HTMLCanvasElement>('canvas')!,
        container = element.querySelector<HTMLElement>('.game-window-menu')!,
        root = node(windowId * 10, `Root ${windowId}`, [
          node(windowId * 10 + 1, `Popup ${windowId}`, [
            node(windowId * 10 + 2, `Choose ${windowId}`),
          ]),
        ]),
        clear = () => views.get(windowId)!.update({ root }),
        view = createGameMenus(
          container,
          () => canvas,
          (id, popup) => {
            actions.push({
              type: 'choose',
              windowId,
              id,
              popup: popup && { windowId: popup.windowId, requestId: popup.requestId },
            })
            clear()
          },
          (popup) => {
            actions.push({
              type: 'dismiss',
              windowId,
              popup: popup && { windowId: popup.windowId, requestId: popup.requestId },
            })
            clear()
          },
          { active: () => active === windowId },
        )
      roots.set(windowId, root)
      views.set(windowId, view)
      view.state(true, 320, 180)
      view.update({ root })
    }
    const targetName = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return ''
      return target.closest<HTMLElement>('.game-window')?.dataset.windowId ?? target.id
    }
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape')
        escapes.push({ target: targetName(event.target), prevented: event.defaultPrevented })
    })
    document.addEventListener('focusin', (event) => focusChanges.push(targetName(event.target)))
    const updateModal = (windowId: number) => {
      views
        .get(windowId)!
        .modal(fontSelecting || !!window.modalWindowHost.snapshot(windowId).view.blocked)
    }
    window.menuModalHost = {
      popup(windowId, requestId, placement = { x: 20, y: 20, flags: 0 }) {
        views.get(windowId)!.update({
          root: roots.get(windowId)!,
          popup: { windowId, requestId, id: windowId * 10 + 1, ...placement },
        })
      },
      clearPopup(windowId) {
        views.get(windowId)!.update({ root: roots.get(windowId)! })
      },
      blocked(windowId, value) {
        // Exercise both safeguards: the body popup must yield even before the
        // Window container becomes inert, without restoring its old focus.
        views.get(windowId)!.modal(fontSelecting || value)
        window.modalWindowHost.update(windowId, { blocked: value })
      },
      fontSelection(value) {
        fontSelecting = value
        for (const windowId of views.keys()) updateModal(windowId)
      },
      active(windowId) {
        active = windowId
      },
      shortcut(windowId, value) {
        const root = roots.get(windowId)!
        root.children[0]!.children[0]!.shortcut = value
        views.get(windowId)!.update({ root })
      },
      hiddenPopup(windowId, requestId, enabled) {
        const root = roots.get(windowId)!, submenu = root.children[0]!
        root.visible = submenu.visible = false
        root.enabled = enabled
        submenu.children[0]!.shortcut = 'Shift+F7'
        views.get(windowId)!.update({ root, popup: { windowId, requestId, id: submenu.id, x: 20, y: 10, flags: 0 } })
      },
      chapters(windowId, request, order, disabled = []) {
        const root = roots.get(windowId)!, menu = root.children[0]!
        menu.children = order.map(id => ({
          ...node(windowId * 10 + 20 + id, 'Chapter ' + id),
          enabled: !disabled.includes(id),
        }))
        views.get(windowId)!.update({ root, popup: request === null ? undefined :
          { windowId, requestId: request, id: menu.id, x: 12, y: 20, flags: 0 } })
      },
      cascades(windowId, chapters = 0, nested = 0) {
        const root = roots.get(windowId)!, base = windowId * 10
        root.children = [
          node(base + 1, 'Reading', [node(base + 4, 'Text speed', [node(base + 6, 'More speeds', [node(base + 7, 'Slow')])])]),
          { ...node(base + 8, 'Unavailable', [node(base + 9, 'Disabled command')]), enabled: false },
          { ...node(base + 10, 'Hidden', [node(base + 11, 'Hidden command')]), visible: false },
          node(base + 12, 'Saves', [node(base + 13, 'Restore')]),
          node(base + 14, 'Leave'),
        ]
        for (let i = 1; i <= chapters; i++) root.children[0]!.children.push(node(base + 20 + i, 'Chapter ' + i))
        for (let i = 1; i <= nested; i++)
          root.children[0]!.children[0]!.children.push(node(base + 200 + i, 'Section ' + i))
        views.get(windowId)!.update({ root })
      },
      actions: () => actions.map((action) => ({ ...action })),
      escapes: () => escapes.map((event) => ({ ...event })),
      focusChanges: () => [...focusChanges],
      clearObservations() {
        actions.length = 0
        escapes.length = 0
        focusChanges.length = 0
        window.modalWindowHost.clearActions()
      },
    }
  })
  return errors
}

const parent = '.game-window[data-window-id="11"]',
  child = '.game-window[data-window-id="22"]',
  overlay = '.game-menu-overlay',
  popup = '.game-menu-popup'

test('popup directions reveal the requested edges without moving or clipping command targets', async ({ page }, info) => {
  test.setTimeout(60000)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const errors = await launch(page), evidence: unknown[] = []
  await page.evaluate(() => window.menuModalHost.chapters(11, null, [1, 2, 3, 4, 5, 6]))
  // Stop the real Web Animation at its midpoint. The four samples come
  // from the browser screenshot, independent of its computed CSS values.
  const directions = [
    [0x0400, '1010'], [0x0800, '0101'], [0x1000, '1100'], [0x2000, '0011'],
    [0x0400 | 0x1000, '1000'], [0x0800 | 0x2000, '0001'],
  ] as const
  try {
    for (const [flags, corners] of directions) {
      const shot = await page.evaluate(async (flags: number) => {
        const host = window.menuModalHost
        host.popup(11, flags, { x: 30, y: 30, flags })
        const panel = document.querySelector<HTMLElement>('.game-menu-popup')!
        panel.parentElement!.style.background = '#fff'
        const [effect] = panel.getAnimations()
        if (!effect) throw new Error('Missing popup animation ' + flags)
        effect.pause()
        await effect.ready
        effect.currentTime = Number(effect.effect!.getTiming().duration) / 2
        const box = panel.getBoundingClientRect()
        // An ordinary timer update must preserve the active request.
        host.popup(11, flags, { x: 30, y: 30, flags })
        const same = panel.getAnimations()[0] === effect
        const targets = [...panel.querySelectorAll('button')].map(button => {
          const rect = button.getBoundingClientRect()
          return document.elementFromPoint(rect.left + 12, rect.top + rect.height / 2)?.closest('button') === button
        })
        return { clip: { x: Math.ceil(box.left), y: Math.ceil(box.top),
          width: Math.floor(box.width) - 1, height: Math.floor(box.height) - 1 }, targets, same,
          mask: getComputedStyle(panel).maskSize }
      }, flags)
      const image = await page.screenshot({ clip: shot.clip, scale: 'css', animations: 'allow' })
      await info.attach('chapter-popup-' + flags, { body: image, contentType: 'image/png' })
      const dark = await page.evaluate(async data => {
        const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob())
        try {
          const { width, height } = image, context = new OffscreenCanvas(width, height).getContext('2d')!
          context.drawImage(image, 0, 0)
          const pixels = context.getImageData(0, 0, width, height).data
          return [[1, 1], [3, 1], [1, 3], [3, 3]].map(([x, y]) => {
            let area = 0, count = 0
            for (let row = Math.floor(height * (y - .4) / 4); row < height * (y + .4) / 4; row++)
              for (let col = Math.floor(width * (x - .4) / 4); col < width * (x + .4) / 4; col++) {
                area++
                if (pixels[(row * width + col) * 4]! < 140) count++
              }
            return count / area
          })
        } finally { image.close() }
      }, image.toString('base64'))
      evidence.push({ flags, corners, dark, shot })
      expect(shot.same).toBe(true)
      expect(shot.targets).toEqual(Array(6).fill(true))
      expect(dark.map(value => value > .6 ? '1' : value < .05 ? '0' : '?').join('')).toBe(corners)
    }
    // The last reveal has not reached the upper left. An immediate click
    // there must still select the first chapter once, with this request ID.
    await page.locator(popup).getByRole('button', { name: 'Chapter 1' }).click({ position: { x: 12, y: 10 } })
    expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
      { type: 'choose', windowId: 11, id: 131, popup: { windowId: 11, requestId: 0x2800 } },
    ])
    await expect(page.locator(overlay)).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await info.attach('popup-directions', { contentType: 'application/json', body: JSON.stringify({ evidence, errors }) })
  }
})

test('popup motion respects the player setting, cancellation and replacement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const errors = await launch(page)
  const samples = await page.evaluate(async () => {
    const host = window.menuModalHost
    const open = (flags: number, id: number) => {
      host.popup(11, id, { x: 40, y: 50, flags })
      return document.querySelector<HTMLElement>('.game-menu-popup')!.getAnimations()
    }
    const disabled = open(0x4000 | 0x1000, 710).length
    const conflict = open(0x0c00, 711).length
    const [first] = open(0x0800, 712)
    const [second] = open(0x2000, 713)
    second!.pause()
    await second!.ready
    return { disabled, conflict, retired: first!.playState, current: second!.playState }
  })
  expect(samples).toEqual({ disabled: 0, conflict: 0, retired: 'idle', current: 'paused' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(() => page.locator(popup).evaluate(panel => panel.getAnimations().length)).toBe(0)
  const immediate = await page.evaluate(() => {
    window.menuModalHost.popup(11, 714, { x: 0, y: 0, flags: 0x1400 })
    return document.querySelector<HTMLElement>('.game-menu-popup')!.getAnimations().length
  })
  expect(immediate).toBe(0)
  await page.keyboard.press('Escape')
  await expect(page.locator(overlay)).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'dismiss', windowId: 11, popup: { windowId: 11, requestId: 714 } },
  ])
  expect(errors).toEqual([])
})

test('hidden headings expose only their requested popup and still enforce ancestor enablement', async ({ page }) => {
  const errors = await launch(page), panel = page.locator(popup)
  const choice = panel.getByRole('button', { name: /Choose 11/ })
  await page.locator(parent + ' canvas').focus()
  await page.evaluate(() => {
    window.menuModalHost.active(11)
    window.menuModalHost.hiddenPopup(11, 64, false)
  })
  await expect(page.locator(parent + ' .game-window-menu')).toBeHidden()
  await expect(panel).toBeFocused()
  await expect(choice).toBeDisabled()
  await page.keyboard.press('Shift+F7')
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await page.evaluate(() => window.menuModalHost.hiddenPopup(11, 64, true))
  await expect(choice).toBeEnabled()
  await page.keyboard.press('Shift+F7')
  await expect(panel).toHaveCount(0)
  await page.keyboard.press('Shift+F7')
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 112, popup: { windowId: 11, requestId: 64 } },
  ])
  await expect(page.locator(parent + ' .game-window-menu')).toBeHidden()
  expect(errors).toEqual([])
})

test('a chapter popup stays usable on resize, including a second-level submenu and right-button dismissal', async ({ page }, info) => {
  const errors = await launch(page), menu = page.locator(popup)
  await page.setViewportSize({ width: 850, height: 520 })
  await page.locator(parent + ' canvas').focus()
  await page.evaluate(() => {
    window.menuModalHost.cascades(11)
    window.menuModalHost.popup(11, 65, { x: 9900, y: 9900, flags: 2 })
  })
  const open = async (caption: string) => {
    const row = menu.locator('summary').filter({ hasText: caption })
    await expect(row).toBeFocused()
    await row.click({ button: 'right' })
  }
  await open('Text speed'); await open('More speeds')
  const slow = menu.getByRole('button', { name: 'Slow' })
  await expect(slow).toBeFocused()
  const reachable = () => slow.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
  })
  expect(await reachable()).toBe(true)
  await page.setViewportSize({ width: 480, height: 320 }); await expect.poll(reachable).toBe(true)
  await slow.click({ button: 'right' })
  await expect(menu).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', id: 117, windowId: 11, popup: { windowId: 11, requestId: 65 } },
  ])
  await page.evaluate(() => window.menuModalHost.popup(11, 66, { x: -999, y: -999, flags: 2 | 8 | 32 }))
  await expect(menu).toBeVisible()
  const corner = await menu.boundingBox()
  expect(corner!.x).toBe(0); expect(corner!.y).toBe(0)
  const outside = await page.locator(`${overlay}[data-window-id="11"][data-request-id="66"]`).evaluate(element => {
    const bounds = element.getBoundingClientRect(), panel = element.querySelector('.game-menu-popup')!.getBoundingClientRect(),
      points = [{ x: 470, y: 310 }, { x: bounds.left + bounds.width / 2, y: (panel.bottom + bounds.bottom) / 2 }]
        .map(point => {
          const hit = document.elementFromPoint(point.x, point.y)
          return { ...point, backdrop: hit === element,
            insidePanel: point.x >= panel.left && point.x < panel.right && point.y >= panel.top && point.y < panel.bottom,
            hit: hit && { tag: hit.tagName, className: hit.getAttribute('class') } }
        })
    return { points, chosen: points.find(point => point.backdrop && !point.insidePanel), bounds: bounds.toJSON(), panel: panel.toJSON(),
      viewport: [innerWidth, innerHeight], client: [document.documentElement.clientWidth, document.documentElement.clientHeight] }
  })
  await info.attach('popup-dismiss-pointer', { body: JSON.stringify(outside), contentType: 'application/json' })
  // Keep the historical point whenever it reaches this request's backdrop.
  // A scrollbar or another surface must not stand in for an outside click.
  expect(outside.chosen).toBeDefined(); expect(outside.chosen!.backdrop).toBe(true); expect(outside.chosen!.insidePanel).toBe(false)
  await page.mouse.click(outside.chosen!.x, outside.chosen!.y, { button: 'right' }); await expect(menu).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions().at(-1))).toEqual(
    { type: 'dismiss', windowId: 11, popup: { windowId: 11, requestId: 66 } })
  await page.evaluate(() => {
    window.menuModalHost.cascades(11, 24)
    window.menuModalHost.popup(11, 67, { x: -999, y: -999, flags: 0 })
  })
  await page.keyboard.press('ArrowRight')
  await expect(menu.locator('summary', { hasText: 'More speeds' })).toBeFocused()
  const frame = await menu.boundingBox()
  await page.mouse.move(frame!.x + 15, frame!.y + 20); await page.mouse.wheel(0, 500)
  await expect(menu.locator('details[open]')).toHaveCount(0)
  await expect(menu.locator('summary', { hasText: 'Text speed' })).toBeFocused()
  await page.keyboard.press('End')
  const last = menu.getByRole('button', { name: 'Chapter 24' })
  await expect(last).toBeFocused(); await expect(last).toBeInViewport({ ratio: 0.95 })
  await page.keyboard.press('Enter'); await expect(menu).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions().at(-1))).toEqual(
    { type: 'choose', id: 154, windowId: 11, popup: { windowId: 11, requestId: 67 } })
  expect(errors).toEqual([])
})

test('a lone Alt release enters and leaves the active game menu without stealing chords or a changed focus', async ({ page }) => {
  const errors = await launch(page), surface = page.locator(parent), canvas = surface.locator('canvas'),
    menu = surface.locator('.game-window-menu'), heading = menu.locator('summary'),
    command = menu.getByRole('button', { name: 'Choose 11', exact: true })
  await canvas.focus()
  await page.keyboard.down('Alt'); await expect(canvas).toBeFocused()
  await expect(menu.locator('details[open]')).toHaveCount(0)
  await page.keyboard.up('Alt'); await expect(heading).toBeFocused()
  await expect(menu.locator('details[open]')).toHaveCount(0)
  await page.keyboard.press('Alt'); await expect(canvas).toBeFocused()
  // Repeated key-downs must not toggle the menu before the one real release.
  await page.keyboard.down('Alt'); await page.keyboard.down('Alt')
  await expect(canvas).toBeFocused(); await page.keyboard.up('Alt')
  await expect(heading).toBeFocused(); await page.keyboard.press('ArrowDown')
  await expect(command).toBeFocused(); await page.keyboard.press('Alt')
  await expect(canvas).toBeFocused(); await expect(menu.locator('details[open]')).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await page.keyboard.press('Control+Alt+x'); await expect(canvas).toBeFocused()
  // A menu accelerator still owns its chord. Releasing its Alt must not
  // reopen the bar after that command has returned to the game.
  await page.evaluate(() => window.menuModalHost.shortcut(11, 'Alt+X'))
  const shortcutCommand = menu.getByRole('button', { name: 'Choose 11 Alt+X', exact: true })
  await page.keyboard.press('Alt+x'); await expect(canvas).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 112, popup: undefined },
  ])
  await page.keyboard.down('Alt'); await page.locator('#before-windows').focus(); await canvas.focus()
  await page.keyboard.up('Alt'); await expect(canvas).toBeFocused()
  await page.locator('#before-windows').focus(); await page.keyboard.press('Alt')
  await expect(page.locator('#before-windows')).toBeFocused()
  await canvas.focus(); await page.keyboard.down('Alt')
  await page.evaluate(() => { window.menuModalHost.blocked(11, true); window.menuModalHost.blocked(11, false) })
  await canvas.focus(); await page.keyboard.up('Alt'); await expect(canvas).toBeFocused()
  await page.evaluate(() => window.menuModalHost.active(22))
  await page.keyboard.press('Alt'); await expect(canvas).toBeFocused()
  await page.evaluate(() => window.menuModalHost.active(11))
  await page.keyboard.press('Alt'); await expect(heading).toBeFocused()
  // The visible shortcut hint now contributes to this button's accessible
  // name. Still require the exact caption, hint, and real keyboard focus.
  await page.keyboard.press('ArrowDown'); await expect(shortcutCommand).toBeFocused()
  await expect(shortcutCommand.locator('span')).toHaveText('Choose 11')
  await expect(shortcutCommand.locator('kbd')).toHaveText('Alt+X')
  await page.keyboard.press('Enter'); await expect(canvas).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 112, popup: undefined },
    { type: 'choose', windowId: 11, id: 112, popup: undefined },
  ])
  expect(errors).toEqual([])
})

test('cascading menus cross to the next enabled menu, reset the old branch and keep standalone popup navigation inside its owner', async ({ page }) => {
  const errors = await launch(page), surface = page.locator(parent), bar = surface.locator('.game-window-menu'),
    reading = bar.locator('summary').filter({ hasText: /^Reading$/ }), speed = bar.locator('summary').filter({ hasText: /^Text speed$/ }),
    more = bar.locator('summary').filter({ hasText: /^More speeds$/ }), slow = bar.getByRole('button', { name: 'Slow', exact: true }),
    saves = bar.locator('summary').filter({ hasText: /^Saves$/ }), restore = bar.getByRole('button', { name: 'Restore', exact: true })
  await page.evaluate(() => window.menuModalHost.cascades(11))
  await surface.locator('canvas').focus(); await page.keyboard.press('F10')
  await expect(reading).toBeFocused(); await page.keyboard.press('ArrowDown')
  await expect(speed).toBeFocused(); await page.keyboard.press('ArrowRight')
  await expect(more).toBeFocused(); await page.keyboard.press('ArrowRight')
  await expect(slow).toBeFocused()
  await page.keyboard.press('ArrowLeft'); await expect(more).toBeFocused()
  await expect(more.locator('..')).not.toHaveAttribute('open', '')
  await page.keyboard.press('ArrowRight'); await expect(slow).toBeFocused()
  await page.keyboard.press('ArrowRight'); await expect(restore).toBeFocused()
  await expect(saves.locator('..')).toHaveAttribute('open', '')
  await expect(reading.locator('..')).not.toHaveAttribute('open', '')
  await expect(reading.locator('..').locator('details[open]')).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await expect(bar.getByRole('button', { name: 'Leave', exact: true })).toBeFocused()
  await expect(bar.locator('details[open]')).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await page.keyboard.press('ArrowRight'); await expect(reading).toBeFocused()
  await page.keyboard.press('ArrowDown'); await expect(speed).toBeFocused()
  await expect(speed.locator('..')).not.toHaveAttribute('open', '')
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight')
  await expect(slow).toBeFocused(); await page.keyboard.press('ArrowRight')
  await expect(restore).toBeFocused(); await page.keyboard.press('Enter')
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([{ type: 'choose', windowId: 11, id: 123, popup: undefined }])
  await expect(surface.locator('canvas')).toBeFocused()

  await page.evaluate(() => { window.menuModalHost.clearObservations(); window.menuModalHost.popup(11, 601) })
  const panel = page.locator(popup), popupSpeed = panel.locator('summary').filter({ hasText: /^Text speed$/ }),
    popupMore = panel.locator('summary').filter({ hasText: /^More speeds$/ }), popupSlow = panel.getByRole('button', { name: 'Slow', exact: true })
  await expect(popupSpeed).toBeFocused()
  await page.keyboard.press('ArrowRight'); await expect(popupMore).toBeFocused()
  await page.keyboard.press('ArrowRight'); await expect(popupSlow).toBeFocused()
  await page.keyboard.press('ArrowRight'); await expect(popupSlow).toBeFocused()
  await expect(bar.locator('details[open]')).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await page.keyboard.press('ArrowLeft'); await expect(popupMore).toBeFocused()
  await page.keyboard.press('ArrowLeft'); await expect(popupSpeed).toBeFocused()
  await page.keyboard.press('Escape'); await expect(page.locator(overlay)).toHaveCount(0)
  await expect(surface.locator('canvas')).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([{ type: 'dismiss', windowId: 11, popup: { windowId: 11, requestId: 601 } }])
  expect(errors).toEqual([])
})

test('a scaled and clipped Window opens its chapter lists above or below the bar and away from the right edge', async ({ page }, info) => {
  const errors = await launch(page)
  await page.setViewportSize({ width: 680, height: 404 })
  const surface = page.locator(parent), canvas = surface.locator('canvas'), bar = surface.locator('.game-window-menu')
  const reading = bar.getByText('Reading', { exact: true }), speed = bar.getByText('Text speed', { exact: true })
  const list = reading.locator('..').locator(':scope > .game-menu-group')
  const nested = speed.locator('..').locator(':scope > .game-menu-group')
  const last = nested.getByRole('button', { name: 'Section 48', exact: true })
  await page.evaluate(() => {
    window.modalWindowHost.update(22, { visible: false })
    window.menuModalHost.cascades(11, 48, 48)
  })
  await surface.evaluate(element => {
    const owner = element as HTMLElement
    Object.assign(owner.style, { top: '230px', left: '485px', transform: 'scale(0.72)',
      transformOrigin: '0 0', clipPath: 'inset(0 0 55% 0)' })
    owner.querySelector('canvas')!.focus({ preventScroll: true })
  })
  const position = () => reading.evaluate(row => {
    const anchor = row.getBoundingClientRect(), panel = row.nextElementSibling!.getBoundingClientRect()
    return { above: Math.abs(panel.bottom - anchor.top) < 1, below: Math.abs(panel.top - anchor.bottom) < 1,
      inside: panel.left >= 0 && panel.top >= 0 && panel.right <= document.documentElement.clientWidth + 1 &&
        panel.bottom <= document.documentElement.clientHeight + 1 }
  })
  await page.keyboard.press('F10')
  await page.keyboard.press('ArrowDown')
  await expect(speed).toBeFocused()
  await expect.poll(position).toEqual({ above: true, below: false, inside: true })
  await expect(list).toBeInViewport({ ratio: .99 })
  await page.keyboard.press('ArrowRight')
  await expect(nested.getByText('More speeds', { exact: true })).toBeFocused()
  await expect(nested).toBeInViewport({ ratio: .99 })
  const left = await nested.boundingBox(), right = await list.boundingBox()
  expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x + 1)
  await page.keyboard.press('End')
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport({ ratio: .95 })
  await info.attach('scaled-window-chapter-menus', { contentType: 'image/png', body: await page.screenshot() })
  await surface.evaluate(element => { (element as HTMLElement).style.top = '0px' })
  await expect.poll(position).toEqual({ above: false, below: true, inside: true })
  await page.setViewportSize({ width: 580, height: 340 })
  await expect.poll(position).toEqual({ above: false, below: true, inside: true })
  await expect(last).toBeFocused()
  await expect.poll(() => last.evaluate(row => {
    const rect = row.getBoundingClientRect()
    return row.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
  })).toBe(true)
  await last.click()
  await expect(bar.locator('details[open]')).toHaveCount(0)
  await expect(canvas).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 358, popup: undefined },
  ])
  expect(errors).toEqual([])
})

test('without a top layer a scaled Window still positions its scrollable menu at the heading', async ({ page }) => {
  const errors = await launch(page)
  const bar = page.locator(parent + ' .game-window-menu'), heading = bar.getByText('Reading', { exact: true })
  await page.evaluate(() => {
    Object.defineProperty(HTMLElement.prototype, 'showPopover', { value: undefined, configurable: true })
    window.menuModalHost.cascades(11, 60)
  })
  await page.locator(parent).evaluate(element => {
    Object.assign((element as HTMLElement).style, { left: '86px', top: '36px', transformOrigin: '0 0', transform: 'scale(0.8)' })
    element.querySelector('canvas')!.focus()
  })
  await page.keyboard.press('F10')
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => heading.evaluate(row => {
    const anchor = row.getBoundingClientRect(), panel = row.nextElementSibling!.getBoundingClientRect()
    return Math.abs(panel.left - anchor.left) < 1 && Math.abs(panel.top - anchor.bottom) < 1
  })).toBe(true)
  await page.keyboard.press('End')
  const last = bar.getByRole('button', { name: 'Chapter 60', exact: true })
  await expect(last).toBeFocused()
  expect(await last.evaluate(row => {
    const item = row.getBoundingClientRect(), group = row.parentElement!.getBoundingClientRect()
    return item.top >= group.top && item.bottom <= group.bottom + 1 && row.parentElement!.scrollTop > 0
  })).toBe(true)
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 190, popup: undefined },
  ])
  expect(errors).toEqual([])
})

test('switching or closing a heading retires its entire cascade before the next menu takes input', async ({ page }) => {
  const errors = await launch(page), bar = page.locator(parent + ' .game-window-menu')
  const reading = bar.getByText('Reading', { exact: true }), speed = bar.getByText('Text speed', { exact: true })
  const open = bar.locator('details[open]')
  await page.evaluate(() => window.menuModalHost.cascades(11))
  await page.locator(parent + ' canvas').focus()
  await reading.click()
  await speed.click()
  await bar.getByText('More speeds', { exact: true }).click()
  await expect(open).toHaveCount(3)
  const oldLeaf = await bar.getByRole('button', { name: 'Slow', exact: true }).elementHandle()
  await reading.click()
  await expect(open).toHaveCount(0)
  await reading.click()
  await expect(speed).toBeFocused()
  await expect(open).toHaveCount(1)
  await oldLeaf!.evaluate(node => node.dispatchEvent(new MouseEvent('click', { bubbles: true })))
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(open).toHaveCount(3)
  await bar.getByText('Saves', { exact: true }).click()
  await expect(open).toHaveCount(1)
  await expect(bar.getByRole('button', { name: 'Restore', exact: true })).toBeFocused()
  await page.evaluate(() => window.menuModalHost.popup(11, 602))
  await expect(open).toHaveCount(0)
  await expect(page.locator(popup).getByText('Text speed', { exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator(parent + ' canvas')).toBeFocused()
  await reading.click()
  await page.locator(child + ' canvas').focus()
  await expect(open).toHaveCount(0)
  await expect(page.locator(child + ' canvas')).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'dismiss', windowId: 11, popup: { windowId: 11, requestId: 602 } },
  ])
  expect(errors).toEqual([])
})

for (const request of [null, 603]) {
  test(`paging a ${request ? 'popup' : 'menu bar'} uses the visible chapter list and keeps the same live choice on rebuild`, async ({ page }) => {
    const errors = await launch(page), canvas = page.locator(parent + ' canvas')
    await page.setViewportSize({ width: 800, height: 402 })
    const root = request ? page.locator(popup) : page.locator(parent + ' .game-window-menu')
    const row = (id: number) => root.getByRole('button', { name: 'Chapter ' + id, exact: true })
    const ids = Array.from({ length: 50 }, (_, i) => i + 1), disabled = [2, 3, 4, 5, 49, 50]
    const update = (order: number[], blocked: number[]) => page.evaluate(({ request, order, blocked }) =>
      window.menuModalHost.chapters(11, request, order, blocked), { request, order, blocked })
    await canvas.focus()
    await update(ids, disabled)
    if (!request) {
      await page.keyboard.press('F10')
      await page.keyboard.press('ArrowDown')
    }
    await expect(row(1)).toBeFocused()
    const scroll = await page.evaluate(() => [scrollX, scrollY])
    await page.keyboard.press('PageUp')
    await expect(row(1)).toBeFocused()
    await page.keyboard.press('PageDown')
    const selected = () => root.evaluate(menu => {
      const active = document.activeElement
      return active && menu.contains(active) ? Number(active.querySelector('span')?.textContent?.split(' ')[1]) : -1
    })
    const first = await selected()
    expect(first).toBeGreaterThan(5)
    expect(first).toBeLessThan(16)
    await expect(row(first)).toBeInViewport({ ratio: .95 })
    await page.keyboard.press('PageDown')
    expect(await selected()).toBeGreaterThan(first)
    await page.keyboard.press('End')
    await page.keyboard.press('PageDown')
    await expect(row(48)).toBeFocused()
    await expect(row(48)).toBeInViewport({ ratio: .95 })
    await page.keyboard.press('PageUp')
    const previous = await selected()
    expect(previous).toBeGreaterThan(first)
    expect(previous).toBeLessThan(47)
    const held = await row(previous).elementHandle()
    await update([previous, ...ids.filter(id => id !== previous)], disabled)
    await expect(row(previous)).toBeFocused()
    await expect(row(previous)).toBeInViewport({ ratio: .95 })
    expect(await held!.evaluate(element => element === document.activeElement)).toBe(true)
    // New locked chapters can move the same focused row out of view
    // without changing its index among the selectable commands.
    const locked = Array.from({ length: 18 }, (_, i) => i + 101)
    await update([...locked, previous, ...ids.filter(id => id !== previous)], [...locked, ...disabled])
    await expect(row(previous)).toBeFocused()
    await expect(row(previous)).toBeInViewport({ ratio: .95 })
    await page.setViewportSize({ width: 800, height: 311 })
    await expect(row(previous)).toBeInViewport({ ratio: .95 })
    expect(await page.evaluate(() => [scrollX, scrollY])).toEqual(scroll)
    expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
    await page.keyboard.press('Enter')
    await expect(canvas).toBeFocused()
    expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
      { type: 'choose', windowId: 11, id: 130 + previous, popup: request ? { windowId: 11, requestId: request } : undefined },
    ])
    expect(errors).toEqual([])
  })
}

test('a game shortcut for PgDn takes priority over paging a menu', async ({ page }) => {
  const errors = await launch(page)
  await page.evaluate(() => window.menuModalHost.shortcut(11, 'PgDn'))
  await page.locator(parent + ' canvas').focus()
  await page.keyboard.press('F10')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('PageDown')
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 112, popup: undefined },
  ])
  expect(errors).toEqual([])
})

test('blocking a popup owner removes its body overlay and leaves child focus, pointer input and Escape available', async ({
  page,
}) => {
  const errors = await launch(page)
  await page.locator(`${parent} canvas`).focus()
  await page.evaluate(() => window.menuModalHost.popup(11, 101))
  await expect(page.locator(popup).getByRole('button', { name: 'Choose 11' })).toBeFocused()
  const retiredButton = await page
      .locator(popup)
      .getByRole('button', { name: 'Choose 11' })
      .elementHandle(),
    retiredOverlay = await page.locator(overlay).elementHandle()
  expect(retiredButton).not.toBeNull()
  expect(retiredOverlay).not.toBeNull()
  await page.evaluate(() => {
    window.menuModalHost.clearObservations()
    window.menuModalHost.blocked(11, true)
  })
  await expect(page.locator(overlay)).toHaveCount(0)
  expect(await page.evaluate(() => window.modalWindowHost.snapshot(11).inert)).toBe(true)
  expect(await page.evaluate(() => window.menuModalHost.focusChanges())).not.toContain('11')
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])

  // The pointer must pass through the former body overlay to the real child.
  await page.locator(`${child} canvas`).click()
  expect(await page.evaluate(() => window.modalWindowHost.actions())).toContainEqual({
    type: 'activate',
    windowId: 22,
    surfaceEpoch: 1,
  })
  await page.locator(`${child} canvas`).focus()
  await page.keyboard.press('Escape')
  await expect(page.locator(`${child} canvas`)).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.escapes())).toEqual([
    { target: '22', prevented: false },
  ])
  for (const element of [retiredButton!, retiredOverlay!])
    await element.evaluate((node) =>
      node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })),
    )
  // A later snapshot for the still-unwinding parent must remain noninteractive.
  await page.evaluate(() => window.menuModalHost.popup(11, 102))
  await expect(page.locator(overlay)).toHaveCount(0)
  await expect(page.locator(`${child} canvas`)).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  expect(errors).toEqual([])
})

test('unblocking permits a fresh popup while reattached retired buttons and overlays cannot operate it', async ({
  page,
}) => {
  const errors = await launch(page)
  await page.locator(`${parent} canvas`).focus()
  await page.evaluate(() => window.menuModalHost.popup(11, 201))
  const retired = await page.locator(overlay).elementHandle()
  expect(retired).not.toBeNull()
  await page.evaluate(() => {
    window.menuModalHost.blocked(11, true)
    window.menuModalHost.clearPopup(11)
    window.menuModalHost.blocked(11, false)
    window.menuModalHost.popup(11, 202)
    window.menuModalHost.clearObservations()
  })
  await expect(page.locator(overlay)).toHaveAttribute('data-request-id', '202')
  await retired!.evaluate((node) => {
    document.body.append(node)
    node
      .querySelector('button')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    node.remove()
  })
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await expect(page.locator(overlay)).toHaveAttribute('data-request-id', '202')
  await page.locator(popup).getByRole('button', { name: 'Choose 11' }).click()
  await expect(page.locator(overlay)).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 112, popup: { windowId: 11, requestId: 202 } },
  ])
  expect(errors).toEqual([])
})

test('Escape cancels an inactive owner popup; a closed menu matches native Shift+Esc and clearing it returns the key', async ({
  page,
}) => {
  const errors = await launch(page)
  await page.locator(`${parent} canvas`).focus()
  await page.evaluate(() => {
    window.menuModalHost.active(11)
    window.menuModalHost.popup(22, 301)
  })
  await expect(page.locator(popup).getByRole('button', { name: 'Choose 22' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator(overlay)).toHaveCount(0)
  await expect(page.locator(`${parent} canvas`)).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'dismiss', windowId: 22, popup: { windowId: 22, requestId: 301 } },
  ])
  await page.evaluate(() => {
    window.menuModalHost.active(22)
    window.menuModalHost.shortcut(22, 'Shift+Esc')
    window.menuModalHost.clearObservations()
  })
  await page.locator(`${child} canvas`).focus()
  await page.keyboard.press('Shift+Escape')
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 22, id: 222, popup: undefined },
  ])
  await page.evaluate(() => {
    window.menuModalHost.clearObservations()
    window.menuModalHost.popup(22, 302)
  })
  await expect(page.locator(popup).getByRole('button', { name: 'Choose 22' })).toBeFocused()
  await page.keyboard.press('Shift+Escape')
  await expect(page.locator(overlay)).toHaveCount(0)
  await expect(page.locator(`${child} canvas`)).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'dismiss', windowId: 22, popup: { windowId: 22, requestId: 302 } },
  ])
  await page.evaluate(() => {
    window.menuModalHost.shortcut(22, '')
    window.menuModalHost.clearObservations()
  })
  await page.keyboard.press('Shift+Escape')
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  expect(await page.evaluate(() => window.menuModalHost.escapes())).toEqual([{ target: '22', prevented: false }])
  expect(errors).toEqual([])
})

test('popup removal cannot restore a focus origin that became inert or take focus from the child', async ({
  page,
}) => {
  const errors = await launch(page)
  await page.locator(`${parent} canvas`).focus()
  await page.evaluate(() => window.menuModalHost.popup(22, 401))
  await expect(page.locator(popup).getByRole('button', { name: 'Choose 22' })).toBeFocused()
  await page.evaluate(() => {
    window.modalWindowHost.update(11, { blocked: true })
    window.menuModalHost.clearObservations()
    window.menuModalHost.clearPopup(22)
  })
  expect(await page.evaluate(() => window.menuModalHost.focusChanges())).not.toContain('11')
  await expect(page.locator(`${parent} canvas`)).not.toBeFocused()

  await page.evaluate(() => window.menuModalHost.popup(22, 402))
  await page.locator(`${child} canvas`).focus()
  await page.evaluate(() => window.menuModalHost.clearPopup(22))
  await expect(page.locator(`${child} canvas`)).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  expect(errors).toEqual([])
})

test('font selection suppresses an existing popup without cancelling it or restoring its previous focus', async ({
  page,
}) => {
  const errors = await launch(page)
  await page.locator(`${parent} canvas`).focus()
  await page.evaluate(() => window.menuModalHost.popup(11, 501))
  await expect(page.locator(popup).getByRole('button', { name: 'Choose 11' })).toBeFocused()
  await page.evaluate(() => {
    window.menuModalHost.clearObservations()
    window.menuModalHost.fontSelection(true)
  })
  await expect(page.locator(overlay)).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.focusChanges())).not.toContain('11')
  await page.locator('#after-windows').focus()
  await page.keyboard.press('Escape')
  await expect(page.locator('#after-windows')).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.escapes())).toEqual([
    { target: 'after-windows', prevented: false },
  ])
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await page.evaluate(() => {
    window.menuModalHost.clearPopup(11)
    window.menuModalHost.fontSelection(false)
    window.menuModalHost.popup(11, 502)
  })
  await page.locator(popup).getByRole('button', { name: 'Choose 11' }).click()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 112, popup: { windowId: 11, requestId: 502 } },
  ])
  expect(errors).toEqual([])
})

for (const request of [null, 701]) {
  test(`keyboard selection survives chapter reordering and removal in a ${request ? 'popup' : 'menu bar'}`, async ({ page }) => {
    const errors = await launch(page)
    const canvas = page.locator(parent + ' canvas')
    const list = request ? page.locator(popup) : page.locator(parent + ' .game-window-menu')
    const chapter = (index: number) => list.getByRole('button', { name: 'Chapter ' + index, exact: true })
    const update = (order: number[], disabled: number[] = []) => page.evaluate(({ request, order, disabled }) =>
      window.menuModalHost.chapters(11, request, order, disabled), { request, order, disabled })
    await canvas.focus()
    await update([1, 2, 3])
    if (!request) {
      await page.keyboard.press('F10')
      await page.keyboard.press('ArrowDown')
    }
    await expect(chapter(1)).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(chapter(2)).toBeFocused()
    const original = await chapter(2).elementHandle()
    await update([2, 3, 1])
    await expect(chapter(2)).toBeFocused()
    expect(await original!.evaluate(node => node === document.activeElement)).toBe(true)
    await update([2, 3, 1], [2])
    await expect(chapter(3)).toBeFocused()
    await update([2, 1], [2])
    await expect(chapter(1)).toBeFocused()
    expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
    await page.keyboard.press('Enter')
    await expect(canvas).toBeFocused()
    expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
      { type: 'choose', windowId: 11, id: 131, popup: request ? { requestId: request, windowId: 11 } : undefined },
    ])
    expect(errors).toEqual([])
  })
}

test('replacing an open cascade returns keyboard selection to the surviving popup', async ({ page }) => {
  const errors = await launch(page)
  const canvas = page.locator(parent + ' canvas'), panel = page.locator(popup)
  await canvas.focus()
  await page.evaluate(() => {
    window.menuModalHost.cascades(11)
    window.menuModalHost.popup(11, 704)
  })
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(panel.getByRole('button', { name: 'Slow' })).toBeFocused()
  await page.evaluate(() => window.menuModalHost.chapters(11, 704, [7, 8]))
  await expect(panel.getByRole('button', { name: 'Chapter 7' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(canvas).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 138, popup: { windowId: 11, requestId: 704 } },
  ])
  expect(errors).toEqual([])
})

test('an empty chapter popup keeps Escape and can refill without taking focus from another window', async ({ page }) => {
  const errors = await launch(page)
  const canvas = page.locator(parent + ' canvas'), elsewhere = page.locator(child + ' canvas')
  const panel = page.locator(popup)
  await canvas.focus()
  await page.evaluate(() => window.menuModalHost.chapters(11, 702, []))
  await expect(panel).toBeFocused()
  await page.evaluate(() => window.menuModalHost.chapters(11, 702, [1, 2], [1]))
  await expect(panel.getByRole('button', { name: 'Chapter 2' })).toBeFocused()
  await page.evaluate(() => window.menuModalHost.chapters(11, 702, [1], [1]))
  await expect(panel).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(canvas).toBeFocused()
  await expect(panel).toHaveCount(0)
  await page.evaluate(() => window.menuModalHost.chapters(11, 703, [3]))
  await expect(panel.getByRole('button', { name: 'Chapter 3' })).toBeFocused()
  await elsewhere.focus()
  await page.evaluate(() => window.menuModalHost.chapters(11, 703, [4, 5]))
  await expect(elsewhere).toBeFocused()
  await page.evaluate(() => window.menuModalHost.clearPopup(11))
  await expect(elsewhere).toBeFocused()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'dismiss', windowId: 11, popup: { windowId: 11, requestId: 702 } },
  ])
  expect(errors).toEqual([])
})

test('chapter drag rechecks the live row and cannot carry a held button into a replacement popup', async ({ page }) => {
  const errors = await launch(page), panel = page.locator(popup)
  const update = (request: number, order: number[], disabled: number[] = []) =>
    page.evaluate(({ request, order, disabled }) => window.menuModalHost.chapters(11, request, order, disabled),
      { request, order, disabled })
  const chapter = (id: number) => panel.getByRole('button', { name: 'Chapter ' + id, exact: true })
  const point = async (id: number) => {
    const box = await chapter(id).boundingBox()
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  }
  const actions = () => page.evaluate(() => window.menuModalHost.actions())
  await page.locator(parent + ' canvas').focus()
  await update(710, [1, 2, 3])
  await point(1); await page.mouse.down()
  try {
    await point(2)
    await expect(chapter(2)).toHaveAttribute('data-drag-target', '')
    // Swap the two rows without a further pointer movement.
    await update(710, [1, 3, 2])
  } finally { await page.mouse.up() }
  await expect(panel).toBeVisible()
  await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
  expect(await actions()).toEqual([])

  await point(1); await page.mouse.down()
  try {
    await point(3)
    await expect(chapter(3)).toHaveAttribute('data-drag-target', '')
    await update(710, [1, 3, 2], [3])
  } finally { await page.mouse.up() }
  expect(await actions()).toEqual([])
  await point(1); await page.mouse.down()
  try {
    await point(2)
    await expect(chapter(2)).toHaveAttribute('data-drag-target', '')
    await update(711, [1, 2, 3])
    await point(3)
    await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
  } finally { await page.mouse.up() }
  expect(await actions()).toEqual([])

  await point(1); await page.mouse.down()
  try {
    await point(2)
    await expect(chapter(2)).toHaveAttribute('data-drag-target', '')
  } finally { await page.mouse.up() }
  await expect(panel).toHaveCount(0)
  expect(await actions()).toEqual([
    { type: 'choose', windowId: 11, id: 132, popup: { windowId: 11, requestId: 711 } },
  ])
  expect(errors).toEqual([])
})

test('a popup appearing beneath a stationary mouse needs a new gesture, and right drag requires tpmRightButton', async ({ page }) => {
  const errors = await launch(page), panel = page.locator(popup)
  const show = (request: number) => page.evaluate(request => window.menuModalHost.chapters(11, request, [1, 2]), request)
  const canvas = page.locator(parent + ' canvas')
  await canvas.focus()
  await show(712)
  const first = panel.getByRole('button', { name: 'Chapter 1' }), second = panel.getByRole('button', { name: 'Chapter 2' })
  const bounds = await first.boundingBox()
  await page.evaluate(() => window.menuModalHost.clearPopup(11))
  const x = bounds!.x + 24, y = bounds!.y + bounds!.height / 2
  expect(await canvas.evaluate((node, p) => document.elementFromPoint(p.x, p.y) === node, { x, y })).toBe(true)
  await page.mouse.move(x, y)
  await page.mouse.down()
  try {
    await show(713)
    expect(await first.evaluate((node, p) => node.contains(document.elementFromPoint(p.x, p.y)), { x, y })).toBe(true)
    await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
  } finally { await page.mouse.up() }
  await expect(first).toBeVisible()
  await page.mouse.down({ button: 'right' })
  try {
    const box = await second.boundingBox()
    await page.mouse.move(box!.x + 24, box!.y + box!.height / 2)
    await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
  } finally { await page.mouse.up({ button: 'right' }) }
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await second.click()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 132, popup: { windowId: 11, requestId: 713 } },
  ])
  expect(errors).toEqual([])
})

test.describe('touch handoff from the game canvas', () => {
  test.use({ hasTouch: true })

  test('a popup appearing under a finger waits for deliberate movement or a separate tap', async ({
    page, browserName,
  }, info) => {
    test.setTimeout(60000)
    const errors = await launch(page), panel = page.locator(popup)
    const canvas = page.locator(parent + ' canvas')
    const chapter = (n: number) => panel.getByRole('button', { name: 'Chapter ' + n, exact: true })
    const actions = () => page.evaluate(() => window.menuModalHost.actions())
    await canvas.focus()
    await page.evaluate(() => window.menuModalHost.chapters(11, 730, [1, 2, 3]))
    const box = (await chapter(1).boundingBox())!
    const start = { x: Math.floor(box.x + 24), y: Math.floor(box.y + box.height / 2), id: 1 }
    await page.evaluate(() => window.menuModalHost.clearPopup(11))
    const observation = await canvas.evaluateHandle(node => {
      if (!(node instanceof HTMLCanvasElement)) throw new Error('Missing canvas')
      node.style.touchAction = 'none'
      const events: unknown[] = []
      let request = 730
      node.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'touch' || !event.isPrimary) return
        event.preventDefault()
        node.setPointerCapture(event.pointerId)
        node.dataset.contact = String(event.pointerId)
        window.menuModalHost.chapters(11, ++request, [1, 2, 3])
      })
      for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'click'])
        window.addEventListener(name, event => {
          if (!event.isTrusted || !(event instanceof MouseEvent)) return
          const hit = document.elementFromPoint(event.clientX, event.clientY)
          events.push({ name, id: event instanceof PointerEvent ? event.pointerId : undefined, canvas: event.target === node,
            hit: hit?.closest('button')?.textContent, request, x: event.clientX, y: event.clientY })
        }, true)
      return events
    })
    const driver = browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined
    let held = false
    try {
      expect(await canvas.evaluate((node, p) => document.elementFromPoint(p.x, p.y) === node, start)).toBe(true)
      await page.touchscreen.tap(start.x, start.y)
      await expect(chapter(1)).toBeVisible()
      expect(await chapter(1).evaluate((node, p) => node.contains(document.elementFromPoint(p.x, p.y)), start)).toBe(true)
      expect(await actions()).toEqual([])
      if (driver) {
        for (const mode of ['disabled', 'reordered', 'replaced', 'cancelled', 'transfer', 'second', 'scroll']) {
          await page.evaluate(() => window.menuModalHost.clearPopup(11))
          await driver.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
          held = true
          await expect(chapter(3)).toBeVisible()
          const request = Number(await page.locator(overlay).getAttribute('data-request-id'))
          const box = (await chapter(3).boundingBox())!
          const at = { x: start.x, y: Math.floor(box.y + box.height / 2), id: 1 }
          await driver.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at] })
          await expect(chapter(3)).toHaveAttribute('data-drag-target', '')
          if (mode === 'disabled') {
            await page.evaluate(r => window.menuModalHost.chapters(11, r, [1, 2, 3], [3]), request)
            await expect(chapter(3)).toBeDisabled()
          } else if (mode === 'reordered') {
            await page.evaluate(r => window.menuModalHost.chapters(11, r, [1, 3, 2]), request)
            expect(await chapter(2).evaluate((node, p) => node.contains(document.elementFromPoint(p.x, p.y)), at)).toBe(true)
          } else if (mode === 'replaced') {
            await page.evaluate(() => window.menuModalHost.chapters(11, 990, [4, 5, 6]))
            await driver.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...at, y: at.y - 30 }] })
            await expect(chapter(5)).toBeVisible()
          } else if (mode === 'transfer') {
            await canvas.evaluate(node => {
              if (node instanceof HTMLCanvasElement) node.parentElement!.setPointerCapture(Number(node.dataset.contact))
            })
            await driver.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...at, x: at.x + 20 }] })
            await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
          } else if (mode === 'second') {
            await driver.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at,
              { ...at, id: 2, x: at.x + 20 }] })
            await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
          } else if (mode === 'scroll') {
            await page.evaluate(r => window.menuModalHost.chapters(11, r, Array.from({ length: 48 }, (_, i) => i + 1)), request)
            const list = (await panel.boundingBox())!
            await driver.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [
              { ...at, y: Math.floor(list.y + list.height - 5) },
            ] })
            await expect(panel).toHaveAttribute('data-drag-scrolled', '')
            await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
          }
          await driver.send('Input.dispatchTouchEvent', {
            type: mode === 'cancelled' || mode === 'second' ? 'touchCancel' : 'touchEnd', touchPoints: [],
          })
          held = false
          await expect(panel).toBeVisible()
          await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
          await expect(panel).not.toHaveAttribute('data-drag-scrolled', '')
          expect(await actions(), mode).toEqual([])
        }
      }
      const request = Number(await page.locator(overlay).getAttribute('data-request-id'))
      await chapter(2).tap()
      await expect(panel).toHaveCount(0)
      expect(await actions()).toEqual([{ type: 'choose', windowId: 11, id: 132, popup: { windowId: 11, requestId: request } }])
      expect(errors).toEqual([])
    } finally {
      if (held) await driver!.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
      await driver?.detach()
      await info.attach('popup-touch', { contentType: 'application/json', body: JSON.stringify(await observation.jsonValue()) })
      await observation.dispose()
    }
  })
})

test('a held popup scrolls a long chapter list without choosing newly revealed rows under a stationary pointer', async ({ page }, info) => {
  await page.setViewportSize({ width: 960, height: 480 })
  const errors = await launch(page), panel = page.locator(popup)
  const observation = await page.evaluateHandle(() => {
    const events: unknown[] = []
    let x = 0, y = 0
    for (const type of ['pointermove', 'pointercancel', 'mousedown', 'mousemove', 'mouseup', 'dragstart', 'scroll', 'blur'])
      window.addEventListener(type, event => {
        if (events.length >= 240 || !event.isTrusted) return
        const list = document.querySelector<HTMLElement>('.game-menu-popup')
        if (!list) return
        if (event instanceof MouseEvent) { x = event.clientX; y = event.clientY }
        const hit = document.elementFromPoint(x, y), bounds = list.getBoundingClientRect()
        const inner = document.elementFromPoint(x, y + (y < bounds.top + 16 ? 16 : -16))
        events.push({ type, at: performance.now(), x, y, buttons: event instanceof MouseEvent ? event.buttons : null,
          hit: hit?.tagName, command: hit?.closest('button')?.textContent, inside: list.contains(hit),
          inner: inner?.tagName, innerInside: list.contains(inner), viewport: [innerWidth, innerHeight],
          client: [document.documentElement.clientWidth, document.documentElement.clientHeight],
          target: list.querySelector('[data-drag-target]')?.textContent, top: bounds.top, bottom: bounds.bottom,
          scrollTop: list.scrollTop, maximum: list.scrollHeight - list.clientHeight })
      }, true)
    return events
  })
  const show = (id: number) => page.evaluate(id =>
    window.menuModalHost.chapters(11, id, Array.from({ length: 32 }, (_, i) => i + 1)), id)
  const chapter = (id: number) => panel.getByRole('button', { name: 'Chapter ' + id, exact: true })
  const hold = async () => {
    const first = await chapter(1).boundingBox()
    await page.mouse.move(first!.x + 24, first!.y + first!.height / 2)
    await page.mouse.down()
  }
  const scroll = async (up = false) => {
    const frame = await panel.boundingBox()
    await page.mouse.move(frame!.x + 24, frame!.y + (up ? 10 : frame!.height - 10))
    try {
      await expect.poll(() => panel.evaluate((node, up) => up ? node.scrollTop < 1 :
        node.scrollTop > 0 && node.scrollHeight - node.clientHeight - node.scrollTop < 1, up)).toBe(true)
      await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
      await expect(panel).toHaveAttribute('data-drag-scrolled', '')
    } catch (error) {
      await info.attach('chapter-drag-events', { contentType: 'application/json', body: JSON.stringify(await observation.jsonValue()) })
      throw error
    }
  }
  await page.locator(parent + ' canvas').focus()
  await show(714)
  await hold()
  try { await scroll() } finally { await page.mouse.up() }
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await expect(chapter(32)).toBeInViewport({ ratio: 0.95 })
  // Drag back to the top without moving onto a row after scrolling.
  const end = await chapter(32).boundingBox()
  await page.mouse.move(end!.x + 24, end!.y + end!.height / 2)
  await page.mouse.down()
  try { await scroll(true) } finally { await page.mouse.up() }
  await expect(chapter(1)).toBeInViewport({ ratio: .95 })
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await show(715)
  await hold()
  try {
    await scroll()
    const last = await chapter(32).boundingBox()
    await page.mouse.move(last!.x + 30, last!.y + last!.height / 2)
    await expect(chapter(32)).toHaveAttribute('data-drag-target', '')
  } finally { await page.mouse.up() }
  await expect(panel).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 162, popup: { windowId: 11, requestId: 715 } },
  ])
  await info.attach('chapter-drag-events', { contentType: 'application/json', body: JSON.stringify(await observation.jsonValue()) })
  await observation.dispose()
  expect(errors).toEqual([])
})

test('a root hit at a submenu edge can scroll only that list and cannot bypass another surface', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 })
  const errors = await launch(page), panel = page.locator(popup)
  await page.locator(parent + ' canvas').focus()
  await page.evaluate(() => {
    window.menuModalHost.cascades(11, 32, 32)
    window.menuModalHost.popup(11, 718, { x: -999, y: -999, flags: 2 })
  })
  await page.keyboard.press('ArrowRight')
  const list = panel.locator('details[open] > .game-menu-group')
  const first = list.getByRole('button', { name: 'Section 1', exact: true })
  const last = list.getByRole('button', { name: 'Section 32', exact: true })
  await expect(first).toBeInViewport()
  const edge = await list.evaluate(node => {
    const rect = node.getBoundingClientRect()
    const cover = document.createElement('div')
    cover.id = 'overlapping-control'
    cover.style.cssText = 'position:fixed;z-index:1000;height:14px;left:' + rect.left +
      'px;top:' + (rect.bottom - 14) + 'px;width:' + rect.width + 'px'
    document.body.append(cover)
    // Reproduce the root-only hit observed in Firefox while retaining real
    // mouse gestures, scroll positions, surrounding controls and hit tests.
    const hit = document.elementFromPoint.bind(document)
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value(x: number, y: number) {
      const target = hit(x, y)
      if (node.contains(target) && y >= rect.bottom - 14 && y < rect.bottom) return document.documentElement
      return target
    } })
    return { x: Math.floor(rect.left + 30), y: Math.floor(rect.bottom - 10) }
  })
  await first.hover()
  await page.mouse.down({ button: 'right' })
  try {
    await expect(first).toHaveAttribute('data-drag-target', '')
    await page.mouse.move(edge.x, edge.y)
    await expect(first).not.toHaveAttribute('data-drag-target', '')
    const covered = await list.evaluate(async (node, p) => {
      const target = document.elementFromPoint(p.x, p.y)
      await new Promise(resolve => setTimeout(resolve, 450))
      return { target: target?.id, top: node.scrollTop }
    }, edge)
    expect(covered).toEqual({ target: 'overlapping-control', top: 0 })
    await page.locator('#overlapping-control').evaluate(node => node.remove())
    await page.mouse.move(edge.x + 2, edge.y)
    expect(await page.evaluate(p => document.elementFromPoint(p.x + 2, p.y) === document.documentElement, edge)).toBe(true)
    await expect.poll(() => list.evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop)).toBeLessThan(1)
    expect(await panel.evaluate(node => node.scrollTop)).toBe(0)
    await expect(panel).toHaveAttribute('data-drag-scrolled', '')
    await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
    await expect(last).toBeInViewport({ ratio: .95 })
  } finally {
    await page.mouse.up({ button: 'right' })
    await page.evaluate(() => Reflect.deleteProperty(document, 'elementFromPoint'))
  }
  await expect(panel).not.toHaveAttribute('data-drag-scrolled', '')
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await last.click({ button: 'right' })
  await expect(panel).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 342, popup: { windowId: 11, requestId: 718 } },
  ])
  expect(errors).toEqual([])
})

test('wheel input at the last section stays in the open submenu and leaves the game page in place', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 480 })
  const errors = await launch(page), panel = page.locator(popup)
  await page.locator(parent + ' canvas').focus()
  await page.evaluate(() => {
    window.scrollTo(0, 0)
    window.menuModalHost.cascades(11, 32, 32)
    window.menuModalHost.popup(11, 719, { x: -999, y: -999, flags: 0 })
  })
  await page.keyboard.press('ArrowRight')
  const list = panel.locator('details[open] > .game-menu-group')
  const state = await list.evaluateHandle(node => {
    const group = node.closest<HTMLElement>('.game-menu-popup')!, page = document.scrollingElement!
    const data = { down: 0, up: 0, pageMoved: false, parentMoved: false,
      parentRange: group.scrollHeight - group.clientHeight, pageRange: page.scrollHeight - page.clientHeight }
    node.addEventListener('wheel', event => {
      if (event.isTrusted && event instanceof WheelEvent) {
        if (event.deltaY > 0) data.down++
        if (event.deltaY < 0) data.up++
      }
    }, { passive: true })
    window.addEventListener('scroll', () => { if (page.scrollTop) data.pageMoved = true })
    group.addEventListener('scroll', () => { if (group.scrollTop) data.parentMoved = true })
    node.scrollTop = node.scrollHeight
    return data
  })
  expect((await state.jsonValue()).pageRange).toBeGreaterThan(0)
  expect((await state.jsonValue()).parentRange).toBeGreaterThan(0)
  const bottom = await list.evaluate(node => node.scrollTop)
  expect(bottom).toBeGreaterThan(100)
  const box = await list.boundingBox()
  await page.mouse.move(box!.x + 28, box!.y + box!.height / 2)
  await page.mouse.wheel(0, 400)
  await expect.poll(async () => (await state.jsonValue()).down).toBeGreaterThan(0)
  await page.mouse.wheel(0, -200)
  await expect.poll(() => list.evaluate(node => node.scrollTop)).toBeLessThan(bottom - 10)
  expect(await state.jsonValue()).toMatchObject({ pageMoved: false, parentMoved: false })
  expect((await state.jsonValue()).up).toBeGreaterThan(0)
  await state.dispose()
  await page.keyboard.press('End')
  const last = list.getByRole('button', { name: 'Section 32', exact: true })
  await expect(last).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(panel).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 342, popup: { windowId: 11, requestId: 719 } },
  ])
  expect(errors).toEqual([])
})

test('capture cannot confirm a pressed chapter after another control covers it', async ({ page }) => {
  const errors = await launch(page), panel = page.locator(popup)
  await page.locator(parent + ' canvas').focus()
  await page.evaluate(() => window.menuModalHost.chapters(11, 720, [1, 2, 3]))
  const chapter = panel.getByRole('button', { name: 'Chapter 2', exact: true })
  await chapter.evaluate(node => {
    node.addEventListener('pointerdown', event => {
      if (event instanceof PointerEvent) node.setPointerCapture(event.pointerId)
    }, { once: true })
    node.addEventListener('gotpointercapture', () => node.setAttribute('data-captured', ''), { once: true })
  })
  await chapter.hover()
  await page.mouse.down()
  try {
    const box = await chapter.boundingBox()
    const point = { x: Math.floor(box!.x + 26), y: Math.floor(box!.y + box!.height / 2) }
    await page.mouse.move(point.x, point.y)
    await expect(chapter).toHaveAttribute('data-captured', '')
    await expect(chapter).toHaveAttribute('data-drag-target', '')
    expect(await page.evaluate(p => {
      const cover = document.createElement('div')
      cover.id = 'cover-chapter'
      cover.style.cssText = 'position:fixed;inset:0;z-index:1000'
      document.body.append(cover)
      return document.elementFromPoint(p.x, p.y) === cover
    }, point)).toBe(true)
  } finally { await page.mouse.up() }
  await page.locator('#cover-chapter').evaluate(node => node.remove())
  await expect(chapter).toBeVisible()
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await chapter.click()
  await expect(panel).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 132, popup: { windowId: 11, requestId: 720 } },
  ])
  expect(errors).toEqual([])
})

test('a held chapter button scrolled away and back needs a fresh gesture before a native click', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 480 })
  const errors = await launch(page), panel = page.locator(popup)
  await page.locator(parent + ' canvas').focus()
  await page.evaluate(() => window.menuModalHost.chapters(11, 717, Array.from({ length: 32 }, (_, i) => i + 1)))
  const second = panel.getByRole('button', { name: 'Chapter 2', exact: true })
  await second.hover()
  await page.mouse.down()
  try {
    await expect(second).toHaveAttribute('data-drag-target', '')
    await page.mouse.wheel(0, 900)
    await expect.poll(() => panel.evaluate(el => el.scrollTop)).toBeGreaterThan(100)
    await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
    await expect(panel).toHaveAttribute('data-drag-scrolled', '')
    await page.mouse.wheel(0, -1200)
    await expect.poll(() => panel.evaluate(el => el.scrollTop)).toBe(0)
    await expect(second).toBeInViewport({ ratio: .95 })
    await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
    await expect(panel).toHaveAttribute('data-drag-scrolled', '')
  } finally { await page.mouse.up() }
  await expect(panel).toBeVisible()
  await expect(panel).not.toHaveAttribute('data-drag-scrolled', '')
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
  await second.click()
  await expect(panel).toHaveCount(0)
  expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
    { type: 'choose', windowId: 11, id: 132, popup: { windowId: 11, requestId: 717 } },
  ])
  expect(errors).toEqual([])
})

for (const button of ['left', 'right'] as const) {
  test(`${button} drag from the heading enters two popup levels, then selects once`, async ({ page }) => {
    const errors = await launch(page), menu = page.locator(popup)
    await page.locator(parent + ' canvas').focus()
    await page.evaluate(button => {
      window.menuModalHost.cascades(11)
      window.menuModalHost.popup(11, 716, { x: -1000, y: -1000, flags: button === 'right' ? 2 : 0 })
    }, button)
    const heading = menu.locator('summary', { hasText: 'Text speed' })
    const bounds = await heading.boundingBox()
    await page.mouse.move(bounds!.x + 18, bounds!.y + bounds!.height / 2)
    await page.mouse.down({ button })
    try {
      await page.mouse.move(bounds!.x + 38, bounds!.y + bounds!.height / 2)
      const more = menu.locator('summary', { hasText: 'More speeds' })
      await expect(more).toBeVisible()
      const next = await more.boundingBox()
      await page.mouse.move(next!.x + 18, next!.y + next!.height / 2)
      const slow = menu.getByRole('button', { name: 'Slow' })
      await expect(slow).toBeVisible()
      const last = await slow.boundingBox()
      await page.mouse.move(last!.x + 18, last!.y + last!.height / 2)
      await expect(slow).toHaveAttribute('data-drag-target', '')
      expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([])
    } finally { await page.mouse.up({ button }) }
    await expect(menu).toHaveCount(0)
    expect(await page.evaluate(() => window.menuModalHost.actions())).toEqual([
      { type: 'choose', id: 117, windowId: 11, popup: { windowId: 11, requestId: 716 } },
    ])
    expect(errors).toEqual([])
  })
}
