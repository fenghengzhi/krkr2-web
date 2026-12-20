import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { evaluate } from '../helpers/browser-expression.ts'
import { consoleAnswer, consoleFiles } from '../helpers/kag-console.ts'
import { chapterResults, compareChapterLog, kagErrorScene } from '../helpers/kag-error-scene.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'

async function backup(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#export-saves').click(),
  ])
  return JSON.parse(await readFile((await download.path())!, 'utf8')) as {
    files: { path: string; base64: string }[]
  }
}
for (const backend of ['asyncify', 'jspi']) {
  for (const binary of [false, true])
    test(`${backend}/${binary ? 'bytecode' : 'source'}: KAG error chapters keep the original register dumps in an exported save`,
      async ({ page }, info) => {
        test.setTimeout(90000)
        const { source, files } = kagErrorScene(binary)
        const game = await launchWindowAttention(page, backend, false, source,
          Object.entries(files).map(([name, buffer]) => ({ name, mimeType: 'application/octet-stream', buffer })))
        const canvas = game.surface('Journal').locator('canvas[data-window-id]'), failures: unknown[] = []
        try {
          for (const [i, result] of chapterResults.entries()) {
            const point = await pointerPixel(canvas, 120, 64)
            await page.mouse.click(point.x, point.y)
            await expect(page.getByText(`chapter-result:${i + 1}:${result}`, { exact: true })).toBeVisible({ timeout: 30000 })
            await expect.poll(async () => {
              const frame = await canvasPixels(canvas)
              return [frame.width, frame.height, ...frame.rgba.slice((64 * 240 + 120) * 4, (64 * 240 + 120) * 4 + 4)]
            }).toEqual(i ? [240, 128, 48, 96, 80, 255] : [240, 128, 64, 80, 128, 255])
          }
          const { files: entries } = await backup(page)
          if (binary) expect(entries.some(row => row.path === 'savedata/kag-controls.cjs')).toBe(true)
          const log = entries.find(row => row.path === 'savedata/krkr.console.log')
          expect(log).toBeDefined()
          const bytes = Buffer.from(log!.base64, 'base64')
          await info.attach('kag-register-journal', { body: bytes, contentType: 'application/octet-stream' })
          compareChapterLog(bytes, binary)
          await evaluate(page, 'chapter', '2')
        } catch (error) { failures.push(error) }
        if (failures.length) try {
          await info.attach('kag-register-console', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
        } catch (error) { failures.push(error) }
        try { await game.stop() } catch (error) { failures.push(error) }
        if (failures.length === 1) throw failures[0]
        if (failures.length) throw new AggregateError(failures, 'KAG journal or cleanup failed', { cause: failures[0] })
      })

  test(`${backend}: KAG callbacks preserve the game caller through nested script loads and log export`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/?backend=' + backend)
    const files = consoleFiles(false)
    files['startup.tjs'] += 'Debug.message("reader-ready");'
    await page.locator('#files').setInputFiles(Object.entries(files).map(([name, text]) =>
      ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })))
    await expect(page.getByText('reader-ready', { exact: true })).toBeVisible()
    await evaluate(page, 'playDiagnostic()', consoleAnswer)
    await evaluate(page, '6*7', '42')
    const saved = await backup(page)
    const log = saved.files.find(file => file.path === 'savedata/krkr.console.log')!
    const text = Buffer.from(log.base64, 'base64').toString('utf16le')
    expect(text).not.toContain('krkr2-web/kag.tjs')
    expect([...text.matchAll(/==== An exception occured at story\.tjs\(\d+\)\[\(function\) (\w+)\]/g)]
      .map(match => match[1])).toEqual(['onScenarioLoaded', 'readScene', 'readScene'])
    expect([...text.matchAll(/\d{8} calld %0, %-2\.\*(\d+)\(%?\d*\)\t\/\/ \*\1 = \(string\)"(\w+)"/g)]
      .map(match => match[2])).toEqual(['callLabel', 'getNextTag', 'assign'])
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    expect(errors).toEqual([])
  })

  test(`${backend}: native classes, VM warnings and script dumps reach the browser and backup`, async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/?backend=' + backend)
    await page.locator('#files').setInputFiles([
      {
        name: 'startup.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from(`
        var observed=0,total=0,beforeWarning="";Debug.startLogToFile();
        Debug.addLoggingHandler(function(line){total++;if(line.indexOf("warning.tjs")>=0){observed++;Scripts.execStorage("observer.tjs");}});
        Scripts.execStorage("warning.tjs");Debug.message("vm-console-ready");
      `),
      },
      {
        name: 'warning.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from('var warningValue=0;if(warningValue=1){}'),
      },
      {
        name: 'observer.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from('beforeWarning=typeof global.warningValue;'),
      },
    ])
    await expect(page.getByText('vm-console-ready', { exact: true })).toBeVisible()
    await evaluate(page, '[observed,total,beforeWarning,warningValue].join("|")', '1|2|undefined|1')
    await evaluate(
      page,
      'Debug.console instanceof "Class" && Debug.controller instanceof "Class"',
      '1',
    )
    await evaluate(
      page,
      '(function(){var c=new Debug.console();return (c instanceof "Console") && typeof c.visible=="undefined";})()',
      '1',
    )
    await evaluate(page, 'Scripts.dump()', '')
    await evaluate(page, 'total', '3')
    const saved = await backup(page)
    const dump = saved.files.find((f) => f.path === 'savedata/krkr2-web.dump.txt')!
    const bytes = Buffer.from(dump.base64, 'base64')
    expect([...bytes.subarray(0, 2)]).toEqual([255, 254])
    const text = bytes.toString('utf16le')
    expect(text).toContain('TJS Context Dump')
    expect(text).toContain('warning.tjs')
    const log = saved.files.find((f) => f.path === 'savedata/krkr.console.log')!
    expect(Buffer.from(log.base64, 'base64').toString('utf16le')).toContain(
      'Dumped to savedata/krkr2-web.dump.txt',
    )
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    expect(errors).toEqual([])
  })

  test(`${backend}: a diagnostic observer failure preserves the primary native error and allows restart`, async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/?backend=' + backend)
    await page.locator('#files').setInputFiles({
      name: 'startup.tjs',
      mimeType: 'text/plain',
      buffer: Buffer.from(`
      Debug.startLogToFile();
      Debug.addLoggingHandler(function(line){if(line.indexOf("An exception occured")>=0)throw new Exception("secondary-log-error");});
      function crash(){return missingPrimarySymbol;}
      Debug.message("native-error-ready");
    `),
    })
    await expect(page.getByText('native-error-ready', { exact: true })).toBeVisible()
    await page.locator('#expression').fill('crash()')
    await page.locator('#evaluate').click()
    await expect(page.locator('#status')).toHaveText('运行失败')
    await expect(page.locator('#logs .error').last()).toContainText('missingPrimarySymbol')
    const saved = await backup(page),
      log = saved.files.find((f) => f.path.endsWith('krkr.console.log'))!
    expect(Buffer.from(log.base64, 'base64').toString('utf16le')).toContain('missingPrimarySymbol')
    await page
      .locator('#files')
      .setInputFiles({
        name: 'startup.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from('Debug.message("native-error-fresh");'),
      })
    await expect(page.getByText('native-error-fresh', { exact: true })).toBeVisible()
    await evaluate(page, 'Debug.console instanceof "Class"', '1')
    expect(errors).toEqual([])
  })

  test(`${backend}: a suspended compiler warning observer can be stopped and released`, async ({
    page,
  }) => {
    await page.goto('/?backend=' + backend)
    await page.locator('#files').setInputFiles([
      {
        name: 'startup.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from(`
        Debug.addLoggingHandler(function(line){Debug.message("compiler-observer-hold");while(true){}});
        Scripts.execStorage("warning.tjs");
      `),
      },
      {
        name: 'warning.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from('var warning=0;if(warning=1){}'),
      },
    ])
    await expect(page.getByText('compiler-observer-hold', { exact: true })).toBeVisible()
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    await page
      .locator('#files')
      .setInputFiles({
        name: 'startup.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from('Debug.message("compiler-fresh");'),
      })
    await expect(page.getByText('compiler-fresh', { exact: true })).toBeVisible()
  })
}

for (const backend of ['asyncify', 'jspi']) test(`${backend}: a suspended console expression reports progress separately and releases it on reply and stop`,
  async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const game = { name: 'startup.tjs', mimeType: 'text/plain',
      buffer: Buffer.from('var win=new Window();win.visible=true;Debug.message("progress-ready");') }
    await page.locator('#files').setInputFiles(game)
    await expect(page.getByText('progress-ready', { exact: true })).toBeVisible()
    const status = page.locator('#console-wait'), dialog = page.getByRole('dialog', { name: 'Console wait' })
    for (const result of ['first-reply', 'cancelled-reply']) {
      await expect(page.locator('#evaluate')).toBeEnabled()
      await page.locator('#expression').fill(`(System.inform("Wait here","Console wait"),"${result}")`)
      await page.locator('#evaluate').click()
      await expect(dialog).toBeVisible()
      await expect(status).toHaveText('执行表达式')
      const samples = JSON.parse((await status.getAttribute('data-progress'))!)
      expect(samples.length).toBeGreaterThan(0)
      expect(samples.length).toBeLessThanOrEqual(4)
      expect(samples.at(-1)).toMatchObject({ phase: 'console', font: 'idle', paused: false })
      expect(samples.at(-1).script.hostCalls).toBeGreaterThan(0)
      expect(JSON.stringify(samples)).not.toContain('Wait here')
      await expect(page.locator('#logs').getByText('执行表达式', { exact: true })).toHaveCount(0)
      await expect(page.getByText(result, { exact: true })).toHaveCount(0)
      const stop = result === 'cancelled-reply'
      await dialog.getByRole('button', { name: stop ? '停止游戏' : '确定', exact: true }).click()
      await expect(dialog).toHaveCount(0)
      await expect(status).toBeHidden()
      expect(await status.getAttribute('data-progress')).toBeNull()
      if (!stop) {
        await expect(page.getByText(result, { exact: true })).toBeVisible()
        await evaluate(page, '6 * 7', '42')
      }
    }
    await expect(page.locator('#evaluate')).toBeDisabled()
    await expect(page.getByText('cancelled-reply', { exact: true })).toHaveCount(0)
    expect(errors).toEqual([])
  })
