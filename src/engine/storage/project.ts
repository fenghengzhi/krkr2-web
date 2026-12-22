import type { ArchiveReader, Resource } from '../ports/storage.ts'
import { isBootMedium } from '../ports/cdda.ts'
import { StorageResolver } from './resolver.ts'
import { matchingSpellings, storageLookupKey } from './spelling.ts'
import { isPatchName } from './external-patches.ts'
import { distributionPath, editionFile, publicDistributionPath } from './distribution-path.ts'
import { zipNameEncoding, type ZipNameEncoding } from '../../formats/zip/names.ts'
import { legacyNameEncoding, type LegacyNameEncoding } from '../../formats/text/legacy-names.ts'
import { scriptEncoding, type ScriptEncoding } from '../script/text-encoding.ts'
import { isZipName, isZipOrExecutableName } from '../../formats/archive-names.ts'
import { discAddress, extractStorageName, extractStoragePath, nativeDiscPath, normalizeResourcePath, parseStoragePath, storageDirectoryPath, storageFilePath, toPublicStoragePath } from './public-path.ts'

/** Host startup configuration; these are not TJS Storages properties. */
export interface GameEncodings {
  zipEncoding?: ZipNameEncoding
  scriptEncoding?: ScriptEncoding
  /** CUE filenames follow the disc author's code page independently of game scripts. */
  cueEncoding?: ScriptEncoding
  /** Non-Unicode names and volume labels on the primary ISO filesystem. */
  discNameEncoding?: LegacyNameEncoding
  /** Explicit imported .reg resource; omitted never reads a registry file. */
  registryFile?: string
}
export function registryResourceFile(value: unknown): string | undefined {
  if (value === undefined) return
  if (typeof value !== 'string' || !value.length || value.length > 4096 || value.includes('\0'))
    throw new Error('Invalid game registry resource')
  const selected = editionFile(value)
  const path = selected ? publicDistributionPath(selected.distribution) + '>' + selected.member
    : toPublicStoragePath(storageFilePath(nativeDiscPath(value) ?? value))
  if (path.length > 4096) throw new Error('Game registry resource exceeds the path limit')
  return path
}
export function copyGameEncodings(value: GameEncodings): GameEncodings {
  const zip = zipNameEncoding(value.zipEncoding), script = scriptEncoding(value.scriptEncoding),
    cue = scriptEncoding(value.cueEncoding, ' CUE '), disc = legacyNameEncoding(value.discNameEncoding, '光盘文件名'),
    registryFile = registryResourceFile(value.registryFile)
  return {
    ...(zip === 'cp437' ? {} : { zipEncoding: zip }),
    ...(script === 'auto' ? {} : { scriptEncoding: script }),
    ...(cue === 'auto' ? {} : { cueEncoding: cue }),
    ...(disc === 'cp437' ? {} : { discNameEncoding: disc }),
    ...(registryFile === undefined ? {} : { registryFile }),
  }
}
interface GamePatches { externalPatches?: readonly string[] }
export type ProjectSelection = ({ mode: 'collection' } |
  { mode: 'auto'; executableDirectory?: string; executable?: string } |
  {
    mode: 'root'
    directory: string
    executableDirectory?: string
    executable?: string
    distribution?: string
    bootDisc?: string
    /** The player typed a ZIP>XP3>folder. Library projects have already
     * resolved the ZIP chain and never carry this import hint. */
    typedDistribution?: true
  }) & GameEncodings & GamePatches
/** Frozen logical addresses, relative to the imported namespace. */
export interface GameProject extends GamePatches { directory: string; executableDirectory: string; executable?: string; distribution?: string; bootDisc?: string }

