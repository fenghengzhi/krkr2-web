import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { transitionEventsGameSource, transitionEventsImages, transitionEventsStory } from '../helpers/transition-events.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: original KAG distinguishes restored transition notifications from a skipped notification and allows its authored click continuation`, async ({ page }, info) => {
    test.setTimeout(150000)
    const failures: unknown[] = [], observations: unknown[] = [], errors: string[] = [],
      { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 }),
      canvas = page.locator('#stage canvas[data-window-id]'),
      original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url))
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const screen = async (name: string, color: number) => {
      // Strict whole patch above the message frame, at intrinsic resolution.
      // This is the actual new background, not a scripted getMainPixel oracle.
      const rgba = [(color >>> 16) & 255, (color >>> 8) & 255, color & 255, 255]
      let pixels: Awaited<ReturnType<typeof canvasPixels>> | undefined
      await expect.poll(async () => {
        pixels = await canvasPixels(canvas)
        if (pixels.width !== 640 || pixels.height !== 480) return false
        for (let y = 4; y < 20; y++) for (let x = 4; x < 20; x++)
          for (let c = 0; c < 4; c++) if (pixels.rgba[(y * 640 + x) * 4 + c] !== rgba[c]) return false
        return true
      }).toBe(true)
      await info.attach(name, { body: await canvas.screenshot(), contentType: 'image/png' })
      observations.push({ screen: name, color, width: pixels!.width, height: pixels!.height })
    }
    const scene = async (phase: number, label: string, color: number, retainedScriptFlag = 0) => {
      // MainWindow declares transCount without an initializer. Only the
      // first KAGLayer.beginTransition increments it from void to one.
      await expect.poll(() => read('transitionStoryState()'), { timeout: 15000 })
        .toBe(`${phase}|${phase}|${label}|1|${phase === 0 ? '' : 0}|${retainedScriptFlag}|${color}`)
      await expect.poll(() => read('[int(kag.transCount===void),int(kag.transCount),kag.conductor.status,kag.conductor.lastTagName].join("|")'))
        .toBe(`${phase === 0 ? 1 : 0}|0|0|s`)
      await screen(`transition-scene-${phase}`, color)
    }
    try {
      expect(createHash('sha256').update(original).digest('hex')).toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
      const wide = (source: string) => Buffer.from('\ufeff' + source, 'utf16le')
      await page.locator('#files').setInputFiles([
        { name: 'kag3_template.xp3', mimeType: 'application/octet-stream', buffer: original },
        { name: 'first.ks', mimeType: 'text/plain', buffer: wide(transitionEventsStory) },
        { name: 'transition-events.tjs', mimeType: 'text/plain', buffer: wide(transitionEventsGameSource) },
        { name: 'AfterInit2.tjs', mimeType: 'text/plain', buffer: wide(binary
          ? 'Scripts.compileStorage("transition-events.tjs","savedata/transition-events.cjs",false,true,false);Scripts.execStorage("savedata/transition-events.cjs");'
          : 'Scripts.execStorage("transition-events.tjs");') },
        ...Object.entries(transitionEventsImages()).map(([name, bytes]) => ({ name, mimeType: 'image/bmp', buffer: Buffer.from(bytes) })),
      ])
      await expect(page.getByText('transition-events-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      const exit = page.locator('.leave-fullscreen'); if (await exit.isVisible()) await exit.click()
      await expect(canvas).toHaveCount(1)
      await scene(0, '*menu', 0xa04020)
      await clickLink(0, '*blue'); await scene(1, '*blue-ready', 0x2070b0)
      expect(await read('transitionStoryBlocked.join("/")')).toBe(`2|1|1|1|1|0|${0xa04020}`)
      expect(await read('transitionStoryRestored.count')).toBe('0')
      expect((await read('transitionStoryClocks.join("/")')).split('/')).toEqual(expect.arrayContaining(['global:1:0', 'global:0:100']))
      await clickLink(0, '*green')
      await expect.poll(() => read('transitionStoryRestored.join("/")')).toBe(`2|1|1|0|1|${0x308050}`)
      expect(await read('transitionStoryBlocked.join("/")')).toBe(`2|1|1|1|1|0|${0xa04020}/2|1|1|1|0|1|${0x308050}`)
      expect((await read('transitionStoryClocks.join("/")')).split('/')).toContain('bound:1:100')
      const waiting = `1|1|*green|1|1|1|${0x308050}`
      expect(await read('transitionStoryState()')).toBe(waiting)
      expect(await read('kag.conductor.lastTagName+"|"+int(System.eventDisabled)')).toBe('wt|0')
      await screen('completed-green-frame-without-notification', 0x308050)
      // Event restoration and a real painted frame do not replay the lost
      // notification. Original wt(canskip=true) has its own click handler;
      // use that normal player action, never trigger a conductor callback.
      expect(await read('transitionStoryState()')).toBe(waiting)
      expect(await read('int(kag.primaryLayer.getLayerAt(620,20)===kag.primaryLayer)')).toBe('1')
      await canvas.scrollIntoViewIfNeeded(); const box = await canvas.boundingBox(); expect(box).not.toBeNull()
      await canvas.click({ position: { x: 620 * box!.width / 640, y: 20 * box!.height / 480 } })
      // KAG's script-only inTransition flag was normally reset by the
      // discarded callback. Its click handler resets transCount and proceeds.
      await scene(2, '*green-ready', 0x308050, 1)
      await clickLink(0, '*finish')
      await expect.poll(() => read('transitionStoryState()')).toBe(`3|2|*finish|0|0|1|${0x308050}`)
      expect(await read('kag.historyLayer.currentLine')).toBe('TRANSITIONS COMPLETE')
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    for (const report of [
      () => info.attach('transition-events-author', { body: transitionEventsGameSource + '\n' + transitionEventsStory, contentType: 'text/plain' }),
      async () => info.attach('transition-events-observations', { body: JSON.stringify({ backend, binary, observations, errors,
        logs: await page.locator('#logs').innerText(), scope: 'Original KAG trans/wt handlers. Blue restores events before reaching the last frame and resumes through its ordinary notification. Green reaches the last frame with notifications disabled: layers exchange, the callback is discarded and restoring events cannot release wt. A real click uses the authored canskip=true path to continue exactly once. Background-only exchange retains the displayed message children. No manual callback or conductor trigger.' }, null, 2), contentType: 'application/json' }),
    ]) try { await report() } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Original KAG transition wait or cleanup failed', { cause: failures[0] })
  })
