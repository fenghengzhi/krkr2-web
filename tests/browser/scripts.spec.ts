import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { evaluate } from '../helpers/browser-expression.ts'
import { scriptsFixture, reentrantScriptsFixture } from '../helpers/scripts-fixture.ts'
import { compilerSource } from '../helpers/compiler-runtime.ts'
import { binaryScriptsFixture } from '../helpers/binary-scripts.ts'
import { chapterResult, compactOperands, compactPairs, poolFiles, startupValues } from '../helpers/constant-pool.ts'

for (const backend of ['asyncify', 'jspi'])
  test(backend + ': the platform and a full chapter table retain constant names across repeated launches', async ({ page }, info) => {
    test.setTimeout(90000)
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    for (let launch = 0; launch < 3; launch++) {
      try {
        await page.locator('#files').setInputFiles(Object.entries(poolFiles).map(([name, text]) =>
          ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })))
        // The player keeps earlier console output across Stop/Open. Require
        // one new result for this launch, in order, before reading the VM.
        const reports = page.locator('#logs p span').filter({ hasText: /^pool:/ })
        const expected = ['pool:initial:' + startupValues, 'pool:compiled:' + startupValues, 'pool:ready']
        await expect(reports).toHaveText(Array.from({ length: launch + 1 }, () => expected).flat())
        await expect(reports.nth(launch * 3 + 2)).toBeVisible()
        await evaluate(page, 'chapterSource', chapterResult)
        await evaluate(page, 'chapterBinary', chapterResult)
        await evaluate(page, 'checkChapterTable()', chapterResult)
        const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export-saves').click()])
        const backup = JSON.parse(await readFile((await download.path())!, 'utf8'))
        const platform = backup.files.find((file: { path: string }) => file.path === 'savedata/platform.cjs')
        const operands = compactOperands(Buffer.from(platform.base64, 'base64'))
        await info.attach('platform-assignment-' + launch, { body: JSON.stringify(operands), contentType: 'application/json' })
        expect(operands.map(row => [row.name, row.value])).toEqual(compactPairs)
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally {
        await info.attach('constant-pool-' + launch, { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
      }
      await expect(page.locator('#status')).toHaveText('待机')
      await expect.poll(() => page.workers().filter(w => w.url().includes('session.worker')).length).toBe(0)
    }
  })

for (const backend of ['asyncify', 'jspi'])
  test(`${backend}: binary Scripts resources preserve native objects, offsets and browser saves`, async ({
    page,
  }) => {
    await page.goto('/?backend=' + backend)
    await page.locator('#files').setInputFiles(
      Object.entries(binaryScriptsFixture()).map(([name, data]) => ({
        name,
        mimeType: typeof data === 'string' ? 'text/plain' : 'application/octet-stream',
        buffer: Buffer.from(data),
      })),
    )
    await expect(page.getByText('binary-scripts-ready', { exact: true })).toBeVisible()
    await evaluate(page, 'roundtrip.large', '9007199254740993')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#export-saves').click(),
    ])
    const backup = JSON.parse(await readFile((await download.path())!, 'utf8'))
    const output = backup.files.find(
      (file: { path: string }) => file.path === 'savedata/roundtrip.bin',
    )
    expect(Buffer.from(output.base64, 'base64').subarray(0, 8).toString('ascii')).toBe('KBAD100\0')
    const code = backup.files.find(
      (file: { path: string }) => file.path === 'savedata/prefix-code.cjs',
    )
    const prefixed = Buffer.concat([Buffer.alloc(13, 0xee), Buffer.from(code.base64, 'base64')])
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    await page.locator('#files').setInputFiles([
      {
        name: 'startup.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from(
          'Scripts.execStorage("wrapped.cjs","o13");Debug.message("prefixed-bytecode:"+prefixedResult);',
        ),
      },
      { name: 'wrapped.cjs', mimeType: 'application/octet-stream', buffer: prefixed },
    ])
    await expect(page.getByText('prefixed-bytecode:42', { exact: true })).toBeVisible()
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
  })

