import { TemporaryMovieFiles, temporaryMovieDirectory } from '../../src/backends/files/temporary-movies.ts'

self.onmessage = async () => {
  const first = new TemporaryMovieFiles(), second = new TemporaryMovieFiles()
  let phase = 'getDirectory'
  try {
    const root = await navigator.storage.getDirectory()
    phase = 'getMovieDirectory'
    const directory = await root.getDirectoryHandle(temporaryMovieDirectory, { create: true }) as
      FileSystemDirectoryHandle & { keys(): AsyncIterable<string> }
    const names = async () => {
      const names = []
      for await (const name of directory.keys()) names.push(name)
      return names.sort()
    }
    const input = Uint8Array.of(7, 23, 199)
    const source = { size: 3, read: async (at: number, length: number) => input.slice(at, at + length) }
    const control = { check() {}, async checkpoint() {}, onCancel: () => () => {} }
    const signal = new AbortController().signal
    phase = 'deniedMovieDirectory'
    let denied = '', preservedCause = false
    const failure = new DOMException('storage unavailable', 'UnknownError')
    const storage = navigator.storage, original = Object.getOwnPropertyDescriptor(storage, 'getDirectory')
    Object.defineProperty(storage, 'getDirectory', { configurable: true, value: async () => { throw failure } })
    try { await first.stage(source, control, signal) }
    catch (error) { denied = String(error); preservedCause = error instanceof Error && error.cause === failure }
    finally {
      if (original) Object.defineProperty(storage, 'getDirectory', original)
      else Reflect.deleteProperty(storage, 'getDirectory')
    }
    // Retry on the same store with real OPFS. A rejected directory promise must not stick.
    phase = 'stageFirstMovie'
    const a = await first.stage(source, control, signal)
    phase = 'createAbandonedAndUnrelatedFiles'
    const abandoned = crypto.randomUUID()
    await directory.getFileHandle(abandoned, { create: true })
    await directory.getFileHandle('unrelated', { create: true })
    phase = 'recoverAndStageSecondMovie'
    const b = await second.stage(source, control, signal)
    phase = 'readLiveMovie'
    const recovery = await names()
    const preserved = [...new Uint8Array(await a.blob.arrayBuffer())]
    phase = 'releaseLiveMovies'
    await b.release()
    await a.release()
    phase = 'rejectShortRead'
    let shortRead = ''
    try { await second.stage({ size: 4, read: async () => input }, control, signal) }
    catch (error) { shortRead = String(error) }
    phase = 'cancelPendingRead'
    let started!: () => void, finish!: (value: Uint8Array) => void
    const reading = new Promise<void>((resolve) => { started = resolve })
    const blocked = new Promise<Uint8Array>((resolve) => { finish = resolve })
    const cancel = new AbortController()
    const pending = second.stage({ size: 3, read: () => { started(); return blocked } }, control, cancel.signal)
    await reading
    cancel.abort()
    let cancellation = ''
    try { await pending } catch (error) { cancellation = (error as Error).name }
    const afterCancellation = await names()
    finish(input)
    phase = 'closeMovieStores'
    await Promise.all([first.close(), second.close()])
    self.postMessage({ denied, preservedCause, live: recovery.includes(a.blob.name) && recovery.includes(b.blob.name),
      orphan: recovery.includes(abandoned), count: recovery.length, preserved, shortRead, cancellation, afterCancellation })
  } catch (error) {
    self.postMessage({ phase, error: String(error) })
  } finally { await Promise.all([first.close(), second.close()]) }
}
