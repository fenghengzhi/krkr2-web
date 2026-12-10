import { expect, type Page } from '@playwright/test'

export type GameDropFile = { path: string; bytes: Uint8Array }

/** Real File/DataTransfer payloads enter the production card listener. The
 * DragEvent is authored by Playwright, not an OS file-manager gesture. */
export async function dropImportFiles(page: Page, files: readonly GameDropFile[], selector = '#game-file-import') {
  return page.locator(selector).evaluate((element, inputs) => {
    const transfer = new DataTransfer()
    for (const input of inputs) transfer.items.add(new File([Uint8Array.from(atob(input.base64), (ch) => ch.charCodeAt(0))], input.path))
    const over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer })
    element.dispatchEvent(over)
    const drop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer })
    element.dispatchEvent(drop)
    const result = { prevented: drop.defaultPrevented, overPrevented: over.defaultPrevented,
      trusted: drop.isTrusted, names: [...transfer.files].map((file) => file.name) }
    transfer.items.clear()
    return result
  }, files.map(({ path, bytes }) => ({ path, base64: Buffer.from(bytes).toString('base64') })))
}

/** Author real OPFS directories without placeholder files. */
async function createImportDirectory(page: Page, files: readonly GameDropFile[], emptyDirectories: readonly string[]) {
  return page.evaluate(async ({ inputs, emptyDirectories }) => {
    const storage = await navigator.storage.getDirectory(), name = 'game-import-' + crypto.randomUUID(),
      directory = await storage.getDirectoryHandle(name, { create: true })
    try {
      for (const input of inputs) {
        const parts = input.path.split('/'), leaf = parts.pop()!
        let parent = directory
        for (const part of parts) parent = await parent.getDirectoryHandle(part, { create: true })
        const handle = await parent.getFileHandle(leaf, { create: true }), writer = await handle.createWritable()
        try { await writer.write(Uint8Array.from(atob(input.base64), (ch) => ch.charCodeAt(0))); await writer.close() }
        catch (error) {
          try { await writer.abort() } catch (cleanup) { throw new AggregateError([error, cleanup], 'Directory fixture write and cleanup failed') }
          throw error
        }
      }
      const directories: Array<{ path: string; children: string[] }> = []
      for (const path of emptyDirectories) {
        const parts = path.replace(/\/$/, '').split('/')
        if (parts.some(part => !part || part === '.' || part === '..')) throw new Error('Invalid authored empty directory')
        let parent = directory
        for (const part of parts) parent = await parent.getDirectoryHandle(part, { create: true })
        const children: string[] = []
        for await (const name of (parent as FileSystemDirectoryHandle & { keys(): AsyncIterableIterator<string> }).keys()) children.push(name)
        if (children.length) throw new Error('Authored empty directory contains files: ' + path)
        directories.push({ path, children })
      }
      return { name, directories, files: inputs.map(input => ({ path: input.path, bytes: atob(input.base64).length })) }
    } catch (error) {
      try { await storage.removeEntry(name, { recursive: true }) }
      catch (cleanup) { throw new AggregateError([error, cleanup], 'Directory author and cleanup failed') }
      throw error
    }
  }, { inputs: files.map(({ path, bytes }) => ({ path, base64: Buffer.from(bytes).toString('base64') })),
    emptyDirectories: [...emptyDirectories] })
}

/** Acquisition goes through the production drop listener; only the gesture
 * and capability accessor are supplied by the test, not an OS file manager. */
