import { maxNativeSaveArchiveBytes, openNativeSaveZip, type SaveFileSelection } from '../player/native-saves.ts'
import { createSaveFileList, formatSaveSize } from './save-file-selection.ts'
import { openSaveBackup } from '../player/save-backup.ts'
import type { ZipNameEncoding } from '../formats/zip/names.ts'
import type { SessionClient } from '../player/session-client.ts'

type SaveArchive = Awaited<ReturnType<typeof openNativeSaveZip>>

export function createNativeSaveZipPicker(root: HTMLElement, options: {
  encoding(): ZipNameEncoding
  run(action: (session: SessionClient, check: () => void) => Promise<void>): void
  imported(): void
}) {
  root.innerHTML = `
    <button type="button" id="choose-save-zip" class="file-button secondary" disabled>从 ZIP 中选择存档目录</button>
    <input id="save-directory-zip" type="file" accept=".zip,.zipx,application/zip" hidden>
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
  const input = root.querySelector<HTMLInputElement>('#save-directory-zip')!
  const chooseBackup = root.querySelector<HTMLButtonElement>('#choose-save-backup')!
  const backupInput = root.querySelector<HTMLInputElement>('#save-directory-backup')!
  const panel = root.querySelector<HTMLElement>('#save-zip-panel')!
  const directory = root.querySelector<HTMLSelectElement>('#save-zip-directory')!
  const summary = root.querySelector<HTMLElement>('#save-zip-summary')!
  const confirm = root.querySelector<HTMLButtonElement>('#import-save-zip-directory')!
  const cancel = root.querySelector<HTMLButtonElement>('#cancel-save-zip')!
  const customize = root.querySelector<HTMLButtonElement>('#choose-archive-files')!
  const fileList = root.querySelector<HTMLFieldSetElement>('#save-file-selection')!
  let session: SessionClient | undefined, busy = true, nativeFormat = true, revision = 0, pickerRevision: number | undefined
  let archive: SaveArchive | undefined, folder: ReturnType<SaveArchive['directory']> | undefined
  let selection: SaveFileSelection | undefined
  let sourceKind: 'zip' | 'backup' = 'zip', sourceGameId: string | undefined, selectedDirectory = true
  const render = () => {
    choose.disabled = chooseBackup.disabled = busy || !session
    choose.hidden = !nativeFormat
    panel.hidden = !archive
    directory.disabled = cancel.disabled = customize.disabled = fileList.disabled = busy
    customize.hidden = !selectedDirectory || !folder?.count
    confirm.disabled = busy || !selectedDirectory || !(selection ?? folder)?.fits
  }
  const describe = () => {
    render()
    customize.textContent = selection ? '改为整目录导入' : '挑选存档文件'
    customize.setAttribute('aria-expanded', String(!!selection))
    confirm.textContent = selection ? '导入所选文件' : '导入此目录'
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
    for (const path of [...paths, ...children]) list.append(new Option(path || (sourceKind === 'zip' ? 'ZIP 根目录' : '备份根目录（全部文件）'), path))
    directory.replaceChildren(list)
    directory.value = selectedDirectory ? prefix : '?'
    selectFiles(!!selection && selectedDirectory)
  }
  customize.addEventListener('click', () => {
    if (!busy && archive && selectedDirectory) selectFiles(!selection)
  })
  choose.addEventListener('click', () => { pickerRevision = revision; input.click() })
  input.addEventListener('cancel', () => { pickerRevision = undefined })
  chooseBackup.addEventListener('click', () => { pickerRevision = revision; backupInput.click() })
  backupInput.addEventListener('cancel', () => { pickerRevision = undefined })
  const open = (inputFiles: { zip: readonly File[]; importFlat?: boolean } | { backup: File }) => {
    const kind = 'zip' in inputFiles ? 'zip' : 'backup'
    if (!session || busy || (kind === 'zip' && !nativeFormat)) return
    reset()
    sourceKind = kind
    selectedDirectory = kind === 'zip'
    root.querySelector('label[for="save-zip-directory"]')!.textContent = kind === 'zip' ? 'ZIP 内的存档目录' : '浏览器备份中的存档目录'
    panel.setAttribute('aria-label', kind === 'zip' ? '导入 ZIP 中的存档目录' : '迁移浏览器备份中的存档目录')
    const openedAt = revision
    options.run(async (current, check) => {
      const active = () => {
        check()
        if (openedAt !== revision) throw new Error('存档目录选择已关闭')
      }
      let submitted = false
      try {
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
  input.addEventListener('change', () => {
    const file = input.files?.[0], selectedAt = pickerRevision
    input.value = ''
    pickerRevision = undefined
    if (file && selectedAt === revision) open({ zip: [file] })
  })
  backupInput.addEventListener('change', () => {
    const file = backupInput.files?.[0], selectedAt = pickerRevision
    backupInput.value = ''; pickerRevision = undefined
    if (file && selectedAt === revision) open({ backup: file })
  })
  directory.addEventListener('change', () => {
    if (directory.value === '?') return
    selectedDirectory = true
    navigate(directory.value)
  })
  cancel.addEventListener('click', () => { reset(); (sourceKind === 'zip' ? choose : chooseBackup).focus() })
  confirm.addEventListener('click', () => {
    const selected = archive, files = selection, prefix = directory.value, openedAt = revision
    if (!selected || confirm.disabled) return
    options.run(async (current, check) => {
      let submitted = false
      try {
        const entries = await (files ? files.read() : selected.read(prefix))
        check()
        if (openedAt !== revision) return
        submitted = true
        await current.importSaves(entries, 'data-directory')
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
