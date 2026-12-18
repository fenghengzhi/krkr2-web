import { versionSaveDirectory } from '../engine/storage/native-save-paths.ts'
import type { SaveFileSelection } from '../player/native-saves.ts'

type Selection = Pick<SaveFileSelection, 'all' | 'set' | 'has'> & {
  files: { name: string; index: number; size?: number; sourceName?: string }[]
}

/** The version browser has only IndexedDB keys. Keep the exact source
 * spelling even when the directory shown to the player folds case. */
export function createVersionSelection(paths: readonly string[], directory: string) {
  const relative = versionSaveDirectory(directory), chosen = new Set<string>()
  const files: { name: string; path: string; index: number; sourceName?: string }[] = []
  const first = new Map<string, typeof files[number]>()
  for (const path of paths) {
    const name = relative(path)
    if (!name) continue
    const previous = first.get(name), file = { name, path, index: files.length, sourceName: previous ? path : undefined }
    // Saves/slot and saves/slot would otherwise show two identical rows.
    if (previous) previous.sourceName = previous.path
    else first.set(name, file)
    files.push(file)
  }
  return {
    files,
    get count() { return chosen.size },
    has(index: number) { return chosen.has(files[index]!.path) },
    set(index: number, include: boolean) {
      const { path } = files[index]!
      if (include) chosen.add(path)
      else chosen.delete(path)
    },
    all(include: boolean) {
      chosen.clear()
      if (include) for (const file of files) chosen.add(file.path)
    },
    paths() { return [...chosen] },
  }
}

const pageSize = 20

export function formatSaveSize(size: number) {
  if (size < 1024) return size + ' B'
  if (size < 1048576) return (size / 1024).toFixed(1) + ' KiB'
  return (size / 1048576).toFixed(1) + ' MiB'
}

/** Only render one page. Even a whole installation ZIP can be searched
 * without opening the files or building a checkbox for each of them. */
export function createSaveFileList(root: HTMLFieldSetElement, changed: () => void, legend = '选择要恢复的文件') {
  root.innerHTML = `
    <legend></legend>
    <input type="search" aria-label="筛选存档文件" placeholder="按文件名或路径筛选">
    <div class="save-selection-tools">
      <button type="button" data-all>全选</button>
      <button type="button" data-none>清空</button>
      <span role="status"></span>
    </div>
    <div class="save-selection-files"></div>
    <div class="save-selection-tools" data-pages>
      <button type="button" data-prev>上一页</button>
      <button type="button" data-next>下一页</button>
    </div>`
  root.querySelector('legend')!.textContent = legend
  const search = root.querySelector('input')!, status = root.querySelector('span')!,
    files = root.querySelector<HTMLElement>('.save-selection-files')!,
    all = root.querySelector<HTMLButtonElement>('[data-all]')!, none = root.querySelector<HTMLButtonElement>('[data-none]')!,
    pages = root.querySelector<HTMLElement>('[data-pages]')!,
    previous = root.querySelector<HTMLButtonElement>('[data-prev]')!, next = root.querySelector<HTMLButtonElement>('[data-next]')!
  let selection: Selection | undefined, offset = 0, results: Selection['files'] = []

  const render = () => {
    const current = selection
    if (!current) return
    const end = Math.min(offset + pageSize, results.length)
    status.textContent = results.length ? `${offset + 1}–${end} / ${results.length}` : '没有匹配的文件'
    pages.hidden = results.length <= pageSize
    previous.disabled = offset === 0
    next.disabled = end >= results.length
    const rows = document.createDocumentFragment()
    for (const { index, name, size, sourceName } of results.slice(offset, end)) {
      const row = document.createElement('label'), box = document.createElement('input'),
        path = document.createElement('bdi')
      box.type = 'checkbox'
      box.checked = current.has(index)
      box.setAttribute('aria-label', sourceName ?? name)
      box.addEventListener('change', () => {
        if (current !== selection || root.disabled) return
        current.set(index, box.checked)
        changed()
      })
      path.textContent = name
      if (sourceName) {
        const origin = document.createElement('small')
        origin.textContent = '来源 ' + sourceName
        path.append(document.createElement('br'), origin)
      }
      row.append(box, path)
      if (size !== undefined) {
        const bytes = document.createElement('small')
        bytes.textContent = formatSaveSize(size)
        row.append(bytes)
      }
      rows.append(row)
    }
    files.replaceChildren(rows)
    files.scrollTop = 0
  }
  const filter = () => {
    if (!selection) return
    const query = search.value.toLowerCase()
    results = query ? selection.files.filter(file => (file.sourceName ?? file.name).toLowerCase().includes(query)) : selection.files
    offset = 0
    all.textContent = query ? '全选匹配项' : '全选'
    all.disabled = results.length === 0
    render()
  }
  all.onclick = () => {
    if (!selection) return
    if (!search.value) selection.all(true)
    else for (const file of results) selection.set(file.index, true)
    render(); changed()
  }
  none.onclick = () => { selection?.all(false); render(); changed() }
  previous.onclick = () => { offset = Math.max(0, offset - pageSize); render() }
  next.onclick = () => { if (offset + pageSize < results.length) offset += pageSize; render() }
  search.oninput = filter
  return (value?: Selection) => {
    selection = value
    root.hidden = !value
    search.value = ''
    results = []
    files.replaceChildren()
    status.textContent = ''
    if (value) filter()
  }
}
