type FocusObservation = { serial: number; muted: boolean; volume: number | undefined; acknowledged: boolean }
type FocusEventObservation = { type: string; trusted: boolean; focused: boolean; hidden: boolean; at: number }
export type FocusWindow = typeof globalThis & { __phaseNativeMixer?: AudioWorkletNode;
  __focusCommands?: FocusObservation[]; __focusEvents?: FocusEventObservation[]; __focusDropped?: number;
  __closeFocusObserver?: () => void }

/** Passive command/reply barrier. Preserve every real postMessage argument;
 * this cannot create a focus event, change PCM, or send a mixer setting. */
export function watchWaveFocus() {
  const root = globalThis as FocusWindow, port = root.__phaseNativeMixer!.port,
    send = port.postMessage, rows = root.__focusCommands = [] as FocusObservation[],
    events = root.__focusEvents = [] as FocusEventObservation[],
    focus = (event: Event) => {
      if (event.type === 'focusin') {
        if (event.target !== document.activeElement) return
      } else if (event.target !== window && event.type !== 'visibilitychange') return
      if (events.length >= 256) { root.__focusDropped!++; return }
      events.push({ type: event.type, trusted: event.isTrusted, focused: document.hasFocus(),
        hidden: document.hidden, at: performance.now() })
    },
    reply = (event: MessageEvent) => {
      if (event.data?.type !== 'reply') return
      const row = rows.find((item) => item.serial === event.data.serial)
      if (row && !event.data.error) row.acknowledged = true
    }
  port.postMessage = function (...args: [message: unknown, transfer?: Transferable[] | StructuredSerializeOptions]) {
    const packet = args[0] as { serial?: number; command?: { op?: string; muted?: boolean; volume?: number } }
    if (packet.command?.op === 'waveMuted' && typeof packet.serial === 'number') {
      if (rows.length >= 256) root.__focusDropped!++
      else rows.push({ serial: packet.serial, muted: !!packet.command.muted, volume: packet.command.volume, acknowledged: false })
    }
    Reflect.apply(send, port, args)
  } as MessagePort['postMessage']
  root.__focusDropped = 0
  window.addEventListener('focus', focus, { capture: true, passive: true })
  window.addEventListener('blur', focus, { capture: true, passive: true })
  document.addEventListener('focusin', focus, { capture: true, passive: true })
  document.addEventListener('visibilitychange', focus, { capture: true, passive: true })
  port.addEventListener('message', reply)
  root.__closeFocusObserver = () => {
    document.removeEventListener('focusin', focus, true)
    document.removeEventListener('visibilitychange', focus, true)
    port.postMessage = send; port.removeEventListener('message', reply)
    window.removeEventListener('focus', focus, true); window.removeEventListener('blur', focus, true)
  }
}
