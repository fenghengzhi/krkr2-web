import { expect, test } from '@playwright/test'
import { textDecorationGameSource } from '../helpers/text-decoration.ts'
import { canvasPixels, decodeRgba } from '../helpers/canvas-pixels.ts'
import { observeTextDecorationFailure, textDecorationReferences, textDecorationRasterSummary } from '../helpers/text-decoration-observation.ts'

test('canvas readback preserves RGBA across chunk boundaries and rejects incomplete frames', async ({ page }) => {
  // Keep this small, independent numeric readback so both a broken encoder
  // and a matching broken decoder cannot make a whole-frame comparison pass.
  await page.setContent('<canvas width="257" height="9"></canvas>')
  const canvas = page.locator('canvas')
  const reference = await canvas.evaluate(element => {
    const c = element as HTMLCanvasElement, ctx = c.getContext('2d')!
    const frame = ctx.createImageData(c.width, c.height)
    for (let i = 0; i < frame.data.length / 4; i++)
      frame.data.set([i & 255, (i >> 8) & 255, (255 - i) & 255, 255], 4 * i)
    frame.data.set([0, 0, 0, 0], 8192)
    ctx.putImageData(frame, 0, 0)
    return Array.from(ctx.getImageData(0, 0, c.width, c.height).data)
  })
  const captured = await canvasPixels(canvas)
  expect(captured.rgba).toEqual(reference)
  const encoded = Buffer.from(reference).toString('base64')
  expect(() => decodeRgba(encoded.slice(4), captured.width, captured.height)).toThrow('Invalid RGBA')
  expect(() => decodeRgba(encoded + '?', captured.width, captured.height)).toThrow('Invalid RGBA')
})

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: player clicks change complete underlined and struck-through subtitles`, async ({ page }, info) => {
    test.setTimeout(90000)
    const failures: unknown[] = [], pageErrors: string[] = [], observations: unknown[] = []
    let failedFrame: Parameters<typeof observeTextDecorationFailure>[2] | undefined
    page.on('pageerror', (error) => pageErrors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    try {
      await page.locator('#files').setInputFiles([
        { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("subtitles.tjs","savedata/subtitles.cjs",false,true,false);Scripts.execStorage("savedata/subtitles.cjs");'
          : 'Scripts.execStorage("subtitles.tjs");') },
        { name: 'subtitles.tjs', mimeType: 'text/plain', buffer: Buffer.from(textDecorationGameSource) },
      ])
      const canvas = page.locator('#stage canvas[data-window-id]')
      await expect(canvas).toHaveCount(1)
      await expect(canvas).toHaveJSProperty('width', 384)
      await expect(canvas).toHaveJSProperty('height', 224)
      await canvas.scrollIntoViewIfNeeded()
      // Repeat the same 270-degree glyphs with both lines, no decorations
      // and underline only. The tip of the V is outside both rules.
      for (let style = 0; style < 14; style++) {
        await expect(page.getByText(`subtitle-decoration:${style}`, { exact: true })).toBeVisible({ timeout: 20000 })
        const { encoded, ...pageMetrics } = await page.evaluate((style) => {
          // Keep the original page context as an independent comparison. In
          // archived Firefox its generic serif differs from the Worker's.
          // The actual game uses FontService -> per-glyph BrowserGraphics ->
          // Layer bitmap -> Worker renderer. No returned raster bounds are used.
          const spaced = style >= 10, width = 384, height = 224, size = spaced ? 48 : 128, glyph = new OffscreenCanvas(width, height),
            ctx = glyph.getContext('2d')!, pixels = new Uint8Array(width * height * 4), metrics: unknown[] = []
          for (let at = 0; at < pixels.length; at += 4) pixels.set([16, 24, 32, 255], at)
          const angle = spaced ? (style - 10) * 900 : style === 5 ? 900 : style >= 6 ? 2700 : 0
          let x = angle >= 1800 ? 256 : 64, y = angle === 900 || angle === 1800 ? 200 : 24
          for (const character of spaced ? 'A   V' : 'AV') {
            ctx.setTransform(1, 0, 0, 1, 0, 0)
            ctx.clearRect(0, 0, width, height)
            ctx.font = spaced ? 'bold 48px serif' : '128px serif'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#ffffff'
            const m = ctx.measureText(character), baseline = m.fontBoundingBoxAscent ?? size * .8,
              thickness = size / 16
            // Preserve the page's original rotate-based Canvas comparison,
            // including decorations, separately from the strict Worker one.
            if (angle) { ctx.translate(x, y); ctx.rotate(-angle * Math.PI / 1800) }
            ctx.fillText(character, angle ? 0 : x, (angle ? 0 : y) + baseline)
            if (spaced || (style & 1)) ctx.fillRect(angle ? 0 : x, (angle ? 0 : y) + baseline + thickness, m.width, thickness)
            if (spaced || (style & 2)) ctx.fillRect(angle ? 0 : x, (angle ? 0 : y) + baseline - size * .3, m.width, thickness)
            const ink = ctx.getImageData(0, 0, width, height).data
            // The public drawText call requests monochrome coverage. Threshold
            // each character independently before compositing, as its API does.
            for (let at = 0; at < pixels.length; at += 4)
              if (ink[at + 3]! >= 128) pixels.set([255, 255, 255, 255], at)
            metrics.push({ character, x, y, angle, width: m.width, baseline, underlineBottom: baseline + thickness * 2,
              fontBoundingBoxAscent: m.fontBoundingBoxAscent ?? null, fontBoundingBoxDescent: m.fontBoundingBoxDescent ?? null,
              actualBoundingBoxLeft: m.actualBoundingBoxLeft, actualBoundingBoxRight: m.actualBoundingBoxRight,
              actualBoundingBoxAscent: m.actualBoundingBoxAscent, actualBoundingBoxDescent: m.actualBoundingBoxDescent })
            if (angle === 900) y -= Math.round(m.width)
            else if (angle === 1800) x -= Math.round(m.width)
            else if (angle === 2700) y += Math.round(m.width)
            else x += Math.round(m.width)
          }
          let binary = ''
          for (let i = 0; i < pixels.length; i += 8192) binary += String.fromCharCode(...pixels.subarray(i, i + 8192))
          return { encoded: btoa(binary), metrics, font: ctx.font, documentLanguage: document.documentElement.lang,
            contextLanguage: (ctx as unknown as { lang?: string }).lang ?? null, language: navigator.language }
        }, style)
        const pageReference = { ...pageMetrics, pixels: decodeRgba(encoded, 384, 224) }
        const worker = await textDecorationReferences(page, info, style, 'subtitle-reference-' + style),
          reference = worker.variants[0]!
        if (style >= 10) {
          expect(reference.spaceStep).toBeGreaterThan(1)
          await expect(page.getByText(`subtitle-space:${style}:${reference.spaceStep}`, { exact: true })).toBeVisible()
        }
        let captured: Awaited<ReturnType<typeof canvasPixels>> | undefined
        await expect.poll(async () => {
          const actual = captured = await canvasPixels(canvas)
          if (actual.width !== 384 || actual.height !== 224) {
            const difference = { dimensions: [actual.width, actual.height] }
            failedFrame = { style, actual, reference, pageReference, difference }; return difference
          }
          for (let at = 0; at < actual.rgba.length; at++)
            if (actual.rgba[at] !== reference.pixels[at]) {
              const difference = { at, actual: actual.rgba[at], expected: reference.pixels[at] }
              failedFrame = { style, actual, reference, pageReference, difference }; return difference
            }
          failedFrame = undefined
          return null
        }, { timeout: 12000 }).toBeNull()
        const { pixels: pagePixels, ...pageMetadata } = pageReference
        observations.push({ style, width: captured!.width, height: captured!.height,
          bounds: captured!.bounds, devicePixelRatio: captured!.devicePixelRatio,
          actual: textDecorationRasterSummary(captured!.rgba, captured!.width, captured!.height),
          workerEnvironment: { language: worker.language, languages: worker.languages },
          workerReferences: worker.variants.map(({ pixels, ...metadata }) => ({ ...metadata,
            ...textDecorationRasterSummary(pixels, 384, 224),
            matchesActual: pixels.every((value, at) => captured!.rgba[at] === value) })),
          pageReference: { ...pageMetadata, ...textDecorationRasterSummary(pagePixels, 384, 224),
            matchesWorker: pagePixels.every((value, at) => reference.pixels[at] === value) } })
        await info.attach('subtitle-style-' + style, { body: await canvas.screenshot({ scale: 'css' }), contentType: 'image/png' })
        await info.attach(`subtitle-style-${style}-rgba`, { body: Buffer.from(captured!.rgba), contentType: 'application/octet-stream' })
        await info.attach(`subtitle-style-${style}-worker-reference-rgba`, { body: Buffer.from(reference.pixels), contentType: 'application/octet-stream' })
        await info.attach(`subtitle-style-${style}-page-reference-rgba`, { body: Buffer.from(pagePixels), contentType: 'application/octet-stream' })
        await expect(page.locator('#logs .error')).toHaveCount(0)
        if (style < 13) {
          const box = await canvas.boundingBox()
          expect(box).not.toBeNull()
          await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height * .85)
        }
      }
      expect(pageErrors).toEqual([])
    } catch (error) {
      failures.push(error)
      if (failedFrame) try { await observeTextDecorationFailure(page, info, failedFrame) }
      catch (observationError) { failures.push(observationError) }
    }
    try {
      await info.attach('subtitle-decoration-observations', { body: JSON.stringify({ observations, pageErrors,
        logs: await page.locator('#logs').innerText(), source: textDecorationGameSource,
        scope: 'Fourteen complete Layer.drawText RGBA comparisons against an independent Worker Canvas using real player clicks. Includes bold cells separated by three spaces at all four right angles. The page keeps its own Canvas-width rectangles for comparison. Screen PNGs preserve fractional CSS placement.' }, null, 2), contentType: 'application/json' })
    } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Subtitle decoration game or cleanup failed', { cause: failures[0] })
  })
