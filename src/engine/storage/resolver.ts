import type { ArchiveReader, DiscRevision, Resource } from '../ports/storage.ts'
import type { CddaDiscs } from './cdda.ts'
import { resourceReadBounds } from './resource-source.ts'
import { StorageArchives, type OpenArchive } from './archives.ts'
import { StorageSpellingIndex, storageLookupKey } from './spelling.ts'
import { TvpError } from '../system/tvp-error.ts'
import { isArchiveName, normalizeArchiveMemberSeparators } from '../../formats/archive-names.ts'

import { discAddress, discStoragePath, extractStorageName, nativeDiscPath, normalizeResourcePath, parseStoragePath, storageDirectoryPath } from './public-path.ts'

// Kept as the strict relative import/key boundary for existing callers.
export const normalizePath = normalizeResourcePath

export function normalizeStorageName(input: string, directory = false): string {
  const delimiter = input.indexOf('>')
  if (delimiter < 0) return normalizePath(input)
  if (input.indexOf('>', delimiter + 1) >= 0)
    throw new Error('Nested archive addresses are not supported')
  const archive = normalizePath(input.slice(0, delimiter))
  const entry = normalizeArchiveMemberSeparators(input.slice(delimiter + 1))
  return archive + '>' + (directory && !entry ? '' : normalizePath(entry))
}

type AliasSearch = 'all' | 'identified'

// Both the Win32 file medium and the stock archive index fold ASCII A–Z.
// Keep the imported spelling in addresses handed back to the script.
const autoPathKey = (name: string) => name.replace(/[A-Z]/g, (letter) => letter.toLowerCase())

/** Built once per search revision. Lowercase names need no second entry,
 * including most ASCII-folded AutoPath keys. Keep the original spelling
 * so replacing a patch updates the winner without adding a collision. */
class Spellings<T> {
  private readonly exact = new Map<string, T>()
  private readonly spellings = new StorageSpellingIndex()
  get entries(): ReadonlyMap<string, T> { return this.exact }

  set(name: string, value: T): void {
    if (!this.exact.has(name)) this.spellings.add(name)
    this.exact.set(name, value)
  }

  find(name: string, underlying?: (path: string) => string | undefined): T | undefined {
    const key = this.spellings.find(name, this.exact, 'resource name', { underlying })
    return key === undefined ? undefined : this.exact.get(key)
  }
}

/** Case conversion and composition can both change the prefix length.
 * Compare whole directories and take children only from the winning one. */
function directoryMatcher(path: string, alias = false) {
  const depth = path.match(/[/>]/g)?.length ?? 0, native = alias ? autoPathKey(path) : undefined
  const lower = path.toLowerCase(), composed = lower.normalize('NFC')
  let best = 0, match: string | undefined, ambiguous = false
  const matches = (stored: string) => {
    if (stored.startsWith(path)) {
      match = path
      ambiguous = false
      return true
    }
    if (match === path) return false
    let separators = 0
    for (let i = 0; i < stored.length; i++) {
      if ((stored[i] !== '/' && stored[i] !== '>') || ++separators !== depth) continue
      const prefix = stored.slice(0, i + 1), folded = prefix.toLowerCase()
      const rank = native !== undefined && autoPathKey(prefix) === native ? 3 :
        folded === lower ? 2 : folded.normalize('NFC') === composed ? 1 : 0
      if (!rank || rank < best) return false
      if (rank > best) {
        match = prefix
        best = rank
        ambiguous = false
      } else if (match !== prefix) ambiguous = true
      return true
    }
    return false
  }
  return { matches, selected() {
    if (ambiguous) throw new Error(`Ambiguous storage directory: ${path}`)
    return match
  } }
}

/** Apply the same prefix matching during project discovery, before these
 * files have been installed into a StorageResolver. */
export function installedFolder(entries: readonly Resource[], directory: string, known?: readonly string[]): string | undefined {
  const matcher = directoryMatcher(directory)
  for (const file of entries) {
    if (file.aliasOf || file.name.includes('>')) continue
    if (file.name.startsWith(directory)) return directory
    matcher.matches(file.name)
  }
  for (const path of known ?? []) matcher.matches(path + '/')
  return matcher.selected()
}

