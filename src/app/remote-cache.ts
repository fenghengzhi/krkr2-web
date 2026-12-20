import { IndexedDbHttpCache } from '../backends/files/indexeddb-http-cache.ts'
import type { GameInput, RemoteCacheStats } from '../protocol/session.ts'

function amount(bytes: number) {
  return bytes < 1024 ? bytes + ' B' : bytes < 1048576
    ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1048576).toFixed(1) + ' MiB'
}

export function createRemoteCacheControls(form: HTMLElement) {
  const enabled = form.querySelector<HTMLInputElement>('#remote-cache')!
  const clear = form.querySelector<HTMLButtonElement>('#clear-remote-cache')!
  const status = form.querySelector<HTMLElement>('#remote-cache-status')!
  enabled.checked = false
  let busy = false, clearing = false, revision = 0
  function update() {
    clear.disabled = enabled.disabled = busy || clearing
  }
  clear.addEventListener('click', async () => {
    if (busy || clearing) return
    clearing = true
    enabled.checked = false
    revision++
    update()
    const cache = new IndexedDbHttpCache()
    const operation = new AbortController()
    const timer = setTimeout(() => operation.abort(), 5000)
    try {
      await cache.clear(operation.signal)
      status.textContent = '已清空远程缓存。游戏库和存档已保留。'
    } catch {
      status.textContent = '无法清空远程缓存，请检查浏览器存储权限后重试。'
    } finally {
      clearTimeout(timer)
      cache.close()
      clearing = false
      update()
    }
  })
  return {
    setBusy(value: boolean) {
      busy = value
      update()
    },
    begin(files: GameInput) {
      revision++
      if (clearing) return false
      status.textContent = ''
      return enabled.checked &&
        ('manifestUrl' in files || Array.isArray(files) && files.some((file) => 'url' in file))
    },
    async report(stats: Promise<RemoteCacheStats>, current: () => boolean) {
      const expected = revision
      const result = await stats.catch(() => undefined)
      if (!result || expected !== revision || !current()) return
      status.textContent = result.disabled ? '远程缓存不可用，已改用网络读取。'
        : result.reusedBytes || result.storedBytes
          ? `启动时复用 ${amount(result.reusedBytes)}，写入 ${amount(result.storedBytes)}。`
          : '启动时没有可缓存的分块。'
    },
  }
}