for (const backend of ['asyncify', 'jspi'])
  test(`${backend}: native Scripts execution, compilation and reflection reach browser saves`, async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript(() => {
      const original = Worker.prototype.postMessage
      const pending: (() => void)[] = []
      const gate = {
        held: true,
        requests: 0,
        requestsOnReimport: undefined as number | undefined,
        release() {
          gate.held = false
          for (const send of pending.splice(0)) send()
        },
      }
      Object.assign(window, { scriptStopGate: gate })
      // The input handler requests the next launch before this document
      // listener releases the old stop, without another driver round trip.
      document.addEventListener('change', (event) => {
        if (
          event.target instanceof HTMLInputElement &&
          event.target.id === 'files' &&
          gate.held &&
          gate.requests
        ) {
          gate.requestsOnReimport = gate.requests
          gate.release()
        }
      })
      Worker.prototype.postMessage = function (
        message: unknown,
        transferOrOptions?: Transferable[] | StructuredSerializeOptions,
      ) {
        const request = message as { type?: string; argumentList?: { value?: unknown }[] }
        const send = () => Reflect.apply(original, this, [message, transferOrOptions])
        if (request.type === 'APPLY' && request.argumentList?.[0]?.value === 'stop') {
          gate.requests++
          if (gate.held) {
            pending.push(send)
            return
          }
        }
        send()
      }
    })
    await page.goto('/?backend=' + backend)
    await page.locator('#script-debug').check()
    await page.locator('#files').setInputFiles(
      Object.entries(scriptsFixture).map(([name, source]) => ({
        name,
        mimeType: 'text/plain',
        buffer: Buffer.from(source),
      })),
    )
    await expect(page.getByText('native-scripts-ready', { exact: true })).toBeVisible()
    await evaluate(page, 'scope.value', '9')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#export-saves').click(),
    ])
    const backup = JSON.parse(await readFile((await download.path())!, 'utf8'))
    const output = backup.files.find(
      (file: { path: string }) => file.path === 'savedata/native.cjs',
    )
    expect(Buffer.from(output.base64, 'base64').subarray(0, 4).toString()).toBe('TJS2')
    await page.locator('#stop').click()
    await expect(page.locator('#choose-files')).toBeDisabled()
    await page.locator('#files').setInputFiles(
      Object.entries(reentrantScriptsFixture).map(([name, source]) => ({
        name,
        mimeType: 'text/plain',
        buffer: Buffer.from(source),
      })),
    )
    const stopRequests = await page.evaluate(() => {
      const gate = (
        window as unknown as { scriptStopGate: { requestsOnReimport: number | undefined } }
      ).scriptStopGate
      return gate.requestsOnReimport
    })
    expect(stopRequests).toBe(1)
    await expect(page.getByText('reentrant-scripts-ready', { exact: true })).toBeVisible()
    await evaluate(page, 'outerResult', '84')
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    await expect(page.locator('#logs')).not.toContainText('RPC client has been disposed')
    expect(errors).toEqual([])
  })

for (const backend of ['asyncify', 'jspi'])
  test(`${backend}: long native compilation responds to page pause and stops cooperatively`, async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript(() => {
      const observed = { requests: 0 }
      Object.assign(window, { compilerStop: observed })
      const original = Worker.prototype.postMessage
      Worker.prototype.postMessage = function (
        message: unknown,
        transferOrOptions?: Transferable[] | StructuredSerializeOptions,
      ) {
        const request = message as { type?: string; argumentList?: { value?: unknown }[] }
        if (request.type === 'APPLY' && request.argumentList?.[0]?.value === 'stop')
          observed.requests++
        Reflect.apply(original, this, [message, transferOrOptions])
      }
    })
    await page.goto('/?backend=' + backend)
    await page.locator('#files').setInputFiles([
      {
        name: 'startup.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from(
          'Debug.message("cpu-compile-started");for(var i=0;i<100;i++)Scripts.compileStorage("long.tjs","savedata/long.cjs");Debug.message("cpu-compile-finished");',
        ),
      },
      { name: 'long.tjs', mimeType: 'text/plain', buffer: Buffer.from(compilerSource()) },
    ])
    await expect(page.getByText('cpu-compile-started', { exact: true })).toBeVisible()
    await page.locator('#pause').click()
    await expect(page.locator('#status')).toHaveText('已暂停')
    await page.waitForTimeout(100)
    await expect(page.getByText('cpu-compile-finished', { exact: true })).toHaveCount(0)
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    await expect(page.locator('#logs')).not.toContainText('Worker did not stop in time')
    await expect(page.locator('#logs')).not.toContainText('RPC client has been disposed')
    await expect(page.locator('#logs')).not.toContainText('Execution cancelled')
    expect(
      await page.evaluate(
        () => (window as unknown as { compilerStop: { requests: number } }).compilerStop.requests,
      ),
    ).toBe(1)
    // Starting a fresh VM after cancellation also checks teardown of its Worker.
    await page.locator('#files').setInputFiles({
      name: 'startup.tjs',
      mimeType: 'text/plain',
      buffer: Buffer.from('Debug.message("cpu-compile-recovered:"+Scripts.eval("6*7"));'),
    })
    await expect(page.getByText('cpu-compile-recovered:42', { exact: true })).toBeVisible()
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    expect(errors).toEqual([])
  })