async function aliasDirectory(path: string, names: Iterable<string>, checkpoint: () => Promise<void>): Promise<string | undefined> {
  if (!path) return ''
  const matcher = directoryMatcher(path, true)
  let visited = 0
  for (const name of names) {
    if (!(++visited % 256)) await checkpoint()
    if (name.startsWith(path)) return path
    matcher.matches(name)
  }
  return matcher.selected()
}

function directoryContents(path: string, resources: Iterable<Resource>, directories: Iterable<string>, root: string) {
  const { matches, selected } = directoryMatcher(path), insideArchive = path.includes('>')
  const files: Resource[] = [], folders: string[] = []
  matches(root)
  for (const file of resources) if ((insideArchive || !file.name.includes('>')) && matches(file.name)) files.push(file)
  for (const dir of directories) if (matches(dir)) folders.push(dir)
  const name = selected()
  const children = new Set<string>(), entries: Resource[] = []
  if (name !== undefined) {
    const length = name.length
    const addChild = (stored: string) => {
      const separator = stored.slice(length).search(/[/>]/)
      if (separator < 0) return false
      children.add(stored.slice(0, length + separator + 1))
      return true
    }
    for (const file of files) if (file.name.startsWith(name) && !addChild(file.name)) entries.push(file)
    for (const dir of folders) if (dir.startsWith(name)) addChild(dir)
  }
  return { name, entries, directories: children }
}

class AutoPathTable {
  private readonly groups = new Spellings<{ directory: string; files: string | Map<string, string> }>()
  private count = 0
  private units = 0

  add(directory: string, name: string, file: string): void {
    const key = autoPathKey(name), group = this.groups.entries.get(key)
    let previous: string | undefined
    if (!group || group.directory !== directory) {
      if (group) {
        for (const old of typeof group.files === 'string' ? [group.files] : group.files.values()) {
          this.count--
          this.units -= key.length + old.length
        }
      }
      this.groups.set(key, { directory, files: file })
    } else if (typeof group.files === 'string') {
      // Only a case collision within the same winning directory needs a map.
      const old = group.files, spelling = extractStorageName(old)
      if (name === spelling) {
        previous = old
        group.files = file
      } else group.files = new Map([[spelling, old], [name, file]])
    } else {
      previous = group.files.get(name)
      group.files.set(name, file)
    }
    if (previous === undefined) this.count++
    this.units += previous === undefined ? key.length + file.length : file.length - previous.length
    if (this.count > 250000 || this.units > 16 * 1024 * 1024) throw new Error('AutoPath table exceeds metadata budget')
  }

  find(name: string): { name: string; directory: string } | undefined {
    const group = this.groups.find(autoPathKey(name))
    if (!group) return undefined
    const exact = typeof group.files === 'string' ? group.files : group.files.get(name)
    if (exact === undefined) throw new Error(`Ambiguous resource name: ${name}`)
    return { name: exact, directory: group.directory }
  }
}

