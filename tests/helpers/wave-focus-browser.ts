import { expect, test, type Frame, type Page, type TestInfo } from '@playwright/test'
import { enableGameSound } from './enable-game-sound.ts'
import type { CapturedPhaseAudio } from './web-phase-vocoder.ts'
import type { SoundSnapshot } from '../../src/engine/ports/audio.ts'
import { watchWaveFocus, type FocusWindow } from './wave-focus-observer.ts'
import { evaluate } from './browser-expression.ts'
import { pointerPixel } from './pointer-pixel.ts'
import { xp3Fixture } from './xp3-fixtures.ts'
import { waveFocusGameFiles, waveFocusSource } from './wave-focus.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, beginPhaseCapture,
  endPhaseCapture, attachPhaseCapture, nativePhasePosition, expectPhaseVoiceClosed } from './web-phase-vocoder.ts'

export function focusRelease(binary: boolean) {
  const config = 'wsmute=deactive\r\nwsmutevol=25\r\n', files = { ...waveFocusGameFiles(), 'focus.tjs': waveFocusSource,
    'startup.tjs': binary
      ? 'Scripts.compileStorage("focus.tjs",System.dataPath+"focus.cjs",false,true,false);Scripts.execStorage(System.dataPath+"focus.cjs");focusMenu();'
      : 'Scripts.execStorage("focus.tjs");focusMenu();' }
  return [
    { name: 'Focus.exe', mimeType: 'application/octet-stream', buffer: Buffer.from([77, 90]) },
    { name: 'Focus.cf', mimeType: 'text/plain', buffer: Buffer.from(config, 'ascii') },
    { name: 'data.xp3', mimeType: 'application/octet-stream', buffer: xp3Fixture(files).bytes },
  ]
}

export function checkWaveRecording(output: CapturedPhaseAudio, before: SoundSnapshot, after: SoundSnapshot, muted: boolean) {
  const seconds = muted ? 1.25 : .5, expected = .5 * (muted ? 10 ** (-3010 / 2000) : 1)
  expect(before.status).toBe('play'); expect(before.paused).toBe(false)
  expect(after.id).toBe(before.id); expect(after.paused).toBe(false)
  const advanced = (after.position - before.position + before.sampleCount) % before.sampleCount
  expect(advanced).toBeGreaterThan(0)
  expect(after.status).toBe('play'); expect(after.volume).toBe(100000)
  expect(output.channels).toHaveLength(2); expect(output.channels[1]).toEqual(output.channels[0])
  const left = output.channels[0]!
  expect(left).toHaveLength(Math.ceil(output.sampleRate * seconds))
  let real = 0, imaginary = 0
  for (let frame = 0; frame < left.length; frame++) {
    const sample = left[frame]!
    if (!Number.isFinite(sample)) throw new Error(`Nonfinite background audio at ${frame}`)
    const angle = 2 * Math.PI * 750 * frame / output.sampleRate
    real += sample * Math.cos(angle); imaginary += sample * Math.sin(angle)
  }
  const amplitude = Math.hypot(real, imaginary) * 2 / left.length
  expect(Math.abs(amplitude - expected)).toBeLessThan(expected * .01 + .0001)
  if (muted) expect(output.events.filter(({ message }) => message.type === 'event' && message.event.type === 'label').length).toBeGreaterThan(0)
  return { amplitude, expected }
}

async function openEmbeddedGame(driver: Page, url: string): Promise<Frame> {
  const shelf = new URL('/focus-with-notes.html', url).href
  await driver.route(shelf, route => route.fulfill({ contentType: 'text/html',
    body: `<!doctype html><title>Reading notes</title>
      <iframe name="story" title="Story" allow="autoplay"
        style="position:fixed;inset:0 auto auto 0;border:0;width:calc(100% - 210px);height:100%"></iframe>
      <label style="position:fixed;right:10px;top:20px">Notes<input id="notes" style="display:block;width:170px"></label>` }))
  await driver.goto(shelf)
  const frame = driver.frame({ name: 'story' })
  if (!frame) throw new Error('Missing story frame')
  await frame.goto(url)
  return frame
}

