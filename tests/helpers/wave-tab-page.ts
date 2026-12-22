import {
  beginCaptureInPage, captureModule, captureSeconds, closeCaptureInPage, confirmVoiceClosedInPage,
  endCaptureInPage, observeMixerInPage, openCaptureInPage, readPositionInPage,
  type CapturedPhaseAudio,
} from './phase-capture-page.ts'
import { watchWaveFocus, type FocusWindow } from './wave-focus-observer.ts'
import type { SoundSnapshot } from '../../src/engine/ports/audio.ts'

/** Loaded only by the hosted native tab fixture, before the release entry.
 * No changes to focus, visibility, media state or window event delivery. */
const root = globalThis as FocusWindow & {
  webkit?: { messageHandlers?: { tabs?: { postMessage(value: unknown): void } } }
  mozInnerScreenX?: number
  mozInnerScreenY?: number
}
const token = location.hash.slice(1), prefix = '/wave-tab/' + token + '/',
  errors: string[] = [], stages: string[] = [], sessions = new Set<Worker>(), switches: unknown[] = []
let sessionCount = 0, transitions = ''
let workerJspi: boolean | undefined, actualBackend: string | undefined
const gameClicks: { type: string; trusted: boolean; detail: number; button: number; x: number; y: number; at: number }[] = []
const NativeWorker = Worker
async function checkWorkerJspi() {
  const probe = new NativeWorker(prefix + 'capabilities.js', { type: 'module' })
  try {
    return await new Promise<boolean>((resolve, reject) => {
      probe.onmessage = event => {
        if (typeof event.data !== 'boolean') reject(new Error('Invalid native Worker feature report'))
        else resolve(event.data)
      }
      probe.onerror = () => reject(new Error('Native Worker feature check failed'))
    })
  } finally { probe.terminate() }
}
window.Worker = class extends NativeWorker {
  constructor(url: URL | string, options?: WorkerOptions) {
    super(url, options)
    if (options?.name?.startsWith('krkr2-session-') || String(url).includes('session.worker')) {
      sessions.add(this)
      sessionCount++
    }
  }
  override terminate() { super.terminate(); sessions.delete(this) }
}

const state = () => ({
  workerJspi, actualBackend, switches, gameClicks,
  focused: document.hasFocus(), hidden: document.hidden, errors, stages, sessionCount,
  liveSessions: sessions.size, status: document.getElementById('status')?.textContent,
  commands: root.__focusCommands, events: root.__focusEvents, dropped: root.__focusDropped,
  logs: document.getElementById('logs')?.innerText, userAgent: navigator.userAgent,
})
export interface WaveTabCapture {
  stage: string
  before: SoundSnapshot
  output: CapturedPhaseAudio
  state: ReturnType<typeof state>
}
export type WaveTabReport = ReturnType<typeof state>

async function post(path: string, data: unknown) {
  const response = await fetch(prefix + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  })
  if (!response.ok) throw new Error('Native tab driver rejected ' + path)
}
async function native(action: 'ready' | 'notes' | 'story' | 'click', x = 0, y = 0) {
  const handler = root.webkit?.messageHandlers?.tabs
  if (handler) handler.postMessage({ action, x, y })
  else await post('input', { action, x: Math.round(x + (root.mozInnerScreenX ?? 0)),
    y: Math.round(y + (root.mozInnerScreenY ?? 0)) })
}
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
async function waitFor(description: string, satisfied: () => boolean) {
  const end = performance.now() + 12000
  while (!satisfied()) {
    if (performance.now() >= end) throw new Error('Timed out waiting for ' + description)
    await new Promise(resolve => setTimeout(resolve, 30))
  }
}
const marker = (text: string) => waitFor(text, () =>
  [...el('logs').querySelectorAll('p > span')].filter(line => line.textContent === text).length === 1)
