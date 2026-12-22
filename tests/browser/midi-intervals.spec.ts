import { expect, test, type Page } from '@playwright/test'
import type { AudioPacket } from '../../src/protocol/audio.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { midiIntervalFiles } from '../helpers/midi-intervals.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { attachPhaseCapture, beginPhaseCapture, closePhaseCapture, endPhaseCapture,
  nativePhasePosition, observeNativePhaseMixer, openPhaseCapture } from '../helpers/web-phase-vocoder.ts'
import { exportSystemSaves, prepareSystemPage, stopSystemPage } from '../helpers/web-system-core.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

type MixerObservation = { replies: number; snapshots: number; faults: string[]; firstReply?: number }

/** Keep the production module, port, context and output. In the extra
 * scenario dispatch one controlled processor error during the first ACK. */
async function observeStartup(page: Page, interrupt: boolean) {
  await page.evaluate(interrupt => {
    const Original = window.AudioWorkletNode, nodes: MixerObservation[] = []
    Reflect.set(window, 'ensembleMixers', nodes)
    window.AudioWorkletNode = class extends Original {
      constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
        super(context, name, options)
        if (name !== 'krkr2-mixer') return
        const node: MixerObservation = { replies: 0, snapshots: 0, faults: [] }
        nodes.push(node)
        this.addEventListener('processorerror', event => {
          node.faults.push(event instanceof ErrorEvent && event.message ? event.message : event.type)
        })
        this.port.addEventListener('message', (event: MessageEvent<AudioPacket>) => {
          const message = event.data
          if (message.type !== 'reply') return
          node.firstReply ??= message.serial
          node.replies++
          if (message.result?.snapshot) node.snapshots++
          if (interrupt && node === nodes[0] && node.replies === 1)
            this.dispatchEvent(new ErrorEvent('processorerror', { message: 'controlled startup interruption' }))
        })
      }
    }
  }, interrupt)
}

const startup = (page: Page) => page.evaluate(() => ({
  nodes: Reflect.get(window, 'ensembleMixers') as MixerObservation[],
  firstError: document.querySelector<HTMLElement>('#sound-level')?.dataset.mixerStartupError,
  sound: document.querySelector('#sound-status')?.textContent,
  status: document.querySelector('#status')?.textContent,
}))

const variants: { backend: string; binary: boolean; interrupt: boolean }[] = ['asyncify', 'jspi'].flatMap(backend =>
  [false, true].map(binary => ({ backend, binary, interrupt: false })))