function copyPatches(value: unknown, allowPackage = false): GamePatches {
  if (value === undefined) return {}
  if (!Array.isArray(value) || value.length > 10000) throw new Error('无效的外置补丁列表。')
  if (!value.length) return {}
  const names = new Set<string>(), paths: string[] = []
  for (const input of value) {
    if (typeof input !== 'string' || input.length > 4096) throw new Error('无效的外置补丁路径。')
    const parts = input.split('>').map(part => {
      if (/(?:^|[\\/])\.*$/.test(part)) throw new Error('无效的外置补丁路径。')
      return normalizeResourcePath(part)
    })
    const path = parts.join('>')
    // A package by itself is an import hint. The library stores only the
    // actual resolved files, never a scan instruction for a future launch.
    if (allowPackage && (isZipName(path) || (parts.length === 1 && isZipOrExecutableName(path)))) {
      paths.push(distributionPath(path))
      continue
    }
    if (parts.length > 1) {
      if (!isZipOrExecutableName(parts[0]!)) throw new Error('请使用 ZIP 发行包中的 XP3 补丁路径。')
      distributionPath(parts.slice(0, -1).join('>'))
    }
    const name = extractStorageName(path).toLowerCase()
    if (!isPatchName(name)) throw new Error('外置补丁应使用 patch.xp3、patch2.xp3 等原版文件名。')
    if (names.has(name)) throw new Error('选中了同名外置补丁：' + name)
    names.add(name)
    paths.push(path)
  }
  return { externalPatches: Object.freeze(paths.sort()) }
}

function directory(value: unknown): string {
  if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid project directory')
  const path = nativeDiscPath(value) ?? value
  return storageDirectoryPath(path === '' ? './' : /[\\/>]$/.test(path) ? path : path + '/')
}
/** The player removes the distribution prefix before mounting the project.
 * TJS sees just the installed XP3 and its root. */
function packagedXp3Root(input: unknown) {
  if (typeof input !== 'string' || input.length > 4096) return
  const parts = input.split('>')
  if (parts.length < 3) return
  const folder = parts.pop()!, xp3 = parts.pop()!
  if (!/\.xp3$/i.test(xp3) || !isZipOrExecutableName(parts[0]!)) return
  const archive = storageFilePath(normalizeResourcePath(xp3))
  return { distribution: distributionPath(parts.join('>')), directory: directory(archive + '>' + folder),
    programDirectory: extractStoragePath(archive) }
}
function executablePath(value: unknown, base: string): string {
  if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid executable selection')
  const path = storageFilePath(nativeDiscPath(value) ?? value, base)
  if (path.includes('>')) throw new Error('Executable cannot be an archive member')
  return toPublicStoragePath(path)
}
/** Player-only selectors. Split the edition from its optional launcher here,
 * without allowing scripts to traverse multiple archive boundaries. */