export async function dropImportDirectory(page: Page, files: readonly GameDropFile[], selector = '#game-file-import',
  emptyDirectories: readonly string[] = ['Empty directory']) {
  const authored = await createImportDirectory(page, files, emptyDirectories)
  try {
    const result = await page.locator(selector).evaluate(async (element, name) => {
      const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(name),
        transfer = new DataTransfer(), prototype = DataTransferItem.prototype,
        keys = ['webkitGetAsEntry', 'getAsFileSystemHandle'], saved = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(prototype, key)]))
      transfer.items.add(new File([], name))
      let calls = 0, inEvent = false, synchronous = true
      try {
        Object.defineProperty(prototype, 'webkitGetAsEntry', { configurable: true, value: () => null })
        Object.defineProperty(prototype, 'getAsFileSystemHandle', { configurable: true,
          value: () => { calls++; synchronous &&= inEvent; return Promise.resolve(directory) } })
        const over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer })
        element.dispatchEvent(over)
        const drop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer })
        inEvent = true; element.dispatchEvent(drop); inEvent = false
        transfer.items.clear()
        return { calls, synchronous, prevented: drop.defaultPrevented, overPrevented: over.defaultPrevented, trusted: drop.isTrusted }
      } finally {
        for (const key of keys) {
          const descriptor = saved.get(key)
          if (descriptor) Object.defineProperty(prototype, key, descriptor)
          else Reflect.deleteProperty(prototype, key)
        }
      }
    }, authored.name)
    return { ...authored, ...result }
  } catch (error) {
    try { await removeImportDirectory(page, authored.name) }
    catch (cleanup) { throw new AggregateError([error, cleanup], 'Directory drop and cleanup failed') }
    throw error
  }
}

/** The real Choose Folder button calls a controlled picker which returns a
 * real OPFS handle. It first rejects like a canceled native picker. */
export async function chooseImportDirectory(page: Page, files: readonly GameDropFile[], emptyDirectories: readonly string[]) {
  const authored = await createImportDirectory(page, files, emptyDirectories),
    picker = await page.evaluateHandle(name => {
      const descriptor = Object.getOwnPropertyDescriptor(window, 'showDirectoryPicker'),
        observations: Array<{ synchronous: boolean; trusted: boolean; mode: string; canceled: boolean }> = []
      let canceled = true, inClick = false, trusted = false
      const click = (event: MouseEvent) => {
        if (!(event.target instanceof Element) || !event.target.closest('#choose-folder')) return
        inClick = true; trusted = event.isTrusted
      }
      const afterClick = () => { inClick = false }
      document.addEventListener('click', click, true)
      document.addEventListener('click', afterClick)
      Object.defineProperty(window, 'showDirectoryPicker', { configurable: true, value: (options: { mode: string }) => {
        observations.push({ synchronous: inClick, trusted, mode: options.mode, canceled })
        if (canceled) return Promise.reject(new DOMException('User canceled the directory picker', 'AbortError'))
        return navigator.storage.getDirectory().then(root => root.getDirectoryHandle(name))
      } })
      return { observations, proceed() { canceled = false }, restore() {
        document.removeEventListener('click', click, true)
        document.removeEventListener('click', afterClick)
        if (descriptor) Object.defineProperty(window, 'showDirectoryPicker', descriptor)
        else Reflect.deleteProperty(window, 'showDirectoryPicker')
      } }
    }, authored.name)
  try {
    await page.locator('#choose-folder').click()
    await expect.poll(() => picker.evaluate(value => value.observations.length)).toBe(1)
    await expect(page.locator('#game-drop-status')).toHaveText('')
    await expect(page.locator('#status')).toHaveText('待机')
    await expect(page.locator('#logs .error')).toHaveCount(0)
    await expect(page.locator('#stage canvas[data-window-id]')).toHaveCount(0)
    expect(page.workers().filter(worker => worker.url().includes('session.worker'))).toHaveLength(0)
    await picker.evaluate(value => value.proceed())
    await page.locator('#choose-folder').click()
    const selections = await picker.evaluate(value => value.observations)
    expect(selections).toEqual([true, false].map(canceled => ({ synchronous: true, trusted: true, mode: 'read', canceled })))
    return { ...authored, selections }
  } catch (error) {
    try { await removeImportDirectory(page, authored.name) }
    catch (cleanup) { throw new AggregateError([error, cleanup], 'Directory picker and cleanup failed') }
    throw error
  } finally {
    try { await picker.evaluate(value => value.restore()) } finally { await picker.dispose() }
  }
}

export async function removeImportDirectory(page: Page, name: string) {
  await page.evaluate(async (name) => { await (await navigator.storage.getDirectory()).removeEntry(name, { recursive: true }) }, name)
}
