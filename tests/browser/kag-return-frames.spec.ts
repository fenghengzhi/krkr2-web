import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { WasmManifest } from '../../src/backends/script/tjs-wasm/module.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { integerStartup } from '../helpers/integer-saves.ts'
import { replayPrefix, returnExpected, returnFiles, returnSource, tripGame, tripResult } from '../helpers/kag-return-frames.ts'
import { prepareSystemPage, stopSystemPage } from '../helpers/web-system-core.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const nativeImport = process.env.KRKR_KAG_SDK_IMPORT === '1'
if (!nativeImport) test('a stale owner manifest is rejected before starting the game and a fresh load can copy both routes',
  async ({ page }, info) => {
    const { errors, workers } = await prepareSystemPage(page, 'asyncify')
    const bytes = await readFile('.generated/wasm/manifest.json')
    const hash = createHash('sha256').update(bytes).digest('hex')
    const matches = (url: URL) => url.pathname === '/wasm/manifest-' + hash.slice(0, 16) + '.json'
    const game = { name: 'route-copy.xp3', mimeType: 'application/octet-stream', buffer: xp3Fixture({
      ...returnFiles, 'startup.tjs': integerStartup(false),
      'route.tjs': returnSource + '\nDebug.message("route-copy-"+returnFrameObserve("return-frame-copy"));',
    }, { compressed: true }).bytes }
    let intercepted = 0
    await page.context().route(matches, async route => {
      try {
        const response = await route.fetch(), actual = await response.body()
        expect(actual).toEqual(bytes)
        const manifest = JSON.parse(actual.toString()) as WasmManifest
        expect(manifest.capabilities?.nativeOwnerComparison).toBe(1)
        delete manifest.capabilities!.nativeOwnerComparison
        intercepted++
        await route.fulfill({ response, json: manifest })
      } catch (error) { errors.push(String(error)); await route.abort('failed') }
    })
    try {
      await page.locator('#files').setInputFiles(game)
      await expect(page.locator('#logs')).toContainText('WASM manifest is missing native owner comparison support')
      await expect(page.locator('#logs')).not.toContainText('route-copy-WEST')
      await expect(page.locator('#choose-files')).toBeEnabled()
      await expect.poll(() => workers.map(worker => worker.closed)).toEqual([true])
      expect(intercepted).toBe(1)
      await page.context().unroute(matches)
      await page.locator('#files').setInputFiles(game)
      await expect(page.getByText('route-copy-' + returnExpected['return-frame-copy'], { exact: true }))
        .toBeVisible({ timeout: 25000 })
    } finally {
      await page.context().unroute(matches)
      await info.attach('route-copy-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      await stopSystemPage(page, errors)
    }
  })

for (const backend of ['asyncify', 'jspi']) for (const bytecode of [false, true])
  test(backend + '/' + (bytecode ? 'bytecode' : 'source') +
    (nativeImport ? ': Windows ticket' : ': Web ticket') +
    ' returns through both XP3 chapters from the game menu', async ({ page }, info) => {
    test.setTimeout(120000)
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const files: Record<string, string | Uint8Array> = {
      ...returnFiles, 'route.tjs': `var shareTripId=${bytecode};\n` + tripGame, 'startup.tjs': integerStartup(bytecode),
    }
    if (nativeImport) {
      const dir = 'out/verification/native-eri/kag'
      const native = JSON.parse(await readFile(dir + '/comparison.json', 'utf8'))
      const bytes = await readFile(dir + '/game/return-frame-ticket.tjs')
      const hash = createHash('sha256').update(bytes).digest('hex')
      expect(native.commit).toBe(process.env.GITHUB_SHA)
      expect(hash).toBe(native.routeHashes['return-frame-ticket'])
      expect(native.results.find((row: { id: string }) => row.id === 'return-frame-ticket')?.found).toEqual([tripResult])
      files['stock-ticket.tjs'] = bytes
      await info.attach('windows-ticket-sha256', { body: hash, contentType: 'text/plain' })
    }
    const game = { name: 'westbound.xp3', mimeType: 'application/octet-stream',
      buffer: xp3Fixture(files, { compressed: true }).bytes }
    const canvas = page.locator('#stage canvas[data-window-id]'), menus = page.locator('#game-menus')
    const journey = menus.locator('summary').filter({ hasText: /^Journey$/ })
    const click = async (caption: string, state: string, stop: number) => {
      const action = menus.getByRole('button', { name: caption, exact: true })
      if (!await action.isVisible()) await journey.click()
      await action.click()
      await expect(page.getByText('journey-' + state, { exact: true })).toBeVisible()
      await evaluate(page, 'tripState', state)
      await evaluate(page, '(System.doCompact(clIdle),tripClosed)', '0')
      await expect.poll(() => canvas.evaluate(element => {
        const source = element as HTMLCanvasElement
        const ctx = new OffscreenCanvas(3, 1).getContext('2d')!
        for (let i = 0; i < 3; i++) ctx.drawImage(source, 44 + 124 * i, 85, 1, 1, i, 0, 1, 1)
        return Array.from(ctx.getImageData(0, 0, 3, 1).data)
      })).toEqual([0, 1, 2].flatMap(i => i === stop ? [255, 190, 89, 255] : [73, 115, 110, 255]))
      await info.attach((state.startsWith(replayPrefix) ? 'replay-' : '') + caption,
        { body: await canvas.screenshot(), contentType: 'image/png' })
    }
    const ticket = async (name: string) => {
      await page.locator('#save-format').selectOption('backup')
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export-saves').click()])
      expect(await download.failure()).toBeNull()
      const data = await readFile((await download.path())!)
      await info.attach(name, { body: data, contentType: 'application/json' })
      const { files } = JSON.parse(data.toString()) as { files: { path: string; base64: string }[] }
      const slot = (path: string) => Buffer.from(files.find(row => row.path === 'savedata/' + path)!.base64, 'base64')
      if (bytecode) expect(slot('route.cjs').toString('ascii', 0, 4)).toBe('TJS2')
      const bytes = slot('journey.kdt')
      for (const field of ['9007199254741029', '*crossing', 'trip-station.ks', 'trip-hill.ks'])
        expect(bytes.toString('utf16le')).toContain(field)
      return bytes
    }
    let saved: Buffer | undefined
    try {
      for (const reopen of nativeImport ? [true] : [false, true]) {
        if (reopen && !nativeImport) await page.reload()
        await page.locator('#files').setInputFiles(game)
        await expect(page.getByText('journey-ready', { exact: true })).toBeVisible({ timeout: 25000 })
        await expect(canvas).toHaveCount(1)
        await expect(journey).toBeVisible()
        // Create and retire an independent preview while the two callers
        // of the playable chapter remain live, including after a cold load.
        await evaluate(page, 'tripNewReader(true)', returnExpected['return-frame-containers']!)
        if (reopen) {
          await click('Continue', 'WEST|9007199254741029|2', 0)
          await click('Return to hill', 'WEST|9007199254741029|2|HILL|1', 1)
          await click('Return to station', tripResult, 2)
          if (!nativeImport) expect(await ticket('after-return')).toEqual(saved)
          await click('Replay ticket', replayPrefix + 'WEST|9007199254741029|2', 0)
          await click('Return to hill', replayPrefix + 'WEST|9007199254741029|2|HILL|1', 1)
          await click('Return to station', replayPrefix + tripResult, 2)
          if (!nativeImport) expect(await ticket('after-replay')).toEqual(saved)
        } else {
          await click('Save ticket', 'saved|s0,p0,s1,p1|2', 0)
          saved = await ticket('before-reopen')
        }
        await menus.getByRole('button', { name: 'Close chapter', exact: true }).click()
        await expect(page.getByText('journey-closed', { exact: true })).toBeVisible()
        await expect(journey).toHaveCount(0)
        await evaluate(page, '(System.doCompact(clIdle),tripClosed)', '1')
        // Closing the menu retires the active chapter. The preview retains
        // its original interrupt, position and macro after both returns.
        await evaluate(page, 'finishPreview()', 'interrupt|PIER|unchanged|0')
        await expect(page.locator('#logs .error')).toHaveCount(0)
        await page.locator('#stop').press('Enter')
        await expect(page.locator('#status')).toHaveText('待机')
        await expect(canvas).toHaveCount(0)
      }
      expect(errors).toEqual([])
    } finally {
      await info.attach('journey-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
    }
  })
