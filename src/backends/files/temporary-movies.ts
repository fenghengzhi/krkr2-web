import type { ByteSource } from '../../engine/ports/storage.ts'
import type { VideoSourceControl } from '../../engine/ports/video.ts'
import { ExecutionCancelled } from '../../engine/scheduler/control.ts'
import { createIndexedMovie, recoverIndexedMovies } from './indexeddb-movies.ts'
import type { LibraryWriter } from './opfs-library.ts'

export const temporaryMovieDirectory = 'krkr2-web-temporary-movies-v1'
// A store that rejects Blobs cannot return disk-backed file handles. Its
// reconstructed files have a separate per-session resident byte limit.
export const binaryMovieLimit = 256 * 1024 * 1024
const generatedName = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const lockName = (name: string) => temporaryMovieDirectory + '/' + name
type MovieFile = Omit<FileSystemFileHandle, 'createSyncAccessHandle'> & { createSyncAccessHandle(): Promise<LibraryWriter> }

interface TemporaryMovie {
  write(bytes: Uint8Array, offset: number): number | Promise<number>
  finish(size: number, signal: AbortSignal): Promise<File>
  discard(): Promise<void>
}

// A terminated worker releases its Web Locks. A live movie in another
// tab must survive recovery, including one that is still being written.
async function reclaim(key: unknown, discard: (name: string) => Promise<void>) {
  if (typeof key !== 'string' || !generatedName.test(key)) return
  await navigator.locks.request(lockName(key), { ifAvailable: true }, async (lock) => {
    if (lock) await discard(key)
  })
}

async function remove(directory: FileSystemDirectoryHandle, name: string) {
  try { await directory.removeEntry(name) }
  catch (error) { if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error }
}

async function openDirectory() {
  const root = await navigator.storage.getDirectory()
  const directory = await root.getDirectoryHandle(temporaryMovieDirectory, { create: true })
  for await (const key of (directory as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> }).keys())
    await reclaim(key, (name) => remove(directory, name))
  // Storage permissions are independent. An optional sweep must not disable
  // a working file system. The next fallback will retry before writing.
  try { await recoverIndexedMovies(reclaim) } catch { /* IndexedDB unavailable */ }
  return directory
}

function localMovie(directory: FileSystemDirectoryHandle, name: string, handle: MovieFile, writer: LibraryWriter): TemporaryMovie {
  let closed = false
  return {
    write: (bytes, at) => writer.write(bytes, { at }),
    async finish(size) {
      writer.flush()
      if (writer.getSize() !== size) throw new Error('Temporary movie size mismatch')
      closed = true
      writer.close()
      return handle.getFile()
    },
    async discard() {
      try { if (!closed) writer.close() }
      finally { await remove(directory, name) }
    },
  }
}

async function copyMovie(source: ByteSource, size: number, movie: TemporaryMovie, control: VideoSourceControl, check: () => void) {
  for (let offset = 0; offset < size;) {
    await control.checkpoint()
    check()
    const length = Math.min(1024 * 1024, size - offset)
    const bytes = await source.read(offset, length)
    check()
    if (!(bytes instanceof Uint8Array) || bytes.length !== length) throw new Error('Video resource returned an invalid range')
    for (let at = 0; at < length;) {
      const count = await movie.write(bytes.subarray(at), offset + at)
      check()
      if (!Number.isSafeInteger(count) || count <= 0 || count > length - at) throw new Error('Incomplete temporary movie write')
      at += count
      if (at < length) { await control.checkpoint(); check() }
    }
    offset += length
  }
}

export class TemporaryMovieFiles {
  private binaryBytes = 0
  private readonly active = new Map<() => void, Promise<void>>()
  private closed = false
  private cleanupError?: unknown

  private reserveBinary(size: number): () => void {
    if (size > binaryMovieLimit - this.binaryBytes)
      throw new Error('浏览器无法存储 Blob，临时影片的二进制副本合计最多 256 MiB。请在普通浏览窗口中打开游戏。')
    this.binaryBytes += size
    return () => { this.binaryBytes -= size }
  }
  // Choose the backing store before consuming a single input byte. Read,
  // integrity, quota and flush failures during a copy must never replay it.
  private async create(name: string, size: number, check: () => void): Promise<TemporaryMovie> {
    let directory: FileSystemDirectoryHandle | undefined, handle: MovieFile | undefined
    try {
      // Another Worker may have died since the previous cutscene. Refresh
      // the directory and reclaim stale entries on each large movie open.
      directory = await openDirectory()
      check()
      handle = await directory.getFileHandle(name, { create: true }) as MovieFile
      if (!handle.createSyncAccessHandle) throw new Error('No synchronous file writer')
      return localMovie(directory, name, handle, await handle.createSyncAccessHandle())
    } catch (error) {
      if (directory && handle) await remove(directory, name)
      check()
      try { return await createIndexedMovie(name, reclaim, () => this.reserveBinary(size)) }
      catch (fallback) {
        check()
        throw new AggregateError([error, fallback],
          '无法打开大型影片的临时存储。请在普通浏览窗口中允许本站使用存储空间，并检查剩余磁盘空间。' +
          ' OPFS ' + String(error) + ' / IndexedDB ' + String(fallback), { cause: error })
      }
    }
  }

  async stage(source: ByteSource, control: VideoSourceControl, signal: AbortSignal): Promise<{ blob: File; release(): Promise<void> }> {
    if (this.closed) throw new ExecutionCancelled()
    const size = source.size
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('Invalid temporary movie size')
    control.check()
    signal.throwIfAborted()
    if (!globalThis.navigator?.locks)
      throw new Error('暂存大型影片需要 Web Locks。请使用支持此功能的浏览器并在安全上下文中打开游戏。')
    const name = crypto.randomUUID(), consolidation = new AbortController()
    let end!: () => void, ended = false
    const lifetime = new Promise<void>((resolve) => { end = resolve })
    const release = () => {
      if (ended) return
      ended = true
      consolidation.abort(new ExecutionCancelled())
      end()
    }
    const check = () => { if (ended) throw new ExecutionCancelled(); control.check() }
    let publish!: (file: File) => void, fail!: (error: unknown) => void
    const ready = new Promise<File>((resolve, reject) => { publish = resolve; fail = reject })
    signal.addEventListener('abort', release, { once: true })
    const work = navigator.locks.request(lockName(name), async () => {
      check()
      const movie = await this.create(name, size, check)
      try {
        check()
        // A provider can still be waiting on network IO when the game exits.
        // Its continuation checks ended before touching the closed writer.
        await Promise.race([copyMovie(source, size, movie, control, check), lifetime])
        check()
        const file = await movie.finish(size, consolidation.signal)
        check()
        if (file.size !== size || size !== source.size) throw new Error('Temporary movie source size changed')
        signal.removeEventListener('abort', release)
        publish(file)
        await lifetime
      } finally {
        try { await movie.discard() }
        catch (error) { this.cleanupError ??= error; throw error }
      }
    }).catch(fail).finally(() => {
      signal.removeEventListener('abort', release)
      this.active.delete(release)
    })
    this.active.set(release, work)
    return { blob: await ready, release() { release(); return work } }
  }

  async close() {
    this.closed = true
    const pending = [...this.active.values()]
    for (const release of this.active.keys()) release()
    await Promise.all(pending)
    if (this.cleanupError) throw this.cleanupError
  }
}
