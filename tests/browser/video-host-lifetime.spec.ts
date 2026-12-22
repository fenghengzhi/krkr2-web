import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { build } from 'vite'
import type { WebVideoLifetimeCase } from '../helpers/web-video-lifetime.ts'

let fixture: string
test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      minify: false,
      // This fixture is served as one in-memory module. Keep MP4Box's dynamic
      // import in that module rather than referring to an unserved build chunk.
      rollupOptions: { output: { inlineDynamicImports: true } },
      lib: {
        entry: resolve('tests/helpers/web-video-lifetime.ts'),
        formats: ['es'],
        fileName: () => 'video-host-lifetime.mjs',
      },
    },
  })
  const entry = (Array.isArray(result) ? result : [result])
    .flatMap((item) => ('output' in item ? item.output : []))
    .find((item) => item.type === 'chunk' && item.isEntry)
  if (!entry || entry.type !== 'chunk') throw new Error('Missing video lifetime bundle')
  fixture = entry.code
})

for (const name of [
  'creation-after-audio',
  'insertion-after-registration',
  'close-first-frame',
  'supersede-first-frame',
  'shutdown-failure',
  'cancel-failure',
  'hidden-first-frames',
  'converted-loop-controls',
  'converted-prepare-resume',
  'converted-prepare-pause',
  'converted-prepare-stop',
  'converted-prepare-close',
  'converted-prepare-seek',
  'ordinary-prepare-resume',
  'converted-prepare-zero-resume',
  'converted-prepare-zero-pause',
  'converted-prepare-zero-stop',
  'converted-prepare-zero-close',
  'converted-prepare-zero-seek',
  'ordinary-prepare-zero-resume',
  'ordinary-loop-controls',
  'ordinary-loop-seek',
  'prepare-late-layer',
  'cue-callback-barrier',
  'cue-tail-late',
  'cue-tail-receipt',
  'cue-tail-rearm',
  'cue-tail-absent',
  'cue-tail-stop',
  'cue-tail-page',
  'cue-tail-seek',
  'playback-pause-clock',
  'playback-pause-boundary',
  'playback-pause-transfer',
  'playback-pause-retire',
  'playback-pause-reset',
  'playback-pause-page',
  'playback-pause-close',
  'playback-pause-selection-deadline',
  'playback-pause-handoff',
  'playback-pause-early-regression',
  'playback-pause-audio-regression',
  'playback-pause-video-regression',
  'playback-pause-observed-regression',
  'switch-pause-clock',
  'switch-microsecond-clock',
  'switch-opening-clock',
  'switch-opening-retry',
  'held-edit-retry',
  'held-edit-close',
  'held-edit-mismatch',
  'held-edit-wrong-frame',
  'held-edit-deadline',
  'fragment-duration-open',
  'fragment-duration-rejected',
  'fragment-audio-tail',
  'fragment-tail-after-restore',
  'fragment-restore-after-tail',
  'fragment-duration-close',
  'switch-selected-opening',
  'switch-opening-audio',
  'switch-replay-audio',
  'switch-frame-boundary',
  'switch-cancel-replay',
  'edit-return-layer',
  'edit-return-overlay',
  'edit-return-mixer',
  'edit-return-stalled-layer',
  'edit-return-stalled-mixer',
  'edit-return-stalled-resume-layer',
  'edit-return-stalled-resume-mixer',
  'edit-return-stalled-replay-layer',
  'edit-return-stalled-replay-overlay',
  'edit-return-stalled-replay-mixer',
  'switch-batch',
  'switch-batch-close',
  'switch-batch-drift',
  'switch-batch-deadline',
  'selection-open-timeout',
  'selection-switch-timeout',
  'selection-switch-close',
  'retain-warm-opening',
  'displaced-warm-opening',
  'displaced-retry-warm-opening',
  'reverted-warm-opening',
  'cancel-reverted-warm-opening',
  'retain-paused-opening',
  'forward-paused-opening',
  'cancel-forward-paused-opening',
  'retry-paused-opening',
  'cancel-paused-opening',
  'displaced-paused-opening',
  'reject-paused-opening',
  'retain-zero-opening',
  'stalled-private-preroll',
  'regressed-private-preroll',
  'late-private-preroll',
  'reverted-private-preroll',
  'cached-private-preroll',
  'opening-retry',
  'opening-retry-duplicate',
  'opening-retry-drift',
  'opening-retry-deadline',
  'opening-retry-cancel-interior',
  'paused-mixer-recovery',
  'paused-overlay-recovery',
  'paused-layer-playback',
  'paused-interior-mixer',
  'paused-interior-overlay',
  'replace-silent-layer',
  'refresh-open',
  'refresh-queued-overlay',
  'refresh-queued-layer',
  'refresh-queued-mixer',
  'refresh-empty-mixer',
  'refresh-empty-overlay',
  'opening-eof-overlay',
  'opening-eof-mixer',
  'opening-eof-deadline',
  'opening-eof-excursion',
  'refresh-seek',
  'refresh-play',
  'refresh-close',
  'refresh-rebuilt-stall',
  'refresh-rebuilt-layer',
  'close-rebuilt-layer',
  'reject-rebuilt-audio',
  'rebuilt-deadline',
  'switch-audio-duration',
  'public-seek-index',
  'paused-layer-boundary',
  'paused-layer-recovery',
  'paused-layer-suspend',
] as const satisfies readonly WebVideoLifetimeCase[])
  test(`browser video resources: ${name}`, async ({ page }) => {
    const durationCase = name.startsWith('fragment-duration-')
    const shortVoice = name === 'fragment-tail-after-restore' || name === 'fragment-restore-after-tail'
    const heldEdit = name.startsWith('held-edit-')
    const addressed = name === 'switch-opening-clock' || name === 'switch-opening-retry'
    const refreshRebuilt = name === 'refresh-rebuilt-layer' || name === 'refresh-rebuilt-stall'
    const rebuild = refreshRebuilt || ['replace-silent-layer', 'close-rebuilt-layer', 'reject-rebuilt-audio', 'rebuilt-deadline'].includes(name)
    const returning = name.startsWith('edit-return-'), replay = name === 'switch-replay-audio' ||
      name === 'switch-cancel-replay' || name === 'switch-frame-boundary'
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    let warmOpening: Buffer | undefined
    if (name.endsWith('-warm-opening') || name === 'retain-zero-opening' ||
        returning || name.endsWith('-paused-opening') || name.startsWith('opening-retry') ||
        name.startsWith('converted-prepare-') || name.startsWith('ordinary-prepare-')) {
      const zero = name === 'retain-zero-opening', aligned = name.includes('-prepare-zero-')
      warmOpening = readFileSync(resolve('out/verification/video-tracks/', aligned ? 'opening-audio-zero.mp4' :
        zero ? 'opening-pictures.mp4' : 'opening-clock.mp4'))
      const reference = JSON.parse(readFileSync(resolve('out/verification/video-tracks/opening-clock.json'), 'utf8'))
      const hash = createHash('sha256').update(warmOpening).digest('hex')
      expect(reference).toMatchObject({ commit: process.env.GITHUB_SHA, runId: process.env.GITHUB_RUN_ID,
        ...(aligned ? { alignedPackets: [0, 1, 2], alignedSha256: hash } :
          zero ? { zeroPackets: [0, 1, 2], zeroSha256: hash } : { openingPackets: [.043, 1.043, 2.043], sha256: hash }) })
    }
    await page.route('**/video-host-lifetime.html', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Video lifetime</title>',
      }),
    )
    await page.route('**/video-host-lifetime.mjs', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: fixture,
      }),
    )
    await page.route('**/video-host-lifetime.mp4', (route) =>
      route.fulfill({
        contentType: 'video/mp4',
        body: warmOpening ?? readFileSync(shortVoice
          ? resolve('out/verification/video-tracks/single-delayed-edit.mp4')
          : name === 'fragment-audio-tail'
          ? resolve('out/verification/video-tracks/fragment-audio-tail.mp4')
          : durationCase || name === 'playback-pause-early-regression'
          ? resolve('out/verification/video-tracks/fragmented.mp4')
          : name === 'playback-pause-reset'
          ? new URL('../fixtures/video/colors-sound.mp4', import.meta.url)
          : name === 'switch-selected-opening' || name === 'playback-pause-video-regression' || name === 'playback-pause-observed-regression'
          ? resolve('out/verification/video-tracks/video-multitrack.mp4')
          : addressed || heldEdit
          ? resolve('out/verification/video-tracks/numbered-interleaved.mp4')
          : name === 'switch-pause-clock' || name === 'switch-microsecond-clock' ||
            name === 'switch-audio-duration' || name === 'switch-opening-audio' || replay ||
            rebuild || name.startsWith('refresh-') || name.startsWith('switch-batch') || name.startsWith('selection-') ||
            name.startsWith('playback-pause-') ||
            name === 'paused-mixer-recovery' || name === 'paused-overlay-recovery' || name === 'paused-layer-playback' ||
            name.startsWith('paused-interior-') || name.endsWith('-private-preroll')
          ? resolve('out/verification/video-tracks/numbered-multitrack.mp4')
          : new URL(name === 'converted-loop-controls' || name.startsWith('ordinary-loop-') ? '../fixtures/video/colors-sound.mp4' :
            '../fixtures/video/colors.mp4', import.meta.url)),
      }),
    )
    await page.goto('/video-host-lifetime.html')
    const run = await page.evaluate(async (name) => {
      const url = '/video-host-lifetime.mjs'
      const module = (await import(url)) as typeof import('../helpers/web-video-lifetime.ts')
      const bytes = new Uint8Array(await (await fetch('/video-host-lifetime.mp4')).arrayBuffer())
      const trace: unknown[] = []
      try {
        return { result: await module.exerciseWebVideoLifetime(name, bytes, trace), trace }
      } catch (error) {
        if (!name.startsWith('edit-return-') && !name.startsWith('opening-eof-') && !name.startsWith('opening-retry') &&
            !name.endsWith('-paused-opening') && !name.endsWith('reverted-warm-opening') &&
            !name.endsWith('-private-preroll') && name !== 'prepare-late-layer') throw error
        return { error: error instanceof Error ? error.message + '\n' + error.stack : String(error), trace }
      }
    }, name)
    if (returning || name.startsWith('opening-eof-') || name.startsWith('opening-retry') || name.endsWith('-paused-opening') ||
        name.endsWith('reverted-warm-opening') || name === 'prepare-late-layer' || name.endsWith('-private-preroll')) await test.info().attach('opening-clock-and-submissions', {
      body: Buffer.from(JSON.stringify({ name, events: run.trace, error: run.error })), contentType: 'application/json',
    })
    if (!run.result) throw new Error(run.error)
    const result = run.result
    await test.info().attach('video-host-ownership', {
      body: Buffer.from(JSON.stringify(result)),
      contentType: 'application/json',
    })
    expect(errors).toEqual([])
    expect(result.audioCloses).toBe(result.connected)
    expect(result.revokedUrls).toBe(result.createdUrls)
    const correctedOpening = (addressed || heldEdit || name === 'playback-pause-early-regression') &&
      [12.333, 19 / 3].some(value => Math.abs((result.durations[0]?.reported ?? 0) - value) < .002)
    if (name === 'fragment-audio-tail') {
      expect(result.durations.map(row => row.reported)).toEqual([12.333, 12.334])
      expect(result.createdUrls).toBe(2)
      expect(result.switchEvidence).toMatchObject([{ phase: name, totalTime: 6166, final: { status: 'stop', frame: 74 } }])
    }
    if (shortVoice) {
      expect(result.durations.map(row => row.reported)).toEqual(name === 'fragment-tail-after-restore'
        ? [12.666667, 6.5, 6.521333] : [6.5, 12.666667, 6.521333])
      expect(new Set(result.durations.map(row => row.source)).size).toBe(3)
      expect(result.createdUrls).toBe(3)
      expect(result.switchEvidence).toMatchObject([{ phase: name, closing: { position: 6350, frame: 76, totalTime: 6500 } }])
    }
    if (durationCase) {
      expect(result.durations[0]?.reported).toBe(12.333)
      expect(result.durations[1]?.source).not.toBe(result.durations[0]?.source)
      expect(result.createdUrls).toBe(result.connected)
      if (name === 'fragment-duration-open') expect(result.switchEvidence).toMatchObject([
        { phase: 'fragment', index: 0 }, { phase: 'fragment', index: 1 },
        { phase: 'rollback', snapshot: { status: 'pause', enabledAudioStream: 1 } },
      ])
      else expect(result.switchEvidence).toMatchObject([
        { phase: name === 'fragment-duration-rejected' ? 'rejected' : 'cancelled' },
      ])
    }
    expect(result.connected).toBe(
      name === 'selection-open-timeout' ? 0 : name === 'fragment-audio-tail' ? 2 : shortVoice ? 3 :
      durationCase ? (name === 'fragment-duration-open' ? 4 : 2) :
      heldEdit ? (correctedOpening ? 4 : 3) : correctedOpening ? 3 :
      name === 'cue-callback-barrier' ? 5 : ['switch-pause-clock', 'switch-audio-duration', 'switch-selected-opening', 'switch-opening-audio'].includes(name) ? 3 :
        rebuild || replay || name.startsWith('switch-batch') || name === 'playback-pause-handoff' || name.endsWith('-regression') || name === 'switch-microsecond-clock' ||
        addressed || ['shutdown-failure', 'supersede-first-frame', 'cancel-failure', 'hidden-first-frames', 'public-seek-index'].includes(name) ? 2 : 1,
    )
    expect(result.observerCloses).toBe(1)
    expect([
      result.pendingReplies,
      result.liveAudio,
      result.liveUrls,
      result.pendingFrames,
      result.videos,
    ]).toEqual([0, 0, 0, 0, 0])
    expect(result.messages).toEqual([])
    if (name === 'cue-callback-barrier') {
      expect(result.cueEvidence).toHaveLength(6)
      expect(result.cueEvidence.slice(1, 3)).toMatchObject(['default-overlay-clock', 'unbound-layer-clock'].map(phase => ({
        phase, event: { type: 'period', consumedPeriodFrame: 6 }, after: { periodEventFrame: -1, audioVolume: 50000 },
      })))
    }
    if (name.startsWith('cue-tail-')) expect(result.cueEvidence).toMatchObject([
      { phase: name, terminal: ['cue-tail-late', 'cue-tail-receipt', 'cue-tail-rearm'].includes(name) ? 1 : 0,
        stopped: { status: name === 'cue-tail-seek' ? 'pause' : 'stop' } },
    ])
    if (name === 'converted-loop-controls' || name === 'ordinary-loop-controls') {
      expect(result.createdUrls).toBe(1)
      expect(result.cueEvidence).toHaveLength(3)
    }
    if (name.startsWith('converted-prepare-') || name.startsWith('ordinary-prepare-')) {
      const reloads = name.startsWith('converted-') && !name.endsWith('-seek') ? 1 : 0
      expect(result.switchEvidence).toMatchObject([{ phase: name, first: name.includes('-zero-') ? 0 : 43, reloads,
        starts: name.endsWith('-resume') ? [0] : name.endsWith('-seek') ? [1.25] : [] }])
    }
    if (name === 'ordinary-loop-seek') expect(result.cueEvidence).toMatchObject([
      { op: 'seek', plays: 2, writes: [0, .2], status: 'play' },
    ])
    if (name === 'playback-pause-clock') expect(result.switchEvidence).toMatchObject([
      { phase: 'pause', beforeEvent: false, pendingFrames: 0 },
      { phase: 'stop', beforeEvent: false, pendingFrames: 0 },
      { phase: 'denied', armed: 1 },
    ])
    if (name === 'playback-pause-boundary' || name === 'playback-pause-transfer')
      expect(result.switchEvidence).toMatchObject([{ phase: name, writes: [.3322980423331048],
        snapshot: { position: 332, frame: 4 }, read: { position: 332, frame: 4 } }])
    if (name === 'playback-pause-retire')
      expect(result.switchEvidence).toMatchObject([{ phase: name, writes: [.3322980423331048],
        failures: [expect.stringContaining('cancel'), expect.stringContaining('cancel')] }])
    if (name === 'playback-pause-reset') expect(result.switchEvidence).toMatchObject([
      { phase: 'timeupdate', writes: [.09597595833332662], plays: 1, position: 96 },
      { phase: 'silent', writes: [.09597595833332662], plays: 1, position: 96 },
      { phase: 'rewind', writes: [0], plays: 1, position: 96 },
    ])
    if (name === 'playback-pause-page') expect(result.switchEvidence).toMatchObject([
      { phase: 'resume', plays: 1 }, { phase: 'explicit-pause', plays: 0 },
    ])
    if (name === 'playback-pause-selection-deadline') expect(result.switchEvidence).toMatchObject([
      { phase: name, snapshot: { status: 'pause', enabledAudioStream: 0 } },
    ])
    if (name === 'playback-pause-handoff') expect(result.switchEvidence).toMatchObject([
      { phase: 'moved', plays: 1, snapshot: { status: 'play', enabledAudioStream: 0, left: 3 } },
    ])
    if (name.endsWith('-regression')) expect(result.switchEvidence).toMatchObject([
      { phase: name, status: 'play',
        width: name === 'playback-pause-video-regression' || name === 'playback-pause-observed-regression' ? 80 : 64 },
    ])
    if (name === 'playback-pause-close') expect(result.switchEvidence).toMatchObject([
      { phase: 'closed', cancelled: 2, plays: 0 },
    ])
    if (name === 'switch-pause-clock') expect(result.switchEvidence).toHaveLength(5)
    if (name.startsWith('selection-')) {
      expect(result.createdUrls).toBe(name === 'selection-open-timeout' ? 0 : 1)
      expect(result.switchEvidence).toMatchObject([{ phase: name, returned: true, released: 1,
        comparedBytes: name === 'selection-switch-timeout' ? 12288 : 0 }])
    }
    if (name.startsWith('switch-batch')) {
      const live = name === 'switch-batch-close' ? 0 : 1
      expect(result.switchEvidence).toMatchObject([{ phase: name, audio: live, urls: live,
        sample: { old: true, parked: true, graphs: 2, urls: 2, time: 0 } }])
    }
    if (name === 'switch-microsecond-clock') expect(result.switchEvidence).toMatchObject([
      { phase: name, frozen: 4.027626, comparedBytes: 12288 },
    ])
    if (addressed) expect(result.switchEvidence).toMatchObject([
      { phase: 'initial-empty-edit', writes: [], selected: { position: 0 } },
      { phase: 'explicit-zero', frame: { position: 167 }, time: { position: 167 }, comparedBytes: 12288 },
    ])
    if (name === 'switch-opening-retry') expect(result.switchEvidence[1]).toMatchObject({ covered: [true, true, true] })
    if (heldEdit) {
      expect(result.createdUrls).toBe(result.connected - 1)
      expect(result.switchEvidence).toMatchObject([{
        phase: name, retries: 1, writes: [], changed: name === 'held-edit-mismatch' ? 1 : 0,
        live: name === 'held-edit-close' ? 0 : 1, comparedBytes: name === 'held-edit-close' ? 0 : 12288,
        ...(name === 'held-edit-retry'
          ? { selected: { status: 'pause', position: 0, enabledAudioStream: 1 } }
          : { failure: expect.any(String) }),
      }])
    }
    if (name === 'switch-selected-opening' || name === 'switch-opening-audio') {
      expect(result.switchEvidence).toHaveLength(2)
      expect(result.switchEvidence[0]).toMatchObject({ pending: 0, comparedBytes: name === 'switch-opening-audio' ? 12288 : 19200 })
      expect(result.switchEvidence[1]).toMatchObject({ pending: 0, changedBytes: 1, preserved: 1 })
    }
    if (name === 'prepare-late-layer') expect(result.switchEvidence).toMatchObject([{
      phase: name, retry: [0], comparedBytes: 12288, restored: { status: 'pause', position: 0, frame: 0 },
    }])
    if (name.startsWith('edit-return-stalled-replay-')) expect(result.switchEvidence).toMatchObject([
      { phase: 'replayed', position: name.endsWith('mixer') ? 20 : 0, comparedBytes: 12288, muted: true, volume: 0, rate: .5,
        ...(name.endsWith('layer') ? {} : { saved: { rate: 1.25, volume: 73000, balance: -13000 } }) },
      { muted: true, volume: 0, rate: .5, ...(name.endsWith('mixer')
        ? { phase: 'cancelled', live: 1, comparedBytes: 12288 }
        : { phase: 'closed', live: 0 }) },
    ])
    else if (returning) expect(result.switchEvidence).toMatchObject([
      { phase: 'returned', position: name.endsWith('mixer') ? 20 : 0, comparedBytes: 12288 },
      { phase: 'cancelled', live: name.endsWith('mixer') ? 1 : 0,
        comparedBytes: name.endsWith('mixer') ? 12288 : 0 },
    ])
    if (replay) expect(result.switchEvidence).toMatchObject([{
      phase: name, live: 1, comparedBytes: name === 'switch-cancel-replay' ? 0 : 12288,
    }])
    if (name === 'retain-warm-opening' || name === 'retain-zero-opening') expect(result.switchEvidence).toHaveLength(1)
    if (name.endsWith('-private-preroll')) expect(result.switchEvidence).toMatchObject([{
      phase: name, snapshot: { position: 0, status: 'stop', frame: 0 },
      ...(name === 'reverted-private-preroll' ? { stoppedPrerollClock: expect.any(Number), regressedAt: expect.any(Number) } : {}),
      ...(name === 'cached-private-preroll' ? { stoppedPrerollClock: expect.any(Number), regressedAt: expect.any(Number),
        writes: [.125, .125, .125, 0] } : {}),
      ...(name === 'late-private-preroll' ? { regressedAt: 0, writes: [.125, .125, .125, 0] } : {}),
    }])
    if (name === 'displaced-warm-opening' || name === 'displaced-retry-warm-opening') expect(result.switchEvidence).toMatchObject([{
      phase: name, snapshot: { position: 0 }, comparedBytes: 12288, displacedBytes: 12288,
    }])
    if (name.endsWith('reverted-warm-opening')) expect(result.switchEvidence).toMatchObject([{
      phase: name, plays: 1, revertedClock: expect.closeTo(.043, 5), ...(name === 'cancel-reverted-warm-opening'
        ? { writes: [expect.any(Number), 0, 0], comparedBytes: 0, reason: expect.stringContaining('cancelled') }
        : { writes: [expect.any(Number), 0, 0, 0], comparedBytes: 12288, snapshot: { position: 0, status: 'stop' } }),
    }])
    if (name.endsWith('forward-paused-opening')) expect(result.switchEvidence).toMatchObject([{
      phase: name, plays: 0, ...(name === 'cancel-forward-paused-opening'
        ? { writes: [expect.closeTo(.043, 6)], comparedBytes: 0, reason: expect.stringContaining('cancelled') }
        : { writes: [expect.closeTo(.043, 6), expect.closeTo(.043, 6), 0], comparedBytes: 12288,
            snapshot: { position: 0, status: 'stop' } }),
    }])
    else if (name === 'cancel-paused-opening' || name === 'retry-paused-opening') expect(result.switchEvidence).toMatchObject([{
      phase: name, plays: 0, ...(name === 'cancel-paused-opening'
        ? { writes: [expect.any(Number), 0], comparedBytes: 0, reason: expect.stringContaining('cancelled') }
        : { writes: [expect.any(Number), 0, 0], comparedBytes: 12288, snapshot: { position: 0, status: 'stop' } }),
    }])
    else if (name.endsWith('-paused-opening')) expect(result.switchEvidence).toMatchObject([{
      phase: name, plays: 0,
      ...(name === 'retain-paused-opening' ? {} : { displacedBytes: 12288 }),
      ...(name === 'reject-paused-opening'
        ? { comparedBytes: 0, reason: expect.stringContaining('lost its recovered opening picture') }
        : { comparedBytes: 12288, snapshot: { position: 0, status: 'stop' } }),
    }])
    if (name.startsWith('opening-retry')) {
      expect(result.switchEvidence).toMatchObject([{
        phase: name, changed: name === 'opening-retry-drift' ? 2 : 1,
        comparedBytes: name === 'opening-retry-deadline' || name === 'opening-retry-cancel-interior' ? 0 : 12288,
        ...(name === 'opening-retry-deadline' ? { timing: [{ delay: 15000, expiredAt: expect.any(Number),
          cancelledAt: expect.any(Number) }], reason: expect.stringContaining('timed out restoring its opening clock') } : {}),
        ...(name === 'opening-retry-cancel-interior' ? { reason: expect.stringContaining('cancelled'),
          writes: [.043, 0, 1.043, .043, 1.543, .043, .543, 2.043, .043, .543].map(t => expect.closeTo(t, 6)) } : {}),
      }])
      if (name === 'opening-retry-duplicate') {
        const [entry] = result.switchEvidence as { first: VideoFrameCallbackMetadata; repeated: number; writes: number[] }[]
        expect(entry.repeated).toBe(entry.first.presentedFrames)
        expect(entry.writes.slice(0, 7)).toEqual([.043, 0, 1.043, .043, 1.543, 2.043, 1.543].map(t => expect.closeTo(t, 6)))
      }
    }
    if (name === 'paused-mixer-recovery' || name === 'paused-overlay-recovery' || name === 'paused-layer-playback' ||
        name.startsWith('paused-interior-')) {
      expect(result.switchEvidence).toHaveLength(2)
      expect(result.switchEvidence[0]).toMatchObject({ frame: 36, comparedBytes: 12288,
        position: name === 'paused-layer-playback' || name.startsWith('paused-interior-') ? 3025 : 3000 })
      if (name.startsWith('paused-interior-')) expect(result.switchEvidence).toMatchObject([
        { writes: [3.025, 3.025, 2.8, 3.025] },
        { position: 1525, cancelled: true, closed: name === 'paused-interior-mixer' },
      ])
    }
    const records = ['attached', 'removed'].map(event => ({ event, blank: true, inert: true }))
    if (name.startsWith('refresh-queued-')) {
      expect(result.createdUrls).toBe(1)
      expect(result.switchEvidence).toMatchObject([{ phase: name, checks: 1, seeks: 0, plays: 0, comparedBytes: 12288,
        submitted: { mediaTime: 0 }, snapshot: { position: 0, status: 'stop', audioVolume: 50000, audioBalance: -25000 } }])
    }
    if (name === 'opening-eof-excursion') {
      expect(result.createdUrls).toBe(1)
      expect(result.switchEvidence).toMatchObject([{ phase: name, writes: [.125, .125, .125, 0],
        snapshot: { position: 0, status: 'stop', frame: 0 }, comparedBytes: 12288, plays: 1 }])
    } else if (name.startsWith('opening-eof-')) {
      expect(result.createdUrls).toBe(1)
      expect(result.switchEvidence).toMatchObject([{ phase: name, private: true, registrations: 1,
        ...(name === 'opening-eof-deadline' ? { ends: 2, failure: expect.stringContaining('first frame timed out') }
          : { position: 0, comparedBytes: 12288 }) }])
    }
    if (name === 'refresh-empty-mixer' || name === 'refresh-empty-overlay') {
      expect(result.createdUrls).toBe(1)
      expect(result.switchEvidence).toMatchObject([{ phase: name, position: 0, comparedBytes: 12288,
        refreshed: [{ muted: true, paused: false, held: 0 }] }])
    }
    if (name === 'refresh-open' || name === 'refresh-seek' || name === 'refresh-close' || name === 'refresh-play') {
      expect(result.createdUrls).toBe(1)
      expect(result.switchEvidence).toMatchObject([{ phase: name, records }])
      if (name === 'refresh-seek') expect(result.switchEvidence[0]).toMatchObject({ position: 3000, comparedBytes: 12288 })
      if (name === 'refresh-open') expect(result.switchEvidence[0]).toMatchObject({ position: 0 })
      if (name === 'refresh-play') expect(result.switchEvidence[0]).toMatchObject({
        paused: { status: 'pause' }, stopped: { status: 'stop' },
      })
    }
    if (rebuild) {
      expect(result.createdUrls).toBe(name === 'reject-rebuilt-audio' ? 2 : 1)
      expect(result.switchEvidence).toHaveLength(name === 'close-rebuilt-layer' || name === 'rebuilt-deadline' ||
        refreshRebuilt ? 2 : 1)
      if (name === 'refresh-rebuilt-stall') expect(result.switchEvidence[1]).toMatchObject({ records })
      if (refreshRebuilt) expect(result.switchEvidence[1]).toMatchObject({
        comparedBytes: 12288, refreshed: [{ muted: true, paused: false, held: 0 }],
      })
    }
    if (name === 'switch-audio-duration') expect(result.switchEvidence).toHaveLength(2)
    if (name === 'public-seek-index') expect(result.switchEvidence).toHaveLength(3)
    if (name === 'paused-layer-boundary') expect(result.switchEvidence).toMatchObject([
      { frame: 12, rearmed: true, comparedBytes: 12288 },
      { frame: 6, rearmed: true, comparedBytes: 12288 },
      { frame: 6, rearmed: true, comparedBytes: 12288, changes: [] },
    ])
    if (name === 'paused-layer-recovery' || name === 'paused-layer-suspend') expect(result.switchEvidence).toHaveLength(2)
    if (name === 'cancel-failure') {
      expect(result.cancelledResources).toMatchObject({ audio: 0, urls: 0, frames: 0, videos: 0 })
      expect(result.cancelledResources?.error).toContain('video-audio-close')
    }
  })
