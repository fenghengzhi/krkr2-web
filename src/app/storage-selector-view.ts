import type {
  StorageSelectorChoice,
  StorageSelectorDirectory,
  StorageSelectorPresentation,
} from '../engine/ports/storage-selector.ts'
import {
  discAddress,
  extractStorageExt,
  extractStorageName,
  extractStoragePath,
  getFullStoragePath,
  nativeDiscPath,
} from '../engine/storage/public-path.ts'
import { storageLookupKey } from '../engine/storage/spelling.ts'

interface SelectorActions {
  browse?(directory: string): Promise<StorageSelectorDirectory | null>
  openFile?(file: File, filterIndex: number): void
  available(): boolean
  choose(value: string): void
  status(value: string): void
}

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return node
}
const filterLimitMessage = '筛选过于复杂，请缩短文件类型模式或直接输入文件名。'

function compileFilter(pattern: string) {
  // Compilation and every filename share one render budget. Greedy globs
  // avoid regex backtracking, but long repeated prefixes still need a bound.
  let remaining = 2_000_000
  const spend = (count = 1) => {
    remaining -= count
    if (remaining < 0) throw new Error(filterLimitMessage)
  }
  spend(pattern.length)
  const patterns = pattern.split(';').flatMap((part) => {
      const glob = part.trim()
      if (!glob) return []
      return [glob === '*' || glob === '*.*' ? null : [...storageLookupKey(glob)]]
    }),
    allFiles = patterns.includes(null)
  return (name: string) => {
    spend()
    if (allFiles) return true
    spend(name.length)
    const characters = [...storageLookupKey(name)]
    return patterns.some((tokens) => {
      spend()
      if (!tokens) return true
      let character = 0,
        token = 0,
        star = -1,
        retry = 0
      while (character < characters.length) {
        spend(3)
        if (tokens[token] === '?' || tokens[token] === characters[character]) {
          character++
          token++
        } else if (tokens[token] === '*') {
          star = token++
          retry = character
        } else if (star >= 0) {
          token = star + 1
          character = ++retry
        } else return false
      }
      while (tokens[token] === '*') {
        spend()
        token++
      }
      return token === tokens.length
    })
  }
}

