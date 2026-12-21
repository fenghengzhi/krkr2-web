import { test, expect } from '../helpers/library-browser.ts'
import { flacAlbum, flacAlbumGame } from '../helpers/cdda-flac.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { observeNativePhaseMixer, openPhaseCapture, closePhaseCapture, beginPhaseCapture, endPhaseCapture,
  attachPhaseCapture, nativePhasePosition } from '../helpers/web-phase-vocoder.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  const mode = backend + '/' + (binary ? 'bytecode' : 'source')
  test(mode + ' a game ZIP keeps its external FLAC CD after library restart and live swaps', async ({ page }, info) => {
    test.setTimeout(150000)
    const errors: string[] = [], failures: unknown[] = []
    page.on('pageerror', error => errors.push(error.message))
    await observeNativePhaseMixer(page)
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const { bytes, tagged, album } = flacAlbum(), title = 'Album ' + mode, mapping = 'D=album.flac\nD.label=CONCERT'
    const game = page.locator('.library-game').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    const canvas = page.locator('.game-window[data-window-id]').filter({
      has: page.locator('.game-window-title', { hasText: /^FLAC CD music$/ }),
    }).locator('canvas[data-window-id]')
    let capturing = false
    const ready = async () => {
      await expect(page.getByText('flac-ready', { exact: true })).toBeVisible()
      const leave = page.locator('.leave-fullscreen')
      if (await leave.isVisible()) await leave.click()
      await enableGameSound(page)
      await evaluate(page, 'Storages.searchCD("CONCERT")', 'D')
    }
    const play = async (track: number, stage: string) => {
      const point = await pointerPixel(canvas, 40, 30)
      await page.mouse.click(point.x, point.y)
      const marker = `flac-choice:${track}:${track}:play:${track === 1 ? 31920 : track === 2 ? 31800 : 32000}`
      await expect(page.getByText(marker, { exact: true })).toBeVisible({ timeout: 15000 })
      if (!capturing) { await openPhaseCapture(page); capturing = true }
      const before = (await nativePhasePosition(page)).snapshot
      expect(before).toMatchObject({ status: 'play', looping: true, sampleRate: 44100, channels: 2,
        sampleCount: 32 * 44100 - (track === 1 ? 6 : track === 2 ? 15 : 0) * 588 })
      await beginPhaseCapture(page, .5, { positionVoiceOnComplete: before.id })
      const capture = await endPhaseCapture(page)
      const tones = [track === 1 ? 440 : track === 2 ? 660 : 880, 550]
      const sha256 = stage === 'album-picked' ? album.taggedSha256 : album.sha256
      const metrics = await attachPhaseCapture(info, stage, capture, { before, tones, track, sha256 })
      for (const { message } of [...(capture.gapEvents ?? []), ...capture.events])
        if (message.type === 'event' && message.event.type === 'error') throw new Error(message.event.message)
      expect(metrics).toHaveLength(2)
      for (const [index, channel] of metrics.entries()) {
        expect(channel.nonfinite).toBe(0)
        expect(channel.rms).toBeGreaterThan(.05)
        expect(channel.spectrum.count).toBe(8192)
        expect(Math.abs(channel.spectrum.peakHz - tones[index]!)).toBeLessThanOrEqual(1)
      }
      const after = capture.completionPosition?.observation?.snapshot
      expect(after).toMatchObject({ id: before.id, epoch: before.epoch, status: 'play', sampleCount: before.sampleCount })
      expect(after!.position).toBeGreaterThan(before.position)
      return before
    }
    const stop = async () => {
      try { if (capturing) await closePhaseCapture(page) }
      finally {
        capturing = false
        const button = page.locator('#stop')
        if (await button.isEnabled()) await button.dispatchEvent('click')
        await expect(page.locator('#status')).toHaveText('待机')
        await expect(canvas).toHaveCount(0)
        await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
      }
    }
    const pick = async (buffer: Buffer) => {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#choose-live-disc').click()])
      await chooser.setFiles({ name: 'album.flac', mimeType: 'audio/flac', buffer })
    }
    try {
      await page.locator('#project-mode').selectOption('auto')
      await page.locator('#project-executable').fill('Game.zip')
      await page.locator('#cdda-discs').fill(mapping)
      await page.locator('#files').setInputFiles([
        { name: 'Game.zip', mimeType: 'application/zip',
          buffer: distributionZip(Object.entries(flacAlbumGame(binary)).map(([name, source]) => member(name, source))) },
        { name: 'album.flac', mimeType: 'audio/flac', buffer: bytes },
      ])
      await ready()
      await play(1, 'album-import')
      await page.locator('#library-title').fill(title)
      await page.locator('#save-library').click()
      await expect(game).toBeVisible()
      await expect(page.locator('#cancel-library')).toBeHidden()
      await stop()
      await page.reload()
      await page.locator('#cdda-discs').fill('无')
      await game.getByRole('button', { name: '启动', exact: true }).click()
      await ready()
      const original = await play(1, 'album-reopen')
      await page.locator('#live-disc summary').click()
      await pick(Buffer.from('fLaC'))
      await expect(page.locator('#live-disc-status')).toContainText('FLAC metadata')
      await evaluate(page, 'flacMusic.status+"|"+Storages.searchCD("CONCERT")', 'play|D')
      expect((await nativePhasePosition(page)).snapshot).toMatchObject({
        id: original.id, epoch: original.epoch, status: 'play', sampleCount: original.sampleCount,
      })
      await pick(tagged)
      await expect(page.locator('#live-disc-status')).toContainText('盘已换入 album.flac')
      await evaluate(page, 'flacMusic.status+"|"+Storages.searchCD("Audio CD")', 'unload|D')
      await play(2, 'album-picked')
      await page.locator('#reset-disc').click()
      await expect(page.locator('#live-disc-status')).toContainText('盘已恢复启动时的设置')
      await evaluate(page, 'flacMusic.status+"|"+Storages.searchCD("CONCERT")', 'unload|D')
      await play(3, 'album-reset')
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try { await info.attach('album-log', { contentType: 'text/plain', body: await page.locator('#logs').innerText() }) }
    catch (error) { failures.push(error) }
    try { await stop(); expect(errors).toEqual([]) } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'FLAC CD playback or cleanup failed', { cause: failures[0] })
  })
}
