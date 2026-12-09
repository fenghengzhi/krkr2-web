import { test, expect } from '@playwright/test'
import { httpServer } from '../helpers/http-server.ts'
import { longAudioArchive, longWave } from '../helpers/streaming-audio.ts'
import { evaluate } from '../helpers/browser-expression.ts'

for (const backend of ['asyncify', 'jspi']) {
  test(`${backend}: long ranged WAVE reaches the real Worklet before full download, seeks and cancels pending input`, async ({ page }, info) => {
    const errors: string[] = [], failures: unknown[] = [], target = longWave().samples - 96000,
      fixture = longAudioArchive(String.raw`
class StreamSound extends WaveSoundBuffer {
 function StreamSound(){super.WaveSoundBuffer(null);}
 function onLabel(name){Debug.message("stream-label="+name);}
}
var sound=new StreamSound();sound.open("long.wav");sound.play();
Debug.message("stream-ready="+sound.frequency);
`, `#2.00\nLabel {Position=12000;Name='prefix';}\nLabel {Position=${target + 12000};Name='seek';}`)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !(await page.evaluate(() => 'Suspending' in WebAssembly)), 'JSPI unavailable')
    let sent = 0, holdFrom = Infinity, bytesAtOpen: number | undefined, afterSeek: number | undefined,
      cache: Record<string, string | undefined> | undefined
    const held: { start: number; end: number; aborted: boolean; finished: boolean }[] = []
    const server = await httpServer({ '/long.xp3': { bytes: Buffer.alloc(0), etag: '"stream-v1"',
      intercept(request, response) {
        const match = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? '')
        if (!match) { response.writeHead(400).end('Range required'); return true }
        const start = Number(match[1]), end = Math.min(Number(match[2]), fixture.size - 1)
        if (start > end) { response.writeHead(416).end(); return true }
        response.writeHead(206, { ETag: '"stream-v1"', 'Content-Type': 'application/octet-stream',
          'Content-Range': `bytes ${start}-${end}/${fixture.size}`, 'Content-Length': end - start + 1 })
        if (start >= holdFrom) {
          const pending = { start, end, aborted: false, finished: false }
          held.push(pending)
          response.once('close', () => {
            pending.finished = response.writableFinished
            pending.aborted = !response.writableFinished
          })
          response.flushHeaders(); return true
        }
        const bytes = fixture.read(start, end - start + 1)
        sent += bytes.length
        response.end(bytes)
        return true
      },
    } })
    const stop = async () => {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
      await expect(page.locator('#stop')).toBeDisabled({ timeout: 5000 })
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(page.locator('#sound-status')).toHaveText('声音已关闭。')
      await expect.poll(() => page.workers().filter((worker) => worker.url().includes('session.worker')).length).toBe(0)
    }
    try {
      await page.locator('#remote-url').fill(server.url + '/long.xp3')
      await page.locator('#load-url').click()
      await expect(page.locator('#logs')).toContainText('stream-ready=48000')
      bytesAtOpen = sent
      expect(bytesAtOpen).toBeLessThan(4 * 1024 * 1024)
      await expect(page.locator('#evaluate')).toBeEnabled()
      if ((await page.locator('#sound-toggle').textContent()) === '开启声音') await page.locator('#sound-toggle').click()
      await expect(page.locator('#logs')).toContainText('stream-label=prefix')
      const meter = page.locator('#sound-level')
      await expect.poll(() => meter.evaluate((node) => Number((node as HTMLElement).dataset.maxPeak))).toBeGreaterThan(0.1)
      await expect.poll(() => meter.getAttribute('data-stream-voices')).toBe('1')
      expect(Number(await meter.getAttribute('data-stream-bytes'))).toBeGreaterThan(0)
      expect(Number(await meter.getAttribute('data-stream-reserved-bytes'))).toBe(4096 * 16 * 4)
      await evaluate(page, `(function(){sound.paused=true;sound.samplePosition=${target};return sound.samplePosition;})()`, String(target))
      await evaluate(page, '(function(){sound.paused=false;return sound.status;})()', 'play')
      await expect(page.locator('#logs')).toContainText('stream-label=seek')
      afterSeek = sent; cache = await meter.evaluate((node) => ({ ...(node as HTMLElement).dataset }))
      expect(afterSeek).toBeLessThan(8 * 1024 * 1024)
      expect(Number(cache.streamBytes)).toBeLessThanOrEqual(4096 * 16 * 4)
      expect(Number(cache.streamPending)).toBeLessThanOrEqual(4)
      // Seek to an uncached middle range and stop while its actual HTTP body
      // remains outstanding. A late source must not keep the Worker alive.
      holdFrom = fixture.audioOffset + fixture.audio.size / 3
      const middle = Math.floor(fixture.audio.samples / 2), encodedMiddle = fixture.audioOffset + 44 + middle * 2,
        returned = 'stream-held-operation:waiting', source = '"stream-held-operation:"+string(' +
          `(function(){sound.paused=true;sound.samplePosition=${middle};sound.play();sound.paused=false;return "waiting";})())`
      // The public streamed seek now waits for its real source. Submit it
      // through the player console without waiting for the suspended call to
      // return; the server's exact pending PCM range is the Stop barrier.
      await expect(page.locator('#evaluate')).toBeEnabled()
      await page.locator('#expression').fill(source)
      await expect(page.locator('#expression')).toHaveValue(source)
      await page.locator('#evaluate').click()
      await expect.poll(() => held.some((request) => request.start <= encodedMiddle && request.end >= encodedMiddle)).toBe(true)
      expect(held.every((request) => !request.aborted && !request.finished)).toBe(true)
      await expect(page.getByText(returned, { exact: true })).toHaveCount(0)
      await stop()
      await expect.poll(() => server.stats().aborted).toBeGreaterThan(0)
      await expect.poll(() => held.every((request) => request.aborted && !request.finished)).toBe(true)
      await expect(page.getByText(returned, { exact: true })).toHaveCount(0)
      await expect(page.locator('#logs')).not.toContainText('Worker did not stop in time')
      expect(errors).toEqual([])
    } catch (error) { failures.push(error) }
    // Always retire the real session before closing the test server, so a
    // server-forced disconnect cannot masquerade as successful App Stop.
    try { await stop() } catch (error) { failures.push(error) }
    try {
      await info.attach('streaming-audio-evidence', { body: JSON.stringify({
        archiveBytes: fixture.size, decodedPcmBytes: fixture.audio.samples * 4, bytesAtOpen,
        bytesAfterSeek: afterSeek, cache, held: held.length, heldRequests: held,
        errors, ...server.stats(), requests: server.requests,
        logs: await page.locator('#logs').innerText(),
      }, null, 2), contentType: 'application/json' })
    } catch (error) { failures.push(error) }
    try { await server.close() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Streamed WAVE playback, cancellation or cleanup failed', { cause: failures[0] })
  })
}
