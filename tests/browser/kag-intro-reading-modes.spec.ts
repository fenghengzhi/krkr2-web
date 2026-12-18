import { expect, test } from '@playwright/test'
import { originalIntroduction } from '../helpers/kag-intro-package.ts'
import { kagIntroSource, kagIntroStateExpression } from '../helpers/kag-intro-observation.ts'
import { observeCells } from '../helpers/dialogue-counters.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'

interface Reading {
  label: string; waiting: boolean; line: boolean; page: boolean; row: number; column: number
  status: number; links: number; background: string; image: string; tag: string
  auto: boolean; skip: number; stable: boolean; sleep: boolean; checked: boolean; read: boolean
  pageWait: number; lineWait: number
}
const stateExpression = `(function(){var state=${kagIntroStateExpression};if(state=="pending")return state;
  return [state,int(kag.autoMode),kag.skipMode,int(kag.inStable),int(kag.inSleep),
    int(kag.autoModeMenuItem.checked),int(kag.getCurrentRead()),kag.autoModePageWait,kag.autoModeLineWait].join("|");})()`
// HistoryLayer.reline reserves its last ring slot for currentLine. At [l]
// that text is still live. dispInit would commit it on opening the history
// panel, which would also interrupt the automatic reading under test.
const historyExpression = String.raw`(function(){var h=kag.historyLayer,lines=[];
  for(var i=0;i<h.dataLines-1;i++)lines.add(string(h.getLine(i)));
  lines.add(h.currentLine);return lines.join("\n");})()`
const cursor = (state: Reading) => [state.label, state.row, state.column, state.status,
  state.tag, state.links, state.background, state.image]
const normalize = (text: string) => text.replace(/\s+/g, ' ').trim()
const routePhrases = [
  'using a script language called TJS.',
  'Kirikiri composes screens by overlaying multiple sheets called layers.',
  'PCM, with independent volume control for each.',
  'which performs mutual conversion between image formats with transparency.',
]

