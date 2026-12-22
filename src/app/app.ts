import { createGamePads } from './game-pads.ts'
import { createConsoleProgress } from './console-progress.ts'
import { attachGameFileDrop, gameDirectoryPicker } from './game-file-drop.ts'
import { createPlayer } from '../player/create-player.ts'
import { demoFiles } from './demo.ts'
import { isNativeSaveZipSelection, readNativeSaves } from '../player/native-saves.ts'
import { isZipName } from '../formats/archive-names.ts'
import { legacyNameEncoding, legacyNameEncodings } from '../formats/text/legacy-names.ts'
import { zipNameEncoding, zipNameEncodings, type ZipNameEncoding } from '../formats/zip/names.ts'
import { scriptEncoding, scriptEncodings } from '../engine/script/text-encoding.ts'
import { decodeBackup } from '../player/save-backup.ts'
import type { BackendPreference, GameInput, LauncherConfig, LocalGameFile } from '../protocol/session.ts'
import type { SessionSnapshot } from '../engine/session.ts'
import type { DebugPanel, DebugVisibility } from '../engine/diagnostics/panels.ts'
import { createGameMenus } from './game-menus.ts'
import { createGameWindows, type GameWindows } from './game-windows.ts'
import type { WindowPresentation } from '../engine/scene/window.ts'
import type { MenuSnapshot } from '../engine/scene/menus.ts'
import { createGameFonts } from './game-fonts.ts'
import { createGameDialogs } from './game-dialogs.ts'
import { createGameClipboard } from './game-clipboard.ts'
import { createGameHelp } from './game-help.ts'
import type { FontDescriptor } from '../engine/ports/fonts.ts'
import { createGameLibrary } from './game-library.ts'
import { createCddaSettings, parseCddaSettings, textEncodingLabels } from './cdda-settings.ts'
import { createLiveDiscControls } from './live-disc.ts'
import type { CddaDisc } from '../engine/ports/cdda.ts'
import { createSaveTransfer } from './save-transfer.ts'
import { createSaveExport, saveStatusText } from './save-export.ts'
import { createSavePicker } from './save-picker.ts'
import { createNativeSaveZipPicker } from './native-save-zip.ts'
import { createNativeSaveDrop } from './native-save-drop.ts'
import { createOfflinePanel } from './offline.ts'
import { createRemoteCacheControls } from './remote-cache.ts'
import { remoteUrl } from '../backends/files/http-range.ts'
import { normalizePath } from '../engine/storage/resolver.ts'
import { copyProjectSelection, type ProjectSelection } from '../engine/storage/project.ts'
import { DistributionChoiceError } from '../engine/storage/distribution-path.ts'
import { setText } from './dom.ts'
import {
  backgroundPreferenceKey,
  readPauseWhenHidden,
  writePauseWhenHidden,
} from './preferences.ts'

