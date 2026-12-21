import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { transitionEventsImages } from '../helpers/transition-events.ts'
import { chapterClock, chapterStory } from '../helpers/transition-route.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: KAG scroll seeks across adjacent wide ticks and releases wt only at the last column`, async ({ page }, info) => {
    test.setTimeout(150000)
    const observations: unknown[] = [], errors: string[] = [], failures: unknown[] = []
    const { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 })
    const canvas = page.locator('#stage canvas[data-window-id]')
    const original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url))
    expect(createHash('sha256').update(original).digest('hex')).toBe('5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const row = async (blue: number) => {
      // Read every channel across the whole background above the message
      // layer. A one-pixel shift must fail even when both edges look right.
      await expect.poll(async () => {
        const sample = await canvas.evaluate((element, columns) => {
          const source = element as HTMLCanvasElement, { width, height } = source
          const ctx = new OffscreenCanvas(640, 1).getContext('2d', { willReadFrequently: true })!
          ctx.drawImage(source, 0, 8, 640, 1, 0, 0, 640, 1)
          const pixels = ctx.getImageData(0, 0, 640, 1).data
          const sea = [32, 112, 176, 255], dock = [160, 64, 32, 255]
          const mismatch = pixels.findIndex((v, i) => v !== (i < columns * 4 ? sea : dock)[i % 4])
          return { width, height, mismatch, channel: mismatch < 0 ? null : pixels[mismatch] }
        }, blue)
        observations.push({ blue, ...sample })
        return sample
      }, { timeout: 10000 }).toEqual({ width: 640, height: 480, mismatch: -1, channel: null })
    }
    const waiting = '*pass|2|wt|1|1|0'
    const wide = (source: string) => Buffer.from('\ufeff' + source, 'utf16le')
    try {
      await page.locator('#files').setInputFiles([
        { name: 'kag3_template.xp3', mimeType: 'application/octet-stream', buffer: original },
        { name: 'first.ks', mimeType: 'text/plain', buffer: wide(chapterStory) },
        { name: 'chapter.tjs', mimeType: 'text/plain', buffer: wide(chapterClock) },
        { name: 'AfterInit2.tjs', mimeType: 'text/plain', buffer: wide(binary
          ? 'Scripts.compileStorage("chapter.tjs","savedata/chapter.cjs",false,true,false);Scripts.execStorage("savedata/chapter.cjs");'
          : 'Scripts.execStorage("chapter.tjs");') },
        ...Object.entries(transitionEventsImages()).map(([name, bytes]) => ({ name, mimeType: 'image/bmp', buffer: Buffer.from(bytes) })),
      ])
      await expect(page.getByText('chapter-clock-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      const exit = page.locator('.leave-fullscreen')
      if (await exit.isVisible()) await exit.click()
      await expect(canvas).toHaveCount(1)
      await expect.poll(() => read('chapterState()'), { timeout: 15000 }).toBe('*menu|0|s|0|0|0')
      await row(0)
      await clickLink(0, '*pass')
      await expect.poll(() => read('chapterState()'), { timeout: 15000 }).toBe(waiting)
      await row(0)
      for (const [tick, blue] of [
        ['11258999068426239', 319], ['11258999068426240', 320],
        ['11258999068426239', 319], ['22517998136852479', 639],
      ] as const) {
        expect(await read(`chapterSeek("${tick}")`)).toBe(tick)
        await row(blue)
        expect(await read('chapterState()')).toBe(waiting)
      }
      expect(await read('chapterSeek("22517998136852480")')).toBe('22517998136852480')
      await expect.poll(() => read('chapterState()'), { timeout: 15000 }).toBe('*arrived|0|s|0|0|1')
      await row(640)
      await clickLink(0, '*finish')
      await expect.poll(() => read('chapterState()')).toBe('*finish|0|s|0|0|1')
      expect(await read('kag.historyLayer.currentLine')).toBe('CROSSING COMPLETE')
      await expect(page.locator('#logs .error')).toHaveCount(0)
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try {
      await info.attach('chapter-clock', { body: JSON.stringify({ backend, binary, observations, errors,
        logs: await page.locator('#logs').innerText(), chapterClock, chapterStory }, null, 2), contentType: 'application/json' })
    } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'KAG scroll or cleanup failed', { cause: failures[0] })
  })
