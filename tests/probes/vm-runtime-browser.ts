// Exercise the production runtime adapter's direct compile entry in real browsers.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { resolve, extname } from 'node:path'
import { createHash } from 'node:crypto'
import { build } from 'vite'
import { chromium, firefox, webkit, type Browser } from '@playwright/test'

const out = 'out/verification/vm-console',
  bundleRoot = resolve(out, 'runtime'),
  hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
await mkdir(bundleRoot, { recursive: true })
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    outDir: bundleRoot,
    emptyOutDir: true,
    minify: false,
    lib: {
      entry: resolve('tests/probes/vm-runtime-entry.ts'),
      formats: ['es'],
      fileName: () => 'runtime.mjs',
    },
  },
})
const bundleSha256 = hash(await readFile(bundleRoot + '/runtime.mjs')),
  manifest = JSON.parse(await readFile('dist/wasm/manifest.json', 'utf8')),
  server = createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname
    if (path === '/') {
      res.setHeader('content-type', 'text/html')
      res.end('<!doctype html><title>Runtime validation</title>')
      return
    }
    if (!/^\/(runtime\.mjs|wasm\/[a-zA-Z0-9_.-]+)$/.test(path)) {
      res.writeHead(404).end()
      return
    }
    try {
      const file = path === '/runtime.mjs' ? bundleRoot + path : resolve('dist', '.' + path)
      res.setHeader(
        'content-type',
        extname(file) === '.wasm'
          ? 'application/wasm'
          : extname(file) === '.json'
            ? 'application/json'
            : 'text/javascript',
      )
      res.end(await readFile(file))
    } catch {
      res.writeHead(404).end()
    }
  }).listen(0, '127.0.0.1')
await once(server, 'listening')
const address = server.address()
assert(address && typeof address !== 'string')
const results: unknown[] = [],
  failures: unknown[] = []
const browsers = ['chromium', 'firefox', 'webkit'] as const, backends = ['asyncify', 'jspi'] as const
const planned = browsers.length * backends.length
const report = (finished: boolean) => writeFile(out + '/runtime-browser.json', JSON.stringify({
  commit: process.env.GITHUB_SHA, runId: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT,
  ...(finished && { verifiedAt: new Date().toISOString() }),
  planned, finished, complete: finished && results.length === planned && !failures.length,
  bundleSha256, manifest, results, failures,
}, null, 2) + '\n')
try {
  await report(false)
  for (const name of browsers)
    for (const backend of backends) {
      let browser: Browser | undefined
      const errors: string[] = []
      try {
        browser = await { chromium, firefox, webkit }[name].launch()
        const page = await browser.newPage()
        page.on('pageerror', (e) => errors.push(e.message))
        await page.goto(`http://127.0.0.1:${address.port}/`)
        const result = await page.evaluate(async (backend) => {
          const url = '/runtime.mjs'
          const fixture = (await import(url)) as typeof import('./vm-runtime-entry.ts')
          return fixture.exerciseRuntime(backend)
        }, backend)
        assert.deepEqual(errors, [])
        results.push({ browser: name, backend, ...result, errors })
        console.log(
          `PASS ${name}/${backend}: direct async compile, callbacks, dump, primary error, pause and cancellation`,
        )
      } catch (error) {
        const failure = { browser: name, backend, error: String(error), errors }
        results.push(failure)
        failures.push(failure)
        console.error(`FAIL ${name}/${backend}: ${String(error)}`)
      } finally {
        try { await browser?.close() }
        catch (error) { failures.push({ browser: name, backend, cleanupError: String(error) }) }
        await report(false)
      }
    }
  assert.equal(hash(await readFile(bundleRoot + '/runtime.mjs')), bundleSha256)
  assert.deepEqual(JSON.parse(await readFile('dist/wasm/manifest.json', 'utf8')), manifest)
  await report(true)
  assert.equal(results.length, planned)
  assert.deepEqual(failures, [], 'Direct runtime failures remain failures; no retries')
} finally {
  server.closeAllConnections()
  await new Promise<void>((r) => server.close(() => r()))
}
