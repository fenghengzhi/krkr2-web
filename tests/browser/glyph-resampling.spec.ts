import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { resampledTitle } from '../helpers/glyph-resampling.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'

for (const backend of ['asyncify', 'jspi']) for (const scale of [4, 8])
  test(`${backend}/res${scale}: missing file letters and spaces keep the same pen as individually placed text`,
    async ({ page }, info) => {
      test.setTimeout(90000)
      // The supplied outline font has Q and R (22px) and a space (7px).
      // Z draws with sans-serif. The absent ideographic space uses the
      // file's blank. Each missing unit still measures as 20 to scripts.
      const source = String.raw`
System.setArgument("-aamethod","res${scale}");
var book=new Window();book.caption="Fallback spacing";book.setInnerSize(192,96);
var labels=new Layer(book,null);book.add(labels);labels.setSize(192,96);labels.type=ltOpaque;
var face=labels.font;face.height=20;face.face="sans-serif";
var z=face.getTextWidth("Z");
face.face="outlines.ttf";face.faceIsFileName=true;
var captionText="ZQ　RZ",before=face.getTextWidth(captionText);
labels.face=dfAlpha;labels.holdAlpha=false;labels.fillRect(0,0,192,96,0xff000000);
labels.face=dfOpaque;labels.holdAlpha=true;
labels.drawText(12,8,captionText,0xffffff,255,true);
System.doCompact(clMinimize);
labels.drawText(12,56,"Z",0xffffff,255,true);
labels.drawText(12+z,56,"Q",0xffffff,255,true);
labels.drawText(12+z+22+7,56,"R",0xffffff,255,true);
labels.drawText(12+z+22+7+22,56,"Z",0xffffff,255,true);
book.visible=true;
Debug.message("mixed-label:"+[z,before,face.getTextWidth(captionText),face.getTextWidth(" ")].join("|"));
`
      const game = await launchWindowAttention(page, backend, scale === 8, source, [
        { name: 'outlines.ttf', mimeType: 'font/ttf', buffer: await readFile('tests/fixtures/font-geometry/outlines.ttf') },
      ])
      const failures: unknown[] = [], canvas = game.surface('Fallback spacing').locator('canvas[data-window-id]')
      let last: Awaited<ReturnType<typeof canvasPixels>> | undefined
      try {
        const line = await page.getByText(/^mixed-label:\d+\|/).innerText()
        const [z, ...metrics] = line.slice('mixed-label:'.length).split('|').map(Number)
        expect(z).toBeGreaterThan(0)
        expect(z).toBeLessThan(20)
        expect(metrics).toEqual([104, 104, 7])
        await expect.poll(async () => {
          const frame = last = await canvasPixels(canvas), half = 192 * 48 * 4
          if (frame.width !== 192 || frame.height !== 96 || frame.rgba.length !== half * 2) return 'dimensions'
          let ink = 0
          for (let i = 0; i < half; i++) {
            if (frame.rgba[i] !== frame.rgba[i + half]) return [i, frame.rgba[i], frame.rgba[i + half]]
            if (i % 4 === 0 && frame.rgba[i]) ink++
          }
          return ink > 100 ? null : 'no visible label'
        }).toBeNull()
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } catch (error) { failures.push(error) }
      try {
        await info.attach('mixed-label', { contentType: 'application/json',
          body: JSON.stringify({ scale, source, logs: await page.locator('#logs').innerText(), last }) })
      } catch (error) { failures.push(error) }
      try { await game.stop() } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'Mixed lettering or cleanup failed', { cause: failures[0] })
    })

