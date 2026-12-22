import { maxNativeSaveArchiveBytes, openNativeSaveZip, type SaveFileSelection } from '../player/native-saves.ts'
import { createSaveFileList, formatSaveSize, saveSpellingHints } from './save-file-selection.ts'
import type { createSavePicker } from './save-picker.ts'
import { openExactBackup, openSaveBackup } from '../player/save-backup.ts'
import type { ZipNameEncoding } from '../formats/zip/names.ts'
import type { SessionClient } from '../player/session-client.ts'

type SaveArchive = Awaited<ReturnType<typeof openNativeSaveZip>>

export function createNativeSaveZipPicker(root: HTMLElement, options: {
  encoding(): ZipNameEncoding
  picker: ReturnType<typeof createSavePicker>
  run(action: (session: SessionClient, check: () => void, gameId: string) => Promise<void>): void
  imported(): void
}) {
  root.innerHTML = `
    <button type="button" id="choose-save-zip" class="file-button secondary" disabled>从 ZIP 中选择存档目录</button>
    <input id="save-directory-zip" type="file" accept=".zip,.zipx,application/zip" hidden>
    <button type="button" id="choose-exact-backup" class="file-button secondary" disabled>从本游戏备份挑选文件</button>
    <input id="save-exact-backup" type="file" accept=".json,application/json" hidden>
    <button type="button" id="choose-save-backup" class="file-button secondary" disabled>从浏览器备份选择存档目录</button>
    <input id="save-directory-backup" type="file" accept=".json,application/json" hidden>
    <section id="save-zip-panel" aria-label="导入 ZIP 中的存档目录" hidden>
      <label for="save-zip-directory">ZIP 内的存档目录</label><select id="save-zip-directory"></select>
      <button type="button" id="choose-archive-files" class="file-button secondary" aria-expanded="false" aria-controls="save-file-selection" hidden>挑选存档文件</button>
      <fieldset id="save-file-selection" hidden></fieldset>
      <p id="save-zip-summary" role="status"></p>
      <button type="button" id="import-save-zip-directory" class="file-button">导入此目录</button>
      <button type="button" id="cancel-save-zip" class="file-button secondary">取消</button>
    </section>`
  const choose = root.querySelector<HTMLButtonElement>('#choose-save-zip')!
  const chooseExact = root.querySelector<HTMLButtonElement>('#choose-exact-backup')!
  const chooseBackup = root.querySelector<HTMLButtonElement>('#choose-save-backup')!
  const directoryLabel = root.querySelector<HTMLLabelElement>('label[for="save-zip-directory"]')!
  const panel = root.querySelector<HTMLElement>('#save-zip-panel')!
  const directory = root.querySelector<HTMLSelectElement>('#save-zip-directory')!
  const summary = root.querySelector<HTMLElement>('#save-zip-summary')!
  const confirm = root.querySelector<HTMLButtonElement>('#import-save-zip-directory')!
  const cancel = root.querySelector<HTMLButtonElement>('#cancel-save-zip')!
  const customize = root.querySelector<HTMLButtonElement>('#choose-archive-files')!
  const fileList = root.querySelector<HTMLFieldSetElement>('#save-file-selection')!
  let session: SessionClient | undefined, busy = true, nativeFormat = true, revision = 0
  let archive: SaveArchive | undefined, folder: ReturnType<SaveArchive['directory']> | undefined
  let selection: SaveFileSelection | undefined, exact: { name: string; files: SaveFileSelection } | undefined
  let sourceKind: 'zip' | 'backup' = 'zip', sourceGameId: string | undefined, selectedDirectory = true
  const render = () => {
    choose.disabled = chooseBackup.disabled = chooseExact.disabled = busy || !session
    choose.hidden = !nativeFormat
    chooseExact.hidden = nativeFormat
    panel.hidden = !archive && !exact
    directory.hidden = directoryLabel.hidden = !!exact
    directory.disabled = cancel.disabled = customize.disabled = fileList.disabled = busy
    customize.hidden = !selectedDirectory || !folder?.count
    confirm.disabled = busy || (!exact && !selectedDirectory) || !(selection ?? folder)?.fits
  }
  const describe = () => {
    render()
    customize.textContent = selection ? '改为整目录导入' : '挑选存档文件'
    customize.setAttribute('aria-expanded', String(!!selection))
    confirm.textContent = selection ? '导入所选文件' : '导入此目录'
    if (exact) {
      const { count, size, files, fits } = exact.files
      const hint = !count ? (files.length ? '请勾选要恢复的文件。' : '备份中没有文件。')
        : !fits ? '超过存档限额，请减少文件。' : '按备份中的完整路径恢复，覆盖同名文件，保留其他文件。'
      summary.textContent = `${exact.name} · 已选 ${count} / ${files.length} 个文件，${formatSaveSize(size)}。${hint}`
      return
    }
    if (!archive || !folder) return
    const { count, size, fits } = selection ?? folder
    const scope = selection ? `已选 ${count} / ${folder.count} 个文件` : `共 ${count} 个文件`
    const hint = !selectedDirectory ? '请选择来源存档目录。' :
      !count ? (selection ? '请勾选文件。切换目录会清空选择。' : '目录中没有存档文件。') :
      !fits ? '超过存档限额，请减少文件或选择更小的目录。' :
      selection ? '仅替换所选的同名存档，其他文件保持原样。切换目录会清空选择。' : '导入后保留子目录，替换当前游戏的同名存档。'
    summary.textContent = `${archive.name}${sourceGameId ? ' · 来源游戏 ' + sourceGameId : ''} · ${scope}，${formatSaveSize(size)}。${hint}`
  }
  const showFiles = createSaveFileList(fileList, describe)
  const selectFiles = (enabled: boolean) => {
    selection = enabled ? archive?.select(directory.value) : undefined
    showFiles(selection)
    describe()
  }
  const reset = () => {
    revision++
    archive = undefined
    exact = undefined
    sourceGameId = undefined
    folder = undefined
    directory.replaceChildren()
    summary.textContent = ''
    selectFiles(false)
  }
  const navigate = (prefix: string) => {
    if (!archive) return
    folder = archive.directory(prefix)
    const { children } = folder
    const paths = ['']
    for (let slash = prefix.indexOf('/'); slash >= 0; slash = prefix.indexOf('/', slash + 1))
      paths.push(prefix.slice(0, slash + 1))
    const list = document.createDocumentFragment()
    if (!selectedDirectory) list.append(new Option('请选择来源存档目录', '?'))
    const choices = [...paths, ...children], hints = saveSpellingHints(choices)
    for (const path of choices) list.append(new Option(path ? path + (hints.get(path) ?? '') :
      sourceKind === 'zip' ? 'ZIP 根目录' : '备份根目录（全部文件）', path))
    directory.replaceChildren(list)
    directory.value = selectedDirectory ? prefix : '?'
    selectFiles(!!selection && selectedDirectory)
  }
  customize.addEventListener('click', () => {
    if (!busy && archive && selectedDirectory) selectFiles(!selection)
  })
  const pick = (id: string, choose: (file: File) => void) => {
    if (!session || busy) return
    const requested = revision
    options.picker.choose(root.querySelector<HTMLInputElement>(id)!, files => {
      if (requested === revision && session && !busy) choose(files[0]!)
    })
  }
  choose.addEventListener('click', () => pick('#save-directory-zip', file => open({ zip: [file] })))
  chooseBackup.addEventListener('click', () => pick('#save-directory-backup', backup => open({ backup })))
  chooseExact.addEventListener('click', () => pick('#save-exact-backup', backup => open({ backup, exact: true })))
  const open = (inputFiles: { zip: readonly File[]; importFlat?: boolean } | { backup: File; exact?: true }) => {
    const kind = 'zip' in inputFiles ? 'zip' : 'backup'
    if (!session || busy || (kind === 'zip' && !nativeFormat)) return
    reset()
    sourceKind = kind
    selectedDirectory = kind === 'zip'
    directoryLabel.textContent = kind === 'zip' ? 'ZIP 内的存档目录' : '浏览器备份中的存档目录'
    panel.setAttribute('aria-label', kind === 'zip' ? '导入 ZIP 中的存档目录' : '迁移浏览器备份中的存档目录')
    const openedAt = revision
    options.run(async (current, check, gameId) => {
      const active = () => {
        check()
        if (openedAt !== revision) throw new Error('存档目录选择已关闭')
      }
      let submitted = false
      try {
        if ('backup' in inputFiles && inputFiles.exact) {
          const files = await openExactBackup(gameId, inputFiles.backup, active)
          active()
          exact = { name: inputFiles.backup.name, files }
          panel.setAttribute('aria-label', '按原路径恢复本游戏备份')
          selection = files
          showFiles(files)
          describe()
          return
        }
        const index = 'zip' in inputFiles ? await openNativeSaveZip(inputFiles.zip, active, options.encoding())
          : await openSaveBackup(inputFiles.backup, active)
        active()
        // Preserve direct import for one flat ZIP. Always confirm a set of
        // volumes, including a set with only top-level files.
        if ('zip' in inputFiles && inputFiles.importFlat && inputFiles.zip.length === 1 && index.directory('').children.length === 0) {
          if (inputFiles.zip[0]!.size > maxNativeSaveArchiveBytes) throw new Error('存档 ZIP 超过大小限制')
          const entries = await index.read('')
          active()
          submitted = true
          await current.importSaves(entries, 'data-directory')
          check()
          if (openedAt === revision) reset()
          options.imported()
          return
        }
        archive = index
        sourceGameId = 'gameId' in index && typeof index.gameId === 'string' ? index.gameId : undefined
        navigate('')
      } catch (error) { if (submitted || openedAt === revision) throw error }
    })
  }
  directory.addEventListener('change', () => {
    if (directory.value === '?') return
    selectedDirectory = true
    navigate(directory.value)
  })
  cancel.addEventListener('click', () => {
    const trigger = exact ? chooseExact : sourceKind === 'zip' ? choose : chooseBackup
    reset()
    trigger.focus()
  })
  confirm.addEventListener('click', () => {
    const selected = archive, files = selection, prefix = directory.value, openedAt = revision
    const scope = exact ? 'all' : 'data-directory'
    if (confirm.disabled || (!selected && !files)) return
    options.run(async (current, check) => {
      let submitted = false
      try {
        const entries = await (files ? files.read() : selected?.read(prefix))
        check()
        if (!entries || openedAt !== revision) return
        submitted = true
        await current.importSaves(entries, scope)
        check()
        if (openedAt === revision) reset()
        options.imported()
      } catch (error) { if (submitted || openedAt === revision) throw error }
    })
  })
  return {
    reset,
    openZip(files: readonly File[], importFlat = false) { open({ zip: [...files], importFlat }) },
    update(current: SessionClient | undefined, blocked: boolean, native = true) {
      busy = blocked
      if (session !== current || nativeFormat !== native) { session = current; nativeFormat = native; reset() }
      else render()
    },
  }
}