/** A retained view inside the existing System dialog and its modal lifetime. */
export function createStorageSelectorView(
  id: number,
  presentation: StorageSelectorPresentation,
  actions: SelectorActions,
) {
  const root = element('div'),
    directoryLabel = element('label', '目录'),
    directory = element('select'),
    list = element('div'),
    filenameLabel = element('label', '文件名'),
    input = element('input'),
    filterLabel = element('label', '文件类型'),
    filter = element('select'),
    overwrite = element('div'),
    overwriteText = element('p'),
    overwriteActions = element('div'),
    replace = element('button', '覆盖'),
    back = element('button', '返回')
  let enabled = true, browsing = false, disposed = false, navigation = 0,
    refresh: string | undefined, destination: string | undefined,
    listing: StorageSelectorDirectory = { name: presentation.initialDirectory,
      entries: presentation.entries, directories: presentation.directories },
    pendingOverwrite: StorageSelectorChoice | undefined,
    submitted: StorageSelectorChoice | undefined
  root.className = 'storage-selector'
  directory.id = `storage-selector-directory-${id}`
  directoryLabel.htmlFor = directory.id
  directory.dataset.action = 'directory'
  const directoryOptions = () => {
    directory.replaceChildren()
    for (const name of listing.directories) {
      const option = element('option', name)
      option.value = name
      directory.append(option)
    }
    directory.value = listing.name
  }
  directoryOptions()
  list.className = 'storage-selector-entries'
  list.setAttribute('role', 'group')
  list.setAttribute('aria-label', '目录内容')
  input.id = `storage-selector-name-${id}`
  input.type = 'text'
  input.maxLength = 4096
  input.value = extractStorageName(presentation.name)
  input.autocomplete = 'off'
  input.spellcheck = false
  filenameLabel.htmlFor = input.id
  filter.id = `storage-selector-filter-${id}`
  filterLabel.htmlFor = filter.id
  if (presentation.filters.length) {
    presentation.filters.forEach((item, index) => {
      const option = element('option', `${item.label} (${item.pattern})`)
      option.value = String(index + 1)
      filter.append(option)
    })
    filter.value = String(presentation.filterIndex)
  } else {
    const option = element('option', '全部文件')
    option.value = '0'
    filter.append(option)
  }
  overwrite.className = 'storage-selector-overwrite'
  overwrite.hidden = true
  overwrite.setAttribute('role', 'group')
  overwrite.setAttribute('aria-label', '确认覆盖')
  overwriteActions.className = 'system-dialog-actions'
  replace.type = back.type = 'button'
  replace.dataset.action = 'overwrite'
  back.dataset.action = 'back'
  overwriteActions.append(back, replace)
  overwrite.append(overwriteText, overwriteActions)
  root.append(directoryLabel, directory, list, filenameLabel, input, filterLabel, filter, overwrite)
  const deviceButton = !presentation.save && actions.openFile ? element('button', '从设备打开文件…') : undefined
  let openedFilter: number | undefined, picked: { file: File; filterIndex: number } | undefined
  const releaseDeviceSelection = () => { openedFilter = undefined; picked = undefined }
  const submitDeviceSelection = () => {
    if (!picked || disposed || browsing || refresh || !enabled || !actions.available()) return
    const { file, filterIndex } = picked
    picked = undefined
    actions.openFile?.(file, filterIndex)
  }
  if (deviceButton) {
    const picker = element('input')
    picker.type = 'file'
    picker.hidden = true
    deviceButton.type = 'button'
    deviceButton.title = '选中的文件仅在本次游戏中以只读方式打开'
    deviceButton.addEventListener('click', () => {
      if (disposed || browsing || !enabled || !actions.available()) return
      openedFilter = Number(filter.value)
      const patterns = presentation.filters[openedFilter - 1]?.pattern.split(';').map((part) => part.trim())
      picker.accept = patterns?.every((part) => /^\*\.[a-z0-9._+-]+$/i.test(part))
        ? patterns.map((part) => part.slice(1)).join(',') : ''
      picker.click()
    })
    picker.addEventListener('change', () => {
      const file = picker.files?.[0], index = openedFilter
      openedFilter = undefined
      picker.value = ''
      // The OS picker may return before the running game regains foreground.
      // Retain its one file until this exact dialog can accept input again.
      if (file && index !== undefined && !disposed && !browsing) {
        picked = { file, filterIndex: index }
        submitDeviceSelection()
      }
    })
    picker.addEventListener('cancel', () => { openedFilter = undefined })
    root.append(deviceButton, picker)
  }

  const clearOverwrite = () => {
    pendingOverwrite = undefined
    submitted = undefined
    overwrite.hidden = true
    actions.status('')
  }
  const applyEnabled = () => {
    const disabled = !enabled || browsing || !!refresh || disposed
    root.setAttribute('aria-busy', String(browsing || !!refresh))
    directory.disabled = filter.disabled = replace.disabled = back.disabled = disabled
    if (deviceButton) deviceButton.disabled = disabled
    input.readOnly = disabled
    for (const button of list.querySelectorAll('button')) button.disabled = disabled
  }
  const effectiveName = (name: string) => {
    if (name.endsWith('.')) return name.slice(0, -1)
    return !extractStorageExt(name) && presentation.defaultExtension
      ? name + '.' + presentation.defaultExtension
      : name
  }
  const confirmOverwrite = (choice: StorageSelectorChoice) => {
    pendingOverwrite = { ...choice, overwrite: true }
    overwriteText.textContent = `“${effectiveName(choice.name)}”已经存在。要覆盖此文件吗？`
    overwrite.hidden = false
    actions.status('请确认是否覆盖现有文件。')
    if (actions.available()) replace.focus({ preventScroll: true })
  }
  const refreshDisc = () => {
    if (!refresh || disposed || browsing || !enabled || !actions.available()) return
    const target = refresh
    refresh = undefined
    void navigate(target, true)
  }
  const navigate = async (name: string, replaced = false) => {
    if (disposed || browsing || !enabled || refresh || !actions.available()) { directory.value = listing.name; return }
    clearOverwrite()
    const version = ++navigation
    browsing = true
    destination = name
    applyEnabled()
    actions.status('正在读取目录…')
    try {
      const disc = replaced && discAddress(name)
      // A replacement can omit a subfolder or archive, and an ejected
      // drive has no readable root. Do not show files from its old disc.
      const targets = disc ? new Set([name, 'file://./' + disc.drive.toLowerCase() + '/', 'game://./']) : [name]
      for (const target of targets) {
        let next: StorageSelectorDirectory | null
        try {
          next = actions.browse ? await actions.browse(target)
            : { name: target, entries: presentation.entries, directories: presentation.directories }
        } catch (error) {
          if (disposed || version !== navigation || refresh) return
          if (disc && target !== 'game://./') continue
          throw error
        }
        if (disposed || version !== navigation || refresh) return
        if (!actions.available() || !enabled) {
          if (replaced || !presentation.save) refresh = name
          else actions.status('')
          return
        }
        if (next) {
          listing = next
          directoryOptions()
          actions.status(target === name ? '' : '原光盘目录不可用，已返回 ' + next.name)
          render()
        } else actions.status('目录读取已取消。')
        return
      }
    } catch (reason) {
      if (!disposed && version === navigation)
        actions.status(reason instanceof Error ? reason.message : String(reason))
    } finally {
      if (!disposed && version === navigation) {
        browsing = false
        destination = undefined
        directory.value = listing.name
        applyEnabled()
        if (refresh) refreshDisc()
        else if (!replaced && enabled && actions.available()) input.focus({ preventScroll: true })
      }
    }
  }
  const render = () => {
    list.replaceChildren()
    const current = directory.value,
      pattern = presentation.filters[Number(filter.value) - 1]?.pattern ?? '*'
    for (const name of listing.directories) {
      if (name === current || name === 'game://./') continue
      const path = name.slice(0, -1), disc = discAddress(name)
      const driveRoot = current === 'game://./' && disc?.path === ''
      if (!driveRoot && extractStoragePath(path) !== current) continue
      const button = element(
        'button',
        driveRoot ? `${disc!.drive}: 光盘` : extractStorageName(path) + (name.endsWith('>') ? ' ›（只读）' : '/'),
      )
      button.type = 'button'
      button.className = 'storage-selector-directory'
      button.dataset.directory = name
      button.addEventListener('click', () => { if (list.contains(button)) void navigate(name) })
      list.append(button)
    }
    try {
      const matches = compileFilter(pattern),
        files = document.createDocumentFragment()
      for (const entry of listing.entries) {
        if (extractStoragePath(entry.name) !== current) continue
        const basename = extractStorageName(entry.name)
        if (!matches(basename)) continue
        const button = element('button'),
          label = element('span', basename),
          detail = element('span', `${entry.size} B${entry.archive || entry.readOnly ? ' · 只读' : ''}`)
        button.type = 'button'
        button.className = 'storage-selector-file'
        button.dataset.entryName = entry.name
        button.setAttribute('aria-label', basename)
        detail.className = 'storage-selector-detail'
        button.append(label, detail)
        button.addEventListener('click', () => {
          if (!list.contains(button) || disposed || browsing || refresh || !enabled || !actions.available()) return
          clearOverwrite()
          input.value = basename
          input.focus({ preventScroll: true })
          input.select()
        })
        button.addEventListener('dblclick', (event) => {
          if (event.button !== 0 || !list.contains(button) || disposed || browsing || refresh || !enabled || !actions.available()) return
          event.preventDefault()
          // The common file dialog activates a file on double-click. Use
          // exactly the normal confirmation path: Save still asks before
          // replacing a file, and the engine rechecks the live namespace.
          input.value = basename
          const value = selection()
          if (value !== undefined) actions.choose(value)
        })
        files.append(button)
      }
      // Do not expose an incomplete subset when the filter budget is spent.
      list.append(files)
    } catch (reason) {
      if (!(reason instanceof Error) || reason.message !== filterLimitMessage) throw reason
      list.append(element('p', filterLimitMessage))
      actions.status(filterLimitMessage)
    }
    if (!list.childElementCount) {
      const empty = element('p', '此目录没有符合类型的文件。')
      empty.className = 'storage-selector-empty'
      list.append(empty)
    }
    applyEnabled()
  }
  directory.addEventListener('change', () => {
    void navigate(directory.value)
  })
  filter.addEventListener('change', () => {
    if (!actions.available()) return
    clearOverwrite()
    render()
  })
  input.addEventListener('input', clearOverwrite)
  replace.addEventListener('click', () => {
    if (!actions.available() || !pendingOverwrite) return
    submitted = pendingOverwrite
    actions.choose(JSON.stringify(pendingOverwrite))
  })
  const cancelOverwrite = (): boolean => {
    if (!pendingOverwrite || !actions.available()) return false
    clearOverwrite()
    input.focus({ preventScroll: true })
    return true
  }
  back.addEventListener('click', cancelOverwrite)
  const selection = (): string | undefined => {
    if (disposed || browsing || refresh || !enabled || !actions.available()) return undefined
    try {
      const raw = input.value.replaceAll('\\', '/')
      if (!raw) throw new Error('请输入文件名。')
      if (raw.length > 4096) throw new Error('文件路径不能超过 4096 个字符。')
      const disc = nativeDiscPath(raw) ?? (discAddress(raw) ? raw : undefined)
      if (disc && presentation.save) throw new Error('光盘为只读，请选择存档目录。')
      if (!disc && /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^game:\/\/\.\//i.test(raw))
        throw new Error('请选择当前游戏中的文件。')
      if (raw.startsWith('/')) throw new Error('请选择当前游戏中的文件。')
      const name = getFullStoragePath(disc ?? (/^game:\/\/\.\//i.test(raw) ? raw : directory.value + raw))
      if (name.endsWith('/') || name.endsWith('>')) throw new Error('请选择文件，而不是目录。')
      // Keep the unextended name on the wire. The engine applies the rule
      // exactly once, including a trailing dot that suppresses the default.
      const choice: StorageSelectorChoice = {
        name,
        filterIndex: Number(filter.value),
        overwrite: false,
      }
      // This is only the presentation snapshot. The engine repeats existence,
      // ambiguity, archive and collision checks against the current storage.
      const selectedName = storageLookupKey(effectiveName(name))
      if (presentation.save && listing.entries.some(entry => storageLookupKey(entry.name) === selectedName)) {
        confirmOverwrite(choice)
        return undefined
      }
      clearOverwrite()
      submitted = choice
      return JSON.stringify(choice)
    } catch (reason) {
      clearOverwrite()
      actions.status(reason instanceof Error ? reason.message : String(reason))
      return undefined
    }
  }
  render()

  return {
    element: root,
    input,
    releaseDeviceSelection,
    discChanged(drive: string) {
      if (disposed || presentation.save) return
      const target = destination ?? listing.name
      const affected = discAddress(listing.name)?.drive === drive
      if (!affected && target !== 'game://./' && discAddress(target)?.drive !== drive) return
      releaseDeviceSelection()
      clearOverwrite()
      if (affected) {
        input.value = ''
        listing = { name: listing.name, entries: [], directories: ['game://./', listing.name] }
        directoryOptions()
        list.replaceChildren()
      }
      // The Worker serializes directory reads. A change during navigation
      // supersedes the result, then uses the same live dialog for a new read.
      refresh = target
      applyEnabled()
    },
    dispose() { disposed = true; navigation++; browsing = false; releaseDeviceSelection() },
    enabled(value: boolean) {
      enabled = value
      applyEnabled()
      if (enabled && refresh) queueMicrotask(refreshDisc)
      else if (enabled) submitDeviceSelection()
    },
    rejected(reason: unknown): boolean {
      const message = reason instanceof Error ? reason.message : String(reason)
      if (message !== '文件已存在，请确认覆盖。' || !submitted) return false
      // A Timer may have created the chosen file after this snapshot opened.
      // A fresh, explicit click still owns permission to overwrite that file.
      confirmOverwrite(submitted)
      return true
    },
    cancelOverwrite,
    selection,
  }
}
