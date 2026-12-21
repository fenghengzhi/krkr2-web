import { expect, test } from '@playwright/test'
import { mouseClickOriginExpected, mouseNativeDoubleOriginExpected, mouseAdjacentDoubleOriginExpected, mouseClickOriginSource } from '../helpers/mouse-click-origin.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { captureChoices, captureChoiceEvents, captureChoiceGame } from '../helpers/mouse-choice-capture.ts'
import { releaseEdges, releaseEdgeEvents, releaseEdgeGame } from '../helpers/mouse-release-edges.ts'
import { evaluate } from '../helpers/browser-expression.ts'

interface ClickOriginEvent { type: string; x: number; y: number; button: number; detail: number; trusted: boolean }
declare global { interface Window { clickOriginEvents: ClickOriginEvent[] } }

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: a drag outside the PaintBox releases the choice without saving a route`, async ({ page }, info) => {
    test.setTimeout(90000)
    const game = await launchWindowAttention(page, backend, binary, releaseEdgeGame)
    const canvas = game.surface('Choose a route').locator('canvas[data-window-id]')
    const checkColors = async (selected: string) => {
      await expect.poll(() => canvas.evaluate(element => {
        if (!(element instanceof HTMLCanvasElement)) throw new Error('Missing route canvas')
        const copy = new OffscreenCanvas(element.width, element.height).getContext('2d')!
        copy.drawImage(element, 0, 0)
        return [56, 256].map(x => Array.from(copy.getImageData(x, 46, 1, 1).data))
      })).toEqual([
        selected === 'left' ? [40, 116, 72, 255] : [48, 96, 144, 255],
        selected === 'right' ? [152, 80, 40, 255] : [48, 96, 144, 255],
      ])
    }
    const observations: unknown[] = [], failures: unknown[] = []
    let pressed = false, actions = 0, route = 'none'
    try {
      await expect(page.getByText('route-opened:none', { exact: true })).toBeVisible()
      await expect(canvas).toHaveJSProperty('width', 352)
      await expect(canvas).toHaveJSProperty('height', 212)
      for (const [i, edge] of releaseEdges.entries()) {
        const down = await pointerPixel(canvas, edge.from + 16, 46)
        const up = await pointerPixel(canvas, edge.x + 16, edge.y + 16)
        const expected = releaseEdgeEvents(edge)
        observations.push({ edge, down, up, expected })
        await page.mouse.move(down.x, down.y)
        await page.mouse.down(); pressed = true
        await page.mouse.move(up.x, up.y)
        await page.mouse.up(); pressed = false
        await expect(page.getByText(`release-${i + 1}:${expected.join(',')}`, { exact: true })).toBeVisible()
        if (edge.click) { actions++; route = edge.from < 160 ? 'left' : 'right' }
        await checkColors(route)
        await evaluate(page, 'edgeActions+"|"+edgeRoute()', `${actions}|${route}`)
      }
      await expect(page.locator('#save-status')).toContainText('已保存')
      await expect(page.locator('#logs .error')).toHaveCount(0)
      await info.attach('paint-box-before-restart', { contentType: 'text/plain', body: await page.locator('#logs').innerText() })
      await page.locator('#restart').click()
      await expect(page.getByText('route-opened:right', { exact: true })).toBeVisible()
      await checkColors('right')
      await evaluate(page, 'edgeActions+"|"+edgeRoute()', '0|right')
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try { if (pressed) await page.mouse.up() } catch (error) { failures.push(error) }
    try {
      await info.attach('paint-box-releases', { contentType: 'application/json', body: JSON.stringify({
        backend, binary, observations, logs: await page.locator('#logs').innerText(),
      }) })
    } catch (error) { failures.push(error) }
    try { await game.stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Choice release, reporting or cleanup failed', { cause: failures[0] })
  })

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: a closing choice receives its own release before the story accepts another click`, async ({ page }, info) => {
    test.setTimeout(90000)
    const game = await launchWindowAttention(page, backend, binary, captureChoiceGame),
      canvas = game.surface('Choice release').locator('canvas[data-window-id]'), failures: unknown[] = []
    try {
      await expect(canvas).toHaveJSProperty('width', 320)
      await expect(canvas).toHaveJSProperty('height', 180)
      for (const [index, choice] of captureChoices.entries()) {
        const point = await pointerPixel(canvas, choice.x, 136)
        await page.mouse.click(point.x, point.y)
        const line = `choice-released:${index + 1}:${captureChoiceEvents(choice).join(',')}`
        await expect(page.getByText(line, { exact: true })).toBeVisible()
        // Only a Layer MouseUp paints the next 80-pixel story progress tile.
        // Check all previous tiles and the still untouched remainder, too.
        await expect.poll(async () => {
          const { width, rgba } = await canvasPixels(canvas)
          for (let y = 0; y < 80; y++) for (let x = 0; x < 320; x++) {
            const tile = Math.floor(x / 80), color = tile <= index ? captureChoices[tile]!.color : [16, 24, 32, 255]
            for (let channel = 0; channel < 4; channel++) {
              const value = rgba[(y * width + x) * 4 + channel]
              if (value !== color[channel]) return { x, y, channel, value, expected: color[channel] }
            }
          }
          return null
        }).toBeNull()
      }
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try { await info.attach('choice-releases', { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' }) }
    catch (error) { failures.push(error) }
    try { await info.attach('choice-events', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }) }
    catch (error) { failures.push(error) }
    try { await game.stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Choice release or cleanup failed', { cause: failures[0] })
  })

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: dragging a choice keeps its original Click position and the current release`, async ({ page }, info) => {
    test.setTimeout(90000)
    const failures: unknown[] = [], observations: unknown[] = [],
      game = await launchWindowAttention(page, backend, binary, mouseClickOriginSource),
      canvas = game.surface('Drag choice').locator('canvas[data-window-id]')
    let pressed = false
    let captured: Awaited<ReturnType<typeof canvasPixels>> | undefined
    try {
      await expect(canvas).toHaveJSProperty('width', 320)
      await expect(canvas).toHaveJSProperty('height', 180)
      await canvas.scrollIntoViewIfNeeded()
      await canvas.evaluate((node) => {
        const target = node as HTMLCanvasElement
        window.clickOriginEvents = []
        for (const type of ['mousedown', 'mouseup'] as const)
          target.addEventListener(type, (event) => {
            const rect = target.getBoundingClientRect()
            if (window.clickOriginEvents.length < 24) window.clickOriginEvents.push({ type,
              x: (event.clientX - rect.left) * 320 / rect.width,
              y: (event.clientY - rect.top) * 180 / rect.height,
              button: event.button, detail: event.detail, trusted: event.isTrusted })
          })
      })
      let round = 0
      for (const [index, downX, upX, selected, mode] of [
        [0, 40, 240, 'left', 'single'], [1, 240, 40, 'right', 'single'],
        [0, 40, 240, 'left', 'equal'], [1, 240, 40, 'right', 'equal'],
        [0, 40, 240, 'left', 'adjacent'], [1, 240, 40, 'right', 'adjacent'],
      ] as const) {
        const double = mode !== 'single', delta = mode === 'adjacent' ? 1 : 0,
          first = await pointerPixel(canvas, downX, 30), down = await pointerPixel(canvas, downX + delta, 30 + delta)
        if (double) {
          // The second press is either equal or one pixel away, matching the
          // two controlled SDK gestures. Release still crosses the choice.
          await page.mouse.click(first.x, first.y, { clickCount: 1 }); round++
        }
        const count = double ? 2 : 1, trace = (mode === 'adjacent' ? mouseAdjacentDoubleOriginExpected
          : double ? mouseNativeDoubleOriginExpected : mouseClickOriginExpected)[index]
        await page.mouse.move(down.x, down.y); await page.mouse.down({ clickCount: count }); pressed = true
        const doubleMarker = `drag-double:${round}:${selected}:${downX - (selected === 'right' ? 160 : 0)},30`
        if (double) await expect(page.getByText(doubleMarker, { exact: true })).toBeVisible({ timeout: 20000 })
        await expect(page.getByText(`drag-down:${round}:${double ? '72|72' : '8|8'}`, { exact: true })).toBeVisible()
        const up = await pointerPixel(canvas, upX, 90)
        await page.mouse.move(up.x, up.y); await page.mouse.up({ clickCount: count }); pressed = false
        await expect(page.getByText(`drag-choice:${++round}:${selected}:${trace}`, { exact: true }))
          .toBeVisible({ timeout: 20000 })
        if (double) await expect(page.getByText(doubleMarker, { exact: true })).toHaveCount(1)
        await expect.poll(async () => {
          const image = captured = await canvasPixels(canvas)
          if (image.width !== 320 || image.height !== 180) return { dimensions: [image.width, image.height] }
          if (image.bounds.width !== 320 || image.bounds.height !== 180) return { cssDimensions: [image.bounds.width, image.bounds.height] }
          for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) {
            const color = y < 140 ? x < 160 ? [32, 64, 96, 255] : [96, 64, 32, 255]
              : selected === 'left' ? [32, 112, 64, 255] : [112, 64, 32, 255], at = (y * 320 + x) * 4
            for (let c = 0; c < 4; c++) if (image.rgba[at + c] !== color[c])
              return { x, y, channel: c, actual: image.rgba[at + c], expected: color[c] }
          }
          return null
        }).toBeNull()
        observations.push({ selected, mode, firstDown: [downX, 30], down: [downX + delta, 30 + delta], up: [upX, 90], trace,
          width: captured!.width, height: captured!.height, bounds: captured!.bounds, devicePixelRatio: captured!.devicePixelRatio })
        const label = `drag-selected-${mode}-${selected}`
        await info.attach(label, { body: await canvas.screenshot({ scale: 'css', timeout: 5000 }), contentType: 'image/png' })
        await info.attach(label + '-rgba', { body: Buffer.from(captured!.rgba), contentType: 'application/octet-stream' })
      }
      const events = await page.evaluate(() => window.clickOriginEvents)
      expect(events.map((event) => [event.type, Math.trunc(event.x), Math.trunc(event.y), event.button, event.detail, event.trusted]))
        .toEqual([
          ['mousedown', 40, 30, 0, 1, true], ['mouseup', 240, 90, 0, 1, true],
          ['mousedown', 240, 30, 0, 1, true], ['mouseup', 40, 90, 0, 1, true],
          ['mousedown', 40, 30, 0, 1, true], ['mouseup', 40, 30, 0, 1, true],
          ['mousedown', 40, 30, 0, 2, true], ['mouseup', 240, 90, 0, 2, true],
          ['mousedown', 240, 30, 0, 1, true], ['mouseup', 240, 30, 0, 1, true],
          ['mousedown', 240, 30, 0, 2, true], ['mouseup', 40, 90, 0, 2, true],
          ['mousedown', 40, 30, 0, 1, true], ['mouseup', 40, 30, 0, 1, true],
          ['mousedown', 41, 31, 0, 2, true], ['mouseup', 240, 90, 0, 2, true],
          ['mousedown', 240, 30, 0, 1, true], ['mouseup', 240, 30, 0, 1, true],
          ['mousedown', 241, 31, 0, 2, true], ['mouseup', 40, 90, 0, 2, true],
        ])
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    if (failures.length && captured) for (const attach of [
      () => info.attach('drag-choice-last-captured-rgba', { body: Buffer.from(captured!.rgba), contentType: 'application/octet-stream' }),
      async () => info.attach('drag-choice-failed-screen', { body: await canvas.screenshot({ scale: 'css', timeout: 5000 }), contentType: 'image/png' }),
    ]) try { await attach() } catch (error) { failures.push(error) }
    try {
      await info.attach('mouse-click-origin', { contentType: 'application/json', body: JSON.stringify({
        observations, events: await page.evaluate(() => window.clickOriginEvents),
        source: mouseClickOriginSource, logs: await page.locator('#logs').innerText(),
        lastCanvas: captured && { width: captured.width, height: captured.height, bounds: captured.bounds, devicePixelRatio: captured.devicePixelRatio },
        scope: 'Trusted left-button down/move/up, with explicit browser click counts, inside the same game canvas. Equal/adjacent-press DoubleClick uses the stock first point before the second MouseDown with ssDouble, observable while held; MouseUp keeps release and does not repeat DoubleClick. All actions and every backing pixel stay strict. Screen PNGs retain fractional CSS placement. This verifies native callback order for admitted primary browser double clicks, not OS double-click recognition thresholds.' }, null, 2) })
    } catch (error) { failures.push(error) }
    try { if (pressed) await page.mouse.up() } catch (error) { failures.push(error) }
    try { await game.stop() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Drag choice or cleanup failed', { cause: failures[0] })
  })
