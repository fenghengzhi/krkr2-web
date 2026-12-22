import { readFileSync } from 'node:fs'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { test, expect, observeVideoFrames } from '../helpers/video-presentation-browser.ts'
import { launchWindowAttention, observeWindowAttentionStartup, type WindowStartupTiming } from '../helpers/web-window-attention.ts'
import { installFirstFrameRecoveryGate, videoFirstFrameRecoverySource,
  type FirstFrameRecoveryWindow, type RecoveryMode } from '../helpers/video-first-frame-recovery.ts'
import { installVideoAudioProbe, observeVideoAudio, observeVideoMedia } from '../helpers/video-audio-probe.ts'
import { installVideoAudioChannelProbe, observeVideoAudioChannels } from '../helpers/video-audio-channel-probe.ts'
import { installHandoffReadbacks, captureHandoff, type HandoffProbe } from '../helpers/video-handoff-capture.ts'
import { compareFirstFrameParents } from '../helpers/video-first-frame-controls.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
for (const path of ['recover', 'replay', 'rebuild'] as const) {
  const replay = path === 'replay', rebuild = path === 'rebuild'
  const scenario = rebuild ? 'a silent decoder with no delivered frames is replaced without losing the two paused layers'
    : replay ? 'an exhausted audio replacement replays silently once and restores the paused opening image'
    : 'a stalled cutscene candidate recovers with a real silent frame and preserves the paused game'
  test(`${backend}/${binary ? 'bytecode' : 'source'}: ${scenario}`, async ({ page }, info) => {
    test.setTimeout(90000)
    const failures: unknown[] = [], pixels: unknown[] = [], observations: unknown[] = []
    let game: Awaited<ReturnType<typeof launchWindowAttention>> | undefined
    await observeVideoFrames(page, { passive: true }); await installVideoAudioProbe(page)
    await installVideoAudioChannelProbe(page); await installHandoffReadbacks(page)
    await installFirstFrameRecoveryGate(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const startup = await observeWindowAttentionStartup(page), timing: WindowStartupTiming = {}
    const gate = () => page.evaluate(() => {
      const gate = (window as unknown as FirstFrameRecoveryWindow).firstFrameRecoveryGate
      return { attempts: gate.attempts, ends: gate.ends, frames: gate.frames, seeks: gate.seeks, replayRegistrations: gate.replayRegistrations,
        blockedRewinds: gate.blockedRewinds, pending: gate.pending(), progress: gate.progress, stop: gate.stop }
    })
    try {
      game = await launchWindowAttention(page, backend, binary, videoFirstFrameRecoverySource(replay, rebuild),
        [{ name: 'cutscene.mp4', mimeType: 'video/mp4',
          buffer: readFileSync(resolve('out/verification/video-tracks/numbered-multitrack.mp4')) }], true, timing, [
            'cutscene-opening', { text: 'cutscene-opened', timeout: 17000 }, 'cutscene-paused',
            { text: 'cutscene-recovery-ready', timeout: 17000 },
          ])
      await expect(page.getByText('cutscene-recovery-ready', { exact: true })).toBeVisible()
      const surface = game.surface('Cutscene recovery'), canvas = surface.locator('canvas[data-window-id]'),
        collect = async () => {
          const value = await captureHandoff(page, surface, (readback) => pixels.push(readback))
          pixels.push(value)
          return value
        },
        checkImage = <T extends ReturnType<HandoffProbe['capture']>>(value: T) => {
          expect(value.media.paused).toBe(true); expect(value.media.seeking).toBe(false)
          expect(value.production?.pixels).toEqual(value.reads.cpu)
          expect(value.reads.cpuRepeated).toEqual(value.reads.cpu)
          expect(value.reads.cpuRedrawn).toEqual(value.reads.cpu)
          for (const x of [0, 80]) {
            const painted: number[] = []
            for (let y = 0; y < 48; y++) {
              const from = (y * value.paint.width + x) * 4
              painted.push(...value.paint.pixels.slice(from, from + 64 * 4))
            }
            expect(painted).toEqual(value.reads.cpu)
          }
          return value
        }, capture = async () => checkImage(await collect()), before = await capture()
      expect((await gate()).attempts).toEqual([])
      const modes: RecoveryMode[] = rebuild ? ['rebuild'] : replay ? ['replay'] : ['recover', 'denied', 'cancel']
      if (replay) expect(before.media.position).toBe(0)
      for (const [round, mode] of modes.entries()) {
        await page.evaluate((mode: RecoveryMode) => {
          ;(window as unknown as FirstFrameRecoveryWindow).firstFrameRecoveryGate.arm = mode
        }, mode)
        await canvas.click({ position: { x: 80, y: 65 } })
        let parked: Awaited<ReturnType<typeof collect>> | undefined
        if (mode === 'cancel') {
          // Start the independent screenshot as soon as the candidate has
          // registered. Wait in the page for the real post-play callback.
          // The Stop capture listener samples the game again on the click.
          const deadline = performance.now() + 12000
          const waiting = await page.waitForFunction(() => {
            const gate = (window as unknown as FirstFrameRecoveryWindow).firstFrameRecoveryGate
            return gate.arm === undefined && gate.pending() === 1
          }, undefined, { polling: 25, timeout: 12000 })
          await waiting.dispose()
          const ready = page.waitForFunction(() =>
            (window as unknown as FirstFrameRecoveryWindow).firstFrameRecoveryGate.frames.some(
              frame => frame.mode === 'cancel' && frame.phase === 'warmup'),
          undefined, { polling: 25, timeout: Math.max(1, deadline - performance.now()) })
          try {
            ;[parked] = await Promise.all([collect(), ready])
            await page.locator('#stop').press('Enter')
          } finally {
            await ready.then(handle => handle.dispose(), () => {})
          }
          await game.waitForStopped()
          await page.evaluate(() => (window as unknown as FirstFrameRecoveryWindow).firstFrameRecoveryGate.late())
        } else await expect.poll(async () => (await gate()).attempts.length).toBe(round + 1)
        const attempt = (await gate()).attempts[round]!
        expect(attempt.mode).toBe(mode); expect(attempt.private).toBe(true); expect(attempt.muted).toBe(true)
        expect(attempt.gains).toEqual([0, 0]); expect(attempt.oldTime).toBe(before.media.position)
        const finished = page.getByText(`cutscene-recovered:${round}:pause:${replay ? 0 : 10}`, { exact: true })
        if (mode !== 'recover' && mode !== 'rebuild') {
          await expect(finished).toHaveCount(0)
          const observed = await gate()
          let held: Awaited<ReturnType<typeof collect>>, audio: Awaited<ReturnType<typeof observeVideoAudioChannels>>
          if (mode === 'cancel') {
            const payload = await page.evaluate(() => {
              const gate = (window as unknown as FirstFrameRecoveryWindow).firstFrameRecoveryGate
              if (!gate.stopSample) throw new Error(gate.stopError ?? 'No pending decoder on trusted Stop')
              return JSON.stringify(gate.stopSample)
            })
            const clicked = JSON.parse(payload) as NonNullable<FirstFrameRecoveryWindow['firstFrameRecoveryGate']['stopSample']>
            if (!parked) throw new Error('Missing independent screenshot during private decode')
            held = parked
            audio = clicked.audio
            pixels.push(clicked.frame)
            checkImage(clicked.frame)
            expect(clicked.frame.media).toEqual(before.media)
            expect(clicked.frame.paint).toEqual(before.paint)
            expect(clicked.frame.production?.source).toBe(held.production?.source)
          } else [held, audio] = await Promise.all([collect(), observeVideoAudioChannels(page)])
          observations.push({ phase: mode, gate: observed, audio })
          checkImage(held)
          expect(held.media).toEqual(before.media); expect(held.paint).toEqual(before.paint)
          expect(held.screen).toEqual(before.screen)
          expect(audio.graphs).toHaveLength(2); expect(audio.errors).toEqual([])
          for (const graph of audio.graphs) for (const channel of graph.output) expect(channel.peak).toBe(0)
          if (mode === 'cancel') {
            expect(observed.stop).toMatchObject({ trusted: true, pending: 1, private: true, muted: true,
              warmup: true, source: attempt.source, oldTime: before.media.position })
            expect(observed.stop!.at).toBeGreaterThanOrEqual(attempt.at)
            expect(observed.pending).toBe(0)
            await expect(finished).toHaveCount(0)
            await expect(page.locator('video,.video-presentation-surface')).toHaveCount(0)
            break
          }
        }
        if (mode === 'denied') {
          await expect.poll(async () => (await gate()).frames.some((frame) => frame.mode === 'denied')).toBe(true)
          await page.evaluate(() => (window as unknown as FirstFrameRecoveryWindow).firstFrameRecoveryGate.release())
        }
        if (replay) await expect(finished).toBeVisible({ timeout: 15000 })
        else await expect(finished).toBeVisible()
        const after = await capture()
        expect(after.media).toEqual(before.media); expect(after.paint).toEqual(before.paint)
        expect(after.screen).toEqual(before.screen)
        expect(after.production?.source).not.toBe(before.production?.source)
        if (rebuild) {
          const observed = await gate(), media = await observeVideoMedia(page)
          const loads = media.events.filter((e) => e.event === 'loadeddata' && e.source === attempt.source)
          expect(media.dropped).toBe(0)
          expect(loads).toHaveLength(2)
          expect(loads[0]!.identity).not.toBe(loads[1]!.identity)
          expect(media.videos).toHaveLength(1)
          expect(media.videos[0]!.identity).toBe(loads[1]!.identity)
          expect(Number(media.videos[0]!.presentedFrames)).toBeGreaterThan(0)
          expect(observed.progress.every(sample => sample.muted)).toBe(true)
          expect(observed.progress.some(sample => sample.clock >= .75 && sample.total - sample.dropped >= 3)).toBe(true)
          expect(observed.pending).toBe(0)
          expect(after.production?.source).toBe(attempt.source)
          await page.evaluate(() => (window as unknown as FirstFrameRecoveryWindow).firstFrameRecoveryGate.late())
          const stable = await capture()
          expect(stable.media).toEqual(after.media)
          expect(stable.paint).toEqual(after.paint)
          expect(stable.production?.source).toBe(attempt.source)
          const paused = await observeVideoAudioChannels(page)
          expect(paused.createdGraphs).toBe(3)
          expect(paused.releasedGraphs).toBe(2)
          expect(paused.graphs).toHaveLength(1)
          expect(paused.errors).toEqual([])
          observations.push({ phase: 'new-decoder', loads, observed, paused })
          await enableGameSound(page, 'enter')
          await canvas.click({ position: { x: 80, y: 65 } })
          await expect(page.getByText('cutscene-resumed:1', { exact: true })).toBeVisible()
          await expect(async () => {
            const activation = page.getByRole('button', { name: '播放视频', exact: true })
            if (await activation.isVisible()) await activation.click({ timeout: 500 })
            const sound = await observeVideoAudioChannels(page), playing = await observeVideoMedia(page)
            expect(playing.videos).toHaveLength(1)
            expect(playing.videos[0]!.identity).toBe(loads[1]!.identity)
            expect(playing.videos[0]!.position).toBeGreaterThan(before.media.position + .2)
            expect(sound.graphs).toHaveLength(1)
            for (const channel of sound.graphs[0]!.output) {
              expect(channel.peak).toBeGreaterThan(.01)
              expect(Math.abs(channel.frequency - 880)).toBeLessThan(25)
            }
            observations.push({ phase: 'resumed', sound, playing: playing.videos })
          }).toPass({ timeout: 10000 })
        } else expect((await gate()).frames.some((frame) => frame.mode === mode && frame.counter > 0)).toBe(true)
        for (const seek of (await gate()).seeks.filter(entry => entry.mode === mode))
          expect(seek).toMatchObject({ private: true, visibility: 'visible', parkingOpacity: '0' })
        if (replay) {
          const observed = await gate()
          expect(observed.ends).toHaveLength(1)
          expect(observed.replayRegistrations).toBe(1)
          const end = observed.ends[0]!, restart = observed.attempts[1]!
          expect(end).toMatchObject({ trusted: true, paused: true, ended: true, source: attempt.source })
          expect(end.position).toBeCloseTo(end.duration, 5)
          expect(attempt.ended).toBe(false)
          expect(restart).toMatchObject({ private: true, muted: true, gains: [0, 0], oldTime: before.media.position,
            source: attempt.source, ended: true })
          const warmup = observed.frames.find((frame) => frame.phase === 'warmup')!,
            final = observed.frames.at(-1)!
          expect(warmup.counter).toBeGreaterThan(0)
          // Restoring a stopped clock may briefly visit another indexed
          // sample. Only the actual opening sample can complete the switch.
          expect(final.time).toBeGreaterThanOrEqual(0)
          expect(final.time).toBeLessThan(1 / 12)
          if (observed.seeks.length) {
            expect(observed.seeks.every((seek) => seek.private)).toBe(true)
            expect(observed.seeks.at(-1)!.time).toBe(0)
            expect(final.phase).toBe('target')
            expect(final.counter).toBeGreaterThan(warmup.counter)
          }
          expect(observed.pending).toBe(0)
          expect(after.production?.source).toBe(attempt.source)
          observations.push({ phase: 'replayed-opening', gate: observed, position: after.media.position })
        }
        if (mode === 'recover') {
          const observed = await gate(), warmup = observed.frames.filter((frame) => frame.mode === mode && frame.phase === 'warmup'),
            seeks = observed.seeks.filter((seek) => seek.mode === mode),
            target = observed.frames.filter((frame) => frame.mode === mode && frame.phase === 'target')
          expect(warmup.some((frame) => frame.time > 0 && frame.counter > 0)).toBe(true)
          expect(seeks.every((seek) => seek.private && seek.time > 0)).toBe(true)
          expect(observed.blockedRewinds).toBe(0)
          if (seeks.length) {
            expect(seeks.at(-1)!.time).toBe(before.media.position)
            expect(target.length).toBeGreaterThan(0)
            expect(target.at(-1)!.counter).toBeGreaterThan(warmup.at(-1)!.counter)
          } else {
            // A genuine warmup submission at the frozen target can be a no-op;
            // the complete decoder/Layer pixels above remain mandatory.
            expect(Math.abs(warmup.at(-1)!.clock - before.media.position)).toBeLessThanOrEqual(1e-8)
          }
          observations.push({ phase: 'recovered-target', gate: observed, position: after.media.position })
        }
        expect((await observeVideoAudio(page)).liveUrls).toBe(1)
        expect((await observeVideoAudioChannels(page)).graphs).toHaveLength(1)
      }
      expect((await gate()).attempts.map((attempt) => attempt.mode)).toEqual(replay ? ['replay', 'replay'] : modes)
    } catch (error) { failures.push(error) }
    // Only after the original assertion has failed, reserve foreground time
    // for its attachments, the two bounded controls and independent cleanup.
    // Product rVFC/seek waits and every original assertion keep their limits.
    const compareParents = failures.length > 0 && path === 'recover' && backend === 'asyncify' && !binary
    if (compareParents) test.setTimeout(info.timeout + 60000)
    try { await info.attach('first-frame-recovery-pixels.json.gz', {
      contentType: 'application/gzip', body: gzipSync(JSON.stringify(pixels)) }) } catch (error) { failures.push(error) }
    try { await info.attach('first-frame-recovery-observations', { contentType: 'application/json',
      body: JSON.stringify({ timing,
        startup: await startup.evaluate(({ start, observer }) => { observer.disconnect(); return start }),
        observations, gate: await gate(), media: await observeVideoMedia(page),
        audio: await observeVideoAudioChannels(page), logs: await page.locator('#logs').innerText() }) }) }
    catch (error) { failures.push(error) }
    if (compareParents) try {
      await info.attach('independent-first-frame-parent-controls', { contentType: 'application/json',
        body: JSON.stringify(await compareFirstFrameParents(page)) })
    } catch (error) { failures.push(error) }
    try {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      if (game) await game.waitForStopped()
      else await expect(page.locator('#status')).toHaveText('待机')
      expect((await observeVideoAudio(page)).liveUrls).toBe(0)
      const closed = await observeVideoAudioChannels(page)
      expect(closed.graphs).toHaveLength(0)
      expect(closed.releasedGraphs).toBe(closed.createdGraphs)
      expect(closed.liveProbeNodes).toBe(0)
      await expect(page.locator('video,.video-presentation-surface')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Cutscene startup recovery or cleanup failed', { cause: failures[0] })
  })
}