export function packagedProjectPath(path: string): { distribution: string; member?: string } | undefined {
  if (!path.includes('>') || discAddress(path)) return
  if (isZipName(path)) return { distribution: distributionPath(path) }
  const selected = editionFile(path)
  if (selected) return isBootMedium(selected.member) || /\.(?:exe|xp3)$/i.test(selected.member) ? selected : undefined
  const [distribution, member] = storageFilePath(path).split('>')
  if (isZipOrExecutableName(distribution!) && (isBootMedium(member!) || /\.(?:exe|xp3)$/i.test(member!)))
    return { distribution: distribution!, member }
}
function bootDiscPath(value: unknown): string {
  if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid boot disc')
  const path = storageFilePath(value)
  if (discAddress(path) || path.includes('>') || !isBootMedium(path)) throw new Error('Expected an imported ISO, UDF, NRG, BIN, IMG, CUE or CCD')
  return path
}
export function copyGameProject(value?: GameProject): GameProject | undefined {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object') throw new Error('Invalid game project')
  const executableDirectory = directory(value.executableDirectory)
  const result = { directory: directory(value.directory), executableDirectory, ...copyPatches(value.externalPatches),
    ...(value.executable === undefined ? {} : { executable: executablePath(value.executable, executableDirectory) }),
    ...(value.bootDisc === undefined ? {} : { bootDisc: bootDiscPath(value.bootDisc) }),
    ...(value.distribution === undefined ? {} : { distribution: distributionPath(value.distribution) }) }
  if (result.executableDirectory.includes('>')) throw new Error('Executable directory cannot be inside an archive')
  const drive = discAddress(result.executableDirectory)?.drive
  if (Boolean(drive) !== Boolean(result.bootDisc) || discAddress(result.directory)?.drive !== drive ||
      (result.executable && discAddress(result.executable)?.drive !== drive))
    throw new Error('Disc project paths must refer to the same boot disc')
  return Object.freeze(result)
}
export function copyProjectSelection(value?: ProjectSelection): ProjectSelection {
  if (value === undefined) return { mode: 'collection' }
  if (!value || typeof value !== 'object') throw new Error('Invalid project selection')
  const encodings = copyGameEncodings(value), patches = copyPatches(value.externalPatches, true)
  if (value.mode === 'collection' && patches.externalPatches) throw new Error('请先选择游戏位置，再添加外置补丁。')
  if (value.mode === 'collection') return { mode: 'collection', ...encodings }
  if (value.mode !== 'auto' && value.mode !== 'root') throw new Error('Unknown project selection')
  const packaged = value.mode === 'root' ? packagedXp3Root(value.directory) : undefined,
    storedPackage = value.mode === 'root' && value.distribution !== undefined ? distributionPath(value.distribution) : undefined,
    distribution = packaged?.distribution ?? storedPackage
  if (packaged && storedPackage !== undefined && packaged.distribution !== storedPackage)
    throw new Error('所选项目目录与发行包不一致。')
  const executableDirectory = directory(value.executableDirectory === '' || value.executableDirectory === undefined
    ? packaged?.programDirectory ?? '' : value.executableDirectory)
  if (executableDirectory.includes('>')) throw new Error('Executable directory cannot be inside an archive')
  let launcher: { executable?: string } = {}
  if (value.executable !== undefined) {
    if (typeof value.executable !== 'string' || value.executable.length > 4096) throw new Error('Invalid executable selection')
    if (value.executable.includes('>')) {
      const selected = packagedProjectPath(value.executable)
      if (!selected) throw new Error('Expected an ISO, UDF, NRG, BIN, IMG, CUE, CCD, EXE, XP3 or ZIP inside a distribution ZIP')
      if (distribution !== undefined) {
        if (distribution !== selected.distribution) throw new Error('所选项目目录与发行包不一致。')
        if (selected.member) launcher = { executable: toPublicStoragePath(selected.member) }
      } else {
        const path = publicDistributionPath(selected.distribution) + (selected.member ? '>' + selected.member : '')
        if (path.length > 4096) throw new Error('Invalid executable selection')
        launcher = { executable: path }
      }
    } else {
      const normalized = executablePath(value.executable, isBootMedium(value.executable) ? '' : executableDirectory)
      // Keep relative ZIPs distinguishable from explicit game:// addresses.
      // Actual imported files resolve the old directory-relative location;
      // only a missing bare name can also select an outer package at the root.
      // A bare XP3 may identify its basename in a wrapped release. Preserve
      // an absolute game://./ name as an exact path, including at the root.
      const relativeZip = value.mode === 'auto' && isZipName(value.executable) && !/^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(value.executable)
      const bareXp3 = !executableDirectory && /^[^\\/:>]+\.xp3$/i.test(value.executable)
      launcher = { executable: relativeZip || bareXp3 ? value.executable.replaceAll('\\', '/') : normalized }
    }
  }
  if (value.mode === 'root') return { mode: 'root', directory: packaged?.directory ?? directory(value.directory), executableDirectory, ...launcher, ...encodings, ...patches,
    ...(value.bootDisc === undefined ? {} : { bootDisc: bootDiscPath(value.bootDisc) }),
    ...(distribution && (packaged || value.typedDistribution === true) && { typedDistribution: true as const }),
    ...(distribution === undefined ? {} : { distribution }) }
  return { mode: 'auto', executableDirectory, ...launcher, ...encodings, ...patches }
}