async function evaluate(expression: string, expected: string) {
  await waitFor('console', () => !el<HTMLButtonElement>('evaluate').disabled)
  el<HTMLInputElement>('expression').value = '"native-tab:"+string(' + expression + ')'
  el('evaluate').click()
  await marker('native-tab:' + expected)
}
async function click(node: HTMLElement, fraction = .5) {
  node.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const rect = node.getBoundingClientRect(), x = Math.floor(rect.x + rect.width * fraction),
    y = Math.floor(rect.y + rect.height / 2)
  if (document.elementFromPoint(x, y) !== node) throw new Error('Game control is obscured')
  let trusted = false
  const down = (event: PointerEvent) => { trusted ||= event.isTrusted }
  node.addEventListener('pointerdown', down)
  try {
    await native('click', x, y)
    await waitFor('native pointer input', () => trusted)
  } finally { node.removeEventListener('pointerdown', down) }
}

// On Xvfb a shortcut can leave the original tab in front. Have the native
// pointer open a real notes tab and retain just that tab for the return.
// Only trusted input may create the tab. Neither document simulates focus.
let notes: Window | null = null
async function openNotes() {
  if (notes) throw new Error('Previous notes tab is still open')
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = 'Reading notes'
  button.style.cssText = 'position:fixed;right:16px;top:16px;z-index:2147483647'
  document.body.append(button)
  let opened = false
  button.addEventListener('click', event => {
    if (!event.isTrusted) return
    notes = window.open(prefix + 'notes.html', '_blank')
    if (!notes) return
    notes.focus()
    opened = true
  }, { once: true })
  try {
    await click(button)
    await waitFor('trusted notes tab open', () => opened)
    await waitFor('visible notes document', () =>
      !!notes && !notes.closed && notes.location.pathname === prefix + 'notes.html' &&
      notes.document.readyState === 'complete' && !notes.document.hidden && notes.document.hasFocus())
  } finally { button.remove() }
}

async function switchTab(background: boolean) {
  const eventIndex = root.__focusEvents!.length, commandIndex = root.__focusCommands!.length
  const inspect = () => ({ at: performance.now(), focused: document.hasFocus(), hidden: document.hidden,
    target: document.activeElement?.id, notes: notes && !notes.closed
      ? { path: notes.location.pathname, focused: notes.document.hasFocus(), hidden: notes.document.hidden }
      : undefined })
  const before = inspect()
  try {
    await changeTab(background, eventIndex, commandIndex)
  } finally {
    switches.push({ background, before, after: inspect(), events: root.__focusEvents!.slice(eventIndex),
      commands: root.__focusCommands!.slice(commandIndex).map(row => ({ ...row })) })
  }
}

async function changeTab(background: boolean, eventIndex: number, commandIndex: number) {
  if (root.webkit?.messageHandlers?.tabs) await native(background ? 'notes' : 'story')
  else if (background) await openNotes()
  else {
    if (!notes || notes.closed) throw new Error('Missing the live notes tab')
    notes.close()
    await waitFor('notes tab close', () => !!notes?.closed)
    notes = null
  }
  const transition = () => {
    const events = root.__focusEvents!.slice(eventIndex), commands = root.__focusCommands!.slice(commandIndex)
    const last = commands.at(-1)
    return {
      visibility: document.hidden === background, focus: document.hasFocus() !== background,
      visibilityEvent: events.some(event => event.trusted && event.type === 'visibilitychange' && event.hidden === background),
      windowEvent: events.some(event => event.trusted && event.type === (background ? 'blur' : 'focus')),
      level: !!last && last.muted === background && last.volume === 25000,
      acknowledged: !!last?.acknowledged,
    }
  }
  try {
    await waitFor('trusted tab transition and mixer acknowledgement', () => Object.values(transition()).every(Boolean))
  } catch (error) {
    // The check-run annotation remains readable even if the full capture
    // artifact is unavailable. Keep the original six requirements together.
    throw new Error(String(error) + ' ' + JSON.stringify({
      stage: stages.at(-1), background, transition: transition(), hidden: document.hidden,
      focused: document.hasFocus(), active: document.activeElement?.tagName,
      notes: notes && !notes.closed ? { hidden: notes.document.hidden, focused: notes.document.hasFocus() } : undefined,
      events: root.__focusEvents!.slice(eventIndex).map(event => [event.type, event.trusted, event.hidden, event.focused]).slice(-8),
      commands: root.__focusCommands!.slice(commandIndex).slice(-4), dropped: root.__focusDropped,
    }), { cause: error })
  }
  transitions += background ? 'D' : 'A'
  await marker('focus-app:' + transitions)
}
async function record(stage: string, seconds: number) {
  const before = (await readPositionInPage()).snapshot
  await beginCaptureInPage({ seconds, options: { positionVoiceOnComplete: before.id } })
  const output = await endCaptureInPage()
  stages.push(stage)
  await post('capture', { stage, before, output, state: state() } satisfies WaveTabCapture)
  return before.id
}

