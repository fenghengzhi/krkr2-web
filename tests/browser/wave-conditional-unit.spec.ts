import { expect, test } from '@playwright/test'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { conditionalGameFiles, conditionalSource } from '../helpers/wave-conditional-unit.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, beginPhaseCapture,
  endPhaseCapture, attachPhaseCapture, expectPhaseVoiceClosed, nativePhasePosition } from '../helpers/web-phase-vocoder.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: conditional music plays its first middle phrase and drives the game branch before later-loop transitions`, async ({ page }, info) => {
    test.setTimeout(120000)
    const failures: unknown[] = [], errors: string[] = []
    let voiceId: number | undefined
    page.on('pageerror', (error) => errors.push(error.message))
    await observeNativePhaseMixer(page); await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const canvas = page.locator('.game-window').filter({ has: page.locator('.game-window-title', {
      hasText: /^Conditional music phrases$/,
    }) }).locator('canvas[data-window-id]'), click = async (x: number, y = 30) => {
      const point = await pointerPixel(canvas, x, y); await page.mouse.click(point.x, point.y)
    }, pause = async (serial: number) => {
      await click(90); await expect(page.getByText(`branch-paused:${serial}`, { exact: true })).toBeVisible()
      const before = await nativePhasePosition(page)
      expect(before.snapshot.id).toBe(voiceId)
      expect(before.snapshot.paused).toBe(true)
      await beginPhaseCapture(page, .1); const silence = await endPhaseCapture(page)
      await attachPhaseCapture(info, `branch-paused-${serial}`, silence, { before })
      for (const plane of silence.channels) expect(plane).toEqual(Array(plane.length).fill(0))
      expect((await nativePhasePosition(page, voiceId)).snapshot.position).toBe(before.snapshot.position)
    }, fullQueue = async (serial: number) => {
      // 4 startup + 8 background units of 1000 frames at 8 kHz contain
      // exactly 15 phrases. A real click can take more than one unit.
      if (voiceId === undefined) throw new Error('Missing the preceding branch voice')
      await expectPhaseVoiceClosed(page, voiceId)
      const queued = (await nativePhasePosition(page)).snapshot
      expect(queued.id).not.toBe(voiceId)
      voiceId = queued.id
      await expect.poll(async () => {
        const { snapshot } = await nativePhasePosition(page, queued.id)
        return [snapshot.status, snapshot.paused, snapshot.position, ...snapshot.flags.slice(0, 2)]
      }, { timeout: 10000 }).toEqual(['play', true, 0, 1, 15])
      await beginPhaseCapture(page, .125)
      const held = await endPhaseCapture(page)
      await attachPhaseCapture(info, `branch-${serial}-queued`, held, { queued })
      expect(held.channels).toHaveLength(2)
      for (const plane of held.channels) {
        expect(plane).toHaveLength(Math.ceil(held.sampleRate * .125))
        expect(plane.findIndex(sample => sample !== 0)).toBe(-1)
      }
      expect(held.events.filter(({ message }) => message.type === 'event' &&
        (message.event.type === 'label' || message.event.type === 'ended') && message.event.id === queued.id)).toEqual([])
      await evaluate(page, '[branchMusic.samplePosition,branchMusic.journal.count,branchMusic.flags[1]].join("|")', '0|0|15')
    }, hear = async (serial: number, x: number, middle: boolean, scripted = false, y = 30, flag = 1) => {
      const late = serial === 6 || serial === 8
      await beginPhaseCapture(page, late ? 3 : 2); await click(x, y)
      await expect(page.getByText(`branch-choice:${serial}:${middle ? 'middle' : 'next'}`, { exact: true })).toBeVisible()
      const output = await endPhaseCapture(page)
      const windows: [number, number, number][] = [[.012, .042, 400], [.062, .092, middle ? 800 : 1200],
        [.162, .192, scripted ? 800 : 1200]]
      const phrases = scripted ? Array.from({ length: late ? 16 : 6 }, (_, index) =>
        index < 5 || (index >= 15 && flag === 0) ? 'middle' : 'next') : []
      for (let index = 2; index < phrases.length; index++)
        windows.push([index / 10 + .062, index / 10 + .092, phrases[index] === 'middle' ? 800 : 1200])
      await attachPhaseCapture(info, `branch-${serial}-actual-music`, output, { middle, scripted, flag, phrases, sourceRate: 8000, windows })
      const labels = output.events.flatMap(({ message }) =>
        message.type === 'event' && message.event.type === 'label' &&
          (message.event.label === 'middle' || message.event.label === 'next') ? [message.event] : [])
      expect(labels[0]?.label).toBe(middle ? 'middle' : 'next')
      if (scripted) expect(labels.slice(0, phrases.length).map(event => event.label)).toEqual(phrases)
      const playing = labels[0]!.id
      expect([...new Set(labels.map(event => event.id))]).toEqual([playing])
      if (voiceId !== undefined) {
        // The long pauses above already checked replacement before
        // listening. A seek or Stop/Play on that voice keeps its id.
        if ([3, 9].includes(serial)) {
          expect(playing).not.toBe(voiceId)
          await expectPhaseVoiceClosed(page, voiceId)
        } else expect(playing).toBe(voiceId)
      }
      voiceId = playing
      expect((await nativePhasePosition(page)).snapshot.id).toBe(playing)
      expect(output.channels).toHaveLength(2)
      const left = output.channels[0]!, right = output.channels[1]!, first = left.findIndex((sample) => Math.abs(sample) > .002)
      expect(first).toBeGreaterThanOrEqual(0)
      expect(left.length - first).toBeGreaterThan(output.sampleRate * (scripted ? phrases.length / 10 : .3))
      let zeros = 0, longest = 0
      for (let frame = first; frame < left.length; frame++) {
        if (!Number.isFinite(left[frame]!) || !Number.isFinite(right[frame]!) || right[frame] !== -left[frame]! / 2)
          throw new Error(`Conditional stereo differs at output frame ${frame}: ${left[frame]},${right[frame]}`)
        zeros = left[frame] === 0 ? zeros + 1 : 0; longest = Math.max(longest, zeros)
      }
      expect(longest).toBeLessThanOrEqual(Math.ceil(output.sampleRate / 8000) * 2)
      for (const [from, to, tone] of windows) {
        const start = first + Math.round(from * output.sampleRate), end = first + Math.round(to * output.sampleRate),
          amplitudes = [400, 800, 1200].map((frequency) => {
            let real = 0, imaginary = 0
            for (let frame = start; frame < end; frame++) {
              const phase = frame * 2 * Math.PI * frequency / output.sampleRate
              real += left[frame]! * Math.cos(phase); imaginary += left[frame]! * Math.sin(phase)
            }
            return 2 * Math.hypot(real, imaginary) / (end - start)
          })
        for (const [index, frequency] of [400, 800, 1200].entries())
          if (frequency === tone) expect(amplitudes[index]).toBeGreaterThan(.20)
          else expect(amplitudes[index]).toBeLessThan(.01)
      }
      await evaluate(page, '[branchMusic.first,branchMusic.flags[0],branchMusic.status].join("|")', `${middle ? 'middle' : 'next'}|${flag}|play`)
      if (scripted) await evaluate(page,
        '[' + phrases.map((_, i) => `branchMusic.journal[${i}]`).join(',') + '].join(",")', phrases.join(','))
    }
    try {
      await page.locator('#files').setInputFiles([
        { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(binary
          ? 'Scripts.compileStorage("branch.tjs","savedata/branch.cjs",false,true,false);Scripts.execStorage("savedata/branch.cjs");branchMenu();'
          : 'Scripts.execStorage("branch.tjs");branchMenu();') },
        { name: 'branch.tjs', mimeType: 'text/plain', buffer: Buffer.from(conditionalSource) },
        ...Object.entries(conditionalGameFiles()).map(([name, bytes]) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) })),
      ])
      await expect(page.getByText('branch-ready', { exact: true })).toBeVisible()
      await expect(page.getByText('branch-primed:1|0|0', { exact: true })).toBeVisible()
      await enableGameSound(page)
      await openPhaseCapture(page)
      await beginPhaseCapture(page, .1); const primed = await endPhaseCapture(page)
      await attachPhaseCapture(info, 'conditional-paused-startup', primed)
      for (const plane of primed.channels) expect(plane).toEqual(Array(plane.length).fill(0))
      await evaluate(page, '[branchMusic.flags[0],branchMusic.samplePosition,branchMusic.journal.count].join("|")', '1|0|0')
      await hear(0, 30, true); await pause(0)
      await hear(1, 60, true, false, 165); await pause(1)
      await hear(2, 180, false, false, 165); await pause(2)
      await click(120, 105)
      await expect(page.getByText('branch-scripted-ready:3', { exact: true })).toBeVisible()
      await evaluate(page, '[branchMusic.flags[0],branchMusic.samplePosition,branchMusic.journal.count].join("|")', '1|0|0')
      await hear(3, 30, true, true); await pause(3)
      await hear(4, 180, false, false, 165); await pause(4)
      // Both paused-seek buttons must retain the five startup phrases and
      // all ten queued with flag 1. Only phrase sixteen uses the new flag.
      await click(120, 105)
      await expect(page.getByText('branch-scripted-ready:5', { exact: true })).toBeVisible()
      await fullQueue(5)
      await hear(6, 150, true, true, 30, 0); await pause(6)
      await click(120, 105)
      await expect(page.getByText('branch-scripted-ready:7', { exact: true })).toBeVisible()
      await fullQueue(7)
      await hear(8, 210, true, true); await pause(8)
      await click(30, 135)
      await expect(page.getByText('branch-quiet-ready:8', { exact: true })).toBeVisible()
      await evaluate(page, '[branchMusic.status,branchMusic.flags[0]].join("|")', 'play|0')
      // The old loop is real silent PCM, so first audible output identifies
      // the public seek without substituting a timer or a callback timestamp.
      await hear(9, 180, true, true, 135)
      await info.attach('conditional-game-choice', { body: await canvas.screenshot(), contentType: 'image/png' })
      const focus = await pointerPixel(canvas, 10, 75)
      await page.mouse.click(focus.x, focus.y); await page.keyboard.press('Escape')
      await expect(page.getByText('branch-stopped', { exact: true })).toBeVisible()
      await beginPhaseCapture(page, .1); const stopped = await endPhaseCapture(page)
      await attachPhaseCapture(info, 'conditional-stopped', stopped)
      for (const plane of stopped.channels) expect(plane).toEqual(Array(plane.length).fill(0))
      await expect(page.locator('#logs .error')).toHaveCount(0); expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    try { await info.attach('conditional-game-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }) }
    catch (error) { failures.push(error) }
    try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Conditional music game or cleanup failed', { cause: failures[0] })
  })
