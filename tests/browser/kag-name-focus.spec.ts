import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { nameFocusSource, nameFocusStory } from '../helpers/layer-focus-result.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: original KAG confirms a focused EditLayer hero name and restores that named chapter`, async ({ page }, info) => {
    test.setTimeout(180000)
    const failures: unknown[] = [], observations: unknown[] = [], errors: string[] = [],
      { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 }),
      canvas = page.locator('#stage canvas[data-window-id]'), keyboard = page.locator('#stage textarea.game-text-input'),
      original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url))
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const ready = async (saved: boolean) => {
      await expect(page.getByText('name-focus-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      const leave = page.locator('.leave-fullscreen'); if (await leave.isVisible()) await leave.click()
      await expect(canvas).toHaveCount(1)
      await expect.poll(() => read('nameFocusState()'), { timeout: 15000 }).toBe(`input|1|||0|*name|${saved ? 3 : 2}|0`)
      expect(await read('nameFieldState()')).toBe('||1|0|0')
    }
    const chapter = (name: string, visits: number) => expect.poll(() => read('nameFocusState()'), { timeout: 15000 })
      .toBe(`chapter|1|${name}|HELLO ${name}|${visits}|*chapter|4|0`)
    const focus = async () => {
      await canvas.scrollIntoViewIfNeeded(); await canvas.focus(); await expect(keyboard).toBeFocused()
    }
    const backup = async (label: string) => {
      await page.locator('#save-format').selectOption('backup')
      const pending = page.waitForEvent('download', { timeout: 10000 })
      await page.locator('#export-saves').click()
      const download = await pending; expect(await download.failure()).toBeNull()
      const local = await download.path(); expect(local).not.toBeNull()
      const bytes = await readFile(local!), data = JSON.parse(bytes.toString()) as { files: { path: string; base64: string }[] },
        file = data.files.find(file => file.path === 'savedata/hero0.kdt')
      expect(file).toBeDefined()
      const slot = Buffer.from(file!.base64, 'base64')
      expect(slot.toString('utf16le')).toContain('ALICE'); expect(slot.toString('utf16le')).toContain('*chapter')
      if (binary) {
        const observer = data.files.find(file => file.path === 'savedata/name-focus.cjs')
        expect(observer).toBeDefined(); expect(Buffer.from(observer!.base64, 'base64').toString('ascii', 0, 4)).toBe('TJS2')
      }
      await info.attach(label, { body: bytes, contentType: 'application/json' })
      return slot
    }
    try {
      expect(createHash('sha256').update(original).digest('hex')).toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
      const wide = (value: string) => Buffer.from('\ufeff' + value, 'utf16le')
      await page.locator('#files').setInputFiles([
        { name: 'kag3_template.xp3', mimeType: 'application/octet-stream', buffer: original },
        { name: 'first.ks', mimeType: 'text/plain', buffer: wide(nameFocusStory) },
        { name: 'name-focus.tjs', mimeType: 'text/plain', buffer: wide(nameFocusSource) },
        { name: 'AfterInit2.tjs', mimeType: 'text/plain', buffer: wide(binary
          ? 'Scripts.compileStorage("name-focus.tjs","savedata/name-focus.cjs",false,true,false);Scripts.execStorage("savedata/name-focus.cjs");'
          : 'Scripts.execStorage("name-focus.tjs");') },
      ])
      await ready(false)
      expect(await read('kag.current.links[1].target')).toBe('*confirm')
      await focus()
      await page.keyboard.type('TEMP')
      // Controlled top-level focus return with no visibility change or DOM
      // refocus. Actual keyboard input must immediately reach stock EditLayer;
      // calling focus() here would conceal the missing Window activation.
      const returned = await keyboard.evaluate(element => {
        const before = document.activeElement === element, visible = !document.hidden
        window.dispatchEvent(new FocusEvent('blur'))
        const retained = document.activeElement === element
        window.dispatchEvent(new FocusEvent('focus'))
        return { before, retained, after: document.activeElement === element, visible }
      })
      expect(returned).toEqual({ before: true, retained: true, after: true, visible: true })
      observations.push({ controlledPageFocusReturn: returned })
      await page.keyboard.press('Control+a', { delay: 200 })
      await page.keyboard.type('ALICXEX')
      const deleteFromKeyboard = async (inputType: 'deleteContentBackward' | 'deleteContentForward') => {
        const cancelled = await keyboard.evaluate((element, inputType) => {
          const event = new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true })
          return !element.dispatchEvent(event)
        }, inputType)
        expect(cancelled).toBe(true)
      }
      await deleteFromKeyboard('deleteContentBackward') // ALICXE|
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press('ArrowLeft')
      await deleteFromKeyboard('deleteContentForward') // ALIC|E
      // Native EditLayer owns the selection/text; f.hero is only assigned by
      // the stock [commit] after activating Confirm. Tab reaches the original
      // MessageLayer's link through LinkEditLayer.onSearchNextFocusable.
      await page.keyboard.press('Tab', { delay: 200 })
      await expect.poll(() => read('nameFieldState()'), { timeout: 15000 }).toBe('ALICE||0|1|1')
      await info.attach('original-name-edit-and-confirm', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
      await focus(); await page.keyboard.press('Enter', { delay: 200 }); await chapter('ALICE', 1)
      await clickLink(0, '*save'); await chapter('ALICE', 2)
      expect(await read('nameStored()')).toBe('ALICE|*chapter')
      const saved = await backup('hero-named-slot.json')
      await clickLink(1, '*change'); await chapter('BOB', 3)
      await clickLink(2, '*load'); await chapter('ALICE', 4)
      expect((await backup('hero-after-load.json')).equals(saved)).toBe(true)
      await page.locator('#restart').click(); await ready(true)
      expect((await backup('hero-after-restart.json')).equals(saved)).toBe(true)
      // Fresh startup shows the original name editor again. The player can
      // load the prior chapter directly; no name typing or commit is replayed.
      await clickLink(2, '*load'); await chapter('ALICE', 1)
      await clickLink(3, '*continue')
      await expect.poll(() => read('kag.currentLabel+"|"+kag.historyLayer.currentLine+"|"+int(kag.clickWaiting)'), { timeout: 15000 })
        .toBe('*continue|ADVENTURE ALICE|1')
      await focus(); await page.keyboard.press('Enter', { delay: 200 }); await chapter('ALICE', 2)
      const shortcut = async (key: 'ControlLeft' | 'ControlRight', target: string) => {
        await focus()
        await page.keyboard.down(key)
        try {
          await page.keyboard.press('F8', { delay: 150 })
          await expect(page.getByText('hero-shortcut:' + target, { exact: true })).toBeVisible()
        } finally { await page.keyboard.up(key) }
      }
      await shortcut('ControlLeft', '*change'); await chapter('BOB', 3)
      await shortcut('ControlRight', '*load'); await chapter('ALICE', 4)
      expect((await backup('hero-after-shortcuts.json')).equals(saved)).toBe(true)
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    for (const report of [
      () => info.attach('name-focus-author-source', { body: nameFocusSource + '\n' + nameFocusStory, contentType: 'text/plain' }),
      () => info.attach('name-focus-observations', { body: JSON.stringify({ backend, binary, observations, errors,
        scope: 'Unmodified KAG template. The authored game checks Layer.focus before offering Confirm. A controlled top-level blur/focus pair keeps the textarea and visible page unchanged; subsequent real Control+A and typing must reach EditLayer without refocusing. This does not claim an OS application-switch observation. Two DOM deletion intentions correct the name. Tab and Enter confirm it. Save, load and restart preserve the chapter. Left Ctrl+F8 changes the hero, right Ctrl+F8 reloads the original bookmark. Console reads observe after key release.' }, null, 2), contentType: 'application/json' }),
      async () => info.attach('name-focus-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }),
    ]) try { await report() } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Original name entry, bookmark or cleanup failed', { cause: failures[0] })
  })

// The game controls the keyboard hint on the two links. Keep stock
// EditLayer, Tab traversal, MessageLayer confirmation and the save handlers.
const composedStory = nameFocusStory
  .replace("f.hero==='ALICE'", "f.hero==='小雪'")
  .replace('global.nameFocusAccepted=', 'kag.current.imeMode=imOpen;kag.current.links[0].object.imeMode=imHira;\nglobal.nameFocusAccepted=')
const composedSource = nameFocusSource + String.raw`
var imeReturns=[],imeDown=kag.onKeyDown,imeUp=kag.onKeyUp,imeChar=kag.onKeyPress;
kag.onKeyDown=function(key,shift){
 if(key==VK_RETURN)global.imeReturns.add("down");
 global.imeDown(key,shift);
};
kag.onKeyUp=function(key,shift){
 if(key==VK_RETURN)global.imeReturns.add("up");
 global.imeUp(key,shift);
};
kag.onKeyPress=function(key){
 if(key=="\r")global.imeReturns.add("cr");
 if(key=="\n")global.imeReturns.add("lf");
 global.imeChar(key);
};
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: a composed KAG name survives soft Return, saving and reloading the chapter`, async ({ page }, info) => {
    test.setTimeout(150000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = []
    page.on('pageerror', error => errors.push(error.message))
    const game = kagGameControls(page, observations, { firstReadTimeout: 30000 })
    const read = (expression: string) => game.read(expression, true, false)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const template = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url))
    expect(createHash('sha256').update(template).digest('hex')).toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
    const files = [
      { name: 'kag3_template.xp3', mimeType: 'application/octet-stream', buffer: template },
      ...Object.entries({ 'first.ks': composedStory, 'ime.tjs': composedSource, 'AfterInit2.tjs': binary
        ? 'Scripts.compileStorage("ime.tjs","savedata/ime.cjs",false,true,false);Scripts.execStorage("savedata/ime.cjs");'
        : 'Scripts.execStorage("ime.tjs");' }).map(([name, value]) =>
          ({ name, mimeType: 'text/plain', buffer: Buffer.from('\ufeff' + value, 'utf16le') })),
    ]
    const text = page.locator('#stage textarea.game-text-input')
    const stop = async () => {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(text).toHaveCount(0)
      await expect.poll(() => page.workers().filter(w => w.url().includes('session.worker')).length).toBe(0)
    }
    try {
      for (const reopen of [false, true]) {
        if (reopen) await page.reload()
        await page.locator('#files').setInputFiles(files)
        await expect(page.getByText('name-focus-ready', { exact: true })).toBeVisible({ timeout: 45000 })
        const exit = page.locator('.leave-fullscreen')
        if (await exit.isVisible()) await exit.click()
        await expect.poll(() => read('nameFocusState()'), { timeout: 15000 })
          .toBe(`input|1|||0|*name|${reopen ? 3 : 2}|0`)
        await page.locator('#stage canvas[data-window-id]').focus()
        await expect(text).toBeFocused()
        await expect(text).toHaveAttribute('inputmode', 'text')
        await expect(text).toHaveAttribute('lang', 'ja')
        if (reopen) {
          await game.clickLink(2, '*load')
        } else {
          await page.keyboard.insertText('小')
          await expect.poll(() => read('nameFieldState()')).toBe('小||1|0|0')
          await text.evaluate(node => {
            const editor = node as HTMLTextAreaElement
            editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
            editor.value = 'ゆき'
            editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', isComposing: true }))
            editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, isComposing: true }))
            editor.dispatchEvent(new CompositionEvent('compositionend', { data: '雪', bubbles: true }))
            editor.value = '雪'
            editor.dispatchEvent(new InputEvent('input', { inputType: 'insertFromComposition', data: '雪', bubbles: true }))
            editor.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }))
          })
          await expect.poll(() => read('nameFieldState()')).toBe('小雪||1|0|0')
          await expect(text).toHaveValue('')
          await page.keyboard.press('Tab', { delay: 150 })
          await expect.poll(() => read('nameFieldState()')).toBe('小雪||0|1|1')
          expect(await read('imeReturns.join(",")')).toBe('')
          await expect(text).toBeFocused()
          await expect(text).not.toHaveAttribute('lang', /.+/)
          await expect(text).toHaveAttribute('inputmode', 'text')
          const inputType = binary ? 'insertParagraph' : 'insertLineBreak'
          const prevented = await text.evaluate((node, { inputType, cancelable }) => {
            const editor = node as HTMLTextAreaElement
            const allowed = editor.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable }))
            if (allowed) {
              editor.value = '\n'
              editor.dispatchEvent(new InputEvent('input', { inputType, bubbles: true }))
            }
            return !allowed
          }, { inputType, cancelable: !binary })
          expect(prevented).toBe(!binary)
        }
        await expect.poll(() => read('nameFocusState()'), { timeout: 15000 }).toBe('chapter|1|小雪|HELLO 小雪|1|*chapter|4|0')
        await expect.poll(() => read('imeReturns.join(",")')).toBe(reopen ? '' : 'down,cr,up')
        if (!reopen) {
          await game.clickLink(0, '*save')
          await expect.poll(() => read('nameFocusState()')).toBe('chapter|1|小雪|HELLO 小雪|2|*chapter|4|0')
          await expect(page.locator('#save-status')).toContainText('已保存')
        }
        expect(await read('nameStored()')).toBe('小雪|*chapter')
        await expect(page.locator('#logs .error')).toHaveCount(0)
        expect(errors).toEqual([])
        await stop()
      }
    } catch (error) { failures.push(error) }
    try {
      await info.attach('composed-name', { body: JSON.stringify({ observations, errors, logs: await page.locator('#logs').innerText(),
        scope: 'DOM composition and editing events with a real Tab key and rendered KAG links. No OS candidate window automation.' }),
        contentType: 'application/json' })
    } catch (error) { failures.push(error) }
    try { await stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Composed hero and chapter reload failed', { cause: failures[0] })
  })