/** Use the imported spelling or the combined EXE that supplies the selected
 * project root. Ordinary sibling executables alone do not identify a launcher. */
export function projectExecutableResource<T extends Pick<Resource, 'name' | 'aliasOf'>>(
  resources: readonly T[], project: GameProject, selected = project.executable,
): T | undefined {
  const candidates = resources.filter(({ name, aliasOf }) => !aliasOf && !name.includes('>') && /\.exe$/i.test(name))
  if (selected !== undefined) {
    const path = parseStoragePath(selected)
    const matches = matchingSpellings(candidates, path, entry => entry.name)
    if (matches.length > 1) throw new Error('Ambiguous executable: ' + path)
    return matches[0]
  }
  const local = candidates.filter((entry) => extractStoragePath(entry.name).toLowerCase() === project.executableDirectory.toLowerCase())
  if (local.length === 1) return local[0]
  return local.find((entry) => project.directory.startsWith(entry.name + '>') && !/(?:^|\/)data\.exe$/i.test(entry.name))
}
export function findProjectExecutable(resources: readonly Resource[], project: GameProject, selected = project.executable): string | undefined {
  return projectExecutableResource(resources, project, selected)?.name
}

/** A launcher's basename can be decomposed independently of its .cf and
 * .cfu. Keep the installed folder fixed when looking for its siblings. */
export function launcherConfigKey(path: string): string {
  return extractStoragePath(path).toLowerCase() + storageLookupKey(extractStorageName(path))
}

/** Automatic launch may see a game and its setup tools together. Inspect the
 * stored XP3 mark only. Two marked programs need the player's choice. */
async function findCombinedExecutable(executables: readonly Resource[], probe: (file: Resource) => Promise<boolean>): Promise<Resource | undefined> {
  let found: Resource | undefined
  for (const file of executables) {
    if (!await probe(file)) continue
    if (found) throw new Error('找到多个内嵌 XP3 的游戏程序，请在“游戏程序名”填写要启动的文件名。')
    found = file
  }
  return found
}

/** Decide only from actual imported files/indices. Never execute an EXE or
 * search an arbitrary descendant for a startup script. A selected but broken
 * project is an error, not permission to fall back to a different game. */
