import type { ExecutionProgress } from '../engine/session.ts'

const phases: Record<ExecutionProgress['phase'], string> = {
  idle: '等待执行', script: '执行游戏脚本', console: '执行表达式', checkpoint: '处理游戏事件',
  paint: '绘制画面', cleanup: '清理资源', save: '写入存档', present: '显示画面',
}
const fonts: Record<ExecutionProgress['font'], string> = {
  idle: '', catalog: '查找游戏字体', system: '查找系统字体', file: '加载字体文件', raster: '绘制文字',
}

// Keep status outside the log. The RPC reply and the ordered stream of
// game messages arrive on different ports. Never synthesize a result here.
export function createConsoleProgress(status: HTMLElement) {
  type Group = { pending: number; timer?: number }
  let active: Group | undefined
  const reset = () => {
    window.clearTimeout(active?.timer)
    active = undefined
    status.hidden = true
    status.textContent = ''
    delete status.dataset.progress
  }
  const begin = (read: () => Promise<ExecutionProgress>) => {
    if (!active) {
      const group: Group = { pending: 0 }
      active = group
      const since = performance.now()
      const samples: (ExecutionProgress & { elapsedMs: number })[] = []
      const observe = async () => {
        if (group !== active) return
        if (status.hidden) {
          status.textContent = '等待引擎响应…'
          status.hidden = false
        }
        try {
          const state = await read()
          if (group !== active) return
          samples.push({ ...state, elapsedMs: Math.round(performance.now() - since) })
          if (samples.length > 4) samples.shift()
          status.dataset.progress = JSON.stringify(samples)
          const label = state.paused ? '已暂停' : fonts[state.font] || phases[state.phase]
          if (status.textContent !== label) status.textContent = label
          // At most one outstanding read per session. Back off for long
          // modal waits. Ordinary commands finish before the first read.
          group.timer = window.setTimeout(observe, samples.length < 4 ? 1200 : 10000)
        } catch { /* Stopping a Worker can retire the status RPC first. */ }
      }
      group.timer = window.setTimeout(observe, 500)
    }
    const group = active
    group.pending++
    return () => {
      if (active === group && !--group.pending) reset()
    }
  }
  return { begin, reset }
}
