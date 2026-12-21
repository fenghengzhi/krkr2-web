import { expect, firefox, type TestInfo } from '@playwright/test'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { build } from 'vite'
import { checkWaveRecording, focusRelease } from './wave-focus-browser.ts'
import { attachPhaseCapture } from './web-phase-vocoder.ts'
import type { WaveTabCapture, WaveTabReport } from './wave-tab-page.ts'

const execute = promisify(execFile)
let fixture: string | undefined

/** Compile once on the hosted Mac, outside the game and audio deadlines.
 * Only the executable is shared. Each case starts a new process and a
 * nonpersistent WebKit data store. */
export async function withWaveTabReader(use: (file: string) => Promise<void>) {
  if (process.platform !== 'darwin' || process.env.GITHUB_ACTIONS !== 'true' ||
      process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
    throw new Error('The native WebKit tab reader requires a GitHub-hosted Mac')
  const directory = await mkdtemp(join(tmpdir(), 'krkr-wave-reader-')), file = join(directory, 'Reader')
  const start = Date.now()
  try {
    const build = await execute('swiftc', ['-swift-version', '5', 'tests/probes/wave-tabs.swift', '-o', file],
      { timeout: 100000 })
    console.log('Built WKWebView tab reader in %d ms', Date.now() - start, build.stderr)
    await use(file)
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
}

async function observerScript() {
  if (fixture) return fixture
  const result = await build({
    configFile: false, publicDir: false, logLevel: 'error',
    build: {
      write: false, target: 'es2022', minify: false,
      lib: { entry: resolve('tests/helpers/wave-tab-page.ts'), formats: ['iife'], name: 'WaveTab' },
    },
  })
  const outputs = Array.isArray(result) ? result : [result]
  const entry = outputs.flatMap(value => 'output' in value ? value.output : [])
    .find(item => item.type === 'chunk' && item.isEntry)
  if (entry?.type !== 'chunk') throw new Error('Missing native tab observer')
  fixture = entry.code
  return entry.code
}

// No debugging connection. Only the browser window on this job's private
// Xvfb display can receive pointer input. Never target an existing user
// profile, arbitrary X window, URL or external application.
function firefoxInput(token: string) {
  const x11 = async (...args: string[]) =>
    (await execute('xdotool', args, { timeout: 4000 })).stdout.trim()
  let owner: string | undefined
  return async (input: { action: string; x: number; y: number }, pid: number) => {
    if (input.action === 'ready' && !owner) {
      owner = await x11('search', '--sync', '--onlyvisible', '--all', '--pid', String(pid),
        '--name', '^KrkrWave' + token)
      if (!/^\d+$/.test(owner)) throw new Error('Expected one owned browser window')
      await x11('windowfocus', '--sync', owner)
      if (await x11('getwindowfocus') !== owner) throw new Error('Could not focus the owned browser window')
      return
    }
    if (!owner || (await x11('getwindowfocus')) !== owner)
      throw new Error('Lost the browser window on the isolated display')
    if (input.action === 'click' && Number.isInteger(input.x) && Number.isInteger(input.y) &&
        input.x >= 0 && input.x < 1920 && input.y >= 0 && input.y < 1600) {
      await x11('mousemove', String(input.x), String(input.y))
      if (await x11('getwindowfocus') !== owner) throw new Error('Unexpected click target')
      await x11('click', '1')
    } else throw new Error('Unknown tab action')
  }
}

const stages = [
  'foreground-music', 'background-music-at-shipped-level', 'foreground-music-restored',
  'new-wave-keeps-shipped-minimum-and-volume', 'new-wave-restored', 'explicit-game-pause', 'explicit-game-resume',
]
async function checkCapture(info: TestInfo, index: number, capture: WaveTabCapture) {
  const { stage, before, output, state } = capture, background = index === 1 || index === 3
  expect(stage).toBe(stages[index])
  await attachPhaseCapture(info, stage, output, { before, state })
  expect(state.hidden).toBe(background)
  expect(state.focused).toBe(!background)
  expect(state.status).toBe('运行中')
  expect(state.dropped).toBe(0)
  expect(output.completionPosition?.error).toBeUndefined()
  const after = output.completionPosition?.observation?.snapshot
  expect(after?.id).toBe(before.id)
  if (stage === 'explicit-game-pause') {
    expect(before.paused).toBe(true)
    expect(after!.position).toBe(before.position)
    expect(after!.paused).toBe(true)
    expect(output.channels).toHaveLength(2)
    for (const plane of output.channels) {
      expect(plane).toHaveLength(Math.ceil(output.sampleRate * 1.25))
      expect(plane.findIndex(sample => sample !== 0)).toBe(-1)
    }
    return { stage, before, after }
  }
  return { stage, before, after, ...checkWaveRecording(output, before, after!, background) }
}

async function packet(request: IncomingMessage) {
  const blocks: Buffer[] = []
  let size = 0
  for await (const block of request) {
    size += block.length
    if (size > 12 * 1024 * 1024) throw new Error('Oversized Wave observation')
    blocks.push(block)
  }
  return JSON.parse(Buffer.concat(blocks).toString('utf8'))
}

/** Even when launched without a debugging connection the Playwright
 * Firefox build can keep both top-level documents focused and visible.
 * Use the runner's regular Firefox for this native tab scenario only. */
export async function runNativeWaveTabs(info: TestInfo, project: string, backend: string, binary: boolean, baseURL: string,
  nativeApp: string | undefined) {
  info.setTimeout(120000)
  const linux = project === 'firefox' && process.platform === 'linux'
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
      !(linux ? process.env.KRKR_CI_DISPLAY_LOG_DIR && /^:\d+(\.\d+)?$/.test(process.env.DISPLAY ?? '')
        : project === 'webkit' && process.platform === 'darwin' && nativeApp) ||
      new URL(baseURL).hostname !== '127.0.0.1')
    throw new Error('Native Wave tabs require the isolated hosted Firefox or macOS WebKit job')

  const token = randomBytes(16).toString('hex'), prefix = '/wave-tab/' + token + '/',
    script = await observerScript(), files = focusRelease(binary), input = firefoxInput(token),
    profile = await mkdtemp(join(tmpdir(), 'krkr-wave-')),
    observations: Awaited<ReturnType<typeof checkCapture>>[] = [], actions: unknown[] = []
  let origin: string, child: ChildProcess | undefined, exit: Promise<unknown> | undefined,
    stderr = '', report: WaveTabReport | undefined, last: WaveTabReport | undefined
  let systemFirefox: { executable: string; version: string } | undefined
  let finish!: (value: WaveTabReport) => void, fail!: (error: unknown) => void
  const done = new Promise<WaveTabReport>((resolve, reject) => { finish = resolve; fail = reject })
  const serve = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url!, origin), path = url.pathname
    if (request.headers.host !== url.host || url.origin !== origin) { response.writeHead(403).end(); return }
    response.setHeader('Cache-Control', 'no-store')
    if (request.method === 'POST' && request.headers.origin === origin && path.startsWith(prefix)) {
      const value = await packet(request)
      switch (path.slice(prefix.length)) {
        case 'input':
          if (!linux || !child?.pid || actions.length >= 16) throw new Error('Unexpected native input')
          actions.push(value)
          await input(value, child.pid)
          break
        case 'capture':
          last = value.state
          observations.push(await checkCapture(info, observations.length, value))
          break
        case 'finish':
          finish(value)
          break
        default: throw new Error('Unknown native tab report')
      }
      response.writeHead(204).end()
      return
    }
    if (request.method !== 'GET') { response.writeHead(403).end(); return }
    if (path === prefix + 'observer.js') {
      response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(script)
      return
    }
    if (path === prefix + 'capabilities.js') {
      response.writeHead(200, { 'Content-Type': 'text/javascript' })
        .end('postMessage("Suspending" in WebAssembly && "promising" in WebAssembly)')
      return
    }
    if (path === prefix + 'notes.html') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        .end('<!doctype html><title>Reading notes</title><main>Reading notes</main>')
      return
    }
    const file = files.find(file => path === prefix + file.name)
    if (file) {
      response.writeHead(200, { 'Content-Type': file.mimeType }).end(file.buffer)
      return
    }
    // Only proxy the loopback preview belonging to this Playwright job.
    // Release assets, Workers, Wasm and AudioWorklet stay byte-for-byte intact.
    const source = new URL(baseURL)
    source.pathname = path
    source.search = url.search
    const release = await fetch(source, { redirect: 'error' })
    response.writeHead(release.status, { 'Content-Type': release.headers.get('content-type') ?? 'application/octet-stream' })
    if (path === '/') response.end((await release.text()).replace('<head>',
      `<head><script src="${prefix}observer.js"></script>`))
    else response.end(Buffer.from(await release.arrayBuffer()))
  }
  const server = createServer((req, res) => {
    void serve(req, res).catch(error => { fail(error); res.destroy() })
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    if (linux) {
      const executable = await realpath('/usr/bin/firefox')
      if (executable === await realpath(firefox.executablePath()))
        throw new Error('Native tab test requires the hosted system Firefox')
      const version = (await execute(executable, ['--version'], { timeout: 10000 })).stdout.trim()
      systemFirefox = { executable, version }
      if (!/Firefox\s+\d+/.test(version)) throw new Error('Unrecognized system Firefox: ' + version)
      await writeFile(join(profile, 'user.js'), [
        'user_pref("browser.shell.checkDefaultBrowser", false);',
        'user_pref("browser.startup.homepage_override.mstone", "ignore");',
        'user_pref("browser.aboutwelcome.enabled", false);',
        'user_pref("browser.newtabpage.enabled", false);',
        'user_pref("browser.tabs.warnOnClose", false);',
        'user_pref("browser.link.open_newwindow", 3);',
        'user_pref("browser.tabs.loadInBackground", false);',
        'user_pref("browser.tabs.loadDivertedInBackground", false);',
        'user_pref("media.autoplay.default", 0);',
      ].join('\n'))
    }
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing tab server address')
    origin = 'http://127.0.0.1:' + address.port
    const url = origin + '/?backend=' + backend + '#' + token
    child = systemFirefox
      ? spawn(systemFirefox.executable, ['-no-remote', '-profile', profile, '-width', '1280', '-height', '960', url],
        { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, MOZ_ENABLE_WAYLAND: '0' } })
      : spawn(nativeApp!, [url], { stdio: ['ignore', 'ignore', 'pipe'] })
    child.stderr?.on('data', chunk => { stderr = (stderr + chunk).slice(-12000) })
    child.on('error', fail)
    exit = once(child, 'exit').then(([status, signal]) => fail(new Error('Tab process exited ' + (status ?? signal))), fail)
    timer = setTimeout(() => fail(new Error('No complete native tab report')), 75000)
    report = await done
    expect(report.errors).toEqual([])
    expect(report.liveSessions).toBe(0)
    expect(report.status).toBe('待机')
    expect(typeof report.workerJspi).toBe('boolean')
    if (backend === 'jspi' && report.workerJspi === false) {
      expect(report.sessionCount).toBe(0)
      expect(report.stages).toEqual([])
      if (!linux && process.env.KRKR_REQUIRE_NATIVE_JSPI !== '1')
        info.skip(true, 'This system WKWebView Worker lacks JSPI. The separate macOS 27 job requires JSPI.')
      throw new Error('Required JSPI unavailable in native Worker')
    }
    expect(report.actualBackend).toBe(backend === 'auto' ? (report.workerJspi ? 'jspi' : 'asyncify') : backend)
    expect(report.stages).toEqual(stages)
    expect(observations.map(row => row.stage)).toEqual(stages)
    expect(report.switches).toHaveLength(4)
    expect(report.gameClicks.map(({ type, trusted, detail, button }) => [type, trusted, detail, button]))
      .toEqual(Array.from({ length: 3 }, () => [['mousedown', true, 1, 0], ['mouseup', true, 1, 0]]).flat())
    expect(report.sessionCount).toBeGreaterThan(0)
    expect(report.dropped).toBe(0)
  } finally {
    clearTimeout(timer)
    server.close()
    server.closeAllConnections()
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      child.kill()
      const force = setTimeout(() => child?.kill('SIGKILL'), 3000)
      await exit
      clearTimeout(force)
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 3 })
    const evidence = JSON.stringify({
      commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT,
      connection: linux ? 'system-firefox-xvfb' : 'macos-webkit-tab-view', systemFirefox, backend, binary,
      observations, report, last, actions, stderr,
    })
    await info.attach('wave-focus-observations', { contentType: 'application/json', body: evidence })
    if (process.env.KRKR_REQUIRE_NATIVE_JSPI === '1')
      await writeFile('out/ci/wave-tabs-' + backend + '-' + (binary ? 'bytecode' : 'source') + '.json', evidence)
    console.log('Wave tab transitions', JSON.stringify({ backend, binary, systemFirefox, workerJspi: report?.workerJspi,
      actualBackend: report?.actualBackend, stages: report?.stages, errors: report?.errors, switches: report?.switches }))
  }
}
