import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test, type Locator } from '@playwright/test'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { menuAccessConfigSource, menuAccessGameSource, menuAccessStory } from '../helpers/kag-menu-access.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: keyboard menus open stock KAG history, save/load a chapter and return to its title`, async ({ page }, info) => {
    test.setTimeout(180000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = [],
      { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 }),
      canvas = page.locator('#stage canvas[data-window-id]'), menu = page.locator('#game-menus'),
      keyboard = page.locator('#stage textarea.game-text-input'),
      original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url))
    let readingKeyHeld = false, returnShortcutHeld = false
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const escapeTrace = await page.evaluateHandle(() => {
      const keys: { id: string | null; repeat: boolean; shift: boolean; focused: boolean }[] = []
      const packets: { windowId: number; keyboardInputRevision?: number }[] = []
      window.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !(event.target instanceof Element)) return
        keys.push({ id: event.target.closest('.game-window')?.getAttribute('data-window-id') ?? null,
          repeat: event.repeat, shift: event.shiftKey, focused: event.target === document.activeElement })
      }, true)
      Worker.prototype.postMessage = new Proxy(Worker.prototype.postMessage, {
        apply(target, receiver: Worker, args) {
          const result = Reflect.apply(target, receiver, args), data = args[0], list = data?.argumentList
          if (data?.type === 'APPLY' && list?.[0]?.value === 'input') {
            const packet = list[1]?.value
            if (packet?.type === 'keyDown' && packet.key === 27)
              packets.push({ windowId: packet.windowId, keyboardInputRevision: packet.keyboardInputRevision })
          }
          return result
        },
      })
      return { keys, packets }
    })
    const ready = async () => {
      await expect(page.getByText('keyboard-game-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      const fullscreen = page.locator('.leave-fullscreen'); if (await fullscreen.isVisible()) await fullscreen.click()
      await expect(canvas).toHaveCount(1); await expect(canvas).toHaveAttribute('width', '640')
      await expect(canvas).toHaveAttribute('height', '480')
      await expect(menu.locator(':scope > .game-menu-group > button').filter({ hasText: /^Popup$/ })).toBeVisible()
      await expect(menu.locator(':scope > .game-menu-group > details > summary').filter({ hasText: /^Access$/ })).toBeVisible()
      const row = await menu.evaluate((element) => [...element.querySelectorAll(':scope > .game-menu-group > button, :scope > .game-menu-group > details > summary')]
        .map((item) => ({ caption: item.textContent, tag: item.tagName, height: item.getBoundingClientRect().height,
          font: getComputedStyle(item).font, padding: getComputedStyle(item).padding, border: getComputedStyle(item).borderWidth })))
      observations.push({ menuRow: row })
      const leaf = row.find((item) => item.tag === 'BUTTON'), heading = row.find((item) => item.tag === 'SUMMARY')
      expect(leaf).toBeDefined(); expect(heading).toBeDefined()
      expect(leaf!.height).toBe(heading!.height); expect(leaf!.font).toBe(heading!.font)
      expect(leaf!.padding).toBe(heading!.padding); expect(leaf!.border).toBe(heading!.border)
      expect(await read('keyboardOptionState()')).toBe('1|1|1|1|1|1|0|0')
    }
    const state = async (progress: number, label: string, links: number, actions: string) => {
      await expect.poll(() => read('keyboardGameState()'), { timeout: 15000 }).toBe(`${progress}|${label}|${links}|0|0|${actions}`)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    }
    const bookmarkState = async (saved: boolean) => {
      expect(await read('[kag.dataName,int(kag.saveThumbnail),int(kag.restoreMenu.children[0].orgEnabled),' +
        'int(kag.restoreMenu.children[0].enabled)].join("|")')).toBe(`keyboard|0|${saved ? '1|1' : '0|0'}`)
      if (saved) {
        expect(await read('kag.getBookMarkPageName(0)')).toBe('Keyboard chapter')
        expect(await read('int(kag.scflags.bookMarkNames===kag.bookMarkNames)')).toBe('1')
      }
    }
    const focusGame = async () => {
      // The story is stopped at a choice. This blank interior point has no
      // link; it restores actual player focus without advancing the scenario.
      await canvas.scrollIntoViewIfNeeded(); const box = await canvas.boundingBox(); expect(box).not.toBeNull()
      await canvas.click({ position: { x: 620 * box!.width / 640, y: 460 * box!.height / 480 } })
      await expect(keyboard).toBeFocused()
    }
    const openMenu = async (caption: string, menuKey: 'F10' | 'Alt' = 'F10') => {
      await focusGame(); await page.keyboard.press(menuKey)
      const top = menu.locator(':scope > .game-menu-group > details > summary[aria-disabled="false"]'), names = await top.allTextContents()
      const index = names.indexOf(caption); expect(index).toBeGreaterThanOrEqual(0)
      await expect(top.first()).toBeFocused()
      for (let i = 0; i < index; i++) await page.keyboard.press('ArrowRight')
      await expect(top.nth(index)).toBeFocused(); await page.keyboard.press('ArrowDown')
      const group = top.nth(index).locator('..')
      await expect(group).toHaveAttribute('open', '')
      observations.push({ keyboardMenu: caption, keys: [menuKey, ...Array(index).fill('ArrowRight'), 'ArrowDown'] })
      return group
    }
    const confirm = async (yes: boolean, held = false) => {
      const dialog = page.locator('.game-window[aria-label="Confirm"]'), surface = dialog.locator('canvas'),
        owner = page.locator('.game-window').filter({ has: menu })
      await expect(dialog).toHaveCount(1); await expect(owner).toHaveAttribute('data-blocked', 'true')
      const id = await dialog.getAttribute('data-window-id')
      // No VM observation is submitted while the original showModal is active.
      if (!yes) {
        // The player has to focus the native dialog. Locator.press on the
        // canvas would move focus itself, including a second textarea blur.
        await expect(dialog).toHaveAttribute('data-active', 'true')
        await expect(dialog.locator('.game-text-input')).toBeFocused()
        if (held) {
          await page.keyboard.up('Shift')
          await page.keyboard.down('Escape')
          await page.keyboard.up('Escape')
          returnShortcutHeld = false
          const repeated = await escapeTrace.jsonValue()
          expect(repeated.keys.at(-1)).toEqual({ id, repeat: true, shift: false, focused: true })
          await expect(dialog.locator('.game-text-input')).toBeFocused()
        }
        await page.keyboard.press('Escape')
      } else {
        await expect.poll(() => surface.evaluate((element) => {
          const c = element as HTMLCanvasElement, content = c.parentElement!
          return c.width > 0 && c.height > 0 && c.width === Math.round(parseFloat(content.style.width)) &&
            c.height === Math.round(parseFloat(content.style.height))
        })).toBe(true)
        const size = await surface.evaluate((element) => ({ width: (element as HTMLCanvasElement).width, height: (element as HTMLCanvasElement).height })),
          zoom = (await dialog.getAttribute('data-zoom'))!.split('/').map(Number),
          width = Math.round(size.width * zoom[1]! / zoom[0]!), height = Math.round(size.height * zoom[1]! / zoom[0]!)
        expect(width).toBeGreaterThanOrEqual(200); expect(height).toBeGreaterThan(60)
        await surface.scrollIntoViewIfNeeded(); const box = await surface.boundingBox(); expect(box).not.toBeNull()
        // Unchanged YesNoDialog: Yes=(floor((w-150)/2), th+35), 70x25;
        // its window height is 2*th+60.
        const x = Math.floor((width - 150) / 2) + 35, y = (height - 60) / 2 + 47.5
        await surface.click({ position: { x: x * box!.width / width, y: y * box!.height / height } })
      }
      await expect(dialog).toHaveCount(0); await expect(owner).toHaveAttribute('data-blocked', 'false')
      if (!yes) {
        const trace = await escapeTrace.jsonValue()
        expect(trace.keys.at(-1)).toEqual({ id, repeat: false, shift: false, focused: true })
        expect(trace.packets.filter(packet => packet.windowId === Number(id))).toHaveLength(1)
      }
      observations.push({ originalConfirmation: yes ? 'Yes' : 'Escape/No' })
    }
    const bookmarkMenu = async (caption: 'Save' | 'Load') => {
      const group = await openMenu(caption, 'Alt'), first = group.locator(':scope > .game-menu-group > button').first()
      await expect(first).toBeEnabled(); await expect(first).toBeFocused()
      await page.keyboard.press('Enter'); await confirm(true)
    }
    const backup = async (name: string) => {
      await page.locator('#save-format').selectOption('backup')
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('#export-saves').click()])
      expect(await download.failure()).toBeNull(); const path = await download.path(); expect(path).not.toBeNull()
      const bytes = await readFile(path!), data = JSON.parse(bytes.toString()) as { files: { path: string; base64: string }[] },
        found = data.files.find((entry) => entry.path === 'savedata/keyboard0.kdt')
      expect(found).toBeDefined(); const slot = Buffer.from(found!.base64, 'base64')
      expect(slot.toString('utf16le')).toContain('keyboardProgress'); expect(slot.toString('utf16le')).toContain('*checkpoint')
      const metadata = data.files.find((entry) => entry.path === 'savedata/keyboardsc.ksd')
      expect(metadata).toBeDefined()
      expect(Buffer.from(metadata!.base64, 'base64').toString('utf16le')).toContain('Keyboard chapter')
      expect(data.files.some((entry) => /^savedata\/datas[cu]\.ksd$/.test(entry.path))).toBe(false)
      if (binary) {
        const compiled = data.files.find((entry) => entry.path === 'savedata/keyboard-game.cjs')
        expect(compiled).toBeDefined(); expect(Buffer.from(compiled!.base64, 'base64').toString('ascii', 0, 4)).toBe('TJS2')
      }
      await info.attach(name, { body: bytes, contentType: 'application/json' }); return slot
    }
    try {
      expect(createHash('sha256').update(original).digest('hex')).toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
      const wide = (value: string) => Buffer.from('\ufeff' + value, 'utf16le')
      await page.locator('#files').setInputFiles([
        { name: 'kag3_template.xp3', mimeType: 'application/octet-stream', buffer: original },
        { name: 'first.ks', mimeType: 'text/plain', buffer: wide(menuAccessStory) },
        { name: 'Override2.tjs', mimeType: 'text/plain', buffer: wide(menuAccessConfigSource) },
        { name: 'keyboard-game.tjs', mimeType: 'text/plain', buffer: wide(menuAccessGameSource) },
        { name: 'AfterInit2.tjs', mimeType: 'text/plain', buffer: wide(binary
          ? 'Scripts.compileStorage("keyboard-game.tjs","savedata/keyboard-game.cjs",false,true,false);Scripts.execStorage("savedata/keyboard-game.cjs");'
          : 'Scripts.execStorage("keyboard-game.tjs");') },
      ])
      await ready(); await state(0, '*title', 1, '')
      await bookmarkState(false)
      expect(await read('keyboardHint.shortcut')).toBe('Shift+F7')
      // Stock WindowForm owns these shortcuts independently of KAG captions.
      // Both support panels already exist; exercise only their normal visibility.
      await page.locator('#toggle-controller').click(); await page.locator('#hide-console').click()
      await expect(page.locator('#debug-controller')).toBeHidden(); await expect(page.locator('#debug-console')).toBeHidden()
      await focusGame(); await page.keyboard.press('Shift+F4')
      await expect(page.locator('#debug-console')).toBeVisible()
      await expect(keyboard).toBeFocused(); await page.keyboard.press('Shift+F1')
      await expect(page.locator('#debug-controller')).toBeVisible()
      expect(await read('keyboardSystemKeys')).toBe('0')
      await page.locator('#expression').fill('host text remains unchanged')
      await page.locator('#expression').press('Alt+z')
      await expect(page.locator('#expression')).toHaveValue('host text remains unchanged')
      await expect(menu.locator('details[open]')).toHaveCount(0)
      await focusGame()
      // Actual explicit shortcut has priority over access-key navigation.
      await page.keyboard.press('Shift+F6'); await expect(page.getByText('keyboard-actions:O', { exact: true })).toBeVisible()
      await expect(keyboard).toBeFocused()
      await page.keyboard.press('Control+Alt+z'); await expect(menu.locator('details[open]')).toHaveCount(0)
      const composing = await keyboard.evaluate((element) => {
        const event = new KeyboardEvent('keydown', { key: 'z', altKey: true, isComposing: true, bubbles: true, cancelable: true })
        element.dispatchEvent(event); return event.defaultPrevented
      })
      expect(composing).toBe(false); await expect(menu.locator('details[open]')).toHaveCount(0)
      // Even without KeyboardEvent.isComposing, the active editor owns
      // conversion keys until compositionend. Shift+F6 worked just above.
      const shortcutDuringEdit = await keyboard.evaluate(element => {
        element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
        const key = { key: 'F6', code: 'F6', shiftKey: true, bubbles: true, cancelable: true }
        const allowed = element.dispatchEvent(new KeyboardEvent('keydown', key))
        element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }))
        element.dispatchEvent(new KeyboardEvent('keyup', key))
        return allowed
      })
      expect(shortcutDuringEdit).toBe(true)
      await expect(keyboard).toBeFocused()
      await page.keyboard.press('Alt+z')
      const access = menu.locator('details').filter({ has: page.locator('summary', { hasText: /^Access$/ }) })
      await expect(access).toHaveAttribute('open', '')
      await expect(access.getByRole('button', { name: /Once/ })).toBeFocused()
      await expect(access.getByRole('button', { name: /Once/ })).toHaveAttribute('aria-pressed', 'true')
      await expect(access.getByRole('button', { name: 'Disabled', exact: true })).toBeDisabled()
      await expect(access.getByRole('button', { name: 'Hidden', exact: true })).toHaveCount(0)
      await expect(access.getByRole('button', { name: /Chapter key/ }).locator('kbd')).toHaveText('Shift+F7')
      await page.keyboard.press('d'); await expect(access.getByRole('button', { name: 'First', exact: true })).toBeFocused()
      await page.keyboard.press('d'); await expect(access.getByRole('button', { name: 'Second', exact: true })).toBeFocused()
      await expect(page.getByText('keyboard-actions:O', { exact: true })).toHaveCount(1)
      await page.keyboard.press('Enter'); await expect(page.getByText('keyboard-actions:O2', { exact: true })).toBeVisible()
      await expect(keyboard).toBeFocused()
      await page.keyboard.press('Alt+z'); await page.keyboard.press('ArrowDown')
      await expect(access.getByRole('button', { name: 'First', exact: true })).toBeFocused()
      await page.keyboard.press('Escape'); await expect(access.locator(':scope > summary')).toBeFocused()
      await page.keyboard.press('Escape'); await expect(keyboard).toBeFocused()
      await page.keyboard.press('Alt+p')
      const popup = page.locator('.game-menu-popup')
      await expect(popup).toBeVisible(); await expect(popup.getByRole('button', { name: /Once/ })).toBeFocused()
      await page.keyboard.press('ArrowDown'); await expect(popup.getByRole('button', { name: 'First', exact: true })).toBeFocused()
      await page.keyboard.press('d'); await expect(popup.getByRole('button', { name: 'Second', exact: true })).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(popup).toHaveCount(0); await expect(page.getByText('keyboard-popup-closed', { exact: true })).toBeVisible()
      await expect(page.getByText('keyboard-actions:O22', { exact: true })).toBeVisible(); await expect(keyboard).toBeFocused()
      // The first real key is an explicitly registered menu shortcut. Its
      // handler clears shortcut while preserving the caption's tab hint.
      await page.keyboard.press('Shift+F7')
      await expect(page.getByText('keyboard-hint:1', { exact: true })).toBeVisible()
      await state(0, '*title', 1, 'O22')
      expect(await read('keyboardShortcutState()')).toBe('1|0||Chapter key\tShift+F7')
      await focusGame(); await page.keyboard.press('Alt+z')
      await expect(access.getByRole('button', { name: /Chapter key/ }).locator('kbd')).toHaveText('Shift+F7')
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
      await expect(keyboard).toBeFocused()
      // With the shortcut disabled, this same physical key must reach the
      // game's Window handler and enter the real KAG chapter, not the menu.
      await page.keyboard.press('Shift+F7'); await state(7, '*checkpoint', 2, 'O22')
      expect(await read('keyboardShortcutState()')).toBe('1|1||Chapter key\tShift+F7')
      await focusGame(); await page.keyboard.press('Control+Semicolon')
      await expect.poll(() => read('int(kag.historyLayer.visible)'), { timeout: 15000 }).toBe('1')
      await canvas.press('Escape'); await state(7, '*checkpoint', 2, 'O22')
      await openMenu('System'); await page.keyboard.press('l')
      await expect(keyboard).toBeFocused()
      await expect.poll(() => read('int(kag.historyLayer.visible)'), { timeout: 15000 }).toBe('1')
      await info.attach('original-history', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await canvas.press('Escape'); await state(7, '*checkpoint', 2, 'O22')
      await bookmarkMenu('Save'); await state(7, '*checkpoint', 2, 'O22')
      await bookmarkState(true)
      expect(await read('keyboardSaved()')).toBe('7|*checkpoint'); const saved = await backup('keyboard-saved.json')
      await clickLink(0, '*change'); await state(99, '*checkpoint', 2, 'O22')
      // Use the unchanged KAG Text/Text Speed cascade to reach the adjacent
      // Load menu. No command is selected until the actual stored slot.
      const textMenu = await openMenu('Text'), speedHeading = textMenu.locator('summary').filter({ hasText: /^Text Speed$/ }),
        speed = speedHeading.locator('..'), instant = speed.getByRole('button', { name: 'Instant', exact: true }),
        loadMenu = menu.locator(':scope > .game-menu-group > details').filter({ has: page.locator('summary', { hasText: /^Load$/ }) })
      await expect(speedHeading).toBeFocused(); await page.keyboard.press('ArrowRight')
      await expect(instant).toBeFocused(); await expect(speed).toHaveAttribute('open', '')
      await page.keyboard.press('ArrowLeft'); await expect(speedHeading).toBeFocused()
      await expect(speed).not.toHaveAttribute('open', '')
      await page.keyboard.press('ArrowRight'); await expect(instant).toBeFocused()
      await page.keyboard.press('ArrowRight')
      await expect(textMenu).not.toHaveAttribute('open', ''); await expect(speed).not.toHaveAttribute('open', '')
      await expect(loadMenu).toHaveAttribute('open', '')
      await expect(loadMenu.locator(':scope > .game-menu-group > button').first()).toBeFocused()
      await page.keyboard.press('ArrowLeft'); await expect(speedHeading).toBeFocused()
      await expect(textMenu).toHaveAttribute('open', ''); await expect(speed).not.toHaveAttribute('open', '')
      await page.keyboard.press('ArrowRight'); await expect(instant).toBeFocused()
      await page.keyboard.press('ArrowRight')
      await expect(loadMenu.locator(':scope > .game-menu-group > button').first()).toBeFocused()
      await page.keyboard.press('Enter'); await confirm(true); await state(7, '*checkpoint', 2, 'O22')
      // Restart keeps the application log. Preserve this completed playthrough,
      // then remove its ready marker before waiting for the new game's menus.
      await info.attach('keyboard-before-restart-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      await page.locator('#clear-log').click()
      await expect(page.getByText('keyboard-game-ready', { exact: true })).toHaveCount(0)
      await page.locator('#restart').click(); await ready(); await state(0, '*title', 1, '')
      await bookmarkState(true)
      expect((await backup('keyboard-restarted.json')).equals(saved)).toBe(true)
      await bookmarkMenu('Load'); await state(7, '*checkpoint', 2, '')
      await clickLink(1, '*continue')
      await expect.poll(() => read('kag.currentLabel+"|"+kag.historyLayer.currentLine+"|"+int(kag.clickWaiting)'), { timeout: 15000 }).toBe('*continue|CONTINUE 7|1')
      // checkProceedingKey consults the live key state when its queued event
      // runs. Keep one real press held without console focus changes.
      await canvas.focus(); await expect(keyboard).toBeFocused()
      readingKeyHeld = true
      await page.keyboard.press('Enter', { delay: 200 })
      readingKeyHeld = false
      await state(7, '*checkpoint', 2, '')
      expect(await read('int(System.getKeyState(VK_RETURN))')).toBe('0')
      // A documented native shortcut uses Esc, while the DOM reports Escape.
      // It opens the original KAG confirmation only when no menu loop owns Esc.
      const system = await openMenu('System')
      await page.keyboard.press('Shift+Escape')
      await expect(system).not.toHaveAttribute('open', '')
      await expect(page.locator('.game-window[aria-label="Confirm"]')).toHaveCount(0)
      await page.keyboard.press('Escape'); await expect(keyboard).toBeFocused()
      await state(7, '*checkpoint', 2, '')
      await openMenu('System'); await page.keyboard.press('r'); await confirm(false)
      await state(7, '*checkpoint', 2, '')
      await focusGame(); await page.keyboard.press('Shift+Escape'); await confirm(false)
      await state(7, '*checkpoint', 2, '')
      await focusGame()
      await page.keyboard.down('Shift')
      returnShortcutHeld = true
      try {
        await page.keyboard.down('Escape')
        await confirm(false, true)
      } finally {
        if (returnShortcutHeld) {
          await page.keyboard.up('Escape')
          await page.keyboard.up('Shift')
        }
      }
      await state(7, '*checkpoint', 2, '')
      await focusGame(); await page.keyboard.press('Shift+Escape'); await confirm(true)
      await state(0, '*title', 1, '')
      await info.attach('returned-title', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      // Verify reachability before Playwright gets any opportunity to scroll
      // a clipped offscreen item into view for the click.
      const hit = (target: Locator) => target.evaluate((el) => {
        const r = el.getBoundingClientRect(), overlay = el.closest<HTMLElement>('.game-menu-overlay')!
        return r.left >= 0 && r.top >= 0 && r.right <= overlay.clientWidth + 1 && r.bottom <= overlay.clientHeight + 1 &&
          el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      })
      const routes = popup.locator('summary', { hasText: /^Chapters$/ }), stay = popup.getByRole('button', { name: 'Stay here' }),
        change = popup.getByRole('button', { name: 'Change route' })
      await focusGame(); await page.keyboard.press('Shift+F8')
      await expect(routes).toBeFocused(); expect(await hit(routes)).toBe(true)
      await routes.click({ button: 'right' }); await expect(stay).toBeHidden()
      await routes.click(); await expect(stay).toBeFocused(); expect(await hit(stay)).toBe(true)
      await stay.click({ button: 'right' }); await expect(stay).toBeVisible()
      await stay.click(); await expect(page.getByText('chapter-picker-stay', { exact: true })).toBeVisible()
      await expect(popup).toHaveCount(0); await state(0, '*title', 1, '')
      await clickLink(0, '*chapter'); await state(7, '*checkpoint', 2, '')
      await focusGame(); await page.keyboard.press('Shift+F8')
      await expect(routes).toBeFocused(); expect(await hit(routes)).toBe(true)
      await routes.click({ button: 'right' }); await expect(stay).toBeFocused(); expect(await hit(change)).toBe(true)
      const headingBox = await routes.boundingBox(), changeBox = await change.boundingBox()
      expect(changeBox!.x + changeBox!.width).toBeLessThanOrEqual(headingBox!.x + 1)
      await info.attach('chapter-popup-at-edge', { body: await page.locator('.game-menu-overlay').screenshot(), contentType: 'image/png' })
      await change.click({ button: 'right' }); await expect(popup).toHaveCount(0)
      await expect(page.getByText('chapter-picker-change', { exact: true })).toHaveCount(1)
      await state(99, '*checkpoint', 2, '')
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    if (readingKeyHeld) try { await page.keyboard.up('Enter'); readingKeyHeld = false }
    catch (error) { failures.push(error) }
    for (const report of [
      async () => info.attach('confirmation-escape-events', { body: JSON.stringify(await escapeTrace.jsonValue()), contentType: 'application/json' }),
      () => info.attach('keyboard-menu-source', { body: menuAccessConfigSource + '\n' + menuAccessStory + '\n' + menuAccessGameSource, contentType: 'text/plain' }),
      () => info.attach('keyboard-menu-observations', { body: JSON.stringify({ backend, binary, observations, errors,
        scope: 'Unchanged KAG template menu/History/bookmark/Confirm handlers. Author menu states use Real progress and Object route values, with decimal-string disabled/hidden controls and a visible checked radio item. Real Alt-release opens Save/Load, F10 opens the other menus, with arrows/access keys/Enter and Yes/No pointer or Escape; explicit Shift+F7 is cleared by its menu callback, then the same key enters a chapter through the authored Window handler despite the retained caption hint. Shift+Esc cancels an active menu first; from game focus it opens the original Return to Title confirmation, with both No and Yes tested. Console only observes. Authored story and observer are source or compiled bytecode.' }, null, 2), contentType: 'application/json' }),
      async () => info.attach('keyboard-menu-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }),
    ]) try { await report() } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Keyboard KAG menus or cleanup failed', { cause: failures[0] })
  })
