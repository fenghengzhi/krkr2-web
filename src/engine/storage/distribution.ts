import type { ArchiveReader, Resource } from '../ports/storage.ts'
import { isBootMedium, isDiscMedium, isDriveMedium, isTrackImage, type CddaDisc } from '../ports/cdda.ts'
import { loneTrackImage, selectBootDisc } from './boot-disc.ts'
import type { DiscFilesystem } from '../../formats/disc/filesystem.ts'
import { bootDiscPatches } from './boot-patches.ts'
import { distributionDiscBindings } from './cdda.ts'
import { DistributionChoiceError, maxDistributionDepth } from './distribution-path.ts'
import { selectedEditions } from './edition-archive.ts'
import { mountExternalPatches, selectExternalPatches } from './external-patches.ts'
import { checkImportDirectoryConflicts } from './import-directories.ts'
import { namedXp3Lookup } from './named-xp3.ts'
import { installedFolder } from './resolver.ts'
import { matchingSpellings, storageLookupKey } from './spelling.ts'
import { isZipName, isZipOrExecutableName } from '../../formats/archive-names.ts'
import { copyGameProject, copyProjectSelection, findProjectExecutable, packagedProjectPath, selectProjectLazy, type GameProject, type ProjectSelection } from './project.ts'
import { discAddress, extractStorageName, extractStoragePath, nativeDiscPath, parseStoragePath, toPublicStoragePath } from './public-path.ts'

type GameSource = 'files' | { distribution: string }

// Identify the launcher directory in an imported tree before applying KRKR's
// native project selection. Wrapping directories remain part of every path.
async function gameFolder(entries: readonly Resource[], checkpoint: () => Promise<void>,
  probe: (file: Resource) => Promise<boolean>, entryName: string, relativeEntry: boolean, source: GameSource): Promise<string | undefined> {
  const locations = new Map<string, { data: boolean; executables: Resource[] }>()
  const entryLocations = new Set<string>(), equivalents = new Set<string>(), entryKey = entryName.normalize('NFC')
  let seen = 0
  for (const file of entries) {
    if (++seen % 256 === 0) await checkpoint()
    const slash = file.name.lastIndexOf('/'), base = file.name.slice(slash + 1).toLowerCase()
    const hinted = entryName !== '' && base.normalize('NFC') === entryKey
    const isEntry = base === 'startup.tjs' || hinted
    const data = base === 'data.xp3' || base === 'data.exe' || isEntry
    if (!data && !base.endsWith('.exe')) continue
    let dir = file.name.slice(0, slash + 1)
    if (isEntry) {
      const parent = dir.slice(0, -1), start = parent.lastIndexOf('/') + 1
      if (['content-data', 'data'].includes(parent.slice(start).toLowerCase())) dir = parent.slice(0, start)
    }
    if (relativeEntry && entryName !== 'startup.tjs' && hinted)
      (base === entryName ? entryLocations : equivalents).add(dir)
    const location = locations.get(dir) ?? { data: false, executables: new Array<Resource>() }
    if (data) location.data = true
    else location.executables.push(file)
    locations.set(dir, location)
  }
  // A player's custom entry also identifies its launcher directory when it
  // is a bare filename. A sibling example's ordinary startup.tjs must not
  // make that choice ambiguous. With no matching hint, retain native discovery.
  // Parents sort before their children, so an embedded game takes precedence
  // over a sample startup.tjs shipped in a subdirectory. Siblings are choices.
  let first: string | undefined
  const roots = entryLocations.size ? entryLocations : equivalents.size ? equivalents : locations.keys()
  for (const dir of [...roots].sort()) {
    if (first !== undefined && dir.startsWith(first)) continue
    const location = locations.get(dir)!
    let found = location.data
    for (const file of location.executables) {
      if (found) break
      found = await probe(file)
    }
    if (!found) continue
    if (first !== undefined) {
      const packageHint = source !== 'files' && source.distribution.includes('>')
        ? '在“游戏程序名或发行包”填写“' + source.distribution + '”，并' : ''
      throw new Error('导入的文件中包含多个游戏，请' + packageHint + '在“程序所在目录”选择“' + first + '”或“' + dir + '”。')
    }
    first = dir
  }
  return first
}