async function run() {
  document.title = 'KrkrWave' + token
  await native('ready')
  await waitFor('foreground', () => document.hasFocus() && !document.hidden)
  workerJspi = await checkWorkerJspi()
  const requested = new URL(location.href).searchParams.get('backend')
  if (requested === 'jspi' && !workerJspi) return
  const files = new DataTransfer()
  for (const name of ['Focus.exe', 'Focus.cf', 'data.xp3']) {
    const response = await fetch(prefix + name)
    if (!response.ok) throw new Error('Missing ' + name)
    const blob = await response.blob()
    files.items.add(new File([blob], name, { type: blob.type }))
  }
  el<HTMLInputElement>('pause-background').checked = false
  el<HTMLSelectElement>('project-mode').value = 'auto'
  const input = el<HTMLInputElement>('files')
  input.files = files.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await marker('focus-ready:0:deactive:25')
  const expected = requested === 'auto' ? (workerJspi ? 'jspi' : 'asyncify') : requested
  await waitFor('release backend ' + expected, () => {
    actualBackend = el('runtime-info').textContent?.split(' · ')[0].toLowerCase()
    return actualBackend === expected
  })
  await evaluate('focusMonitor()', 'game://./Focus.exe')
  const enable = el<HTMLButtonElement>('sound-enable')
  if (!enable.disabled) await click(enable)
  await waitFor('audio', () => el('sound-status').textContent === '声音已开启。')
  const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-window-id]')!
  // Observe the real multi-click count on the game surface. A second
  // MouseDown with detail 2 would invoke onDoubleClick instead of onClick.
  for (const type of ['mousedown', 'mouseup', 'dblclick'] as const)
    canvas.addEventListener(type, event => {
      gameClicks.push({ type, trusted: event.isTrusted, detail: event.detail, button: event.button,
        x: event.clientX, y: event.clientY, at: event.timeStamp })
    }, { passive: true, capture: true })
  await openCaptureInPage({ captureModule, captureSeconds })
  watchWaveFocus()
  const previousId = await record('foreground-music', .5)
  await switchTab(true); await record('background-music-at-shipped-level', 1.25)
  await switchTab(false); await record('foreground-music-restored', .5)
  await click(canvas, .25); await marker('focus-reopened:0')
  await confirmVoiceClosedInPage(previousId)
  await evaluate('System.getArgument("-wsmute")+":"+System.getArgument("-wsmutevol")', 'never:100')
  await switchTab(true); await record('new-wave-keeps-shipped-minimum-and-volume', 1.25)
  await switchTab(false); await record('new-wave-restored', .5)
  await click(canvas, .75); await marker('focus-paused:1')
  // At the same point, the system Firefox can group two quick taps as
  // one double click. Listen through a full pause before the resume tap.
  await record('explicit-game-pause', 1.25)
  await click(canvas, .75); await marker('focus-paused:0')
  await record('explicit-game-resume', .5)
  await evaluate('focusTransitions', 'DADA')
}

window.addEventListener('error', event => errors.push(event.message))
window.addEventListener('unhandledrejection', event => errors.push(String(event.reason)))
observeMixerInPage()
window.addEventListener('load', async () => {
  try { await run() } catch (error) { errors.push(String(error)) }
  try {
    notes?.close()
    root.__closeFocusObserver?.()
    await closeCaptureInPage()
    el('stop')?.click()
    await waitFor('session cleanup', () => el('status')?.textContent === '待机' &&
      !document.querySelector('canvas[data-window-id]') && !sessions.size)
    if (document.querySelector('#logs .error')) errors.push('Game reported an error')
  } catch (error) { errors.push(String(error)) }
  await post('finish', state())
}, { once: true })
