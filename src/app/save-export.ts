import type { SaveFile, SaveScope } from '../engine/ports/saves.ts'
import type { SessionSnapshot } from '../engine/session.ts'
import { createSaveSelection, writeNativeSaves, type SaveFileSelection } from '../player/native-saves.ts'
import { writeBackup } from '../player/save-backup.ts'
import type { SessionClient } from '../player/session-client.ts'
import { setText } from './dom.ts'
import { createSaveFileList, formatSaveSize } from './save-file-selection.ts'

type ExportJob = (session: SessionClient, check: () => void, gameId: string) => Promise<void>

export function saveStatusText({ saveFiles, pendingSaves, pendingGameSaves }:
  Pick<SessionSnapshot, 'saveFiles' | 'pendingSaves' | 'pendingGameSaves'>): string {
  if (!pendingSaves) return `${saveFiles} 个存档文件，已保存到此浏览器。导入前请暂停游戏。`
  const logs = pendingSaves - pendingGameSaves
  if (!logs) return `${saveFiles} 个存档文件，${pendingGameSaves} 个等待保存。可先导出备份。`
  const progress = pendingGameSaves ? `游戏存档有 ${pendingGameSaves} 个等待保存，另有` : '仅有'
  return `共 ${saveFiles} 个文件。${progress} ${logs} 个日志文件待写入。可先导出备份。`
}

export function createSaveExport(root: HTMLElement, options: {
  run(action: ExportJob): void
  exported(count: number): void
}) {
  root.innerHTML = `
    <button type="button" id="export-saves" class="file-button" disabled>导出存档 <span>↓</span></button>
    <button type="button" id="choose-export-files" class="file-button secondary" aria-expanded="false" aria-controls="export-panel" disabled>挑选文件导出</button>
    <section id="export-panel" aria-label="导出部分存档" hidden>
      <fieldset id="export-file-selection" hidden></fieldset>
      <p id="export-summary" role="status"></p>
      <button type="button" class="file-button" id="export-selected" disabled>导出所选文件</button>
      <button type="button" class="file-button secondary" id="cancel-export">取消</button>
    </section>`
  const button = (id: string) => root.querySelector<HTMLButtonElement>('#' + id)!
  const all = button('export-saves'), choose = button('choose-export-files')
  const confirm = button('export-selected'), cancel = button('cancel-export')
  const panel = root.querySelector<HTMLElement>('#export-panel')!, summary = root.querySelector<HTMLElement>('#export-summary')!
  const list = root.querySelector<HTMLFieldSetElement>('#export-file-selection')!
  let owner: SessionClient | undefined, scope: SaveScope = 'all', revision = 0, busy = true
  let selection: SaveFileSelection | undefined, issue = ''
  const render = () => {
    all.disabled = choose.disabled = list.disabled = busy || !owner
    confirm.disabled = busy || !selection?.fits
    panel.hidden = !selection
    setText(choose, selection ? '刷新存档列表' : '挑选文件导出')
    choose.setAttribute('aria-expanded', String(!!selection))
    if (!selection) { setText(summary, ''); return }
    const { count, files, size, fits } = selection
    const hint = !files.length ? '当前范围内没有存档文件。' : !count ? '请勾选要导出的文件。'
      : !fits ? '超过存档限额，请减少文件。'
      : scope === 'all' ? 'JSON 备份保留所选文件的完整路径。' : 'ZIP 保留存档目录下的相对路径。'
    setText(summary, `已选 ${count} / ${files.length} 个文件，${formatSaveSize(size)}。${issue || hint}`)
  }
  const display = createSaveFileList(list, () => { issue = ''; render() }, '选择要导出的存档')
  const reset = () => {
    revision++
    issue = ''
    selection = undefined
    display()
    render()
  }
  const download = async (gameId: string, format: SaveScope, files: SaveFile[], check: () => void) => {
    const native = format === 'data-directory'
    const blob = native ? await writeNativeSaves(files, check) : await writeBackup(gameId, files, check)
    check()
    const url = URL.createObjectURL(blob), link = document.createElement('a')
    link.href = url
    link.download = native ? 'savedata.zip' : 'krkr2-saves.json'
    try { link.click() } finally { setTimeout(() => URL.revokeObjectURL(url), 1000) }
    options.exported(files.length)
  }
  all.onclick = () => {
    const format = scope
    options.run(async (session, check, gameId) => {
      const files = await session.exportSaves(format)
      check()
      await download(gameId, format, files, check)
    })
  }
  // A session or format change retires the old index, even if a pending
  // worker reply or asynchronous ZIP checksum arrives after the new one.
  const runSelection = (action: ExportJob) => {
    const epoch = revision
    options.run(async (session, check, gameId) => {
      const current = () => {
        check()
        if (revision !== epoch || owner !== session) throw new Error('已关闭存档选择')
      }
      try { await action(session, current, gameId) }
      catch (error) {
        if (revision !== epoch) return
        issue = error instanceof Error ? error.message : String(error)
        render()
        throw error
      }
    })
  }
  choose.onclick = () => {
    reset()
    const format = scope
    runSelection(async (session, check) => {
      const entries = await session.listSaveFiles(format)
      check()
      const counts = new Map<string, number>()
      for (const entry of entries) counts.set(entry.name, (counts.get(entry.name) ?? 0) + 1)
      const rows = entries.map(entry => ({ ...entry, sourceName: counts.get(entry.name)! > 1 ? entry.path : undefined }))
      selection = createSaveSelection(rows, selected => session.exportSaves(format, selected))
      display(selection)
      render()
    })
  }
  cancel.onclick = () => { reset(); choose.focus() }
  confirm.onclick = () => {
    const picked = selection, format = scope
    if (!picked?.fits || confirm.disabled) return
    runSelection(async (_, check, gameId) => {
      const files = await picked.read()
      check()
      await download(gameId, format, files, check)
      reset()
    })
  }
  return {
    update(session: SessionClient | undefined, blocked: boolean, native: boolean) {
      const format = native ? 'data-directory' : 'all'
      busy = blocked
      if (owner !== session || format !== scope) {
        owner = session
        scope = format
        reset()
      } else render()
    },
  }
}