// The right side is an independently drawn, large, monochrome letter from
// the same face. Do not use the renderer's glyph bounds or reductions.
function inspectTitle(image: Awaited<ReturnType<typeof canvasPixels>>, scale: number, advance: number) {
  const { width, height, rgba } = image
  expect([width, height]).toEqual([400, 256])
  const samples: [number, number][] = []
  let left = width, top = height, right = 0, bottom = 0, mono = 0
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const pixel = (y * width + x) * 4, value = rgba[pixel]!
    if (rgba[pixel + 3] !== 255 || value !== rgba[pixel + 1] || value !== rgba[pixel + 2])
      throw new Error(`Unexpected color at ${x},${y}`)
    if (!value || x < 120 && y < 64) continue
    if (value !== 255) throw new Error(`Non-binary reference at ${x},${y}`)
    if (x < 120) { mono++; continue }
    samples.push([x, y])
    left = Math.min(left, x); top = Math.min(top, y)
    right = Math.max(right, x); bottom = Math.max(bottom, y)
  }
  expect(mono).toBeGreaterThan(10)
  expect(samples.length).toBeGreaterThan(100)
  const counts = new Uint8Array(120 * 64),
    anchorX = 12 + Math.trunc((left - 152) / scale), anchorY = 16 + Math.trunc((top - 20) / scale)
  for (const [x, y] of samples) {
    const row = anchorY + Math.floor((y - top) / scale), column = anchorX + Math.floor((x - left) / scale)
    counts[row * 120 + column]++
    counts[row * 120 + column + advance]++
  }
  let edges = 0
  for (let y = 0; y < 64; y++) for (let x = 0; x < 120; x++) {
    const count = counts[y * 120 + x]!, expected = Math.floor(255 * count / (scale * scale)),
      actual = rgba[(y * width + x) * 4]!
    if (actual !== expected) throw new Error(`${x},${y} has ${actual}, expected ${expected} for ${count} covered samples`)
    if (expected > 0 && expected < 255) edges++
  }
  expect(edges).toBeGreaterThan(0)
  return { scale, advance, anchorX, anchorY, samples: samples.length, edges, mono,
    rectangle: samples.length === (right - left + 1) * (bottom - top + 1) }
}

for (const backend of ['asyncify', 'jspi']) for (const scale of [4, 8])
  test(`${backend}/res${scale}: game configuration resamples system and embedded chapter titles and preserves their spacing`,
    async ({ page }, info) => {
      test.setTimeout(90000)
      const errors: string[] = [], readings: Array<ReturnType<typeof inspectTitle>> = [], failures: unknown[] = []
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(`/?backend=${backend}`)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      try {
        const canvas = page.locator('#stage canvas[data-window-id]'), files = {
          'narrow.ttf': await readFile(new URL('../fixtures/font/narrow.ttf', import.meta.url)),
          'titles.tjs': resampledTitle,
          'startup.tjs': scale === 8
            ? 'Scripts.compileStorage("titles.tjs",System.dataPath+"titles.cjs",false,true,false);Scripts.execStorage(System.dataPath+"titles.cjs");'
            : 'Scripts.execStorage("titles.tjs");',
        }
        await page.locator('#project-mode').selectOption('auto')
        await page.locator('#files').setInputFiles([
          { name: 'Story.exe', mimeType: 'application/octet-stream', buffer: Buffer.from([77, 90]) },
          { name: 'Story.cf', mimeType: 'text/plain', buffer: Buffer.from(`aamethod=res${scale}\r\n`) },
          { name: 'data.xp3', mimeType: 'application/octet-stream', buffer: xp3Fixture(files).bytes },
        ])
        for (const step of [0, 1]) {
          const log = page.locator('#logs p span').filter({ hasText: `lettering:${step}|res${scale}|` })
          await expect(log).toBeVisible({ timeout: 30000 })
          const [, , advance, after] = (await log.innerText()).split('|')
          expect(Number(advance)).toBeGreaterThan(10)
          expect(after).toBe(advance)
          await expect(canvas).toHaveCount(1)
          await expect(async () => {
            const result = inspectTitle(await canvasPixels(canvas), scale, Number(advance))
            // The project-owned A is a solid rectangle. Never accept the
            // preceding system V even if the two advances happen to agree.
            expect(result.rectangle).toBe(step === 1)
            if (step) expect(result.advance).toBeLessThan(24)
            readings[step] = result
          }).toPass({ timeout: 10000 })
          await info.attach(`res${scale}-title-${step}`, { body: await canvas.screenshot(), contentType: 'image/png' })
          if (!step) {
            const point = await pointerPixel(canvas, 30, 30)
            await page.mouse.click(point.x, point.y)
          }
        }
        await info.attach('glyph-coverage', { body: JSON.stringify(readings), contentType: 'application/json' })
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } catch (error) { failures.push(error) }
      try {
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
        await expect(page.locator('#status')).toHaveText('待机')
        await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
        expect(errors).toEqual([])
      } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'Title rendering or cleanup failed', { cause: failures[0] })
    })