type ProjectLocation = Exclude<ProjectSelection, { mode: 'collection' }>
function hasExecutable(entries: readonly Resource[], selected: string): boolean {
  const folded = storageLookupKey(selected), bare = !selected.includes('/')
  return entries.some((file) => !file.aliasOf && !file.name.includes('>') &&
    storageLookupKey(bare ? extractStorageName(file.name) : file.name) === folded)
}
async function locateGame(entries: readonly Resource[], selection: ProjectLocation,
  checkpoint: () => Promise<void>, probe: (file: Resource) => Promise<boolean>, source: GameSource,
  entryName: string, relativeEntry: boolean, allowSingleExecutable = true): Promise<ProjectLocation | undefined> {
  if (selection.mode === 'root' || selection.executableDirectory) return selection
  const entryKey = entryName.normalize('NFC')
  // A relative entry such as scripts/boot.tjs names both the script and its
  // intended working directory. Find that exact suffix in a wrapped release;
  // a bundled sample's startup.tjs must not take precedence over it.
  if (!selection.executable && relativeEntry && entryName.includes('/')) {
    const direct = new Set<string>(), equivalent = new Set<string>(), componentsToRemove = entryName.split('/').length
    for (const [i, file] of entries.entries()) {
      if (i % 256 === 0) await checkpoint()
      const path = file.name.toLowerCase()
      if (path === entryName) { direct.clear(); direct.add(''); break }
      const key = path.normalize('NFC')
      if (key === entryKey) equivalent.add('')
      else if (key.endsWith('/' + entryKey)) {
        // Remove whole components from the original spelling. Unicode
        // lowercase mappings can change UTF-16 length.
        const components = file.name.split('/')
        const roots = path.endsWith('/' + entryName) ? direct : equivalent
        roots.add(components.slice(0, -componentsToRemove).join('/') + '/')
      }
    }
    const roots = direct.size ? direct : equivalent.has('') ? new Set(['']) : equivalent
    if (roots.size > 1) throw new Error('导入的文件中有多个匹配的入口脚本，请指定游戏目录。')
    const directory = roots.values().next().value
    if (directory !== undefined) {
      const executableDirectory = /(?:^|\/)(?:content-data|data)\/$/i.test(directory)
        ? extractStoragePath(directory.slice(0, -1)) : directory
      return { mode: 'root', directory, executableDirectory }
    }
  }
  // An entry addressed from the import root has the same meaning in a ZIP.
  // Loose imports also keep their established data/content-data roots even
  // if a sample is bundled alongside them.
  if (!selection.executable && entries.some((file) =>
    storageLookupKey(file.name) === entryKey || source === 'files' &&
    /^(?:data\/|content-data\/|startup\.tjs$|data\.(?:xp3|exe)$)/i.test(file.name))) return selection
  const executables = entries.filter((file) => /\.exe$/i.test(file.name))
  let selectedExe = selection.executable && parseStoragePath(selection.executable)
  if (selectedExe) {
    // Infer the directory from the actual launcher, before native data
    // selection. The spelling typed in the path might be another folder.
    const program = importedProgram(executables, selectedExe)
    if (program) selectedExe = program.name
    else if (!selectedExe.includes('/')) {
      const named = matchingSpellings(executables, selectedExe.toLowerCase(), file => extractStorageName(file.name).toLowerCase())
      if (named.length > 1) throw new Error('导入的文件中有多个同名程序，请填写程序所在目录。')
      if (named.length) selectedExe = named[0]!.name
    }
  }
  let folder = selectedExe ? extractStoragePath(selectedExe) : await gameFolder(entries, checkpoint, probe, entryName, relativeEntry, source)
  if (allowSingleExecutable && source !== 'files' && folder === undefined && executables.length === 1) folder = extractStoragePath(executables[0]!.name)
  if (folder === undefined) return
  return { mode: 'auto', executableDirectory: folder, executable: selectedExe && toPublicStoragePath(selectedExe) }
}

/** Collection mode can try optical boot when no loose game script or
 * container was supplied. An existing loose game's selection is unchanged. */
export function discOnlyInput(names: readonly string[], discs?: readonly CddaDisc[]): boolean {
  const track = discs ? discs.some(disc => isTrackImage(disc.cue)) && names.some(isTrackImage) : !!loneTrackImage(names)
  const cloneCd = names.some((name) => /\.ccd$/i.test(name))
  return (track || names.some(isDiscMedium)) &&
    names.every((name) => isBootMedium(name) || /\.(?:wav|mp3|aif[fc]?|flac|txt|md|reg)$/i.test(name) || (cloneCd && /\.sub$/i.test(name)))
}
interface PreparedProject {
  resources: Resource[]
  directories?: readonly string[]
  project?: GameProject
  configFiles?: Resource[]
  discImports?: Resource[]
  bootPatches?: Resource[]
}
type MountedDistribution = PreparedProject & { project: GameProject; bootFilesystem?: DiscFilesystem }

interface PackageLocation {
  outer: Resource
  distribution: string
  depth: number
}

