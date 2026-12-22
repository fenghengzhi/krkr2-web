import { expect, type Frame, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { installEventWriter, PhaseEventBlocks } from './phase-event-blocks.ts'
import { unpackPhaseAudio } from './phase-pcm.ts'
import type { AudioResult, MixerCommand } from '../../src/engine/ports/audio.ts'
import { observeMixerInPage, openCaptureInPage, captureModule, captureSeconds, confirmVoiceClosedInPage, readPositionInPage,
  beginCaptureInPage, endCaptureInPage, closeCaptureInPage, type PhaseWindow, type CapturedPhaseAudio, type PackedPhaseAudio } from './phase-capture-page.ts'
export type { CapturedPhaseAudio } from './phase-capture-page.ts'

export interface PhaseFilter {
  type: 'phase-vocoder'
  id: number
  window: number
  overlap: number
  pitch: number
  time: number
}
export const phaseFilter = (change: Partial<PhaseFilter> = {}): PhaseFilter => ({
  type: 'phase-vocoder',
  id: 1,
  window: 512,
  overlap: 4,
  pitch: 1,
  time: 1,
  ...change,
})
export const sourceRate = 48000
export function phaseTone(seconds: number, frequencies = [750]): number[][] {
  return frequencies.map((frequency) =>
    Array.from(
      { length: Math.round(sourceRate * seconds) },
      (_, frame) => 0.2 * Math.sin((2 * Math.PI * frequency * frame) / sourceRate),
    ),
  )
}

/** Called only by hosted Playwright: read and hash the actual release asset. */
export async function releasePhaseWorklet() {
  const text = await readFile(new URL('../../dist/sw.js', import.meta.url), 'utf8'),
    prefix = 'self.__KRKR_SHELL__=',
    manifest = JSON.parse(text.slice(prefix.length, text.indexOf(';\n'))) as {
      build: string
      assets: { path: string; sha256: string }[]
    }
  expect(text.startsWith(prefix)).toBe(true)
  const entries = manifest.assets.filter((asset) =>
    /(?:^|\/)mixer\.worklet[-.][^/]+\.js$/.test(asset.path),
  )
  expect(entries).toHaveLength(1)
  const asset = entries[0]!,
    bytes = await readFile(new URL(`../../dist/${asset.path}`, import.meta.url))
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(asset.sha256)
  return { ...asset, build: manifest.build, url: '/' + asset.path }
}

/** Preserve the real constructor, DSP and transport; keep only the real node reference. */
export async function observeNativePhaseMixer(page: Page) {
  await page.addInitScript(observeMixerInPage)
}

export async function inspectPhaseTransport(page: Page) {
  return page.evaluate(() => {
    const state = (globalThis as PhaseWindow).__phaseCapture
    const stream = state?.eventTransfer
    return { peak: stream?.peak, queued: stream?.queued, error: stream?.error, suffix: state?.events.length,
      labelPackets: state?.labelPackets, packedLabels: state?.packedLabels, largestPacket: state?.largestPacket,
      barrier: state?.eventCursor, recorded: state && state.eventBase + state.events.length }
  })
}

/** Opt-in for one capture tap in one page. Keep all messages, including
 * those arriving while the browser is transferring an earlier recording. */
export async function collectPhaseEvents(page: Page) {
  const blocks = new PhaseEventBlocks()
  await page.exposeFunction('__phaseWriteBlock', blocks.receive.bind(blocks))
  await page.evaluate(installEventWriter)
  return {
    transfers: blocks.transfers,
    // Wait for the real mixer reply without copying PCM or consuming the
    // recording. A game input can now run before driver-side audio analysis.
    async barrier() {
      return page.evaluate(async () => {
        const state = (globalThis as PhaseWindow).__phaseCapture
        const capture = await state?.pending
        if (!capture?.eventRange || capture.barrierAt === undefined)
          throw new Error(capture?.completionPosition?.error ?? 'Missing phase capture reply')
        return { end: capture.eventRange.end, at: capture.barrierAt, ready: performance.now() }
      })
    },
    async end() { return blocks.complete(await endPhaseCapture(page)) },
    inspect: () => inspectPhaseTransport(page),
  }
}

/** A real AudioContext and release node, or a capture tap on the real app node. */
export async function openPhaseCapture(page: Page | Frame, releaseUrl?: string) {
  await page.evaluate(openCaptureInPage, { releaseUrl, captureModule, captureSeconds })
  await page.locator('#phase-audio-unlock').click()
  await expect
    .poll(() => page.evaluate(() => (globalThis as PhaseWindow).__phaseCapture?.context.state))
    .toBe('running')
}

export async function phaseCommand(page: Page, command: MixerCommand): Promise<AudioResult> {
  return page.evaluate(
    (command) => (globalThis as PhaseWindow).__phaseCapture!.send(command),
    command,
  )
}
/** Send in port order without inserting a round trip through Playwright.
 * The worklet can still process audio between these messages. */
export function beginPhaseFade(page: Page) {
  return page.evaluate(async () => {
    const state = (globalThis as PhaseWindow).__phaseCapture!
    const play = state.send({ op: 'play', id: 1 }), playSerial = state.serial
    const fade = state.send({ op: 'fade', id: 1, target: 0, time: 120, delay: 0 }), fadeSerial = state.serial
    await Promise.all([play, fade])
    return { playSerial, fadeSerial }
  })
}
/** Close replies carry no snapshot. Retire the observer's last play snapshot
 * only after the release mixer itself confirms that this exact id is gone. */
export async function expectPhaseVoiceClosed(page: Page | Frame, id: number) {
  await page.evaluate(confirmVoiceClosedInPage, id)
}
/** Read the unique playing voice, or an explicitly retained real voice id
 * when observing its paused/stopped lifetime. Never substitute another id. */
export async function nativePhasePosition(page: Page | Frame, voiceId?: number) {
  return page.evaluate(readPositionInPage, voiceId)
}
export async function loadPhasePcm(
  page: Page,
  channels: number[][],
  filters: PhaseFilter[],
  labels: { position: number; name: string }[] = [],
) {
  await page.evaluate(
    async ({ channels, filters, labels, sourceRate }) => {
      await (globalThis as PhaseWindow).__phaseCapture!.send({
        op: 'load',
        id: 1,
        kind: 'wave',
        filters,
        asset: {
          kind: 'pcm',
          sampleRate: sourceRate,
          sampleCount: channels[0]!.length,
          channels: channels.length,
          bits: 32,
          data: channels.map((channel) => Float32Array.from(channel)),
          loops: { links: [], labels },
        },
        settings: {
          volume: 100000,
          volume2: 100000,
          pan: 0,
          frequency: sourceRate,
          looping: false,
          paused: false,
          position: 0,
        },
      })
    },
    { channels, filters, labels, sourceRate },
  )
}

export async function beginPhaseCapture(
  page: Page | Frame,
  seconds: number,
  options: { pauseVoiceOnComplete?: number; positionVoiceOnComplete?: number } = {},
) {
  await page.evaluate(beginCaptureInPage, { seconds, options })
}
export async function endPhaseCapture(page: Page | Frame): Promise<CapturedPhaseAudio> {
  const started = performance.now()
  const packed = await page.evaluate<PackedPhaseAudio, true>(endCaptureInPage, true)
  return unpackPhaseAudio(packed, performance.now() - started)
}
export async function closePhaseCapture(page: Page | Frame) {
  await page.evaluate(closeCaptureInPage)
}

/** Independent direct DFT, deliberately no imports from the engine's FFT/DSP. */
export function phaseSpectrum(samples: number[], rate: number, from: number, length: number) {
  const count = Math.max(0, Math.min(8192, length, samples.length - from)),
    windowed = Array.from(
      { length: count },
      (_, index) =>
        samples[from + index]! *
        (0.5 - 0.5 * Math.cos((2 * Math.PI * index) / Math.max(1, count - 1))),
    )
  const magnitude = (frequency: number) => {
    let real = 0,
      imaginary = 0
    for (let index = 0; index < count; index++) {
      const phase = (2 * Math.PI * frequency * index) / rate
      real += windowed[index]! * Math.cos(phase)
      imaginary -= windowed[index]! * Math.sin(phase)
    }
    return Math.hypot(real, imaginary) / Math.max(1, count)
  }
  let peakHz = 0,
    amplitude = 0
  for (let frequency = 200; frequency <= 2600; frequency += 8) {
    const value = magnitude(frequency)
    if (value > amplitude) {
      amplitude = value
      peakHz = frequency
    }
  }
  const coarse = peakHz
  for (let frequency = coarse - 8; frequency <= coarse + 8; frequency++) {
    const value = magnitude(frequency)
    if (value > amplitude) {
      amplitude = value
      peakHz = frequency
    }
  }
  return {
    peakHz,
    amplitude,
    count,
    probes: Object.fromEntries(
      [375, 750, 1125, 1500, 2250].map((frequency) => [frequency, magnitude(frequency)]),
    ),
  }
}
export function phaseMetrics(capture: CapturedPhaseAudio) {
  return capture.channels.map((channel) => {
    let first = -1,
      last = -1,
      peak = 0,
      sum = 0,
      nonfinite = 0
    channel.forEach((sample, frame) => {
      if (!Number.isFinite(sample)) {
        nonfinite++
        return
      }
      peak = Math.max(peak, Math.abs(sample))
      sum += sample * sample
      if (Math.abs(sample) > 0.00001) {
        if (first < 0) first = frame
        last = frame
      }
    })
    const from = Math.max(0, first) + Math.floor(capture.sampleRate * 0.1),
      length = Math.max(0, last - from - Math.floor(capture.sampleRate * 0.04))
    return {
      first,
      last,
      peak,
      rms: Math.sqrt(sum / channel.length),
      nonfinite,
      audibleSeconds: first < 0 ? 0 : (last - first + 1) / capture.sampleRate,
      spectrum: phaseSpectrum(channel, capture.sampleRate, from, length),
    }
  })
}
function floatWave(capture: CapturedPhaseAudio): Buffer {
  const channels = capture.channels.length,
    frames = capture.channels[0]!.length,
    bytes = Buffer.alloc(44 + frames * channels * 4)
  bytes.write('RIFF', 0)
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(3, 20)
  bytes.writeUInt16LE(channels, 22)
  bytes.writeUInt32LE(capture.sampleRate, 24)
  bytes.writeUInt32LE(capture.sampleRate * channels * 4, 28)
  bytes.writeUInt16LE(channels * 4, 32)
  bytes.writeUInt16LE(32, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(bytes.length - 44, 40)
  for (let frame = 0; frame < frames; frame++)
    for (let channel = 0; channel < channels; channel++)
      bytes.writeFloatLE(capture.channels[channel]![frame]!, 44 + (frame * channels + channel) * 4)
  return bytes
}
export async function attachPhaseInput(info: TestInfo, name: string, channels: number[][]) {
  const bytes = floatWave({
    sampleRate: sourceRate,
    startFrame: 0,
    endFrame: channels[0]!.length,
    channels,
    events: [],
  })
  await info.attach(`${name}-input.wav`, { body: bytes, contentType: 'audio/wav' })
  await info.attach(`${name}-input.json`, {
    body: JSON.stringify({
      sampleRate: sourceRate,
      channels: channels.length,
      frames: channels[0]!.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    }),
    contentType: 'application/json',
  })
}
export async function attachPhaseCapture(
  info: TestInfo,
  name: string,
  capture: CapturedPhaseAudio,
  extra: unknown = {},
) {
  const wav = floatWave(capture),
    metrics = phaseMetrics(capture)
  await info.attach(`${name}.wav`, { body: wav, contentType: 'audio/wav' })
  await info.attach(`${name}.json`, {
    body: JSON.stringify(
      {
        sampleRate: capture.sampleRate,
        startFrame: capture.startFrame,
        endFrame: capture.endFrame,
        frameCount: capture.channels[0]!.length,
        completedAt: capture.completedAt,
        barrierAt: capture.barrierAt,
        completionPause: capture.completionPause,
        completionPosition: capture.completionPosition,
        bulkTransfer: capture.bulkTransfer,
        eventRange: capture.eventRange,
        gapEvents: capture.gapEvents,
        sha256: createHash('sha256').update(wav).digest('hex'),
        metrics,
        events: capture.events,
        extra,
      },
      null,
      2,
    ),
    contentType: 'application/json',
  })
  return metrics
}