variants.push({ backend: 'asyncify', binary: false, interrupt: true }, { backend: 'jspi', binary: true, interrupt: true })
for (const { backend, binary, interrupt } of variants)
  test(backend + '/' + (binary ? 'bytecode' : 'source') +
    ': the rehearsal score retains half-cycle MIDI spacing through a real XP3 save and restart' +
    (interrupt ? ' after replacing the startup mixer' : ''), async ({ page }, info) => {
    test.setTimeout(120000)
    await observeNativePhaseMixer(page)
    const { workers, errors } = await prepareSystemPage(page, backend)
    const game = { name: 'ensemble.xp3', mimeType: 'application/octet-stream',
      buffer: xp3Fixture(midiIntervalFiles(binary, true), { compressed: true }).bytes }
    const canvas = page.locator('#stage canvas[data-window-id]')
    const click = async (x: number, marker: string) => {
      const point = await pointerPixel(canvas, x, 62)
      await page.mouse.click(point.x, point.y)
      await expect(page.getByText('band-' + marker, { exact: true })).toBeVisible()
    }
    // A nonzero left channel distinguishes phase cancellation from a
    // suspended context, silent asset or missing output. The unison control
    // uses the same real instrument parts, pan and note velocities.
    const record = async (name: string, offset: boolean) => {
      await expect.poll(async () => (await nativePhasePosition(page)).snapshot.position).toBeGreaterThan(4410)
      const before = await nativePhasePosition(page)
      expect(before.snapshot.status).toBe('play')
      await beginPhaseCapture(page, .5, { positionVoiceOnComplete: before.snapshot.id })
      const output = await endPhaseCapture(page)
      const metrics = await attachPhaseCapture(info, name, output, { before, offset })
      const after = output.completionPosition?.observation?.snapshot
      expect(output.completionPosition?.error).toBeUndefined()
      expect(after?.status).toBe('play')
      expect(after!.position).toBeGreaterThan(before.snapshot.position)
      expect(output.channels).toHaveLength(2)
      for (const samples of output.channels) expect(samples).toHaveLength(Math.ceil(output.sampleRate * .5))
      expect(metrics.every(channel => !channel.nonfinite)).toBe(true)
      expect(metrics[0]!.rms).toBeGreaterThan(.01)
      expect(Math.abs(metrics[0]!.spectrum.peakHz - 261.626)).toBeLessThan(1)
      if (offset) expect(metrics[1]!.peak).toBeLessThan(1e-6)
      else {
        expect(metrics[1]!.rms).toBeGreaterThan(.02)
        expect(Math.abs(metrics[1]!.spectrum.peakHz - 440)).toBeLessThanOrEqual(1)
      }
      return after!.position
    }
    let original: Buffer | undefined, reached = 0
    for (const reopen of [false, true]) {
      if (reopen) await page.reload()
      const controlled = interrupt && !reopen, failures: unknown[] = []
      let capturing = false
      try {
        await observeStartup(page, controlled)
        await page.locator('#files').setInputFiles(game)
        await expect(page.getByText('band-Together-play', { exact: true })).toBeVisible({ timeout: 25000 })
        await enableGameSound(page)
        const initial = await startup(page)
        if (controlled) {
          expect(initial.nodes).toHaveLength(2)
          expect(initial.nodes[0]?.faults).toEqual(['controlled startup interruption'])
          expect(initial.firstError).toContain('during setup 1/2')
        }
        if (initial.nodes.length === 2) {
          expect(initial.nodes[0]?.snapshots).toBe(0)
          expect(initial.firstError).toBeTruthy()
        } else expect(initial.nodes).toHaveLength(1)
        expect(initial.nodes.at(-1)?.faults).toEqual([])
        expect(initial.nodes.at(-1)!.snapshots).toBeGreaterThan(0)
        await openPhaseCapture(page)
        capturing = true
        await record(reopen ? 'reopened-unison' : 'initial-unison', false)
        if (reopen) {
          await click(280, 'Load-play')
          await record('restored-offset', true)
        } else {
          await click(120, 'Offset-play')
          reached = await record('live-offset', true)
          await click(200, 'Save-stop')
        }
        const check = 'd.score=="offset.mid" && d.frame===bandSaved && bandSaved>=' + Math.floor(reached) + ' && bandFile==d.score'
        await evaluate(page, '(function(){var d=Scripts.evalStorage(bandSlot);return int(' + check + ');})()', '1')
        if (reopen) await evaluate(page, 'int(bandMusic.samplePosition>bandSaved)', '1')
        await page.locator('#save-format').selectOption('backup')
        const { files } = await exportSystemSaves(page)
        const bytes = Buffer.from(files.find(entry => entry.path === 'savedata/ensemble.kdt')!.base64, 'base64')
        if (original) expect(bytes).toEqual(original)
        else {
          expect(bytes.toString('utf16le')).toContain('offset.mid')
          original = bytes
          await info.attach('ensemble.kdt', { body: bytes, contentType: 'application/octet-stream' })
        }
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } catch (error) { failures.push(error) }
      // Startup, the recording and Stop can all fail independently. Retain
      // the earliest assertion as well as every later cleanup error.
      for (const cleanup of [
        async () => { if (capturing) await closePhaseCapture(page) },
        async () => info.attach(reopen ? 'loaded-log' : 'saved-log', {
          body: await page.locator('#logs').innerText(), contentType: 'text/plain',
        }),
        async () => info.attach(reopen ? 'loaded-mixers' : 'initial-mixers', {
          body: JSON.stringify({ controlled, ...await startup(page) }), contentType: 'application/json',
        }),
        () => stopSystemPage(page, errors),
        () => expect.poll(() => workers.map(worker => worker.closed)).toEqual(reopen ? [true, true] : [true]),
      ]) try { await cleanup() } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'MIDI game or cleanup failed', { cause: failures[0] })
    }
  })