export function selectProject(resources: readonly Resource[], requested?: ProjectSelection,
  deferArchiveIndex = false, knownDirectories: readonly string[] = []): GameProject | undefined {
  const selection = copyProjectSelection(requested)
  if (selection.mode === 'collection') return undefined
  const files = new Map(resources.filter((file) => !file.aliasOf).map((file) => [file.name, file])),
    directories = new Set([''])
  // Observed ZIP/disc directories need not contain files. ZIP records may
  // also omit parents; retain existing qualified optical roots as supplied.
  for (const path of knownDirectories) {
    const name = directory(path)
    directories.add(name)
    if (!discAddress(name)) for (let at = 0; at < name.length; at++)
      if (name[at] === '/' || name[at] === '>') directories.add(name.slice(0, at + 1))
  }
  for (const file of files.values()) {
    if (file.archiveKind || deferArchiveIndex && !file.name.includes('>')) directories.add(file.name + '>')
    for (let at = 0; at < file.name.length; at++)
      if (file.name[at] === '/' || file.name[at] === '>') directories.add(file.name.slice(0, at + 1))
  }
  const match = (name: string, candidates: typeof files | typeof directories, explicit = false): string | undefined => {
    // Resolve the player's folder once. Native sibling discovery inside
    // that folder must not borrow data.xp3 from an equivalent neighbour.
    if (candidates.has(name)) return name
    const lower = name.toLowerCase()
    const matches = explicit ? matchingSpellings(candidates.keys(), name, entry => entry)
      : [...candidates.keys()].filter(entry => entry.toLowerCase() === lower)
    if (matches.length > 1) throw new Error(`Ambiguous project path: ${name}`)
    return matches[0]
  }, required = (name: string) => {
    const path = match(name, directories, true)
    if (path === undefined) throw new Error(`Project directory not found: ${name || './'}`)
    return path
  }, executableDirectory = required(selection.executableDirectory ?? '')
  if (selection.mode === 'root') return copyGameProject({ directory: required(selection.directory), executableDirectory })
  const archive = (name: string): string | undefined => {
    const path = match(name, files)
    if (path === undefined) return undefined
    if (!deferArchiveIndex && !files.get(path)!.archiveKind) throw new Error(`Selected project is not a supported archive: ${path}`)
    return path + '>'
  }
  let chosen = match(executableDirectory + 'content-data/', directories)
  chosen ??= archive(executableDirectory + 'data.xp3')
  chosen ??= archive(executableDirectory + 'data.exe')
  if (chosen === undefined && selection.executable !== undefined) {
    const path = match(parseStoragePath(selection.executable), files, true)
    if (path === undefined) throw new Error('Selected executable was not imported')
    if (files.get(path)!.archiveKind === 'xp3') chosen = path + '>'
  }
  chosen ??= match(executableDirectory + 'data/', directories)
  return copyGameProject({ directory: chosen ?? executableDirectory, executableDirectory })
}

/** Native project selection tests the raw data.xp3/data.exe existence. Only
 * the self-combined EXE step probes an XP3 mark; no archive index is opened. */
export async function selectProjectLazy(resources: readonly Resource[], requested: ProjectSelection | undefined,
  reader: ArchiveReader, checkpoint: () => Promise<void>,
  probe = (file: Resource) => reader.probeXp3(file, checkpoint),
  knownDirectories: readonly string[] = []): Promise<GameProject | undefined> {
  const selection = copyProjectSelection(requested)
  if (selection.mode === 'collection') return undefined
  if (selection.mode === 'root' && selection.directory.includes('>') && !selection.directory.endsWith('>')) {
    const delimiter = selection.directory.indexOf('>'),
      root = selectProject(resources, { ...selection, directory: selection.directory.slice(0, delimiter + 1) }, true, knownDirectories)!,
      resolver = new StorageResolver('', false, reader, checkpoint)
    resolver.mount([...resources])
    try {
      const directory = await resolver.listDirectory(root.directory + selection.directory.slice(delimiter + 1))
      return copyGameProject({ ...root, directory: directory.name })
    } finally { resolver.dispose() }
  }
  const selected = selectProject(resources, selection.mode === 'auto'
    ? { ...selection, executable: undefined } : selection, true, knownDirectories)!
  if (selection.mode !== 'auto') return selected
  const fallback = selected.executableDirectory,
    atSelfStep = selected.directory.toLowerCase() === fallback.toLowerCase() ||
      selected.directory.toLowerCase() === (fallback + 'data/').toLowerCase()
  if (!atSelfStep) return selected
  let executable: Resource | undefined
  if (selection.executable === undefined) {
    const candidates = resources.filter((file) => !file.aliasOf && !file.name.includes('>') && /\.exe$/i.test(file.name) &&
      extractStoragePath(file.name).toLowerCase() === fallback.toLowerCase())
    executable = await findCombinedExecutable(candidates, probe)
  } else {
    const resolver = new StorageResolver()
    resolver.mount([...resources])
    const named = resolver.find(parseStoragePath(selection.executable))
    if (!named) throw new Error('Selected executable was not imported')
    await checkpoint()
    if (await probe(named)) executable = named
  }
  await checkpoint()
  return executable ? copyGameProject({ ...selected, directory: executable.name + '>' }) : selected
}
