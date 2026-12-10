import { captureDrop, captureDirectoryPicker, enumerateDrop, type CapturedDrop } from '../player/drop-files.ts'
import type { BrowserDropTree } from '../protocol/storage-drop.ts'
import type { LocalGameFile } from '../protocol/session.ts'
import { normalizePath } from '../engine/storage/resolver.ts'
import { dropLimits } from '../engine/ports/storage-drop.ts'
import { copyImportDirectories } from '../engine/storage/import-directories.ts'

interface GameDropSelection { files: LocalGameFile[]; directory: boolean; directories?: string[] }

/** Exposure alone does not permit File System Access in an embedded player.
 * Decide before opening a dialog, preserving the existing FileList fallback. */
export function gameDirectoryPicker(context: Window) {
  try {
    const picker = (context as Window & {
      showDirectoryPicker?: (options: { mode: 'read' }) => Promise<FileSystemDirectoryHandle>
    }).showDirectoryPicker
    if (!context.isSecureContext || context.origin === 'null' || typeof picker !== 'function') return
    const top = context.top
    // Window.origin reflects inherited about:blank and sandbox origins;
    // location.origin alone cannot describe those actual security origins.
    if (!top || top.origin !== context.origin) return
    return () => picker.call(context, { mode: 'read' })
  } catch { return }
}

/** Match the folder chooser's import root. A single directory contributes
 * its contents; multiple roots keep their names to retain sibling paths. */
export function gameDropFiles(tree: BrowserDropTree): GameDropSelection {
  const directory = tree.roots.some((root) => root.kind === 'directory'),
    unwrap = tree.roots.length === 1 && directory,
    files: LocalGameFile[] = [], folders: string[] = [], names = new Map<string, 'directory' | 'file'>()
  for (const entry of tree.entries) {
    const root = tree.roots[entry.root]
    if (!root) throw new Error('拖入文件的根目录不可用')
    if (unwrap && entry.kind === 'directory' && !entry.path) continue
    const path = normalizePath(unwrap ? entry.path : root.name + (entry.path ? '/' + entry.path : ''))
    const previous = names.get(path)
    // Two selected folders with the same root spelling can contribute
    // different files to it. Only a file needs exclusive use of its path.
    if (previous === 'directory' && entry.kind === 'directory') continue
    if (!path || path.includes('>') || previous) throw new Error('拖入的文件存在重复或无效路径：' + path)
    names.set(path, entry.kind)
    if (entry.kind === 'directory') folders.push(path)
    else files.push({ path, blob: entry.source })
  }
  if (!files.length) throw new Error('拖入的目录中没有可读取的游戏文件')
  const directories = copyImportDirectories(folders, files)
  return { files, directory, ...(directories && { directories }) }
}

/** The import card owns this drop only. Game Window.onFileDrop, clipboard
 * fields and other page controls keep their separate input routes. */
export function attachGameFileDrop(element: HTMLElement, options: {
  available(): boolean
  unavailable?(): void
  select?(tree: BrowserDropTree): GameDropSelection
  progress?: string
  load(files: LocalGameFile[], directory: boolean, directories?: string[]): Promise<void>
  status(message: string): void
  error(error: unknown): void
}): { cancel(): void; dispose(): void; chooseDirectory(picker: () => PromiseLike<FileSystemDirectoryHandle>): Promise<void> } {
  const lifetime = new AbortController()
  let pending: AbortController | undefined
  const cancel = () => { pending?.abort(); pending = undefined; options.status('') }
  const acquire = async (capture: () => CapturedDrop, selecting?: () => boolean): Promise<void> => {
    if (lifetime.signal.aborted) return
    if (!options.available()) { options.unavailable?.(); return }
    cancel()
    const operation = new AbortController()
    pending = operation
    try {
      // Acquire before the first await, retaining native button activation.
      const captured = capture()
      options.status(options.progress ?? '正在读取游戏目录…')
      const selected = (options.select ?? gameDropFiles)(await enumerateDrop(captured, { signal: operation.signal, rootLimit: dropLimits.entries }))
      operation.signal.throwIfAborted()
      if (pending !== operation) return
      if (!options.available()) { options.status(''); return }
      // Launch stops the old game. Completed enumeration no longer
      // belongs to the cancelable native selection operation.
      pending = undefined; options.status('')
      await options.load(selected.files, selected.directory, selected.directories)
    } catch (error) {
      if (operation.signal.aborted) return
      if (selecting?.() && error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') {
        options.status(''); return
      }
      options.status(error instanceof Error ? error.message : String(error)); options.error(error)
    }
    finally { if (pending === operation) pending = undefined }
  }
  const files = (event: DragEvent) => !!event.dataTransfer && Array.from(event.dataTransfer.types).includes('Files')
  element.addEventListener('dragover', (event) => {
    if (!files(event)) return
    event.preventDefault()
    event.dataTransfer!.dropEffect = options.available() ? 'copy' : 'none'
  }, { signal: lifetime.signal })
  element.addEventListener('drop', (event) => {
    if (!files(event)) return
    event.preventDefault(); event.stopPropagation()
    void acquire(() => captureDrop(event.dataTransfer!, dropLimits.entries))
  }, { signal: lifetime.signal })
  return { cancel, dispose() { cancel(); lifetime.abort() },
    chooseDirectory(picker) {
      let selecting = true
      return acquire(() => captureDirectoryPicker(() => Promise.resolve(picker()).then(handle => {
        selecting = false; return handle
      })), () => selecting)
    } }
}
