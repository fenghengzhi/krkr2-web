import { readFile } from 'node:fs/promises'
import { test, expect } from '../helpers/library-browser.ts'
import { binaryHeader } from '../helpers/binary-scripts.ts'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { loadVorbisChain, vorbisBookmarkFiles } from '../helpers/vorbis-chain.ts'
import { vorbisAmplitude } from '../helpers/vorbis-speakers.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, beginPhaseCapture,
  endPhaseCapture, attachPhaseCapture, nativePhasePosition } from '../helpers/web-phase-vocoder.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: reloading a music bookmark restores the audible cue without the live decoder jump`,
    async ({ page }, info) => {
      test.setTimeout(120000)
      const failures: unknown[] = [], errors: string[] = [], runs: unknown[] = []
      const title = `Opening song ${backend} ${binary}`, reference = loadVorbisChain()
      const entry = page.locator('.library-game').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
      const canvas = page.locator('.game-window').filter({
        has: page.locator('.game-window-title', { hasText: /^Continue music$/ }),
      }).locator('canvas[data-window-id]')
      let recording = false, gameId: string | undefined
      page.on('pageerror', error => errors.push(error.message))
      await observeNativePhaseMixer(page)
      await page.goto(`/?backend=${backend}`)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      const stop = async () => {
        if (recording) {
          recording = false
          try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
        }
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
        await expect(page.locator('#status')).toHaveText('待机')
        await expect(canvas).toHaveCount(0)
        await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
      }
      try {
        for (const again of [false, true]) {
          const name = again ? 'reopened' : 'live'
          if (again) {
            await page.reload()
            await entry.getByRole('button', { name: '启动', exact: true }).click()
          } else {
            await page.locator('#files').setInputFiles(Object.entries(vorbisBookmarkFiles(binary)).map(([name, value]) =>
              ({ name, mimeType: typeof value === 'string' ? 'text/plain' : 'application/octet-stream',
                buffer: typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value) })))
          }
          await expect(page.getByText(`chain-book:${Number(again)}:47520:47520:0`, { exact: true })).toBeVisible({ timeout: 30000 })
          await expect(canvas).toBeVisible()
          if (!again) {
            await page.locator('#library-title').fill(title)
            await page.locator('#save-library').click()
            await expect(entry).toBeVisible()
            await expect(page.locator('#cancel-library')).toBeHidden()
          }
          const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }),
            page.locator('#export-saves').click()])
          const backup = JSON.parse(await readFile((await download.path())!, 'utf8')) as {
            gameId: string; files: { path: string; base64: string }[]
          }
          expect(backup.gameId).toBeTruthy()
          if (again) expect(backup.gameId).toBe(gameId)
          else gameId = backup.gameId
          const slot = backup.files.find(file => file.path === 'savedata/music.ksd')
          expect(slot).toBeDefined()
          const bytes = Buffer.from(slot!.base64, 'base64')
          await info.attach(name + '-music.ksd', { body: bytes, contentType: 'application/octet-stream' })
          expect(bytes).toEqual(Buffer.from([...binaryHeader, 0x91, 0xcd, 0xa0, 0xb9]))
          await enableGameSound(page)
          await openPhaseCapture(page); recording = true
          const before = (await nativePhasePosition(page)).snapshot
          expect(before).toMatchObject({ status: 'play', paused: true, sampleRate: 48000, channels: 2,
            sampleCount: 192000, position: 47520 })
          await beginPhaseCapture(page, .1)
          const silence = await endPhaseCapture(page)
          await attachPhaseCapture(info, name + '-paused', silence, { before })
          expect(silence.channels).toHaveLength(2)
          for (const plane of silence.channels) {
            expect(plane).toHaveLength(Math.ceil(silence.sampleRate * .1))
            expect(plane.every(sample => sample === 0)).toBe(true)
          }
          const point = await pointerPixel(canvas, 100, 32)
          await beginPhaseCapture(page, 2.2, { positionVoiceOnComplete: before.id })
          await page.mouse.click(point.x, point.y)
          const audio = await endPhaseCapture(page)
          const labels = audio.events.flatMap(({ message }) => message.type === 'event' && message.event.type === 'label'
            ? [[message.event.label, message.event.snapshot.position, message.event.id, message.event.epoch]] : [])
          const spectra: unknown[] = []
          const first = audio.channels[0]!.findIndex(sample => Math.abs(sample) > .002)
          // The authored links have continuous tones. Exclude the click
          // latency, then look between spectral windows as well as in them.
          const gap = { start: -1, frames: 0 }
          let zeros = 0
          for (let frame = Math.max(0, first); frame < audio.channels[0]!.length; frame++) {
            zeros = audio.channels[0]![frame] === 0 && audio.channels[1]?.[frame] === 0 ? zeros + 1 : 0
            if (zeros > gap.frames) { gap.start = frame + 1 - zeros; gap.frames = zeros }
          }
          runs.push({ name, gameId, before, first, gap, labels, spectra, logs: await page.locator('#logs').innerText() })
          const metrics = await attachPhaseCapture(info, name + '-music', audio, { first, gap, before, labels })
          expect(audio.channels).toHaveLength(2)
          expect(first).toBeGreaterThanOrEqual(0)
          expect(audio.completionPosition?.observation?.snapshot).toMatchObject({
            id: before.id, epoch: before.epoch, status: 'play', paused: false,
          })
          const markers = again ? [['duet', 48000], ['bridge', 80000], ['hall', 96000]] : [['duet', 48000], ['hall', 96000]]
          expect(labels).toEqual(markers.map(marker => [...marker, before.id, before.epoch]))
          for (const [i, [tag]] of markers.entries())
            await expect(page.getByText(`chain-label:${tag}:${i + 1}`, { exact: true })).toBeVisible()
          await expect(page.locator('#logs .error')).toHaveCount(0)
          for (const { message } of [...audio.gapEvents!, ...audio.events])
            if (message.type === 'event' && message.event.type === 'error') throw new Error(message.event.message)
          expect.soft(gap.frames, `${name} stereo silence starting at frame ${gap.start}`).toBeLessThan(128)
          // 0.65 s is after the jump in the live session, but still before
          // the second format change on the original, restored timeline.
          for (const [channel, plane] of audio.channels.entries()) {
            expect(metrics[channel]!.nonfinite).toBe(0)
            expect(plane).toHaveLength(Math.ceil(audio.sampleRate * 2.2))
            for (const [start, hall] of [[.1, false], [.65, !again], [1.1, true]] as const) {
              const offset = first + Math.round(start * audio.sampleRate), count = Math.round(.2 * audio.sampleRate)
              const heard = plane.slice(offset, offset + count)
              expect(heard).toHaveLength(count)
              const source: Float32Array[] = hall ? reference.surround.stereo : reference.short[1]!.stereo
              const expected = source[channel]!.subarray(9600, 19200)
              for (const hz of [375, 500, 750, 1125, 1250, 1500, 1875]) {
                const value = vorbisAmplitude(heard, audio.sampleRate, hz), target = vorbisAmplitude(expected, 48000, hz)
                spectra.push({ channel, start, hall, hz, value, target })
                expect(Math.abs(value - target), `${name} at ${start} s, channel ${channel}, ${hz} Hz`).toBeLessThan(.003)
              }
            }
          }
          await stop()
        }
        expect(errors).toEqual([])
      } catch (error) { failures.push(error) }
      try {
        await info.attach('music-bookmark', { contentType: 'application/json',
          body: JSON.stringify({ runs, errors, logs: await page.locator('#logs').innerText() }, null, 2) })
      } catch (error) { failures.push(error) }
      try { await stop() } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, failures.map(String).join('\n'), { cause: failures[0] })
    })
