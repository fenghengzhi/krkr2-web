import { PageActivityMonitor } from '../../src/player/page-activity.ts'
import { PageApplicationMonitor } from '../../src/player/page-application.ts'
import { activityPaused } from '../../src/engine/ports/activity.ts'
import { WebAudioHost } from '../../src/backends/audio/web/host.ts'
import {
  defaultSoundSettings,
  emptyLoops,
  type WireAudioCommand,
  type AudioResult,
} from '../../src/engine/ports/audio.ts'
import type {
  AudioMessage,
  AudioRequest,
  AudioState,
  MixerRequest,
} from '../../src/protocol/audio.ts'

export type WebAudioLifetimeCase =
  | 'close-during-decode'
  | 'open-supersedes-decode'
  | 'close-during-initialize'
  | 'shutdown-during-decode'
  | 'resume-after-interruption'
  | 'window-focus-order'
  | 'restore-focus-and-pause'
  | 'recover-frame-focus'
  | 'recover-late-frame-focus'
  | 'replace-starting-mixer'
  | 'shutdown-during-replacement'
  | 'replacement-out-of-time'
  | 'replacement-while-frozen'
  | 'processor-failed-twice'
  | 'processor-failed-after-transfer'
  | 'setup-command-rejected'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((accept) => {
    resolve = accept
  })
  return { promise, resolve }
}

type Reply = { status: 'fulfilled'; result: AudioResult } | { status: 'rejected'; error: string }

/** The host and MessageChannel are real; only the browser audio device is controlled.
 * Deferred promises select the race boundary without depending on audio hardware,
 * wall-clock sleeps, or the browser's native decoder scheduling. */