for (const backend of ['asyncify', 'jspi'] as const)
  test(`${backend}: unchanged Introduction supports automatic reading, cancellation, manual continuation and skipping a read route up to its choice`, async ({ page }, info) => {
    test.setTimeout(180000)
    const failures: unknown[] = [], errors: string[] = [], observations: unknown[] = [],
      canvas = page.locator('#stage canvas[data-window-id]'), input = page.locator('#stage textarea.game-text-input'),
      { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 })
    let loaded = false, exited = false, pressed: string | undefined
    page.on('pageerror', (error) => errors.push(error.message))
    await observeCells(page, backend, () => true)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const counters = async (stage: string) => {
      const worker = page.workers().find(worker => worker.url().includes('session.worker'))
      let timeout: ReturnType<typeof setTimeout> | undefined
      try {
        if (!worker) throw new Error('Missing game Worker')
        const counts = await Promise.race([
          worker.evaluate(() => Reflect.get(globalThis, '__dialogue')),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(new Error('Worker did not return counters')), 1500)
          }),
        ])
        if (!counts) throw new Error('Missing dialogue counters')
        observations.push({ stage, counts, at: Date.now() })
      } catch (error) {
        observations.push({ stage, counterError: String(error), at: Date.now() })
      } finally { clearTimeout(timeout) }
    }
    const state = async (keep = false): Promise<Reading | undefined> => {
      const raw = await read(stateExpression, keep)
      if (raw === 'pending') return
      const fields = raw.split('|'); expect(fields).toHaveLength(19)
      return { label: fields[0]!, waiting: fields[1] === '1', line: fields[2] === '1', page: fields[3] === '1',
        row: Number(fields[4]), column: Number(fields[5]), status: Number(fields[6]), links: Number(fields[7]),
        background: fields[8]!, image: fields[9]!, tag: fields[10]!, auto: fields[11] === '1', skip: Number(fields[12]),
        stable: fields[13] === '1', sleep: fields[14] === '1', checked: fields[15] === '1', read: fields[16] === '1',
        pageWait: Number(fields[17]), lineWait: Number(fields[18]) }
    }
    const until = async (name: string, accepts: (state: Reading) => boolean, timeout = 15000, keep = false) => {
      let found: Reading | undefined
      const began = Date.now()
      try {
        await expect.poll(async () => { found = await state(keep); return !!found && accepts(found) }, { timeout, message: name }).toBe(true)
      } catch (error) {
        observations.push({ failedStage: name, timeout, elapsedMs: Date.now() - began, lastReply: found, error: String(error) })
        throw error
      }
      observations.push({ stage: name, state: found, elapsedMs: Date.now() - began })
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
      return found!
    }
    const isWait = (value: Reading) => value.label.startsWith('*about_kirikiri') && value.waiting && value.stable &&
      !value.auto && !value.checked && value.skip === 0 && !value.sleep &&
      ((value.line && value.tag === 'l') || (value.page && value.tag === 'p'))
    const isChoice = (value: Reading, label: string, links: number) => value.label === label && value.status === 0 &&
      value.tag === 's' && value.stable && value.sleep && value.links === links && value.skip === 0
    const key = async (name: string) => {
      // Stock checkProceedingKey also reads the physical Return state. As in
      // the existing history route, observe only after one real key release.
      await canvas.focus(); await expect(input).toBeFocused()
      pressed = name
      await page.keyboard.press(name, { delay: 200 })
      pressed = undefined
      observations.push({ key: name, holdMilliseconds: 200, released: Date.now() })
    }
    const capture = async (name: string) => {
      await canvas.scrollIntoViewIfNeeded()
      await info.attach(name, { body: await canvas.screenshot({ timeout: 5000 }), contentType: 'image/png' })
    }
    const historyContainsRoute = (text: string, count: number) => {
      const normalized = normalize(text)
      for (const phrase of routePhrases) expect(normalized.split(phrase).length - 1, phrase).toBe(count)
      expect(normalized).not.toContain('KAG is a kit for creating')
    }
    const stoppedChoice = async (before: Reading, text: string) => {
      // Observe beyond both configured auto waits. A real [s] must keep its
      // cursor even while Auto Mode is still checked; no input releases it.
      const start = Number(await read('System.getTickCount()'))
      expect(Number.isFinite(start)).toBe(true)
      expect(before.pageWait).toBeGreaterThan(0); expect(before.lineWait).toBeGreaterThan(0)
      await expect.poll(async () => Number(await read('System.getTickCount()')) - start,
        { timeout: 5000 }).toBeGreaterThan(before.pageWait + before.lineWait)
      expect(await state()).toEqual(before)
      expect(await read(historyExpression)).toBe(text)
    }
    try {
      const bytes = await originalIntroduction()
      await info.attach('original-introduction.xp3', { body: bytes, contentType: 'application/octet-stream' })
      await page.locator('#files').setInputFiles({ name: 'kag3_intro.xp3', mimeType: 'application/octet-stream', buffer: bytes }); loaded = true
      await expect(page.locator('#evaluate')).toBeEnabled({ timeout: 30000 })
      const fullscreen = page.locator('.leave-fullscreen'); if (await fullscreen.isVisible()) await fullscreen.click()
      await expect(canvas).toHaveCount(1); await expect(canvas).toHaveAttribute('width', '640'); await expect(canvas).toHaveAttribute('height', '480')
      await until('original title', (value) => isChoice(value, '*syokai_start', 3) && !value.auto)
      await clickLink(0, '*about_kirikiri')
      const first = await until('first unread paragraph', (value) => isWait(value) && value.label === '*about_kirikiri')
      expect(first.read).toBe(false)
      expect(await read('int(kag.autoRecordPageShowing)')).toBe('1')
      const firstHistory = await read(historyExpression)
      expect(normalize(firstHistory)).toBe('Kirikiri is software used to perform various tasks ' + routePhrases[0])

      await key('a')
      await until('automatic reading has advanced', (value) => value.auto && value.checked && value.skip === 0 &&
        (value.row !== first.row || value.column !== first.column))
      await key('a')
      const cancelled = await until('cancelled auto waits for the reader', isWait)
      const cancelledHistory = await read(historyExpression)
      expect(normalize(cancelledHistory).startsWith(normalize(firstHistory))).toBe(true)
      expect(await state()).toEqual(cancelled)
      await capture('auto-cancelled-at-original-wait')
      await key('Enter')
      const continued = await until('Return continues from the cancelled wait', (value) => isWait(value) &&
        (value.row !== cancelled.row || value.column !== cancelled.column || value.label !== cancelled.label))
      const continuedHistory = await read(historyExpression)
      expect(normalize(continuedHistory).startsWith(normalize(cancelledHistory))).toBe(true)
      expect(normalize(continuedHistory).length).toBeGreaterThan(normalize(cancelledHistory).length)
      observations.push({ manualContinuation: { before: cursor(cancelled), after: cursor(continued) } })

      await key('a')
      const automaticChoice = await until('automatic reading stops at Return to Menu',
        (value) => isChoice(value, '*about_kirikiri4', 1) && value.auto && value.checked, 90000)
      const automaticHistory = await read(historyExpression)
      expect(normalize(automaticHistory).startsWith(normalize(continuedHistory))).toBe(true)
      historyContainsRoute(automaticHistory, 1)
      await stoppedChoice(automaticChoice, automaticHistory)
      await capture('auto-stopped-at-original-choice')
      await key('a')
      const choiceCancelled = await until('Auto Mode can be cancelled at a choice',
        (value) => isChoice(value, '*about_kirikiri4', 1) && !value.auto && !value.checked)
      expect(cursor(choiceCancelled)).toEqual(cursor(automaticChoice))
      expect(await read(historyExpression)).toBe(automaticHistory)
      await clickLink(0, '*to_syokai_start')
      await until('title after automatic route', (value) => isChoice(value, '*syokai_start', 3) && !value.auto)

      // F is "next choice/unread": replay only after completing the route
      // above, so the test never silently treats an unread-label stop as EOF.
      await clickLink(0, '*about_kirikiri')
      await until('read route entered again', (value) => isWait(value) && value.label === '*about_kirikiri' && value.read)
      expect(await read('int(kag.skipToNextStopMenuItem.enabled)')).toBe('1')
      await counters('before F')
      await key('f')
      let skippedChoice: Reading
      try {
        skippedChoice = await until('F stops at the same original choice',
          (value) => isChoice(value, '*about_kirikiri4', 1) && !value.auto && !value.checked, 15000, true)
      } finally { await counters('after F observation') }
      const skippedHistory = await read(historyExpression)
      historyContainsRoute(skippedHistory, 2)
      expect(normalize(skippedHistory).startsWith(normalize(automaticHistory))).toBe(true)
      await stoppedChoice(skippedChoice, skippedHistory)
      await capture('skip-stopped-at-original-choice')
      await info.attach('original-reading-history', { body: skippedHistory, contentType: 'text/plain' })
      await clickLink(0, '*to_syokai_start')
      await until('title after skipped route', (value) => isChoice(value, '*syokai_start', 3) && !value.auto)
      expect(await read('kag.current.links[2].exp')).toContain('kag.shutdown()')
      await clickLink(2, '')
      await expect(page.locator('#status')).toHaveText('待机', { timeout: 15000 })
      await expect(canvas).toHaveCount(0)
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
      expect(errors).toEqual([]); await expect(page.locator('#logs .error')).toHaveCount(0); exited = true
    } catch (error) { failures.push(error) }
    for (const report of [
      () => info.attach('original-reading-modes', { contentType: 'application/json', body: JSON.stringify({ source: kagIntroSource, backend,
        observations, errors, exited, failures: failures.map(String),
        scope: 'Unchanged original Introduction. Real A toggles Auto Mode, Return continues after cancellation, F skips an already-read route. Both routes stop at the authored selection, retain full History, return to the title and use original Exit. Read-only console observations occur after key release. No replacement script, handler invocation, speed change or clock manipulation.' }, null, 2) }),
      async () => info.attach('original-reading-modes-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }),
    ]) try { await report() } catch (error) { failures.push(error) }
    if (pressed) try { await page.keyboard.up(pressed) } catch (error) { failures.push(error) }
    if (loaded && !exited) try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
    } catch (error) { failures.push(error) }
    if (failures.length) throw new AggregateError(failures, 'Original reading modes or cleanup failed', { cause: failures[0] })
  })