export class StorageResolver {
  private readonly archives: StorageArchives
  private revision = 0
  private disposed = false
  private readonly autoTables = new Map<AliasSearch, AutoPathTable>()
  private readonly collectionTables = new Map<AliasSearch, Spellings<string>>()
  constructor(private directory = '', private readonly archiveAliases = true,
    private readonly reader?: ArchiveReader, private readonly checkpoint: () => Promise<void> = async () => {},
    private readonly discs?: Pick<CddaDiscs, 'drives' | 'filesystem'>) {
    this.archives = new StorageArchives(reader, checkpoint, () => ({
      entries: 250000 - this.files.size - this.aliases.size - this.directories.size,
      units: 16 * 1024 * 1024 - [...this.files.keys(), ...this.aliases.keys(), ...this.directories].reduce((sum, name) => sum + name.length, 0),
    }), () => this.invalidateSearch())
  }
  private files = new Map<string, Resource>()
  private readonly fileSpellings = new StorageSpellingIndex()
  private aliases = new Map<string, string>()
  private readonly aliasSpellings = new StorageSpellingIndex()
  private readonly autoPaths = new Map<string, string>()
  private directories = new Set<string>()
  private readonlyRoots = new Set<string>()
  get currentDirectory(): string { return this.directory }
  /** During TVPInitializeBaseSystems, relative script I/O belongs to the
   * launcher. AutoPaths registered then keep their absolute addresses. */
  async inLauncherDirectory(directory: string, operation: () => Promise<void>): Promise<void> {
    const project = this.directory
    if (directory === project) return operation()
    this.directory = directory
    this.invalidateSearch()
    try { await operation() }
    finally { this.directory = project; this.invalidateSearch() }
  }
  async qualifyDrive(path: string): Promise<string> {
    const disc = discAddress(nativeDiscPath(path) ?? path)
    if (!disc) return path
    if (!(await this.discs?.drives())?.includes(disc.drive)) throw new TvpError('TVPUnsupportedMediaName', [disc.drive.toLowerCase()], 'CD drive is not bound')
    return discStoragePath(disc.drive, disc.path)
  }
  async discRoots(): Promise<string[]> {
    return (await this.discs?.drives() ?? []).map((drive) => discStoragePath(drive, ''))
  }
  mount(resources: Resource[], options: { directories?: readonly string[]; readonlyRoots?: readonly string[] } = {}): void {
    this.check()
    // Validate the entire mount before mutating the active namespace.
    const prepared = resources.map((resource) => ({
      resource,
      name: normalizeStorageName(resource.name),
      aliasOf: resource.aliasOf === undefined ? undefined : normalizeStorageName(resource.aliasOf),
    }))
    const available = new Set([...this.files.keys(), ...prepared.filter((entry) => entry.aliasOf === undefined).map((entry) => entry.name)])
    const aliasNames = new Set([...this.aliases.keys(), ...prepared.filter((entry) => entry.aliasOf !== undefined).map((entry) => entry.name)])
    const directory = (value: string) => {
      const name = normalizeResourcePath(value)
      if (name.includes('>')) throw new Error('Mounted directory cannot address an archive member')
      return name + '/'
    }, addedDirectories = (options.directories ?? []).map(directory),
      roots = (options.readonlyRoots ?? []).map(directory),
      allDirectories = new Set([...this.directories, ...addedDirectories, ...roots])
    for (const { name } of prepared) this.assertOutsideReadonly(name)
    for (const name of addedDirectories) this.assertOutsideReadonly(name)
    for (const root of roots) if (this.hasTree(root)) throw new Error('Read-only import namespace already exists')
    if (available.size + aliasNames.size + allDirectories.size > 250000 ||
        [...available, ...aliasNames, ...allDirectories].reduce((sum, name) => sum + name.length, 0) > 16 * 1024 * 1024)
      throw new Error('Mount exceeds namespace metadata budget')
    for (const { name, aliasOf } of prepared) {
      if (aliasOf !== undefined && (!aliasOf.includes('>') || name.includes('>') ||
          name !== aliasOf.slice(aliasOf.indexOf('>') + 1) || !available.has(aliasOf)))
        throw new Error(`Invalid archive compatibility alias: ${name}`)
    }
    for (const { resource, name, aliasOf } of prepared) {
      if (aliasOf === undefined) this.files.set(name, { ...resource, name, cacheToken: {} })
      else this.aliases.set(name, aliasOf)
      const spellings = aliasOf === undefined ? this.fileSpellings : this.aliasSpellings
      spellings.add(name)
    }
    this.directories = allDirectories
    for (const root of roots) this.readonlyRoots.add(storageLookupKey(root))
    this.invalidateSearch()
    this.archives.trim()
  }
  addAutoPath(path: string): void {
    const normalized = storageDirectoryPath(path, this.currentDirectory)
    const key = autoPathKey(normalized)
    if (!this.autoPaths.has(key)) this.autoPaths.set(key, normalized)
    this.invalidateSearch()
  }
  removeAutoPath(path: string): void {
    const normalized = storageDirectoryPath(path, this.currentDirectory)
    this.autoPaths.delete(autoPathKey(normalized))
    this.invalidateSearch()
  }
  candidates(path: string): string[] {
    const normalized = parseStoragePath(path, this.currentDirectory)
    if (!normalized || /[/>]$/.test(normalized)) return [normalized]
    const basename = normalized.split(/[/>]/).at(-1)!
    const paths = [...this.autoPaths.values()].reverse()
    return [normalized, ...paths.map((prefix) => prefix + basename)]
  }
  find(path: string): Resource | undefined {
    const name = this.fileSpellings.find(path, this.files)
    return name === undefined ? undefined : this.files.get(name)
  }
  private fallback(path: string): Resource | undefined {
    if (!this.archiveAliases) return undefined
    const name = this.aliasSpellings.find(path, this.aliases, 'archive compatibility alias')
    return name === undefined ? undefined : this.files.get(this.aliases.get(name)!)
  }
  /** A package's bare import aliases are a Web startup convenience, not files
   * in the real current directory. They must not preempt KAG's patch paths.
   * Folder auto paths can still address the imported package's virtual root. */
  lookup(path: string, overlay?: (name: string) => Resource | undefined): Resource | undefined {
    const [direct, ...searched] = this.candidates(path),
      current = overlay?.(direct!) ?? this.find(direct!)
    if (current) return current
    const requested = autoPathKey(extractStorageName(direct!))
    let unicodeFallback: Resource | undefined, ambiguous = false, best = 0
    for (const candidate of searched) {
      const resource = overlay?.(candidate) ?? this.find(candidate) ?? this.fallback(candidate)
      if (!resource) continue
      const key = autoPathKey(extractStorageName(resource.name))
      if (key === requested) return resource
      const rank = key.toLowerCase() === requested.toLowerCase() ? 2 : 1
      if (!unicodeFallback || rank > best) {
        unicodeFallback = resource
        best = rank
        ambiguous = false
      } else if (rank === best && autoPathKey(extractStorageName(unicodeFallback.name)) !== key) ambiguous = true
    }
    if (ambiguous) throw new Error(`Ambiguous resource name: ${path}`)
    return unicodeFallback ?? this.fallback(direct!)
  }
  resolve(path: string): Resource {
    const resource = this.lookup(path)
    if (resource) return resource
    throw new TvpError('TVPCannotFindStorage', [path], `Resource not found: ${path}`)
  }
  exists(path: string): boolean {
    try {
      this.resolve(path)
      return true
    } catch (error) {
      if (error instanceof TvpError && error.tvpMessage.id === 'TVPCannotFindStorage') return false
      throw error
    }
  }
  invalidateSearch(): void { this.revision++; this.autoTables.clear(); this.collectionTables.clear() }
  discChanged(drive: string): void {
    this.archives.forgetDrive(drive.toUpperCase())
    this.invalidateSearch()
  }
  discRevision(logical: string): DiscRevision | undefined {
    return this.archives.discRevision(logical)
  }
  /** Reserve against real/alias files, directories, and case-folded spelling;
   * callers include save-overlay names in the same final synchronous check. */
  hasTree(prefix: string, extraPaths: readonly string[] = []): boolean {
    const root = storageLookupKey(normalizeResourcePath(prefix)), beginning = root + '/'
    return [...this.files.keys(), ...this.aliases.keys(), ...this.directories, ...extraPaths].some((key) => {
      const name = storageLookupKey(key.replace(/\/$/, ''))
      return name === root || name.startsWith(beginning) || root.startsWith(name + '/')
    })
  }
  isReadonlyImport(path: string): boolean {
    const name = storageLookupKey(path.replace(/\/$/, ''))
    for (const prefix of this.readonlyRoots) {
      if (name === prefix.slice(0, -1) || name.startsWith(prefix)) return true
    }
    return false
  }
  private assertOutsideReadonly(path: string): void {
    if (this.isReadonlyImport(path)) throw new Error('Dropped storage is read-only')
    const parent = storageLookupKey(path.replace(/\/$/, '')) + '/'
    for (const root of this.readonlyRoots) if (root.startsWith(parent)) throw new Error('Dropped storage is read-only')
  }
  assertWritable(path: string): void {
    const name = parseStoragePath(path)
    if (discAddress(name)) throw new TvpError('TVPCannotOpenStorage', [name], 'CD storage is read-only')
    this.assertOutsideReadonly(name)
  }
  private check(): void { if (this.disposed) throw new Error('Storage resolver is disposed') }
  private member(index: OpenArchive, member: string): Resource | undefined {
    const name = index.spellings.find(member, index.entries, 'resource name', { prefix: index.name + '>' })
    return name === undefined ? undefined : index.entries.get(name)
  }
  /** Exact canonical address only: no current-directory or AutoPath search. */
  async findAsync(path: string, overlay?: (name: string) => Resource | undefined): Promise<Resource | undefined> {
    this.check()
    const logical = parseStoragePath(path), direct = overlay?.(logical) ?? this.find(logical)
    if (direct) return direct
    const delimiter = logical.indexOf('>'), revision = this.archives.discRevision(logical)
    if (delimiter < 0) {
      const disc = discAddress(logical)
      if (!disc || !disc.path || disc.path.endsWith('/')) return undefined
      const fs = await this.discs?.filesystem(disc.drive), source = await fs?.file(disc.path)
      this.check()
      if (revision !== this.archives.discRevision(logical)) return this.findAsync(path, overlay)
      if (!source) return undefined
      return { name: logical, size: source.size, cacheToken: source, source, read: () => {
        resourceReadBounds(source.size, 0, source.size)
        return source.read(0, source.size)
      } }
    }
    const name = logical.slice(0, delimiter), member = logical.slice(delimiter + 1),
      raw = await this.findAsync(name, overlay)
    if (revision !== this.archives.discRevision(logical)) return this.findAsync(path, overlay)
    if (!raw) throw new TvpError('TVPCannotOpenStorage', [name], `Archive resource not found: ${name}`)
    const index = await this.archives.open(raw)
    this.check()
    if (!index) throw new Error(`Unsupported archive: ${name}`)
    return this.member(index, member)
  }
  private async aliasesAsync(overlay: ((name: string) => Resource | undefined) | undefined,
    aliasSearch: AliasSearch): Promise<Spellings<string>> {
    for (;;) {
      this.check()
      const revision = this.revision
      const cached = this.collectionTables.get('all') ?? this.collectionTables.get(aliasSearch)
      if (cached) return cached
      const table = new Spellings<string>()
      let units = 0, visited = 0
      for (const [name, canonical] of this.aliases) {
        if (!(++visited % 256)) await this.checkpoint()
        table.set(name, canonical)
        units += name.length + canonical.length
      }
      if (this.reader) for (const mounted of this.files.values()) {
        this.check()
        if (!(++visited % 256)) await this.checkpoint()
        if (mounted.name.includes('>') || mounted.archiveAliases === false) continue
        const raw = overlay?.(mounted.name) ?? mounted
        // Imported range sources can identify even a renamed package without
        // materializing it. An embedding's ordinary read-only image or sound
        // must not be read in full to look for an unrelated optional asset.
        if (aliasSearch === 'identified' && !raw.source && !raw.archiveKind && mounted.archiveAliases !== true &&
            !this.archives.recognized(raw) && !isArchiveName(raw.name)) continue
        if (raw.source && this.reader.probeArchive && !await this.archives.candidate(raw)) continue
        const index = await this.archives.open(raw)
        if (index) for (const [name, resource] of index.entries) {
          if (!(++visited % 256)) await this.checkpoint()
          const old = table.entries.get(name)
          units += name.length + resource.name.length - (old ? name.length + old.length : 0)
          if (table.entries.size + (old ? 0 : 1) > 250000 || units > 16 * 1024 * 1024)
            throw new Error('Archive compatibility aliases exceed metadata budget')
          table.set(name, resource.name)
        }
      }
      if (revision !== this.revision) continue
      this.check()
      if (aliasSearch === 'all') this.collectionTables.delete('identified')
      this.collectionTables.set(aliasSearch, table)
      return table
    }
  }
  private async buildAutoTable(overlay: ((name: string) => Resource | undefined) | undefined,
    overlayResources: readonly Resource[], aliasSearch: AliasSearch): Promise<AutoPathTable> {
    for (;;) {
      this.check()
      const revision = this.revision
      const cached = this.autoTables.get('all') ?? this.autoTables.get(aliasSearch)
      if (cached) return cached
      const entries = new AutoPathTable(), paths = [...this.autoPaths.values()]
      let visited = 0
      for (const path of paths) {
        const disc = discAddress(path)
        if (disc && !path.includes('>')) {
          const fs = await this.discs?.filesystem(disc.drive)
          for (const child of await fs?.list(disc.path) ?? []) {
            if (!(++visited % 256)) await this.checkpoint()
            if (child.directory) continue
            const logical = discStoragePath(disc.drive, disc.path + child.name)
            entries.add(path, extractStorageName(logical), logical)
          }
          continue
        }
        const directory = await this.directoryEntries(path, overlay, overlayResources, true),
          realNames = this.archiveAliases && !path.includes('>') ? new Set<string>() : undefined
        for (const resource of directory.entries) {
          if (!(++visited % 256)) await this.checkpoint()
          const basename = extractStorageName(resource.name)
          entries.add(path, basename, resource.name)
          realNames?.add(autoPathKey(basename))
        }
        if (realNames) {
          const aliases = (await this.aliasesAsync(overlay, aliasSearch)).entries
          const prefix = await aliasDirectory(path, aliases.keys(), this.checkpoint)
          if (prefix === undefined) continue
          for (const [name, canonical] of aliases) {
            if (!(++visited % 256)) await this.checkpoint()
            if (!name.startsWith(prefix)) continue
            const relative = name.slice(prefix.length)
            if (relative && !relative.includes('/') && !realNames.has(autoPathKey(relative))) entries.add(path, relative, canonical)
          }
        }
      }
      if (revision !== this.revision) continue
      this.check()
      if (aliasSearch === 'all') this.autoTables.delete('identified')
      this.autoTables.set(aliasSearch, entries)
      return entries
    }
  }
  async lookupAsync(path: string, overlay?: (name: string) => Resource | undefined,
    overlayResources: readonly Resource[] = [], aliasSearch: AliasSearch = 'all',
    media?: Set<DiscRevision>): Promise<Resource | undefined> {
    this.check()
    const direct = parseStoragePath(await this.qualifyDrive(path), this.currentDirectory)
    // File existence/placement cannot open an archive directory. Its trailing
    // delimiter already proves it is not a file, including missing or corrupt
    // packages; directory enumeration still validates the actual archive.
    if (!direct || /[/>]$/.test(direct)) return undefined
    if (media) {
      const revision = this.archives.discRevision(direct)
      if (revision) media.add(revision)
    }
    const revision = this.revision, current = await this.findAsync(direct, overlay)
    this.check()
    if (current) return current
    const basename = direct.split(/[/>]/).at(-1)!, table = await this.buildAutoTable(overlay, overlayResources, aliasSearch)
    this.check()
    if (revision !== this.revision || table !== (this.autoTables.get('all') ?? this.autoTables.get(aliasSearch)))
      return this.lookupAsync(path, overlay, overlayResources, aliasSearch, media)
    const placed = table.find(basename)
    if (media) {
      // Paths registered later win. An empty higher-priority drive could
      // supply the next disc's copy, but a lower-priority one cannot.
      for (const directory of [...this.autoPaths.values()].reverse()) {
        const revision = this.archives.discRevision(directory)
        if (revision) media.add(revision)
        if (directory === placed?.directory) break
      }
    }
    if (placed) return this.findAsync(placed.name, overlay)
    if (this.archiveAliases) {
      const aliases = await this.aliasesAsync(overlay, aliasSearch)
      this.check()
      // Building a collection can discover an archive or yield to a mount.
      // A new loose file or patch must still take priority over its aliases.
      if (table !== (this.autoTables.get('all') ?? this.autoTables.get(aliasSearch)))
        return this.lookupAsync(path, overlay, overlayResources, aliasSearch, media)
      const canonical = aliases.find(direct)
      if (canonical) return this.findAsync(canonical, overlay)
    }
    return undefined
  }
  async resolveAsync(path: string, overlay?: (name: string) => Resource | undefined): Promise<Resource> {
    const found = await this.lookupAsync(path, overlay)
    if (!found) throw new TvpError('TVPCannotFindStorage', [path], `Resource not found: ${path}`)
    return found
  }
  private async directoryEntries(path: string, overlay?: (name: string) => Resource | undefined,
    overlayResources: readonly Resource[] = [], autoPath = false): Promise<ReturnType<typeof directoryContents>> {
    const delimiter = path.indexOf('>')
    const mounted = () => {
      if (!overlayResources.length) return directoryContents(path, this.files.values(), this.directories, '')
      const files = new Map(this.files)
      for (const resource of overlayResources) files.set(resource.name, resource)
      return directoryContents(path, files.values(), this.directories, '')
    }
    if (delimiter < 0) return mounted()
    const name = path.slice(0, delimiter), revision = this.archives.discRevision(name), raw = await this.findAsync(name, overlay)
    if (revision !== this.archives.discRevision(name)) return this.directoryEntries(path, overlay, overlayResources, autoPath)
    // Explicit pre-mounted member fixtures remain usable without a container.
    if (!raw) {
      const direct = mounted()
      if (direct.name !== undefined || autoPath && discAddress(name)) return direct
      throw new TvpError('TVPCannotOpenStorage', [name], `Archive resource not found: ${name}`)
    }
    const index = await this.archives.open(raw)
    if (!index) throw new Error(`Unsupported archive: ${name}`)
    return directoryContents(raw.name + path.slice(delimiter), index.entries.values(), index.directories, raw.name + '>')
  }
  /** One canonical directory, never recursive. Raw containers are ordinary
   * files; their candidate archive directories open only when entered. */
  async listDirectory(path: string, overlayResources: readonly Resource[] = []): Promise<{
    name: string; entries: { name: string; size: number }[]; directories: string[]
  }> {
    this.check()
    const name = parseStoragePath(await this.qualifyDrive(path))
    if (name && !/[/>]$/.test(name)) throw new Error('Expected storage directory')
    const disc = discAddress(name), revision = this.discRevision(name)
    if (disc && !name.includes('>')) {
      const fs = await this.discs?.filesystem(disc.drive), children = await fs?.list(disc.path)
      this.check()
      if (revision && !revision.current) return this.listDirectory(path, overlayResources)
      if (!children) throw new Error(`Storage directory not found: ${name}`)
      const entries: { name: string; size: number }[] = [], directories: string[] = []
      for (const child of children) {
        const childPath = discStoragePath(disc.drive, disc.path + child.name)
        if (child.directory) directories.push(childPath + '/')
        else {
          entries.push({ name: childPath, size: child.size })
          if (isArchiveName(child.name)) directories.push(childPath + '>')
        }
      }
      this.check()
      return { name, entries, directories }
    }
    const overlays = new Spellings<Resource>()
    for (const resource of overlayResources) overlays.set(resource.name, resource)
    const listing = await this.directoryEntries(name, key => overlays.find(key, path => this.find(path)?.name), overlayResources)
    this.check()
    if (revision && !revision.current) return this.listDirectory(path, overlayResources)
    if (listing.name === undefined) throw new Error(`Storage directory not found: ${name}`)
    const entries: { name: string; size: number }[] = []
    for (const resource of listing.entries) {
      entries.push({ name: resource.name, size: resource.size })
      if (!name.includes('>') && await this.archives.candidate(resource)) listing.directories.add(resource.name + '>')
    }
    this.check()
    return { name: listing.name, entries, directories: [...listing.directories] }
  }
  list(): { name: string; size: number }[] {
    return this.knownResources().map(({ name, size }) => ({ name, size }))
  }
  /** Indexed names only, including nested directories. Iterating these
   * entries does not open the files inside the archive. */
  async archiveEntries(file: Resource): Promise<Iterable<Resource>> {
    this.check()
    const index = await this.archives.open(file)
    this.check()
    return index?.entries.values() ?? []
  }
  knownResources(): Resource[] {
    const all = new Map(this.files)
    for (const index of this.archives.known()) for (const resource of index.entries.values()) all.set(resource.name, resource)
    return [...all.values()]
  }
  get count(): number {
    return this.files.size + this.aliases.size
  }
  dispose(): void { this.disposed = true; this.invalidateSearch(); this.archives.dispose() }
  clear(): void {
    this.files.clear()
    this.fileSpellings.clear()
    this.aliases.clear()
    this.aliasSpellings.clear()
    this.autoPaths.clear()
    this.directories.clear()
    this.readonlyRoots.clear()
    this.invalidateSearch()
    this.archives.clear()
  }
}