export function mountApp(root: HTMLDivElement): void {
  root.innerHTML = `
    <header><a class="brand" href="./"><span class="brand-mark">K</span> krkr2<span class="muted">/web</span></a><span class="edition">ENGINE PREVIEW <span class="dot"></span></span></header>
    <main>
      <section class="intro"><div><p class="eyebrow">KIRIKIRI, IN THE BROWSER</p><h1>让故事，在这里继续。</h1><p class="subtitle">载入脚本与资源，开启浏览器中的吉里吉里。</p></div><span class="local-tag">本地文件 / 远程链接 · 浏览器内运行</span></section>
      <div class="workspace">
        <section class="stage-panel" aria-label="游戏画面">
          <div class="stage-bar"><span id="game-title">尚未载入游戏</span><span id="status" role="status">待机</span></div>
          <div class="stage" id="stage"><div class="empty"><div class="empty-glyph">✦</div><h2>一个新的开场</h2><p>运行示例，或选择包含 startup.tjs 的文件集合。</p><button class="primary" id="demo">运行示例 <span>↗</span></button></div></div>
          <div class="debug-access" aria-label="调试面板"><button id="toggle-console" aria-controls="debug-console" aria-expanded="true">运行记录</button><button id="toggle-controller" aria-controls="debug-controller" aria-expanded="true">调试控制</button></div>
          <div class="transport" id="debug-controller"><span id="runtime-info">准备好后，点击画面与脚本交互</span><div><button id="retry-graphics" hidden>重试显示</button><button id="pause" disabled>暂停</button><button id="restart" disabled>重新开始</button><button id="stop" disabled>停止</button></div></div>
        </section>
        <aside>
          <section class="card" id="game-file-import"><p class="eyebrow">01 / GAME FILES</p><h2>载入你的文件</h2><p>可把游戏文件或文件夹拖到这里，也可用下方按钮选择。支持裸文件、未加密 XP3、内嵌 XP3 的 EXE 和 ZIP。存档和散装文件优先；补丁包的顺序由游戏脚本决定。</p><p id="game-drop-status" class="muted" role="status"></p><button class="file-button" id="choose-files">选择文件 <span>＋</span></button><button class="file-button secondary" id="choose-folder">选择文件夹 <span>↗</span></button><input id="files" type="file" multiple hidden><input id="folder" type="file" webkitdirectory multiple hidden><form id="remote-form">
            <label for="remote-kind">远程来源</label><select id="remote-kind"><option value="file">单个游戏文件</option><option value="manifest">游戏目录清单（JSON）</option></select>
            <label for="remote-url">远程文件链接</label><input id="remote-url" type="url" placeholder="https://…/game.xp3" required autocomplete="off" spellcheck="false">
            <div id="remote-name-fields"><label for="remote-name">文件名（可选）</label><input id="remote-name" placeholder="使用链接中的文件名" spellcheck="false"></div>
            <div class="remote-cache-controls">
              <label class="background-setting"><input id="remote-cache" type="checkbox" autocomplete="off" aria-describedby="remote-cache-note">缓存远程游戏分块</label>
              <button type="button" id="clear-remote-cache">清空远程缓存</button>
            </div>
            <p id="remote-cache-note" class="muted background-note">在此浏览器明文保留最多 128 MiB。下次勾选后可复用，仍须联网确认版本。</p>
            <p id="remote-cache-status" class="muted" role="status"></p>
            <button class="file-button secondary" id="load-url" type="submit">载入链接 <span>↗</span></button></form><label for="entry">启动脚本</label><input id="entry" value="startup.tjs" spellcheck="false"><label for="backend">执行后端</label><select id="backend"><option value="auto">自动选择</option><option value="jspi">JSPI</option><option value="asyncify">Asyncify</option></select><label class="background-setting"><input id="script-debug" type="checkbox">脚本调试</label><p class="muted background-note">下次启动时记录调用栈，用于定位脚本错误。</p><label class="background-setting"><input id="pause-background" type="checkbox" checked>切到后台时暂停</label><p class="muted background-note">关闭后可在后台继续运行；浏览器冻结页面时仍会暂停。</p></section>
          <section class="card support"><p class="eyebrow">CURRENT BUILD</p><h2>基础运行时已接通</h2><p>TJS、KAG 解析、菜单、基础图层、计时器与存档文件。</p><p class="muted">完整 KAG 画面与音视频仍在实现中，暂不支持完整商业游戏。</p></section>
          <section class="card"><p class="eyebrow">AUDIO</p><h2>声音</h2>
            <div class="sound-controls">
              <p id="sound-status" role="status">载入游戏后开启声音。</p>
              <button class="file-button" id="sound-enable" disabled hidden>开启声音</button>
              <button class="file-button secondary" id="sound-toggle" disabled>静音</button>
            </div>
            <meter id="sound-level" min="0" max="1" value="0" aria-label="声音电平"></meter>
          </section>
          <section class="card"><p class="eyebrow">SAVE FILES</p><h2>存档与备份</h2><p id="save-status">游戏存档保存在此浏览器，可导出备份。</p><label for="save-format">存档格式</label><select id="save-format"><option value="backup">浏览器备份（JSON）</option><option value="native">原版游戏存档</option></select><p class="muted" id="native-save-hint" hidden>暂停游戏后可选择文件、存档目录或 ZIP。ZIP 内的文件会放入当前游戏的存档目录，同名文件将被覆盖。导出的 ZIP 包含游戏在此浏览器写入或导入的存档。</p><div id="save-export"></div><button class="file-button secondary" id="import-saves" disabled>导入存档 <span>↑</span></button><input id="save-file" type="file" accept="application/json,.json" hidden><input id="native-save-files" type="file" multiple hidden><div id="native-folder-control" hidden><button type="button" class="file-button secondary" id="choose-native-save-folder" disabled>导入存档目录</button></div><div id="native-save-zip-picker"></div><input id="native-save-folder" type="file" webkitdirectory multiple hidden><div id="version-save-transfer"></div></section>
        </aside>
      </div>
      <section class="card library-panel" id="library-panel"></section><section class="console-panel" id="debug-console"><div class="console-heading"><h2>运行记录</h2><span id="console-wait" role="status" hidden></span><div><button id="clear-log">清空</button><button id="hide-console" aria-label="隐藏运行记录">隐藏</button></div></div><div class="logs" id="logs" role="log" aria-live="polite"><p class="muted">等待会话启动…</p></div><form id="console"><span>›</span><input id="expression" aria-label="TJS 表达式" placeholder="输入 TJS 表达式，例如 6 * 7" autocomplete="off" spellcheck="false"><button id="evaluate" disabled>执行</button></form></section>
      <section class="card offline-panel" id="offline-panel"></section><footer><span>krkr2-web / a web-native runtime</span><span>TypeScript · WebAssembly · WebGL2 / Canvas 2D</span></footer>
    </main>`
  const el = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!
  const remoteCache = createRemoteCacheControls(el('remote-form'))
  const nativeSaveCard = el('native-save-hint').closest('section')!
  nativeSaveCard.id = 'save-file-import'
  el('native-save-hint').append(' 可拖入存档文件、单个 savedata 目录或 ZIP。分卷 ZIP 请用“导入存档”一次选中全部分卷，或一起拖到这里。只恢复部分文件时，请用“从 ZIP 中选择存档目录”或拖入 ZIP，选好目录后点击“挑选存档文件”。')
  const nativeSaveDropStatus = document.createElement('p')
  nativeSaveDropStatus.id = 'native-save-drop-status'
  nativeSaveDropStatus.className = 'muted'
  nativeSaveDropStatus.setAttribute('role', 'status')
  el('native-save-hint').after(nativeSaveDropStatus)
  const projectControls = document.createElement('div')
  projectControls.innerHTML = `<label for="project-mode">游戏位置</label><select id="project-mode"><option value="collection">文件集合（兼容已有导入）</option><option value="auto">自动识别游戏目录、ZIP 或光盘</option><option value="root">指定游戏目录或包</option></select><div id="project-directory-fields" hidden><label for="project-exe-directory">程序所在目录</label><input id="project-exe-directory" value="" placeholder="留空表示导入根目录" spellcheck="false"><label for="project-executable">游戏程序名或发行包（可选）</label><input id="project-executable" placeholder="例如 Novel.xp3 或 Release.zip&gt;Story/Main.xp3" spellcheck="false"><div id="project-root-field" hidden><label for="project-root">游戏目录或包内根目录</label><input id="project-root" value="" placeholder="例如 data.xp3&gt; 或 Game.zip&gt;Release/Novel.xp3&gt;" spellcheck="false"></div></div><p class="muted" id="project-status" role="status">可从游戏目录、XP3、ZIP、自解压 ZIP 或光盘镜像启动。支持 ISO 9660、Joliet 和 UDF 游戏光盘，可直接选择 ISO、UDF、Nero NRG 镜像或单数据轨的 BIN、IMG 文件。ZIP 内含光盘或另一层游戏 ZIP 时请选择自动识别。如果有多个版本，可在“游戏程序名或发行包”中填写“合集.zip&gt;正式版.zip”。CUE 需要配套轨道文件，CloneCD 光盘请选择 CCD 和同名 IMG。</p>`
  root.querySelector('label[for="entry"]')!.before(projectControls)
  const zipRetry = document.createElement('div')
  zipRetry.hidden = true
  zipRetry.innerHTML = `<p class="muted" role="status">文件集合中未找到 startup.tjs。可在这个 ZIP 的子目录、XP3 或游戏程序中查找入口。</p>
    <button type="button" id="retry-zip-project" class="file-button">自动识别并重试</button>`
  el('game-drop-status').after(zipRetry)
  const choices = document.createElement('div')
  choices.id = 'distribution-choices'
  zipRetry.after(choices)
  const configChoice = document.createElement('div')
  configChoice.hidden = true
  configChoice.innerHTML = `<p class="muted" role="status" id="launcher-note"></p>
    <label for="launcher-config">游戏启动配置</label>
    <select id="launcher-config" aria-describedby="launcher-note launcher-path"></select>
    <p id="launcher-path" dir="auto" hidden></p>
    <button type="button" class="file-button" id="launch-config">按所选配置重新启动</button>`
  choices.after(configChoice)
  const launcherList = el<HTMLSelectElement>('launcher-config'), launchConfig = el<HTMLButtonElement>('launch-config')
  let choiceVersion = 0
  const clearChoices = () => {
    choiceVersion++
    choices.replaceChildren()
    configChoice.hidden = true
    launcherList.replaceChildren()
    setText(el('launcher-path'), '')
    launchConfig.onclick = null
  }
  projectControls.addEventListener('input', clearChoices)
  el('entry').addEventListener('input', clearChoices)
  el('project-directory-fields').insertAdjacentHTML('beforeend',
    `<p class="muted">合集最多支持四层 ZIP。选择版本时，用 &gt; 逐层分隔，例如 Box.zip&gt;Games.zip&gt;Story.zip。</p>
    <label for="project-patches">外置 XP3 补丁（可选）</label><textarea id="project-patches" rows="2" spellcheck="false" placeholder="例如 patch.xp3 或 Update.zip&gt;中文/patch2.xp3"></textarea><p class="muted">与本体一起导入，每行填写一个路径。填 Update.zip 可选中该包里按原版命名的补丁，内层补丁包需单独指定。所选补丁优先于游戏程序目录里的同名文件。换盘后，点“恢复启动时的光盘”可重新启用补丁。</p>`)
  const discNameLabels = { ...textEncodingLabels, cp437: '美式 DOS（CP437）',
    cp850: '西欧 DOS（CP850）', cp866: '西里尔 DOS（CP866）' }
  const zipLabels: Record<ZipNameEncoding, string> = { ...discNameLabels, cp437: 'ZIP 默认（CP437）' }
  const zipOptions = zipNameEncodings.map((name) => `<option value="${name}">${zipLabels[name]}</option>`).join('')
  projectControls.insertAdjacentHTML('beforeend', `<label for="zip-encoding">未标记的 ZIP 文件名编码</label><select id="zip-encoding">${zipOptions}</select>`)
  const discNameOptions = legacyNameEncodings.map((name) => `<option value="${name}">${discNameLabels[name]}</option>`).join('')
  projectControls.insertAdjacentHTML('beforeend', `<label for="disc-name-encoding">ISO 主目录文件名与卷标编码</label><select id="disc-name-encoding">${discNameOptions}</select>`)
  const scriptOptions = scriptEncodings.map((name) => `<option value="${name}">${textEncodingLabels[name]}</option>`).join('')
  projectControls.insertAdjacentHTML('beforeend', `<label for="script-encoding">无 BOM 的脚本与剧情编码</label><select id="script-encoding">${scriptOptions}</select>`)
  projectControls.insertAdjacentHTML('beforeend', `<label for="registry-file">游戏注册表文件（可选）</label><input id="registry-file" placeholder="例如 Game/settings.reg 或 data.xp3&gt;settings.reg" spellcheck="false"><p class="muted">填写已导入游戏中的文件路径。留空不读取注册表文件。</p>`)
  const discSettings = createCddaSettings('游戏光盘映射（可选）', 'cdda-discs')
  projectControls.append(discSettings.element)
  let gameDialogs: ReturnType<typeof createGameDialogs> | undefined
  const liveDisc = createLiveDiscControls(projectControls, (busy, drive) => gameDialogs?.discActivity(busy, drive))
  el('native-save-hint').insertAdjacentHTML('afterend', `<div id="native-zip-options" hidden><label for="native-zip-encoding">存档 ZIP 文件名编码</label><select id="native-zip-encoding"><option value="">沿用当前游戏</option>${zipOptions}</select></div>`)
  const projectSelection = (): ProjectSelection => {
    const mode = el<HTMLSelectElement>('project-mode').value,
      encodings = {
        zipEncoding: zipNameEncoding(el<HTMLSelectElement>('zip-encoding').value),
        scriptEncoding: scriptEncoding(el<HTMLSelectElement>('script-encoding').value),
        discNameEncoding: legacyNameEncoding(el<HTMLSelectElement>('disc-name-encoding').value, '光盘文件名'),
        cueEncoding: scriptEncoding(discSettings.encoding.value, ' CUE '),
        registryFile: el<HTMLInputElement>('registry-file').value.trim() || undefined,
      },
      executableDirectory = el<HTMLInputElement>('project-exe-directory').value.trim(),
      executable = el<HTMLInputElement>('project-executable').value.trim() || undefined,
      externalPatches = el<HTMLTextAreaElement>('project-patches').value.split(/\r?\n/).map(path => path.trim()).filter(Boolean)
    return copyProjectSelection(mode === 'root'
      ? { mode, directory: el<HTMLInputElement>('project-root').value.trim(), executableDirectory, executable, externalPatches, ...encodings }
      : mode === 'auto' ? { mode, executableDirectory, executable, externalPatches, ...encodings } : { mode: 'collection', ...encodings })
  }
  const updateProjectControls = () => {
    zipRetry.hidden = true
    clearChoices()
    const mode = el<HTMLSelectElement>('project-mode').value
    el('project-directory-fields').hidden = mode === 'collection'
    el('project-root-field').hidden = mode !== 'root'
    el<HTMLInputElement>('project-exe-directory').placeholder = mode === 'auto' ? '留空自动查找游戏' : '留空表示导入根目录'
  }
  el('project-mode').addEventListener('change', updateProjectControls)
  el('entry').addEventListener('input', () => { zipRetry.hidden = true })
  el('remote-kind').addEventListener('change', () => {
    const manifest = el<HTMLSelectElement>('remote-kind').value === 'manifest'
    root.querySelector('label[for="remote-url"]')!.textContent = manifest ? '游戏目录清单链接' : '远程文件链接'
    el<HTMLInputElement>('remote-url').placeholder = manifest ? 'https://…/game.json' : 'https://…/game.xp3'
    el('remote-name-fields').hidden = manifest
    if (manifest && el<HTMLSelectElement>('project-mode').value === 'collection') {
      el<HTMLSelectElement>('project-mode').value = 'auto'
      updateProjectControls()
    }
  })
  type Player = ReturnType<typeof createPlayer>
  const consoleProgress = createConsoleProgress(el('console-wait'))
  let player: Player | undefined
  let currentLaunch: { entry: string; backend: BackendPreference; directories?: readonly string[] } | undefined
  let saveJob: Player | undefined
  const saveStatus = el('save-status'), idleSaveStatus = saveStatus.textContent ?? ''
  let saveImportOwner: Player | undefined, saveImportRevision = 0
  const savePicker = createSavePicker()
  let pauseRequest: symbol | undefined
  let lastFiles: GameInput | undefined
  let snapshot: SessionSnapshot | undefined
  let currentCddaDiscs: readonly CddaDisc[] | undefined
  let debugVisibility: DebugVisibility = { console: true, controller: true }
  const acceptSnapshot = (next: SessionSnapshot) => {
    if (!snapshot || next.revision >= snapshot.revision) snapshot = next
  }
  let generation = 0
  let busy = false
  let stopping: Promise<void> | undefined
  let stopRequested = false
  let interrupted = false
  let library: ReturnType<typeof createGameLibrary> | undefined
  let saveExport: ReturnType<typeof createSaveExport> | undefined
  let versionSaves: ReturnType<typeof createSaveTransfer> | undefined
  let zipSaves: ReturnType<typeof createNativeSaveZipPicker> | undefined
  let offline: ReturnType<typeof createOfflinePanel> | undefined
  let gameFileDrop: ReturnType<typeof attachGameFileDrop> | undefined
  let nativeSaveDrop: ReturnType<typeof createNativeSaveDrop> | undefined
  const log = (text: string, error = false) => {
    const line = document.createElement('p')
    line.className = error ? 'error' : ''
    const time = document.createElement('time')
    time.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false })
    const message = document.createElement('span')
    message.textContent = text
    line.append(time, message)
    const logs = el('logs')
    logs.querySelector('p.muted')?.remove()
    logs.append(line)
    while (logs.children.length > 200) logs.firstElementChild?.remove()
    logs.scrollTop = logs.scrollHeight
  }
  const background = el<HTMLInputElement>('pause-background')
  background.checked = readPauseWhenHidden()
  background.addEventListener('change', () => {
    player?.setPauseWhenHidden(background.checked)
    if (!writePauseWhenHidden(background.checked)) log('本次后台设置已应用，浏览器未能保存该偏好。')
  })
  window.addEventListener('storage', (event) => {
    if (event.key !== backgroundPreferenceKey && event.key !== null) return
    background.checked = readPauseWhenHidden()
    player?.setPauseWhenHidden(background.checked)
  })
  const report = (error: unknown) =>
    log(error instanceof Error ? error.message : String(error), true)
  const menuViews = new Map<number, MenuSnapshot>()
  const windowViews = new Map<number, WindowPresentation>()
  const gameMenus = new Map<number, ReturnType<typeof createGameMenus>>()
  let fontSelecting = false
  let systemDialogSelecting = false
  let gameClipboard: ReturnType<typeof createGameClipboard> | undefined
  let gameHelp: ReturnType<typeof createGameHelp> | undefined
  let clipboardSelecting = false
  const clearMenus = () => {
    for (const menus of gameMenus.values()) menus.dispose()
    gameMenus.clear()
    menuViews.clear()
    windowViews.clear()
    fontSelecting = false
    systemDialogSelecting = false
  }
  const updateMenus = () => {
    for (const [id, menus] of gameMenus) {
      const view = windowViews.get(id)?.view
      menus.modal(fontSelecting || systemDialogSelecting || !!view?.blocked)
      menus.state(
        snapshot?.state === 'running' && snapshot.activity.state === 'visible' && !!view?.visible,
        view?.width,
        view?.height,
        snapshot?.eventDisabled,
      )
    }
  }
  let systemFonts: FontDescriptor[] = []
  const gameFonts = createGameFonts({
    choose: (id, face) =>
      clipboardSelecting || stopRequested ? undefined : player?.session.selectFont(id, face),
    preview: (id, face, kind) => player?.session.previewFont(id, face, kind),
    system: (fonts) => {
      systemFonts = fonts
      return player?.session.setSystemFonts(fonts)
    },
    stop: async () => {
      await stop()
    },
  })
  const update = () => {
    liveDisc.state(player?.session, snapshot?.state === 'running' && !stopRequested && !stopping)
    gameDialogs?.state(
      snapshot?.state === 'running' &&
        snapshot.activity.state === 'visible' &&
        !fontSelecting &&
        !clipboardSelecting &&
        !stopRequested,
    )
    gameFonts.state(!clipboardSelecting && !stopRequested)
    // A failed startup retains its diagnostic snapshot after retiring the
    // Player. The page then owns the panels, so the frozen snapshot must not
    // undo the user's attempt to reopen the failure log.
    if (snapshot && player) debugVisibility = snapshot.debug
    for (const panel of ['console', 'controller'] as const) {
      const target = el('debug-' + panel),
        toggle = el('toggle-' + panel)
      if (!debugVisibility[panel] && target.contains(document.activeElement)) toggle.focus()
      target.hidden = !debugVisibility[panel]
      toggle.setAttribute('aria-expanded', String(debugVisibility[panel]))
    }
    library?.update()
    offline?.update()
    const labels = {
      initializing: '初始化',
      ready: '就绪',
      running: '运行中',
      paused: '已暂停',
      stopping: '停止中',
      stopped: '已停止',
      failed: '运行失败',
    }
    const graphics = snapshot?.graphics.state
    el('status').textContent =
      snapshot?.state === 'paused' && graphics !== 'ready'
        ? graphics === 'failed'
          ? '画面恢复失败'
          : '等待画面恢复'
        : snapshot?.state === 'paused' && snapshot.activity.state !== 'visible'
          ? snapshot.activity.state === 'frozen'
            ? '页面已冻结'
            : '后台已暂停'
          : snapshot?.state === 'running' && snapshot.eventDisabled
            ? '事件已停止'
            : snapshot
              ? labels[snapshot.state]
              : busy
                ? '正在载入'
                : '待机'
    el('stage').dataset.graphics = graphics ?? 'ready'
    el('stage').dataset.activity = snapshot?.activity.state ?? 'visible'
    el<HTMLButtonElement>('retry-graphics').hidden = graphics !== 'failed'
    el<HTMLButtonElement>('retry-graphics').disabled =
      !snapshot || ['failed', 'stopping', 'stopped'].includes(snapshot.state)
    updateMenus()
    el<HTMLButtonElement>('pause').disabled =
      !snapshot || !['running', 'paused'].includes(snapshot.state) || !!pauseRequest || stopRequested
    setText(
      el('pause'),
      snapshot?.userPaused ? '继续' : snapshot?.state === 'paused' ? '保持暂停' : '暂停',
    )
    el<HTMLButtonElement>('stop').disabled = !player
    el<HTMLButtonElement>('restart').disabled = busy || !lastFiles
    el<HTMLButtonElement>('retry-zip-project').disabled = busy || !lastFiles
    launchConfig.disabled = !!configChoice.hidden || busy || !lastFiles || !!saveJob || !launcherList.value
    el<HTMLButtonElement>('evaluate').disabled =
      busy || !snapshot || !['ready', 'running'].includes(snapshot.state)
    const nativeSaves = el<HTMLSelectElement>('save-format').value === 'native'
    const savesBusy = !player || busy || saveJob === player
    const savesPaused = snapshot?.state === 'paused' && !stopRequested && !pauseRequest
    const importOwner = savesPaused ? player : undefined
    if (saveImportOwner !== importOwner) {
      savePicker.invalidate()
      saveImportOwner = importOwner
      saveImportRevision++
    }
    versionSaves?.update(player?.session, savesPaused, savesBusy)
    zipSaves?.update(savesPaused ? player?.session : undefined, savesBusy, nativeSaves)
    nativeSaveDrop?.update(nativeSaves && savesPaused ? player?.session : undefined, savesBusy)
    el('native-folder-control').hidden = !nativeSaves
    el('native-save-hint').hidden = !nativeSaves
    nativeSaveDropStatus.hidden = !nativeSaves && !nativeSaveDropStatus.textContent
    el('native-zip-options').hidden = !nativeSaves
    saveExport?.update(player?.session, savesBusy, nativeSaves)
    el<HTMLButtonElement>('import-saves').disabled = savesBusy || !savesPaused
    el<HTMLButtonElement>('choose-native-save-folder').disabled = savesBusy || !savesPaused
    setText(saveStatus, player && snapshot ? saveStatusText(snapshot) : interrupted
      ? '游戏意外中断，未保存的进度可能丢失。点击“重新开始”后可尝试读档。' : idleSaveStatus)
    for (const id of ['choose-files', 'choose-folder', 'load-url', 'remote-kind', 'remote-url', 'remote-name'])
      el<HTMLInputElement>(id).disabled = busy
    remoteCache.setBusy(busy)
    if (snapshot) {
      el('game-title').textContent = snapshot.title
      el('runtime-info').textContent = snapshot.backend === 'failed' ? '脚本虚拟机故障，无法读取内存用量' :
        `${snapshot.backend.toUpperCase()} · ${snapshot.resources} 个资源 · ${snapshot.layers} 个图层 · ${(snapshot.memoryBytes / 1048576).toFixed(1)} MB VM`
    }
  }
  const setDebugVisibility = async (panel: DebugPanel, visible: boolean) => {
    const current = generation,
      instance = player
    // Pointer clicks do not focus buttons on every browser. Move focus as part
    // of this user action, before a delayed reply can outlive a later focus move.
    if (!visible) el('toggle-' + panel).focus()
    if (snapshot && instance) {
      const next = await instance.session.setDebugVisibility(panel, visible)
      if (current !== generation || player !== instance) return
      acceptSnapshot(next)
    } else debugVisibility = { ...debugVisibility, [panel]: visible }
    update()
  }
  for (const panel of ['console', 'controller'] as const)
    el('toggle-' + panel).addEventListener('click', () => {
      void setDebugVisibility(panel, !debugVisibility[panel]).catch(report)
    })
  el('hide-console').addEventListener('click', () => {
    void setDebugVisibility('console', false).catch(report)
  })
  const stop = (): Promise<void> => {
    consoleProgress.reset()
    gameFileDrop?.cancel()
    nativeSaveDrop?.cancel()
    if (stopping) return stopping
    const previous = player,
      previousClipboard = gameClipboard,
      previousHelp = gameHelp,
      cleanupErrors: unknown[] = []
    stopRequested = true
    pauseRequest = undefined
    gameClipboard = undefined
    gameHelp = undefined
    clipboardSelecting = false
    try {
      previousClipboard?.dispose()
    } catch (error) {
      // A presentation failure must not prevent canceling the Worker which
      // is still waiting for that presentation's clipboard response.
      cleanupErrors.push(error)
    }
    try {
      previousHelp?.dispose()
    } catch (error) {
      cleanupErrors.push(error)
    }
    busy = true
    update()
    stopping = (async () => {
      try {
        try {
          await previous?.stop()
        } catch (error) {
          cleanupErrors.push(error)
        }
        if (cleanupErrors.length === 1) throw cleanupErrors[0]
        if (cleanupErrors.length)
          throw new AggregateError(cleanupErrors, 'Game host cleanup failed')
        generation++
        player = undefined
        snapshot = undefined
        clearMenus()
        gameFonts.close()
        gameDialogs?.dispose()
        gameDialogs = undefined
      } catch (error) {
        if (previous?.session.isDisposed) {
          generation++
          player = undefined
          snapshot = undefined
          clearMenus()
          gameFonts.close()
          gameDialogs?.dispose()
          gameDialogs = undefined
        } else if (previous) acceptSnapshot(await previous.session.inspect())
        throw error
      } finally {
        busy = false
        stopRequested = false
        update()
      }
    })().finally(() => {
      stopping = undefined
    })
    return stopping
  }
  const describeLauncher = () => {
    const path = el('launcher-path')
    path.hidden = !launcherList.value
    setText(path, launcherList.value)
  }
  launcherList.addEventListener('change', () => { describeLauncher(); update() })
  const offerLauncherConfigs = (files: GameInput, selected: ProjectSelection, version: number, pairs: readonly LauncherConfig[]) => {
    if (version !== choiceVersion || choices.childElementCount || !zipRetry.hidden ||
        selected.mode !== el<HTMLSelectElement>('project-mode').value || !pairs.length) return
    // Only the user can switch a collection to a project. Existing saves
    // stay in the original namespace, including on a failed first launch.
    const collection = selected.mode === 'collection'
    let note = collection
      ? '文件集合未读取启动配置。重新启动后将使用项目存档。切回文件集合可读取原存档。'
      : '发现多个程序。请选择游戏对应的启动配置。'
    if (collection && el<HTMLTextAreaElement>('project-patches').value.trim())
      note += '重新启动时也会应用已填写的外置补丁。'
    setText(el('launcher-note'), note)
    if (pairs.length > 1) launcherList.add(new Option('请选择配置文件', ''))
    // Keep the distinguishing filename visible on narrow screens. Show
    // the full program path below the control, including any ZIP wrappers.
    const options = document.createDocumentFragment()
    for (const { executable, config } of pairs) {
      const base = config.slice(Math.max(config.lastIndexOf('/'), config.lastIndexOf('>')) + 1)
      const option = new Option(collection && base !== config ? `${base}（${config}）` : base, executable)
      option.title = config
      options.append(option)
    }
    launcherList.append(options)
    describeLauncher()
    configChoice.hidden = false
    launchConfig.onclick = () => {
      if (busy || saveJob || version !== choiceVersion || files !== lastFiles ||
          !pairs.some(pair => pair.executable === launcherList.value)) return
      el<HTMLSelectElement>('project-mode').value = 'auto'
      // The selected name includes its directory relative to the import.
      el<HTMLInputElement>('project-exe-directory').value = ''
      el<HTMLInputElement>('project-executable').value = launcherList.value
      updateProjectControls()
      void launch(files).catch(report)
    }
  }
  const launch = async (files: GameInput, selection?: ProjectSelection) => {
    const selected = 'libraryId' in files ? undefined : selection ?? projectSelection()
    const cddaDiscs = 'libraryId' in files ? undefined : parseCddaSettings(discSettings.input.value)
    clearChoices()
    const version = choiceVersion
    // The import form remains editable for the next launch. Keep the current
    // game's startup script and backend preference with this launch, just as
    // its resolved project and encodings are kept in the Session snapshot.
    const cacheRemote = remoteCache.begin(files)
    const launchSettings = {
      ...('directories' in files && { directories: files.directories }),
      entry: el<HTMLInputElement>('entry').value.trim() || 'startup.tjs',
      backend: el<HTMLSelectElement>('backend').value as BackendPreference,
    }
    await stop()
    const current = ++generation
    interrupted = false
    busy = true
    zipRetry.hidden = true
    lastFiles = files
    let failedLaunch = false
    let launcherConfigs: readonly LauncherConfig[] = []
    let launchPlayer: ReturnType<typeof createPlayer> | undefined
    let launchWindows: GameWindows | undefined
    let launchPads: ReturnType<typeof createGamePads> | undefined
    let launchCanvas: HTMLCanvasElement | undefined
    try {
      const canvas = document.createElement('canvas')
      launchCanvas = canvas
      canvas.width = 800
      canvas.height = 600
      canvas.setAttribute('aria-label', '游戏画布')
      el('stage').replaceChildren(canvas)
      const windows: GameWindows = createGameWindows(el('stage'), canvas, (action) => {
        if (current !== generation || !windows.get(action.windowId, action.surfaceEpoch)) return
        if (action.type === 'geometry' && stopRequested) return
        if (action.type === 'activate') instance.focusWindow(action.windowId, action.surfaceEpoch)
        else {
          const session = instance.session
          const operation =
            action.type === 'popupHide'
              ? session.windowPopup({ type: 'window', windowId: action.windowId })
              : action.type === 'close'
                ? session.closeWindow(action.windowId)
                : action.type === 'move'
                  ? session.moveWindow(action.windowId, action.left, action.top)
                  : action.type === 'resize'
                    ? session.resizeWindow(action.windowId, action.width, action.height)
                    : action.type === 'geometry'
                      ? session.refreshWindowGeometry(action.windowId)
                      : session.exitFullScreen(action.windowId)
          void operation.catch((error) => {
            // ResizeObserver refreshes belong to this exact live page surface.
            // Stop/replacement can retire them before their RPC reply arrives;
            // they have no script caller to resume or report a failure to.
            if (action.type === 'geometry' && (current !== generation || player !== instance ||
                stopRequested || session.isDisposed || !windows.get(action.windowId, action.surfaceEpoch))) return
            report(error)
          })
        }
      })
      launchWindows = windows
      const pads = createGamePads(el('stage'))
      launchPads = pads
      // The URL accepts the original option's three public values. Unknown
      // text selects normal; absence preserves an absent System argument.
      const requestedJpeg = new URLSearchParams(location.search).get('jpegdec')
      const instance: ReturnType<typeof createPlayer> = createPlayer(
        canvas,
        (event) => {
          if (current !== generation) return
          if (event.type === 'log') log(event.text, event.level === 'error')
          else if (event.type === 'font-selection') {
            gameFonts.update(event.request)
            fontSelecting = !!event.request
            gameDialogs?.state(
              snapshot?.state === 'running' &&
                snapshot.activity.state === 'visible' &&
                !fontSelecting &&
                !clipboardSelecting &&
                !stopRequested,
            )
            gameFonts.state(!clipboardSelecting && !stopRequested)
            gameClipboard?.refreshPlacement()
            updateMenus()
          } else if (event.type === 'system-dialog') {
            gameDialogs?.update(event.request, event.pendingIds)
            gameClipboard?.refreshPlacement()
            systemDialogSelecting = !!event.request
            updateMenus()
          } else if (event.type === 'window-menus') {
            menuViews.clear()
            for (const { windowId, menus } of event.windows) menuViews.set(windowId, menus)
            for (const [id, menus] of gameMenus) menus.update(menuViews.get(id) ?? {})
          } else if (event.type === 'windows') {
            windowViews.clear()
            for (const window of event.windows) windowViews.set(window.id, window)
            updateMenus()
          } else if (event.type === 'state') {
            acceptSnapshot(event.snapshot)
            update()
            // A native main-window close finishes the engine independently of
            // the transport button. Retire its page hosts and Worker as well.
            if (event.snapshot.state === 'stopped' && !failedLaunch) void stop().catch(report)
          }
        },
        (audio) => {
          if (current !== generation) return
          const enable = el<HTMLButtonElement>('sound-enable'),
            button = el<HTMLButtonElement>('sound-toggle'),
            status = el('sound-status'),
            meter = el<HTMLMeterElement>('sound-level')
          // Device permission may arrive between pointerdown and click. Neither
          // that gesture nor a held Space key may turn into a mute command.
          enable.hidden = enable.disabled = audio.state !== 'suspended'
          button.disabled = audio.state === 'closed' || audio.state === 'unavailable'
          setText(button, audio.muted ? '取消静音' : '静音')
          const description = audio.error || (audio.state === 'running'
            ? audio.muted ? '声音已静音。' : '声音已开启。'
            : audio.state === 'suspended'
              ? audio.muted ? '开启后仍会保持静音。' : ''
              : audio.state === 'closed' ? '声音已关闭。' : '浏览器音频不可用。')
          status.hidden = !description
          setText(status, description)
          meter.value = audio.muted ? 0 : audio.peak
          if (audio.mixerStartupError) meter.dataset.mixerStartupError = audio.mixerStartupError
          else delete meter.dataset.mixerStartupError
          meter.dataset.maxPeak = String(audio.maxPeak)
          meter.dataset.frames = String(audio.frames)
          meter.dataset.streamVoices = String(audio.streamVoices ?? 0)
          meter.dataset.streamBytes = String(audio.streamBytes ?? 0)
          meter.dataset.streamPending = String(audio.streamPending ?? 0)
          meter.dataset.streamReservedBytes = String(audio.streamReservedBytes ?? 0)
        },
        el<HTMLInputElement>('pause-background').checked,
        {
          windows,
          pads,
          cddaDiscs,
          cacheRemote,
          recoverScriptStartup: true,
          jpegPrecision: requestedJpeg === null ? undefined
            : requestedJpeg === 'low' || requestedJpeg === 'high' ? requestedJpeg : 'normal',
          desktopElement: el('stage'),
          async onStopRequested(reason) {
            if (current !== generation || player !== instance) return
            if (reason === 'worker-failure') interrupted = true
            try {
              await stop()
            } catch (error) {
              // The player retires Pad UI before asynchronous cleanup finishes.
              // Preserve failures in the application log after that UI is gone.
              if (!reason) report(error)
              throw error
            }
          },
          onClipboardRequest(request) {
            if (current !== generation) return
            if (request && !gameClipboard)
              throw new Error('Clipboard presentation is not available')
            gameClipboard?.show(request)
          },
          ownsClipboardFocus: (target) =>
            current === generation && !!gameClipboard?.ownsFocus(target),
          onHelpDocument(document) {
            if (document && (current !== generation || !gameHelp || stopRequested))
              throw new Error('Help presentation is not available')
            if (current === generation) gameHelp?.show(document)
          },
          ownsHelpFocus: (target) => current === generation && !!gameHelp?.ownsFocus(target),
          onSurfaceAttach(surface) {
            if (current !== generation) return
            if (!el('stage').querySelector('#game-menus')) surface.menu.id = 'game-menus'
            const menus = createGameMenus(
              surface.menu,
              () => windows.get(surface.windowId, surface.surfaceEpoch)?.canvas ?? null,
              (id, popup, shortcutEvent) => {
                if (current !== generation || instance.session.isDisposed) return
                void instance.menuClick(id, popup, shortcutEvent).catch(report)
              },
              (popup) => {
                if (current !== generation || instance.session.isDisposed) return
                void instance.session.menuDismiss(popup).catch(report)
              },
              { active: () => instance.isWindowActive(surface.windowId, surface.surfaceEpoch),
                windowView: () => windowViews.get(surface.windowId)?.view,
                opened: (opened) => {
                  if (current === generation)
                    instance.setWindowMenuActive(surface.windowId, surface.surfaceEpoch, opened)
                } },
            )
            gameMenus.set(surface.windowId, menus)
            updateMenus()
            menus.update(menuViews.get(surface.windowId) ?? {})
          },
          onSurfaceDetach(surface) {
            gameMenus.get(surface.windowId)?.dispose()
            gameMenus.delete(surface.windowId)
          },
        },
      )
      launchPlayer = instance
      currentCddaDiscs = cddaDiscs
      player = instance
      currentLaunch = launchSettings
      gameHelp = createGameHelp(el('stage').parentElement!)
      gameDialogs = createGameDialogs({
        discPanel: (dialog) => liveDisc.place(dialog),
        openFile: (id, filterIndex, file) => {
          if (current !== generation || instance.session.isDisposed || clipboardSelecting || stopRequested)
            return Promise.resolve(false)
          return instance.session.openStorageFile(id, filterIndex, file)
        },
        browse: (id, directory) => {
          if (current !== generation || instance.session.isDisposed || clipboardSelecting || stopRequested)
            return Promise.resolve(null)
          return instance.session.browseStorageSelector(id, directory)
        },
        choose: (id, value) => {
          if (
            current !== generation ||
            instance.session.isDisposed ||
            clipboardSelecting ||
            stopRequested
          )
            return
          return instance.session.selectSystemDialog(id, value)
        },
        stop: async () => {
          if (current === generation && player === instance) await stop()
        },
      })
      gameClipboard = createGameClipboard({
        complete: (response) => {
          if (current !== generation || player !== instance || instance.session.isDisposed)
            return false
          return instance.clipboard.respond(response)
        },
        pending: (active) => {
          if (current !== generation || player !== instance) return
          clipboardSelecting = active
          gameFonts.state(!active && !stopRequested)
          gameDialogs?.state(
            snapshot?.state === 'running' &&
              snapshot.activity.state === 'visible' &&
              !fontSelecting &&
              !active &&
              !stopRequested,
          )
        },
        stop: () => {
          if (current === generation && player === instance) return stop()
        },
      })
      void instance.session.setSystemFonts(systemFonts).catch(report)
      canvas.addEventListener('playererror', (event) =>
        report((event as CustomEvent<unknown>).detail),
      )
      update()
      const requested = new URLSearchParams(location.search).get('backend')
      const loaded = await instance.load(
        files,
        launchSettings.entry,
        requested === 'asyncify' || requested === 'jspi' ? requested : launchSettings.backend,
        el<HTMLInputElement>('script-debug').checked,
        selected,
      ).finally(() => {
        // A script can fail before start returns. Keep only the names
        // prepared by this Worker before stop disposes its import state.
        launcherConfigs = instance.session.launcherConfigs
      })
      if (current === generation && !stopping) {
        acceptSnapshot(loaded)
        if (cacheRemote)
          void remoteCache.report(instance.session.remoteCacheStats(), () => current === generation && player === instance && !stopping)
        const projectLocation = loaded.project
          ? `当前游戏：${loaded.project.directory || './'} · 程序目录：${loaded.project.executableDirectory || './'}`
          : '当前游戏：文件集合（兼容已有导入）'
        el('project-status').textContent = projectLocation +
          (loaded.project?.distribution?.includes('>') && !loaded.project.bootDisc ? ' · 发行包：' + loaded.project.distribution : '') +
          (loaded.project?.externalPatches ? ' · 外置补丁：' + loaded.project.externalPatches.join('、') : '') +
          (loaded.project?.bootDisc ? ' · 启动光盘：' +
            (loaded.project.distribution ? loaded.project.distribution + '>' : '') + loaded.project.bootDisc : '') +
          (loaded.zipEncoding ? ' · ZIP 文件名：' + zipLabels[loaded.zipEncoding] : '') +
          (loaded.scriptEncoding ? ' · 脚本与剧情：' + textEncodingLabels[loaded.scriptEncoding] : '') +
          (loaded.discNameEncoding ? ' · ISO 文件名：' + discNameLabels[loaded.discNameEncoding] : '') +
          (loaded.cueEncoding ? ' · CUE：' + textEncodingLabels[loaded.cueEncoding] : '') +
          (loaded.registryFile ? ' · 游戏注册表：' + loaded.registryFile : '')
        log('会话就绪。点击画面继续。')
      }
    } catch (error) {
      if (current === generation && !stopping) {
        // Failed startup also closes its engine, while keeping diagnostics and
        // the failed state available for the user to inspect and reopen.
        failedLaunch = true
        report(error)
        if (launchPlayer) {
          try {
            await launchPlayer.stop()
          } catch (stopError) {
            report(stopError)
          }
        } else {
          // Synchronous construction (including CSS color sampling) can fail
          // before a Player owns these hosts. Retire each partial resource while
          // preserving the original error and every independent cleanup error.
          for (const dispose of [
            () => launchPads?.dispose(),
            () => launchWindows?.dispose(),
            () => launchCanvas?.remove(),
          ]) {
            try {
              dispose()
            } catch (cleanupError) {
              report(cleanupError)
            }
          }
        }
        if (!launchPlayer || launchPlayer.session.isDisposed) {
          player = undefined
          gameClipboard?.dispose()
          gameClipboard = undefined
          gameHelp?.dispose()
          gameHelp = undefined
          clipboardSelecting = false
          gameDialogs?.dispose()
          gameDialogs = undefined
          systemDialogSelecting = false
        }
        if (snapshot) snapshot = { ...snapshot, state: 'failed' }
        // Reuse this exact local selection. Never turn a log message or a
        // refreshed remote listing into a launcher for a different game.
        if (!player && current === generation && !stopping && version === choiceVersion &&
            error instanceof DistributionChoiceError && selected?.mode === 'auto' &&
            el<HTMLSelectElement>('project-mode').value === 'auto' &&
            (Array.isArray(files) ? files.every(file => 'blob' in file) : 'files' in files)) {
          const prompt = document.createElement('p')
          prompt.setAttribute('role', 'status')
          prompt.textContent = '找到多个游戏。点击下方路径启动，其他版本可在“游戏程序名或发行包”中填写完整路径。'
          for (const path of error.choices) {
            if (path.trim() !== path || /[\r\n]/.test(path)) continue
            const button = document.createElement('button')
            button.className = 'file-button'
            button.type = 'button'
            button.textContent = path
            button.addEventListener('click', () => {
              if (busy || version !== choiceVersion || files !== lastFiles) return
              el<HTMLInputElement>('project-executable').value = path
              void launch(files).catch(report)
            })
            choices.append(button)
          }
          if (choices.childElementCount) choices.prepend(prompt)
        }
        // Collection imports keep their original lookup and save identity.
        // Only an explicit retry may switch this local package to discovery.
        if (!player && current === generation && !stopping && selected?.mode === 'collection' &&
            launchSettings.entry === 'startup.tjs' && Array.isArray(files) && files.length === 1 &&
            'blob' in files[0]! && isZipName(files[0]!.path) &&
            (error instanceof Error ? error.message : String(error)) === 'Resource not found: startup.tjs' &&
            el<HTMLSelectElement>('project-mode').value === 'collection' &&
            (el<HTMLInputElement>('entry').value.trim() || 'startup.tjs') === launchSettings.entry)
          zipRetry.hidden = false
      }
    } finally {
      if (current === generation && !stopping) {
        busy = false
        if (selected) offerLauncherConfigs(files, selected, version, launcherConfigs)
        update()
      }
    }
  }
  library = createGameLibrary(el('library-panel'), {
    changed: () => offline?.update(),
    current: () => {
      const files = player?.session.importFiles
      return !busy && player && currentLaunch && snapshot?.state !== 'failed' && files
        ? {
            files,
            expectedGameId: player.gameId,
            title:
              snapshot?.title && snapshot.title !== 'krkr2-web'
                ? snapshot.title
                : files[0]?.path.replace(/\.[^/.]+$/, '') || 'Game',
            ...currentLaunch,
            ...(snapshot?.project ? { project: snapshot.project } : {}),
            ...(snapshot?.zipEncoding ? { zipEncoding: snapshot.zipEncoding } : {}),
            ...(snapshot?.scriptEncoding ? { scriptEncoding: snapshot.scriptEncoding } : {}),
            ...(snapshot?.discNameEncoding ? { discNameEncoding: snapshot.discNameEncoding } : {}),
            ...(snapshot?.cueEncoding ? { cueEncoding: snapshot.cueEncoding } : {}),
            ...(snapshot?.registryFile ? { registryFile: snapshot.registryFile } : {}),
            ...(currentCddaDiscs === undefined ? {} : { cddaDiscs: currentCddaDiscs }),
          }
        : undefined
    },
    canPlay: () => !busy,
    play: async (game) => {
      el<HTMLInputElement>('entry').value = game.entry
      el<HTMLSelectElement>('backend').value = game.backend
      await launch({ libraryId: game.id })
    },
    beforeRemove: async (game) => {
      if (lastFiles && 'libraryId' in lastFiles && lastFiles.libraryId === game.id) {
        await stop()
        lastFiles = undefined
        update()
      }
    },
    report,
  })
  offline = createOfflinePanel(el('offline-panel'), {
    canReload: () => !busy && !library?.busy,
    beforeReload: async () => {
      if (busy || library?.busy)
        throw new Error('Wait for loading or library import to finish before reloading')
      await stop()
    },
  })
  el('demo').addEventListener('click', () => {
    void demoFiles().then((files) => launch(files, { mode: 'collection' })).catch(report)
  })
  el('remote-form').addEventListener('submit', (event) => {
    event.preventDefault()
    if (busy) return
    try {
      const url = remoteUrl(el<HTMLInputElement>('remote-url').value.trim())
      if (el<HTMLSelectElement>('remote-kind').value === 'manifest') {
        void launch({ manifestUrl: url }).catch(report)
        return
      }
      const basename = new URL(url).pathname.split('/').pop() || 'game.archive'
      let inferred = basename
      try {
        inferred = decodeURIComponent(basename)
      } catch {
        /* Keep a literal malformed escape. */
      }
      const path = normalizePath(el<HTMLInputElement>('remote-name').value.trim() || inferred)
      if (path.includes('>')) throw new Error('文件名不能包含 >')
      void launch([{ path, url }]).catch(report)
    } catch (error) {
      report(error)
    }
  })
  el('stop').addEventListener('click', () => {
    void stop().catch(report)
  })
  el('sound-enable').addEventListener('click', () => player?.activateAudio())
  el('sound-toggle').addEventListener('click', () => player?.toggleMute())
  el('restart').addEventListener('click', () => {
    if (lastFiles) void launch(lastFiles).catch(report)
  })
  el('retry-zip-project').addEventListener('click', () => {
    if (zipRetry.hidden || busy || !lastFiles) return
    el<HTMLSelectElement>('project-mode').value = 'auto'
    updateProjectControls()
    void launch(lastFiles).catch(report)
  })
  el('retry-graphics').addEventListener('click', () => {
    void player?.session.retryGraphics().catch(report)
  })
  el('pause').addEventListener('click', async () => {
    const current = player, resume = snapshot?.userPaused
    if (!current || pauseRequest || stopRequested) return
    // Invalidate pending save choices at Resume, before the Worker can run.
    // Do not enable import on Pause until this session acknowledges it.
    const request = Symbol()
    pauseRequest = request
    update()
    try {
      const result = await (resume ? current.session.resume() : current.session.pause())
      if (pauseRequest === request) acceptSnapshot(result)
    } catch (error) {
      if (pauseRequest === request) report(error)
    } finally {
      if (pauseRequest === request) { pauseRequest = undefined; update() }
    }
  })
  const launchLocal = (files: LocalGameFile[], directory: boolean, directories?: string[]) => {
    if (directory && el<HTMLSelectElement>('project-mode').value === 'collection') {
      el<HTMLSelectElement>('project-mode').value = 'auto'
      updateProjectControls()
    }
    return launch(directories?.length ? { files, directories } : files)
  }
  gameFileDrop = attachGameFileDrop(el('game-file-import'), {
    available: () => !busy && !library?.busy && !stopRequested,
    load: launchLocal,
    status: (message) => setText(el('game-drop-status'), message),
    error: report,
  })
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) { gameFileDrop?.cancel(); nativeSaveDrop?.cancel() }
    else {
      gameFileDrop?.dispose()
      nativeSaveDrop?.dispose()
      library?.close()
    }
  })
  for (const [button, input] of [
    ['choose-files', 'files'],
    ['choose-folder', 'folder'],
  ] as const) {
    el(button).addEventListener('click', () => {
      const picker = input === 'folder' ? gameDirectoryPicker(window) : undefined
      if (picker) {
        void gameFileDrop?.chooseDirectory(picker)
        return
      }
      gameFileDrop?.cancel()
      el<HTMLInputElement>(input).click()
    })
    el<HTMLInputElement>(input).addEventListener('change', (event) => {
      const element = event.currentTarget as HTMLInputElement
      const selected = Array.from(element.files ?? [])
      if (!selected.length) return
      const files = selected.map((file) => ({
        path:
          input === 'folder' ? file.webkitRelativePath.split('/').slice(1).join('/') : file.name,
        blob: file,
      }))
      element.value = ''
      void launchLocal(files, input === 'folder').catch(report)
    })
  }
  el('clear-log').addEventListener('click', () => el('logs').replaceChildren())
  el('save-format').addEventListener('change', () => {
    savePicker.invalidate()
    saveImportRevision++
    update()
  })
  const saveTransfer = (action: (current: Player, check: () => void) => Promise<void>) => {
    const current = player, epoch = generation
    if (!current || busy || saveJob === current) return
    const valid = () => player === current && generation === epoch && !stopRequested && !current.session.isDisposed
    const check = () => { if (!valid()) throw new Error('游戏已关闭') }
    savePicker.invalidate()
    saveJob = current
    update()
    void action(current, check).catch((error) => { if (valid()) report(error) }).finally(() => {
      if (saveJob === current) saveJob = undefined
      update()
    })
  }
  versionSaves = createSaveTransfer(el('version-save-transfer'), {
    titleFor: (id) => library?.titleFor(id),
    run: (action) => saveTransfer((current, check) => action(current.session, check)),
  })
  const saveZipEncoding = () => zipNameEncoding(el<HTMLSelectElement>('native-zip-encoding').value || snapshot?.zipEncoding)
  const logImport = () => log('存档已导入，请通过游戏的读档功能恢复进度')
  zipSaves = createNativeSaveZipPicker(el('native-save-zip-picker'), {
    encoding: saveZipEncoding,
    picker: savePicker,
    run: (action) => saveTransfer((current, check) => action(current.session, check, current.gameId)),
    imported: logImport,
  })
  nativeSaveDrop = createNativeSaveDrop(nativeSaveCard, {
    run: (action) => saveTransfer((current, check) => action(current.session, check)),
    openZip: (files) => zipSaves?.openZip(files),
    resetZip: () => zipSaves?.reset(),
    imported: logImport,
    status: (message) => { setText(nativeSaveDropStatus, message); nativeSaveDropStatus.hidden = !message && el<HTMLSelectElement>('save-format').value !== 'native' },
    error: report,
  })
  el('native-zip-encoding').addEventListener('change', () => zipSaves?.reset())
  saveExport = createSaveExport(el('save-export'), {
    run: (action) => saveTransfer((current, check) => action(current.session, check, current.gameId)),
    exported: (count) => log(`已导出 ${count} 个存档文件`),
  })
  const chooseSave = (id: string) => {
    const owner = player, selectedAt = saveImportRevision
    if (!owner || saveImportOwner !== owner || saveJob === owner || busy) return
    savePicker.choose(el<HTMLInputElement>(id), files => {
      if (saveImportOwner !== owner || selectedAt !== saveImportRevision) return
      // Desktop backups commonly wrap the original savedata directory in
      // one or more folders. Inspect the actual directory once: flat archives
      // keep direct import, while a wrapped backup offers a data-relative root.
      if (id === 'native-save-files' && isNativeSaveZipSelection(files.map(file => file.name))) {
        zipSaves?.openZip(files, files.length === 1 && isZipName(files[0]!.name))
        return
      }
      zipSaves?.reset()
      saveTransfer(async (current, check) => {
        const sameSelection = () => saveImportOwner === current && saveImportRevision === selectedAt
        const active = () => {
          check()
          if (!sameSelection()) throw new Error('存档导入已取消，请暂停游戏后重新选择文件')
        }
        let submitted = false
        try {
          active()
          const native = id !== 'save-file'
          const entries = native
            ? await readNativeSaves(files, id === 'native-save-folder', active, saveZipEncoding())
            : await decodeBackup(current.gameId, files[0]!, active)
          active()
          // Resume retires a pending selection/read. Once handed to the
          // Session, preserve the existing atomic import and report its result.
          submitted = true
          await current.session.importSaves(entries, native ? 'data-directory' : 'all')
          check()
          logImport()
        } catch (error) {
          if (submitted || sameSelection()) throw error
        }
      })
    })
  }
  el('import-saves').addEventListener('click', () =>
    chooseSave(el<HTMLSelectElement>('save-format').value === 'native' ? 'native-save-files' : 'save-file'))
  el('choose-native-save-folder').addEventListener('click', () => chooseSave('native-save-folder'))
  el('console').addEventListener('submit', (event) => {
    event.preventDefault()
    const source = el<HTMLInputElement>('expression').value.trim()
    if (!source || !player) return
    el('expression').focus()
    log(`› ${source}`)
    const owner = player
    const finished = consoleProgress.begin(() => owner.session.executionProgress())
    void owner.session.evaluateForConsole(source).catch(error => {
      if (owner === player && !owner.session.isDisposed) report(error)
    }).finally(finished)
  })
}