function importedProgram(originals: readonly Resource[], name: string): Resource | undefined {
  const matches = matchingSpellings(originals, name, file => file.name)
  if (matches.length > 1) throw new Error('Ambiguous executable: ' + name)
  return matches[0]
}
function rootDistribution(resources: readonly Resource[], selection: Extract<ProjectLocation, { mode: 'root' }>) {
  const name = selection.distribution!.split('>', 1)[0]!
  return selection.typedDistribution
    ? importedProgram(resources.filter(file => !file.aliasOf && !file.name.includes('>')), name)
    : resources.find(file => file.name === name)
}
function selectedLauncher(originals: readonly Resource[], selection: ProjectLocation) {
  const packaged = selection.executable ? packagedProjectPath(selection.executable) : undefined
  const relativeZip = !packaged && selection.executable && isZipName(selection.executable) &&
      !/^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(selection.executable) ? selection.executable : undefined,
    bareZip = relativeZip && !relativeZip.includes('/') ? relativeZip : undefined,
    selectedExe = packaged ? selection.executable :
      selection.executable && parseStoragePath(selection.executable, relativeZip ? selection.executableDirectory : '')
  const name = packaged?.distribution.split('>', 1)[0] ?? selectedExe
  const preferred = name ? importedProgram(originals, name) : undefined,
    named = preferred ?? (bareZip ? importedProgram(originals, bareZip) : undefined),
    packageInDirectory = !!relativeZip && !!preferred,
    packageSelection = named ? { ...selection, executable: undefined,
      executableDirectory: packageInDirectory ? '' : selection.executableDirectory } : selection
  return { selectedExe, packaged, named, packageSelection }
}

export async function prepareProject(resources: Resource[], requested: ProjectSelection, reader: ArchiveReader,
  checkpoint: () => Promise<void>, entry = 'startup.tjs', discs?: readonly CddaDisc[],
  decodeText: ArchiveReader['decodeText'] = reader.decodeText?.bind(reader), looseDirectories?: readonly string[]): Promise<PreparedProject> {
  const setting = copyProjectSelection(requested)
  const external = setting.externalPatches && await selectExternalPatches(resources, setting.externalPatches, reader, checkpoint)
  const location = external ? { ...setting, externalPatches: undefined } : setting
  let game = resources
  if (external && location.mode !== 'collection') {
    // An updater can itself contain a launcher or a sample startup.tjs. It
    // identifies the game only when explicitly selected as its distribution.
    const selected = location.mode === 'root' && location.distribution ? rootDistribution(resources, location)?.name
      : location.executable ? selectedLauncher(resources.filter(file => !file.aliasOf && !file.name.includes('>')), location).named?.name : undefined
    const excluded = new Set(external.sources.filter(file =>
      file.name !== selected || !isZipOrExecutableName(file.name)).map(file => file.name))
    game = resources.filter(file => !excluded.has((file.aliasOf ?? file.name).split('>', 1)[0]!))
    if (!game.length) throw new Error('请同时选择游戏本体和外置补丁。若补丁在游戏发行包内，请同时指定该发行包。')
  }
  const { bootFilesystem, ...base } = await prepareBaseProject(game, location, reader, checkpoint, entry, discs, decodeText, looseDirectories)
  if (external) {
    if (!base.project) throw new Error('未找到外置补丁对应的游戏目录。')
    const { patches } = external
    const project = copyGameProject({ ...base.project, externalPatches: patches.map(file => file.name) })!
    await checkpoint()
    // A loose XP3 keeps its original address for existing games. A ZIP
    // updater is only a source of selected files, never an installed EXE
    // whose .cf could change the game's launcher or save directory.
    const packages = external.sources.filter(file => isZipOrExecutableName(file.name))
    const wrappers = new Set(packages.map(file => file.name))
    if (project.bootDisc) {
      // Validate against the selected pressing before storing a library
      // record. Never install a drive address in the loose resource map.
      if (!bootFilesystem) throw new Error('无法读取启动光盘的游戏目录。')
      await bootDiscPatches(project, patches)!.view(bootFilesystem, checkpoint)
      base.bootPatches = patches
    } else {
      const installed = project.distribution ? base.resources : wrappers.size
        ? resources.filter(file => !wrappers.has((file.aliasOf ?? file.name).split('>', 1)[0]!)) : resources
      base.resources = mountExternalPatches(installed, project.executableDirectory, patches)
    }
    base.project = project
    if (setting.registryFile || discs?.length) {
      const outer = project.distribution?.split('>', 1)[0]
      const companions = outer ? external.sources.filter(file => file.name !== outer) : packages
      if (companions.length) base.discImports = [...(base.discImports ?? []), ...companions]
    }
  }
  // Installed ZIP members form their own namespace. Loose folders alongside
  // the package belong to the import and cannot supply an in-game save path.
  const directories = base.project?.distribution ? base.directories : looseDirectories
  if (directories?.length) {
    checkImportDirectoryConflicts(directories, new Set(base.resources.filter(file => !file.aliasOf).map(file => file.name)))
    base.directories = directories
  }
  return base
}