export async function exerciseWebAudioLifetime(name: WebAudioLifetimeCase) {
  const initialization = deferred<void>(),
    initializationStarted = deferred<void>(),
    replacementStarted = deferred<void>(),
    releaseReplacement = deferred<void>(),
    decoding: ReturnType<typeof deferred<AudioBuffer>>[] = [],
    decodeStarted: ReturnType<typeof deferred<void>>[] = [],
    commands: { op: string; id?: number; sample?: number }[] = [],
    voices = new Map<number, number | undefined>(),
    states: AudioState[] = [],
    replies: Record<string, Reply> = {},
    channel = new MessageChannel(),
    pending = new Map<number, ReturnType<typeof deferred<Reply>>>()
  const clock = name === 'replacement-out-of-time' || name === 'replacement-while-frozen'
  const replace = clock || name === 'replace-starting-mixer' || name === 'shutdown-during-replacement'
  const mixerMessages: { node: number; op: string; value?: number | boolean }[] = []
  const mixerErrors: string[] = []
  let latePackets: ((serial: number) => void) | undefined, held = false, modules = 0, now = 0
  let next = 1,
    nodeCount = 0,
    disconnects = 0,
    portCloses = 0,
    postsAfterClose = 0,
    contextCloses = 0

  const started = (index: number) => (decodeStarted[index] ??= deferred<void>())
  const interruptions = name === 'resume-after-interruption', pauses: boolean[] = [],
    focusLevels: { muted: boolean; volume?: number }[] = [],
    activation: boolean[] = [],
    resumes: { accept(): void; reject(error: Error): void }[] = []
  let device!: FakeContext
  class FakeContext {
    readonly level = { value: 1 }
    state: AudioContextState | 'interrupted' = interruptions ? 'suspended' : 'running'
    constructor() { device = this }
    onstatechange: (() => void) | null = null
    destination = {}
    audioWorklet = {
      addModule: async () => {
        modules++
        initializationStarted.resolve()
        await initialization.promise
      },
    }
    resume() {
      if (!interruptions) return Promise.resolve()
      return new Promise<void>((accept, reject) => resumes.push({ accept: () => accept(), reject }))
    }
    change(state: AudioContextState | 'interrupted') { this.state = state; this.onstatechange?.() }
    async close() {
      contextCloses++
      this.state = 'closed'
    }
    createGain() {
      return { gain: this.level, connect() {}, disconnect() {} }
    }
    decodeAudioData() {
      const job = deferred<AudioBuffer>()
      decoding.push(job)
      started(decoding.length - 1).resolve()
      return job.promise
    }
  }
  class FakeWorkletNode {
    onprocessorerror: ((event: Event) => void) | null = null
    private readonly index = ++nodeCount
    private closed = false
    port = {
      onmessage: null as ((event: MessageEvent<AudioMessage>) => void) | null,
      postMessage: (message: MixerRequest, transfer: Transferable[] = []): void => {
        if (this.closed) {
          postsAfterClose++
          throw new Error('Mock worklet port is closed')
        }
        // Mirror MessagePort transfer ownership, including detached PCM buffers.
        const { serial, command } = structuredClone(message, { transfer })
        mixerMessages.push({ node: this.index, op: command.op,
          value: command.op === 'pauseAll' ? command.paused :
            command.op === 'globalVolume' || command.op === 'waveMuted' ? command.volume : undefined })
        if (command.op === 'pauseAll') pauses.push(command.paused)
        if (command.op === 'waveMuted') focusLevels.push({ muted: command.muted, volume: command.volume })
        const sample =
          command.op === 'load' && command.asset.kind === 'pcm'
            ? command.asset.data[0]![0]
            : undefined
        commands.push({
          op: command.op,
          ...('id' in command ? { id: command.id } : {}),
          ...(sample === undefined ? {} : { sample }),
        })
        if (command.op === 'create') voices.set(command.id, undefined)
        if (command.op === 'load') voices.set(command.id, sample)
        if (command.op === 'close') voices.delete(command.id)
        const send = this.port.onmessage!, fail = this.onprocessorerror!
        const deliver = (data: AudioMessage) => send(new MessageEvent('message', { data }))
        const reply = () => deliver({ type: 'reply', serial, result: { events: [] } })
        if ((command.op === 'waveMuted' && ((replace && this.index === 1) || name === 'processor-failed-twice')) ||
            (command.op === 'load' && name === 'processor-failed-after-transfer')) {
          if (command.op === 'load') deliver({ type: 'stats', frames: 128, peak: .5, maxPeak: .5,
            streamVoices: 1, streamBytes: 256, streamPending: 1, streamReservedBytes: 1024 })
          // Capture listeners before retirement. A late port event can
          // include the same serial as the new node's pending request.
          latePackets = next => {
            fail(new Event('processorerror'))
            deliver({ type: 'reply', serial: next, error: 'retired reply' })
            deliver({ type: 'stats', frames: 999, peak: 1, maxPeak: 1 })
            deliver({ type: 'event', event: { type: 'error', message: 'retired mixer' } })
          }
          if (clock) now = 10000
          queueMicrotask(() => fail(new ErrorEvent('processorerror', { message: 'device ' + this.index })))
        } else if (replace && this.index === 2 && !held) {
          held = true
          latePackets?.(serial)
          replacementStarted.resolve()
          void releaseReplacement.promise.then(reply)
        } else if (name === 'setup-command-rejected' && command.op === 'globalVolume') {
          queueMicrotask(() => deliver({ type: 'reply', serial, error: 'invalid mixer setting' }))
        } else queueMicrotask(reply)
      },
      close: () => {
        if (!this.closed) portCloses++
        this.closed = true
      },
    }
    connect() {}
    disconnect() {
      disconnects++
    }
  }

  const contextDescriptor = Object.getOwnPropertyDescriptor(window, 'AudioContext'),
    workletDescriptor = Object.getOwnPropertyDescriptor(window, 'AudioWorkletNode')
  Object.defineProperty(window, 'AudioContext', { configurable: true, value: FakeContext })
  Object.defineProperty(window, 'AudioWorkletNode', { configurable: true, value: FakeWorkletNode })
  channel.port1.onmessage = (event: MessageEvent<AudioMessage>) => {
    const message = event.data
    if (message.type === 'event' && message.event.type === 'error') mixerErrors.push(message.event.message)
    if (message.type !== 'reply') return
    const job = pending.get(message.serial)
    if (!job) throw new Error('Unexpected audio reply serial: ' + message.serial)
    pending.delete(message.serial)
    job.resolve(
      message.error === undefined
        ? { status: 'fulfilled', result: message.result ?? { events: [] } }
        : { status: 'rejected', error: message.error },
    )
  }
  const host = new WebAudioHost(channel.port2, (state) => states.push(state))
  const request = (command: WireAudioCommand) => {
    const serial = next++,
      job = deferred<Reply>()
    pending.set(serial, job)
    channel.port1.postMessage({ serial, command } satisfies AudioRequest)
    return job.promise
  }
  const create = () =>
    request({ op: 'create', id: 7, settings: defaultSoundSettings(), kind: 'wave' })
  const open = () =>
    request({
      op: 'open',
      id: 7,
      kind: 'wave',
      // An unknown format deliberately reaches AudioContext.decodeAudioData.
      bytes: new Uint8Array([1, 2, 3, 4]),
      loops: emptyLoops(),
      settings: defaultSoundSettings(),
    })
  const decode = (index: number, sample: number) => {
    const data = new Float32Array([sample, sample])
    decoding[index]!.resolve({
      numberOfChannels: 1,
      length: data.length,
      sampleRate: 48000,
      getChannelData: () => data,
    } as unknown as AudioBuffer)
  }
  let voicesAtBoundary: { id: number; sample?: number }[] = []
  const clockDescriptor = Object.getOwnPropertyDescriptor(performance, 'now')
  try {
    if (clock) Object.defineProperty(performance, 'now', { configurable: true, value: () => now })
    if (interruptions) host.toggleMute()
    const creating = create()
    await initializationStarted.promise
    if (name === 'close-during-initialize') replies.close = await request({ op: 'close', id: 7 })
    initialization.resolve()
    let concurrent: Promise<Reply> | undefined
    if (replace) {
      await replacementStarted.promise
      if (name === 'shutdown-during-replacement') replies.shutdown = await request({ op: 'shutdown' })
      else if (name === 'replacement-out-of-time') now += 5001
      else if (name === 'replacement-while-frozen') {
        host.setRequestTimeoutsPaused(true)
        now += 60000
        host.setRequestTimeoutsPaused(false)
        now += 4999
      } else {
        // A second caller joins the same start. Closing its voice must
        // still invalidate the ticket before any create reaches the mixer.
        concurrent = request({ op: 'create', id: 8, kind: 'midi', settings: defaultSoundSettings() })
        replies.closeOther = await request({ op: 'close', id: 8 })
        replies.level = await request({ op: 'globalVolume', volume: 34567 })
        replies.focus = await request({ op: 'focusMode', mode: 0, muteVolume: 25500 })
        host.toggleMute()
        await host.setPagePaused(true)
      }
      releaseReplacement.resolve()
    }
    replies.create = await creating
    if (concurrent) replies.other = await concurrent

    if (replace || name === 'processor-failed-twice' || name === 'processor-failed-after-transfer' ||
        name === 'setup-command-rejected') {
      if (name === 'processor-failed-after-transfer') {
        const opening = open()
        await started(0).promise
        decode(0, .625)
        replies.open = await opening
      }
      latePackets?.(1)
      if (name !== 'setup-command-rejected' && name !== 'shutdown-during-replacement') {
        replies.play = await request({ op: 'play', id: 7 })
        replies.pause = await request({ op: 'pauseAll', paused: true })
        replies.close = await request({ op: 'close', id: 7 })
      }
    } else if (interruptions) {
      const check = (ok: boolean, detail: string) => { if (!ok) throw new Error(detail) }
      check(device.level.value === 0 && states.at(-1)?.muted === true && resumes.length === 1,
        'Mute before output construction requested device access or lost the zero gain')
      host.toggleMute()
      check(device.level.value === 1 && !states.at(-1)?.muted && resumes.length === 1,
        'Removing mute while suspended changed the device request')
      await host.setPagePaused(true)
      await host.setPagePaused(false)
      check(resumes.length === 1, 'A page transition tried to unlock an initially blocked device')
      host.activate()
      check(resumes.length === 2, 'A pending autoplay request blocked a user activation')
      device.change('running'); resumes[1]!.accept(); resumes[0]!.reject(new Error('obsolete request'))
      await Promise.resolve()
      check(!states.at(-1)?.error && states.at(-1)?.state === 'running', 'Obsolete autoplay rejection won')
      host.activate()
      check(resumes.length === 2 && !states.at(-1)?.muted && device.level.value === 1,
        'A late activation toggled mute on a running device')
      host.toggleMute()

      // The platform interrupted audio before it told the page to stop.
      device.change('interrupted')
      await host.setPagePaused(true)
      window.dispatchEvent(new Event('focus'))
      check(resumes.length === 2, 'A paused page activated the device')
      const returning = host.setPagePaused(false)
      // The fake worklet schedules its reply on a microtask. The device
      // request must already have been sent in this same turn.
      check(resumes.length === 3 && pauses.at(-1) === false, 'Recovery was waiting for a worklet reply')
      window.dispatchEvent(new Event('focus'))
      check(resumes.length === 3, 'A second activation raced device recovery')
      device.change('running'); resumes[2]!.accept()
      await returning
      check(states.at(-1)?.muted === true, 'Interruption cleared user mute')

      await request({ op: 'pauseAll', paused: true })
      await host.setPagePaused(true)
      device.change('suspended')
      await host.setPagePaused(false)
      check(resumes.length === 4 && pauses.at(-1) === true, 'Foregrounding removed the game pause')
      resumes[3]!.reject(new Error('device temporarily busy'))
      await Promise.resolve()
      check(!!states.at(-1)?.error?.includes('temporarily busy'), 'Current device rejection was lost')
      host.activate()
      device.change('running'); resumes[4]!.accept()
      await Promise.resolve()
      check(!states.at(-1)?.error && states.at(-1)?.muted === true, 'Device retry did not keep mute or clear the failure')

      device.change('interrupted')
      window.dispatchEvent(new Event('focus'))
      check(resumes.length === 6, 'A focus return without a page pause failed to wake the device')
      await host.close()
      const count = states.length
      host.toggleMute()
      host.activate()
      resumes[5]!.reject(new Error('late rejection'))
      await Promise.resolve()
      check(states.length === count && !device.onstatechange, 'Closed device published a late callback')
    } else if (name === 'recover-frame-focus' || name === 'recover-late-frame-focus') {
      const focused = Object.getOwnPropertyDescriptor(document, 'hasFocus'),
        first = document.createElement('input'), second = document.createElement('input')
      let hasFocus = true, application: PageApplicationMonitor | undefined
      try {
        Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => hasFocus })
        document.body.append(first, second)
        first.focus()
        window.dispatchEvent(new Event('focus'))
        application = new PageApplicationMonitor(value => activation.push(value.active))
        focusLevels.length = 0
        replies.deactivate = await request({ op: 'focusMode', mode: 2, muteVolume: 25000 })
        hasFocus = false
        window.dispatchEvent(new Event('blur'))
        second.focus()
        if (name === 'recover-late-frame-focus') await new Promise(resolve => setTimeout(resolve, 0))
        hasFocus = true
        second.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
        if (activation.at(-1) !== false || focusLevels.at(-1)?.muted !== true)
          throw new Error('Inactive or synthetic control focus reactivated the application')
        // Either receive another control event or let the same owner
        // survive until a frame where the getter finally reports focus.
        if (name === 'recover-frame-focus') first.focus()
        else {
          await new Promise(resolve => requestAnimationFrame(resolve))
          if (document.activeElement !== second) throw new Error('Recovery moved keyboard focus')
        }
        if (activation.at(-1) !== true || focusLevels.at(-1)?.muted !== false)
          throw new Error('Returning document focus did not restore the application and Wave')
        first.focus()
        second.focus()
        second.blur()
        window.dispatchEvent(new Event('focus'))
        await host.close()
      } finally {
        application?.close()
        first.remove(); second.remove()
        if (focused) Object.defineProperty(document, 'hasFocus', focused)
        else Reflect.deleteProperty(document, 'hasFocus')
      }
    } else if (name === 'restore-focus-and-pause') {
      const focused = Object.getOwnPropertyDescriptor(document, 'hasFocus'),
        visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState'),
        transitions: Promise<void>[] = []
      let hasFocus = true, hidden = false
      let application: PageApplicationMonitor | undefined, activity: PageActivityMonitor | undefined
      try {
        Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => hasFocus })
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' })
        const win = (type: string) => window.dispatchEvent(new Event(type)),
          doc = (type: string) => document.dispatchEvent(new Event(type))
        win('focus')
        application = new PageApplicationMonitor(value => activation.push(value.active))
        activity = new PageActivityMonitor(state => {
          host.setRequestTimeoutsPaused(state.state === 'away' || state.state === 'frozen')
          transitions.push(host.setPagePaused(activityPaused(state)))
        }, false)
        commands.length = focusLevels.length = 0
        replies.deactivate = await request({ op: 'focusMode', mode: 2, muteVolume: 25000 })
        // Resume arrives before pageshow. The cached page is still paused,
        // even if the document's focus getter never changed.
        win('pagehide'); doc('freeze'); win('focus'); doc('resume')
        win('pageshow'); win('pageshow')
        // A visible page can also thaw without regaining focus.
        doc('freeze'); hasFocus = false; doc('resume')
        hasFocus = true; win('focus'); win('focus')
        // Keep playing across visibility changes. Minimize is independent
        // of focus and a hidden focus event cannot raise the volume.
        hasFocus = false; win('blur')
        replies.minimize = await request({ op: 'focusMode', mode: 1, muteVolume: 40000 })
        hidden = true; doc('visibilitychange'); win('focus')
        hidden = false; doc('visibilitychange')
        replies.inactive = await request({ op: 'focusMode', mode: 2, muteVolume: 40000 })
        hasFocus = true; win('focus')
        await Promise.all(transitions)
        await host.close()
        application.close(); activity.close()
        win('pagehide'); doc('freeze'); win('pageshow')
      } finally {
        application?.close(); activity?.close()
        if (focused) Object.defineProperty(document, 'hasFocus', focused)
        else Reflect.deleteProperty(document, 'hasFocus')
        if (visibility) Object.defineProperty(document, 'visibilityState', visibility)
        else Reflect.deleteProperty(document, 'visibilityState')
      }
    } else if (name === 'window-focus-order') {
      // Controlled ordering only. Real, trusted focus and PCM are covered by
      // wave-focus.spec.ts in the game frame and the separate tab scenario.
      const focused = Object.getOwnPropertyDescriptor(document, 'hasFocus'),
        visibility = Object.getOwnPropertyDescriptor(document, 'hidden')
      let oldReading = true, hidden = false
      try {
        Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => oldReading })
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
        document.dispatchEvent(new Event('visibilitychange'))
        focusLevels.length = 0
        replies.foreground = await request({ op: 'focusMode', mode: 2, muteVolume: 25000 })
        document.body.dispatchEvent(new Event('blur', { bubbles: true }))
        window.dispatchEvent(new Event('blur'))
        replies.away = await request({ op: 'focusMode', mode: 2, muteVolume: 40000 })
        replies.minimize = await request({ op: 'focusMode', mode: 1, muteVolume: 40000 })
        hidden = true
        document.dispatchEvent(new Event('visibilitychange'))
        oldReading = false
        hidden = false
        document.dispatchEvent(new Event('visibilitychange'))
        replies.visible = await request({ op: 'focusMode', mode: 2, muteVolume: 40000 })
        window.dispatchEvent(new Event('focus'))
        await host.close()
        window.dispatchEvent(new Event('blur'))
      } finally {
        if (focused) Object.defineProperty(document, 'hasFocus', focused)
        else Reflect.deleteProperty(document, 'hasFocus')
        if (visibility) Object.defineProperty(document, 'hidden', visibility)
        else Reflect.deleteProperty(document, 'hidden')
      }
    } else if (name !== 'close-during-initialize') {
      const opening = open()
      await started(0).promise
      if (name === 'close-during-decode') {
        replies.close = await request({ op: 'close', id: 7 })
        decode(0, 0.25)
      } else if (name === 'open-supersedes-decode') {
        const replacing = open()
        await started(1).promise
        decode(1, 0.75)
        replies.newOpen = await replacing
        // The old native decode completes after the new PCM already loaded.
        decode(0, 0.25)
      } else {
        await host.close()
        decode(0, 0.25)
      }
      replies.oldOpen = await opening
    }
    voicesAtBoundary = [...voices].map(([id, sample]) => ({
      id,
      ...(sample === undefined ? {} : { sample }),
    }))
  } finally {
    if (clock) {
      if (clockDescriptor) Object.defineProperty(performance, 'now', clockDescriptor)
      else Reflect.deleteProperty(performance, 'now')
    }
    await host.close()
    channel.port1.close()
    channel.port2.close()
    if (contextDescriptor) Object.defineProperty(window, 'AudioContext', contextDescriptor)
    else Reflect.deleteProperty(window, 'AudioContext')
    if (workletDescriptor) Object.defineProperty(window, 'AudioWorkletNode', workletDescriptor)
    else Reflect.deleteProperty(window, 'AudioWorkletNode')
  }
  return {
    name,
    replies,
    commands,
    voicesAtBoundary,
    nodeCount,
    modules,
    mixerMessages,
    mixerErrors,
    unavailable: states.filter(state => state.state === 'unavailable').map(state => state.error),
    failedDevice: states.find(state => state.state === 'unavailable'),
    staleStats: states.some(state => state.frames === 999),
    disconnects,
    portCloses,
    postsAfterClose,
    contextCloses,
    decoderCalls: decoding.length,
    pauses,
    focusLevels,
    activation,
    resumeRequests: resumes.length,
    pendingReplies: pending.size,
    lastState: states.at(-1),
  }
}