export async function runWaveFocus(driver: Page, info: TestInfo, backend: string, binary: boolean,
  baseURL: string, connection: 'chromium-no-defaults' | 'embedded-game'): Promise<void> {
    info.setTimeout(120000)
    const context = driver.context(), failures: unknown[] = [], errors: string[] = [], observations: unknown[] = []
    let other: Page | undefined, transitions = ''
    driver.on('pageerror', (error) => errors.push(error.message))
    await observeNativePhaseMixer(driver)
    const url = new URL(`/?backend=${backend}`, baseURL).href, embedded = connection === 'embedded-game',
      page = embedded ? await openEmbeddedGame(driver, url) : driver
    if (!embedded) await driver.goto(url)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const canvas = page.locator('.game-window').filter({ has: page.locator('.game-window-title', { hasText: /^Background music level$/ }) }).locator('canvas[data-window-id]'),
      environment = () => page.evaluate(() => ({ focused: document.hasFocus(), hidden: document.hidden,
        commands: (globalThis as FocusWindow).__focusCommands ?? [],
        events: (globalThis as FocusWindow).__focusEvents ?? [], dropped: (globalThis as FocusWindow).__focusDropped ?? 0 })),
      waitFocus = async (muted: boolean) => {
        await expect.poll(async () => {
          const state = await environment(), last = state.commands.at(-1)
          return { focused: state.focused, muted: last?.muted, volume: last?.volume, acknowledged: last?.acknowledged }
        }).toEqual({ focused: !muted, muted, volume: 25000, acknowledged: true })
      }, switchFocus = async (background: boolean) => {
        const before = await environment()
        if (embedded) {
          // Return via the browser's own reverse tab order. This enters
          // the child document before targeting the console, including on
          // Firefox where a click while scrolling from the parent can stay
          // in Notes. Check the actual frame owner and the final input.
          if (!background && info.project.name === 'firefox') {
            await driver.keyboard.press('Shift+Tab')
            await expect.poll(() => driver.evaluate(() =>
              document.activeElement === document.querySelector('iframe[name=story]'))).toBe(true)
          }
          const target = background ? driver.locator('#notes') : page.locator('#expression')
          await target.click()
          await expect(target).toBeFocused()
        } else if (background) {
          if (!other) {
            other = await context.newPage(); await other.goto('about:blank')
            await other.setContent('<button>Read another page while music continues</button>')
          }
          await other.bringToFront(); await other.getByRole('button').click()
        } else await driver.bringToFront()
        await waitFocus(background)
        const after = await environment(), events = after.events.slice(before.events.length)
        expect(after.dropped).toBe(0)
        expect(after.commands.length).toBeGreaterThan(before.commands.length)
        // The frame's document focus getter can settle after the trusted
        // event. waitFocus above requires both that state and mixer delivery.
        const windowEvent = events.some((event) => event.type === (background ? 'blur' : 'focus') &&
          event.trusted && (embedded ? !event.hidden : event.focused === !background))
        // Firefox may only deliver a trusted focusin on the returning
        // frame's active control. Verify both documents actually changed
        // owners, in addition to the trusted event and the new mixer reply.
        const returned = embedded && !background && !before.focused && !before.hidden &&
          after.focused && !after.hidden && events.some(event => event.type === 'focusin' &&
            event.trusted && event.focused && !event.hidden)
        if (returned) expect(await driver.evaluate(() =>
          document.activeElement === document.querySelector('iframe[name=story]'))).toBe(true)
        expect(windowEvent || returned).toBe(true)
        if (embedded) expect(after.hidden).toBe(false)
        transitions += background ? 'D' : 'A'
        await expect(page.getByText('focus-app:' + transitions, { exact: true })).toHaveCount(1)
        observations.push({ stage: (embedded ? 'embedded-window' : 'actual-tab') + (background ? '-deactivated' : '-activated'), before, after })
      }, hear = async (stage: string, muted: boolean) => {
        const before = await nativePhasePosition(page), state = await environment(), seconds = muted ? 1.25 : .5
        expect(before.snapshot.status).toBe('play'); expect(before.snapshot.paused).toBe(false)
        expect(state.focused).toBe(!muted)
        await beginPhaseCapture(page, seconds, { positionVoiceOnComplete: before.snapshot.id })
        const output = await endPhaseCapture(page), after = output.completionPosition?.observation?.snapshot,
          expected = .5 * (muted ? 10 ** (-3010 / 2000) : 1)
        await attachPhaseCapture(info, stage, output, { before, after, state, expectedAmplitude: expected,
          nativeAttenuation: muted ? -3010 : 0 })
        expect(output.completionPosition?.error).toBeUndefined(); expect(after).toBeDefined()
        expect(after!.id).toBe(before.snapshot.id)
        const { amplitude } = checkWaveRecording(output, before.snapshot, after!, muted)
        observations.push({ stage, state, before, after, amplitude, expected })
      }, click = async (x: number, marker: string) => {
        // The borderless story frame starts at the top-left of the viewport.
        const point = await pointerPixel(canvas, x, 30); await driver.mouse.click(point.x, point.y)
        await expect(page.getByText(marker, { exact: true })).toHaveCount(1)
      }
    try {
      // The player's explicit preference to keep a game running in the
      // background is independent of the game's own background music level.
      await page.locator('#pause-background').uncheck()
      await page.locator('#project-mode').selectOption('auto')
      await page.locator('#files').setInputFiles(focusRelease(binary))
      await expect(page.getByText('focus-ready:0:deactive:25', { exact: true })).toBeVisible()
      const runtime = page.locator('#runtime-info')
      await expect(runtime).toHaveText(backend === 'auto' ? /^(JSPI|ASYNCIFY) · / : new RegExp('^' + backend.toUpperCase() + ' · '))
      observations.push({ stage: 'backend', requested: backend, actual: await runtime.textContent() })
      await expect(canvas).toBeVisible(); await evaluate(page, 'focusMonitor()', 'game://./Focus.exe')
      await enableGameSound(page)
      await openPhaseCapture(page); await page.evaluate(watchWaveFocus); await hear('foreground-music', false)

      await switchFocus(true); await hear('background-music-at-shipped-level', true)
      await expect(page.locator('#status')).toHaveText('运行中')
      await switchFocus(false); await hear('foreground-music-restored', false)

      const previous = await nativePhasePosition(page)
      await click(40, 'focus-reopened:0')
      await expectPhaseVoiceClosed(page, previous.snapshot.id)
      await evaluate(page, 'System.getArgument("-wsmute")+":"+System.getArgument("-wsmutevol")', 'never:100')
      await switchFocus(true); await hear('new-wave-keeps-shipped-minimum-and-volume', true)
      await switchFocus(false); await hear('new-wave-restored', false)
      await click(120, 'focus-paused:1')
      const paused = await nativePhasePosition(page)
      await beginPhaseCapture(page, .1)
      const silence = await endPhaseCapture(page)
      await attachPhaseCapture(info, 'explicit-game-pause', silence, { paused })
      for (const plane of silence.channels) expect(plane).toEqual(Array(plane.length).fill(0))
      expect((await nativePhasePosition(page)).snapshot.position).toBe(paused.snapshot.position)
      await click(120, 'focus-paused:0'); await hear('explicit-game-resume', false)
      await evaluate(page, 'focusTransitions', 'DADA')
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try { await info.attach('wave-focus-observations', { body: JSON.stringify({ connection, project: info.project.name,
      scope: embedded ? 'Trusted focus between the visible game frame and its parent notes field, mixer replies and PCM. No tab switch.'
        : 'Real browser tab activation and trusted top-level focus events, original mixer commands and captured PCM. No synthetic focus or volume.',
      observations, state: await environment(),
      errors, logs: await page.locator('#logs').innerText() }), contentType: 'application/json' }) }
    catch (error) { failures.push(error) }
    try { await other?.close(); await driver.bringToFront() } catch (error) { failures.push(error) }
    try { await page.evaluate(() => (globalThis as FocusWindow).__closeFocusObserver?.()); await closePhaseCapture(page) }
    catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机'); await expect(canvas).toHaveCount(0)
      await expect.poll(() => driver.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    if (failures.length) throw new AggregateError(failures, 'Wave background music or cleanup failed', { cause: failures[0] })
}