async function prepareBaseProject(resources: Resource[], setting: ProjectSelection, reader: ArchiveReader,
  checkpoint: () => Promise<void>, entry: string, discs: readonly CddaDisc[] | undefined, decodeText: ArchiveReader['decodeText'],
  looseDirectories?: readonly string[]): Promise<PreparedProject & { bootFilesystem?: DiscFilesystem }> {
  const readCue = decodeText && ((bytes: Uint8Array) => decodeText(bytes, setting.cueEncoding))
  const collection = setting.mode === 'collection'
  const onlyDiscs = discOnlyInput(resources.map((file) => file.name), discs)
  if (collection && !onlyDiscs) return { resources }
  const selection: ProjectLocation = setting.mode === 'collection' ? { mode: 'auto' } : setting
  // Use the same optional entry hint for ZIP members and loose imports. The
  // original address is still resolved from the selected project by start().
  let entryName = '', entryInArchive = false
  const relativeEntry = !/^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(entry)
  try {
    const path = parseStoragePath(entry)
    entryName = path.split('>', 1)[0]!.toLowerCase()
    entryInArchive = path.includes('>')
  }
  catch {
    // Parent-relative entries can be valid only after project selection.
  }
  // A player can explicitly start a script named e.g. startup.bin. Keep
  // collection semantics even if its size happens to be sector aligned.
  const entryKey = entryName.normalize('NFC')
  if (collection && !discs && isTrackImage(entryName) &&
      resources.some(file => storageLookupKey(file.name) === entryKey)) return { resources }
  // The ZIP wrapper and the selected program directory can inspect the same
  // immutable member. Keep successful lookups only for this one launch.
  const marks = new WeakMap<Resource, boolean>()
  const probe = async (file: Resource) => {
    await checkpoint()
    let combined = marks.get(file)
    if (combined === undefined) {
      combined = await reader.probeXp3(file, checkpoint)
      await checkpoint()
      marks.set(file, combined)
    }
    return combined
  }
  const select = async (files: Resource[], choice: ProjectLocation, knownDirectories?: readonly string[]) => {
    const project = (await selectProjectLazy(files, choice, reader, checkpoint, probe, knownDirectories))!
    if (!choice.executable) return project
    const chosen = findProjectExecutable(files, project, choice.executable)
    if (choice.mode === 'auto' && !chosen) throw new Error('未找到指定的游戏程序：' + choice.executable)
    if (chosen && choice.executableDirectory &&
        extractStoragePath(parseStoragePath(choice.executable)).toLowerCase() === choice.executableDirectory.toLowerCase() &&
        extractStoragePath(chosen).toLowerCase() !== project.executableDirectory.toLowerCase())
      throw new Error('所选程序不在指定的游戏目录：' + choice.executable)
    if (chosen && chosen === findProjectExecutable(files, project)) return project
    // Keep the player's choice across library reopen when more than one
    // launcher shares the project. Existing project/save IDs stay stable.
    return copyGameProject({ ...project, executable: chosen ? toPublicStoragePath(chosen) : choice.executable })!
  }
  const entryDisc = discAddress(nativeDiscPath(entry) ?? entry)
  const wantsDisc = (choice: ProjectLocation) => Boolean(
    choice.mode === 'root' && (choice.bootDisc || discAddress(choice.directory)) ||
    choice.executable && (isBootMedium(choice.executable) || discAddress(choice.executable)) ||
    discAddress(choice.executableDirectory ?? ''))
  const archiveEntry = relativeEntry && !entryInArchive ? entryName : ''
  const findNamedXp3 = namedXp3Lookup(archiveEntry, reader, checkpoint)
  const locate = async (files: Resource[], choice: ProjectLocation, source: GameSource,
    inspect: typeof probe, hint: string, relative: boolean, allowSingleExecutable: boolean,
    knownDirectories?: readonly string[]) => {
    if (choice.executable && /\.xp3$/i.test(choice.executable))
      return findNamedXp3(files, choice)
    const folder = choice.executableDirectory && storageLookupKey(choice.executableDirectory)
    if (choice.mode === 'root' || choice.executable || !archiveEntry || !files.some(file =>
      !file.aliasOf && !file.name.includes('>') && /\.xp3$/i.test(file.name) && (!folder || storageLookupKey(extractStoragePath(file.name)) === folder)))
      return locateGame(files, choice, checkpoint, inspect, source, hint, relative, allowSingleExecutable)
    const native = await locateGame(files, choice, checkpoint, inspect, source, hint, relative, false)
    if (native && !folder) return native
    if (folder) {
      const preferred = await selectProjectLazy(files, choice, reader, checkpoint, inspect, knownDirectories)
      if (preferred) {
        const actual = preferred.executableDirectory.toLowerCase(), startup = storageLookupKey(actual + archiveEntry)
        if (preferred.directory !== preferred.executableDirectory ||
            files.some(file => file.name.toLowerCase().startsWith(actual) &&
              storageLookupKey(file.name) === startup)) return native
        choice = { ...choice, executableDirectory: preferred.executableDirectory }
      }
    }
    const named = await findNamedXp3(files, choice, source === 'files' ? undefined : source.distribution)
    if (named || native || !allowSingleExecutable) return named ?? native
    return locateGame(files, choice, checkpoint, inspect, source, hint, relative)
  }
  const boot = (sources: Resource[], location: ProjectLocation, distribution?: string, optionalMedia = false) =>
    selectBootDisc(sources, location, distributionDiscBindings(discs, distribution), reader, checkpoint, readCue, async (files, choice, knownDirectories) => {
      // A drive-qualified XP3 member identifies the archive at that exact
      // disc path. Treating the container as a relative startup filename
      // would make the disc root the project's working and program directory.
      const container = entryDisc?.path.match(/^([^>]+\.xp3)>.+$/i)?.[1]
      if (container && choice.mode === 'auto' && !choice.executable && !choice.executableDirectory) {
        const archived = await findNamedXp3(files, { mode: 'auto', executable: toPublicStoragePath(container) })
        return archived && select(files, archived, knownDirectories)
      }
      const hint = entryDisc ? entryDisc.path.split('>', 1)[0]!.toLowerCase() : entryName
      const game = await locate(files, choice, 'files', probe, hint, relativeEntry || !!entryDisc, false)
      return game && select(files, game, knownDirectories)
    }, entryDisc?.drive, distribution, optionalMedia, setting.discNameEncoding)
  // Limit branching when a compilation contains further compilations.
  // Selecting an exact path never enumerates sibling archives.
  let deepCandidates = 0
  const mountDistribution = async (archive: Resource, choice: ProjectLocation,
    mode: 'selected' | 'frozen' | 'candidate' = 'selected',
    remaining: readonly string[] = [], parent?: PackageLocation): Promise<MountedDistribution | undefined> => {
    const frozen = mode === 'frozen', optionalZip = mode === 'candidate',
      outer = parent?.outer ?? archive, depth = (parent?.depth ?? 0) + 1,
      distribution = parent ? parent.distribution + '>' + archive.name : archive.name
    if (depth > maxDistributionDepth || distribution.length > 4096)
      throw new Error('发行包层数或路径长度超出限制。')
    if (optionalZip && depth > 2 && ++deepCandidates > 128)
      throw new Error('合集中的 ZIP 太多，请在“游戏程序名或发行包”填写要打开的完整路径。')
    const location = { outer, distribution, depth }
    let index: Awaited<ReturnType<ArchiveReader['open']>>
    try {
      index = /\.exe$/i.test(archive.name) && !frozen
        ? await reader.openDistribution?.(archive, checkpoint) : await reader.open(archive, checkpoint)
    } catch (error) {
      if (!optionalZip || error instanceof Error && error.name === 'AbortError') throw error
      // Unselected side files may be unreadable or not really ZIPs. Keep
      // cancellation authoritative, and never soften a selected package.
      await checkpoint()
      return
    }
    await checkpoint()
    if (index?.kind !== 'zip') {
      if (frozen) throw new Error('Saved game distribution is not a ZIP')
      return
    }
    if (remaining.length) {
      const name = remaining[0]!
      const matches = await selectedEditions(index.entries, [name], frozen, reader, checkpoint)
      return mountDistribution(matches.get(name)!, choice, mode, remaining.slice(1), location)
    }
    // A named inner launcher is evidence only in a package which actually
    // contains it. Do not let its missing path select an unrelated ZIP root.
    if (optionalZip && choice.executable) {
      const selected = parseStoragePath(choice.executable)
      // Disc selectors are exact paths relative to an installed release.
      // A same-named image deeper in a manual is a different medium.
      if (isBootMedium(selected) && !discAddress(selected)) {
        if (!index.entries.some(file => storageLookupKey(file.name) === storageLookupKey(selected))) return
      } else if (!hasExecutable(index.entries, selected)) return
    }
    const candidateProbe = optionalZip ? async (file: Resource) => {
      try { return await probe(file) }
      catch (error) {
        if (error instanceof Error && error.name === 'AbortError') throw error
        await checkpoint(); return false
      }
    } : probe
    const directories = index.directories
    const containsSelectedGame = async (files: readonly Resource[], pieces = false) => {
      if (!optionalZip || choice.executable || !choice.executableDirectory) return true
      // The player already chose this directory. Do not infer a parent from
      // its last component (which may itself be named data/content-data).
      // Scripts can live in native data roots; archives and launchers must
      // be directly beside the selected program, not inside a manual's child.
      const installed = installedFolder(files, choice.executableDirectory, directories)
      if (!installed) return false
      const folder = installed.toLowerCase(), roots = [folder, folder + 'data/', folder + 'content-data/']
      for (const [i, file] of files.entries()) {
        if (i % 256 === 0) await checkpoint()
        if (file.aliasOf || file.name.includes('>')) continue
        const name = file.name.toLowerCase()
        if (roots.some(root => name === root + 'startup.tjs' ||
          relativeEntry && entryName !== '' && name.startsWith(root) && name.slice(root.length).normalize('NFC') === entryKey)) return true
        if (extractStoragePath(name) !== folder) continue
        const base = extractStorageName(name)
        if (base === 'data.xp3' || base === 'data.exe' || pieces && /^data\.(?:xp3|exe)\.\d{3,}$/.test(base)) return true
        if (base.endsWith('.exe') && await candidateProbe(file)) return true
      }
      return !pieces && !!await findNamedXp3(files, { ...choice, executableDirectory: installed }, distribution)
    }
    let members: Resource[]
    try { members = reader.joinVolumes ? await reader.joinVolumes(index.entries, checkpoint) : [...index.entries] }
    catch (error) {
      if (!optionalZip || error instanceof Error && error.name === 'AbortError') throw error
      await checkpoint()
      if (!await containsSelectedGame(index.entries, true)) return
      // A damaged auxiliary archive is not a game selection. Native data
      // pieces or a real startup/combined executable still identify a game,
      // so its original volume error must not turn into silent fallback.
      if (index.entries.some((file) => /(?:^|\/)data\.(?:xp3|exe)\.\d{3,}$/i.test(file.name))) throw error
      let game: ProjectLocation | undefined
      try { game = await locateGame(index.entries, choice, checkpoint, candidateProbe, { distribution }, entryName, relativeEntry, false) }
      catch (discoveryError) {
        if (discoveryError instanceof Error && discoveryError.name === 'AbortError') throw discoveryError
        throw error
      }
      if (game) throw error
      return
    }
    if (!await containsSelectedGame(members)) return
    const explicitDisc = frozen ? choice.mode === 'root' && !!choice.bootDisc : wantsDisc(choice) || !!entryDisc
    const boundTrack = discs?.some(disc => isTrackImage(disc.cue))
    const containsDisc = members.some(file => isDiscMedium(file.name) || boundTrack && isTrackImage(file.name)) ||
      !discs && !!loneTrackImage(members)
    const canDiscover = depth < maxDistributionDepth && !frozen && !explicitDisc && choice.mode === 'auto' &&
      !choice.executable && !choice.executableDirectory && !entryInArchive
    const editions = canDiscover ? members.filter(file => isZipName(file.name)) : []
    // A loose installed game wins over its bundled data disc. A lone setup
    // utility is only a fallback after looking for a game on the media or
    // inside a bundled ZIP. Only the selected installation gets mounted.
    let inner = explicitDisc ? undefined : await locate(members, choice, { distribution }, candidateProbe,
      entryName, relativeEntry, !optionalZip && !containsDisc && !editions.length, index.directories)
    if (!inner && !explicitDisc && choice.executable && /\.xp3$/i.test(choice.executable)) return
    const disc = !inner && (explicitDisc || containsDisc && !frozen)
      ? await boot(members, choice, distribution, optionalZip) : undefined
    if (!inner && !disc && editions.length) {
      let found: MountedDistribution | undefined
      const names = new Set<string>()
      for (const child of editions) {
        await checkpoint()
        if (names.has(child.name)) throw new Error('Duplicate ZIP distribution member: ' + child.name)
        names.add(child.name)
        const mounted = await mountDistribution(child, choice, 'candidate', [], location)
        if (!mounted) continue
        if (found) throw new DistributionChoiceError([found.project.distribution!, mounted.project.distribution!])
        found = mounted
      }
      if (found) return found
    }
    if (!inner && !disc && (containsDisc || editions.length) && !optionalZip && !explicitDisc)
      inner = await locateGame(members, choice, checkpoint, candidateProbe, { distribution }, entryName, relativeEntry)
    if (!inner && !disc) return
    const names = new Set<string>()
    for (const entry of members) {
      if (names.has(entry.name)) throw new Error('Duplicate ZIP distribution member: ' + entry.name)
      names.add(entry.name)
      if (names.size % 256 === 0) await checkpoint()
    }
    const project = disc?.project ?? await select(members, inner!, index.directories)
    // Disc and explicitly selected registry sources beside the release stay
    // isolated. They must not become installed scripts or AutoPath assets.
    const discImports = resources.filter((file) => file !== outer && !file.aliasOf && !file.name.includes('>'))
    const hasDiscImports = discImports.length > 0 && (setting.registryFile !== undefined || discImports.some((file) => isDriveMedium(file.name) || isZipName(file.name)) ||
      discs?.some((disc) => disc.cue.includes('>')))
    return { resources: members, project: copyGameProject({ ...project, distribution })!,
      ...(index.directories?.length && { directories: index.directories }),
      ...(hasDiscImports && { discImports }),
      ...(disc && { configFiles: disc.configFiles, bootFilesystem: disc.bootFilesystem }) }
  }
  if (collection) return await boot(resources, selection) ?? { resources }
  if (selection.mode === 'root' && selection.distribution !== undefined) {
    const editions = selection.distribution.split('>').slice(1)
    const archive = rootDistribution(resources, selection)
    if (!archive && selection.typedDistribution) throw new Error('找不到所选发行包：' + selection.distribution)
    if (!archive) throw new Error('Saved game distribution ZIP is missing: ' + selection.distribution)
    const mounted = await mountDistribution(archive, selection, selection.typedDistribution ? 'selected' : 'frozen', editions)
    if (!mounted && selection.typedDistribution) throw new Error('未能从所选发行包读取游戏：' + selection.distribution)
    if (!mounted) throw new Error('Saved game project is missing from ' + selection.distribution)
    return mounted
  }
  const originals = resources.filter((file) => !file.aliasOf && !file.name.includes('>'))
  const { selectedExe, packaged, named, packageSelection } = selectedLauncher(originals, selection)
  if (selection.mode === 'auto' && selectedExe && isZipName(selectedExe) && !named)
    throw new Error('未找到指定的游戏发行包：' + selection.executable)
  if (packaged) {
    if (!named) throw new Error('找不到所选发行包：' + packaged.distribution)
    const editions = packaged.distribution.split('>').slice(1)
    const mounted = await mountDistribution(named,
      { ...selection, executable: packaged.member && toPublicStoragePath(packaged.member) },
      'selected', editions)
    if (!mounted) throw new Error('未能从所选发行包读取游戏：' + selectedExe)
    return mounted
  }
  // A disc-qualified project or entry can select media from the only
  // imported release, even when no physical ISO appears beside that ZIP.
  const outer = named || (originals.length === 1 ? originals[0] : undefined)
  if (outer && isZipOrExecutableName(outer.name) && (wantsDisc(selection) || entryDisc)) {
    const mounted = await mountDistribution(outer, packageSelection)
    if (mounted) return mounted
  }
  if (!outer && selectedExe && isBootMedium(selectedExe) && !discAddress(selectedExe)) {
    let chosen: Awaited<ReturnType<typeof mountDistribution>>
    for (const file of originals) {
      if (!isZipOrExecutableName(file.name)) continue
      const bindings = distributionDiscBindings(discs, file.name)
      if (bindings && !bindings.some(disc => storageLookupKey(parseStoragePath(disc.cue)) === storageLookupKey(selectedExe))) continue
      const mounted = await mountDistribution(file, selection, 'candidate')
      if (!mounted) continue
      if (chosen) throw new Error('多个发行包包含所选光盘，请选择“' + chosen.project.distribution + '>' +
        chosen.project.bootDisc + '”或“' + mounted.project.distribution + '>' + mounted.project.bootDisc + '”。')
      chosen = mounted
    }
    if (chosen) return chosen
  }
  if (wantsDisc(selection) ||
      (onlyDiscs && (entryDisc || selection.executableDirectory || selection.executable || selection.mode === 'root' && !selection.distribution))) {
    const mounted = await boot(resources, selection)
    if (!mounted) throw new Error('找不到指定的启动光盘。')
    return mounted
  }
  if (selection.mode === 'root' && !/\.xp3$/i.test(selectedExe ?? '')) return { resources, project: await select(resources, selection, looseDirectories) }
  // An explicit outer.zip>entry keeps that archive address resolvable.
  if (outer && isZipOrExecutableName(outer.name) && !(entryInArchive && entryKey === storageLookupKey(outer.name))) {
    // A relative package beside the program directory keeps the old outer
    // location meaning. An explicitly addressed/root package can instead use
    // the directory field to choose one of its inner games.
    const mounted = await mountDistribution(outer, packageSelection)
    if (mounted) return mounted
  }
  const innerExecutable = selectedExe && /\.(?:exe|xp3)$/i.test(selectedExe) && !hasExecutable(originals, selectedExe),
    innerDirectory = !selection.executable && selection.executableDirectory && !installedFolder(originals, selection.executableDirectory, looseDirectories)
  if (!named && !outer && !entryInArchive && (innerExecutable || innerDirectory)) {
    // Choosing a program or its directory means the same thing beside a
    // README/manual ZIP as for a release imported alone. Real loose paths,
    // explicitly named packages and frozen projects retain their priority.
    let chosen: Awaited<ReturnType<typeof mountDistribution>>
    for (const file of originals) {
      if (!isZipOrExecutableName(file.name)) continue
      const mounted = await mountDistribution(file, selection, 'candidate')
      if (!mounted) continue
      if (chosen) throw new Error('多个发行包包含所选游戏' + (innerDirectory ? '目录' : '程序') + '，请在“游戏程序名或发行包”选择“' +
        chosen.project.distribution + '”或“' + file.name + '”。')
      chosen = mounted
    }
    if (chosen) return chosen
  }
  if (selectedExe && /\.xp3$/i.test(selectedExe)) {
    const xp3 = await findNamedXp3(originals, selection)
    if (!xp3) throw new Error('未找到指定的 XP3 游戏包：' + selectedExe)
    return { resources, project: await select(resources, xp3, looseDirectories) }
  }
  if (selection.executableDirectory) {
    const choice = await locate(originals, selection, 'files', probe, entryName, relativeEntry, false, looseDirectories)
    return { resources, project: await select(resources, choice ?? selection, looseDirectories) }
  }
  const location = await locateGame(originals, selection, checkpoint, probe, 'files', entryName, relativeEntry)
  if (!location && !outer && !entryInArchive && !selection.executable) {
    // A release folder may include a readme alongside its installer. Loose
    // games and native combined executables above keep their original priority.
    let found: Awaited<ReturnType<typeof mountDistribution>>
    for (const file of originals) {
      if (!/\.exe$/i.test(file.name)) continue
      const mounted = await mountDistribution(file, selection)
      if (!mounted) continue
      if (found) throw new Error('找到多个自解压 ZIP 游戏，请在“游戏程序名”填写所选发行包的路径。')
      found = mounted
    }
    if (found) return found
    // Preserve the preceding native/SFX result and identity. Only a collection
    // with no loose/native project enters ordinary ZIP discovery. An XP3 input
    // remains an explicit native resource rather than being silently discarded.
    const nativeArchives = originals.filter((file) => file.archiveKind === 'xp3' || /\.xp3$/i.test(file.name))
    let tryOrdinary = nativeArchives.length === 0
    // A player can explicitly identify a non-game XP3 as the settings source.
    // Inspect only that container's index, never its registry payload. Any
    // native game, an unreadable index or another XP3 keeps the old priority.
    const registryRoot = setting.registryFile?.includes('>') ? parseStoragePath(setting.registryFile.split('>', 1)[0]!) : undefined
    if (!tryOrdinary && nativeArchives.length === 1 && registryRoot &&
        originals.some((file) => isZipName(file.name)) &&
        storageLookupKey(nativeArchives[0]!.name) === storageLookupKey(registryRoot)) {
      try {
        const index = await reader.open(nativeArchives[0]!, checkpoint)
        await checkpoint()
        if (index?.kind === 'xp3') tryOrdinary = !await locateGame([...index.entries], { mode: 'auto' },
          checkpoint, probe, 'files', entryName, relativeEntry, false)
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') throw error
        await checkpoint()
      }
    }
    if (tryOrdinary) {
      let ordinary: Awaited<ReturnType<typeof mountDistribution>>
      for (const file of originals) {
        if (!isZipName(file.name)) continue
        const mounted = await mountDistribution(file, selection, 'candidate')
        if (!mounted) continue
        if (ordinary) throw new DistributionChoiceError([ordinary.project.distribution!, mounted.project.distribution!])
        ordinary = mounted
      }
      if (ordinary) return ordinary
    }
  }
  if (!location && !entryInArchive && !selection.executable) {
    const mounted = await boot(resources, selection)
    if (mounted) return mounted
    const xp3 = await findNamedXp3(originals, selection)
    if (xp3) return { resources, project: await select(resources, xp3, looseDirectories) }
  }
  return { resources, project: await select(resources, location ?? selection, looseDirectories) }
}
