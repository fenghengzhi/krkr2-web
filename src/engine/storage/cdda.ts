import { cueLimits, cueTrackParts, parseCue, type CueSheet } from '../../formats/audio/cue.ts'
import { encodedCdFrames } from '../../formats/audio/encoded-source.ts'
import { readFlacDisc } from '../../formats/audio/flac-source.ts'
import { copyCddaDiscs, isCookedImage, isDiscImage, isDiscSheet, isDriveMedium, isFlacDiscCandidate, isTrackImage, type CddaDisc, type CddaPcmPart, type CddaPcmTrack, type DiscChange } from '../ports/cdda.ts'
import { possibleSingleTrack, readSingleTrack } from '../../formats/disc/single-track.ts'
import { parseCloneCd } from '../../formats/disc/ccd.ts'
import { neroTrackSource, readNeroLayout } from '../../formats/disc/nrg.ts'
import { dosNameDecoder, type LegacyNameEncoding } from '../../formats/text/legacy-names.ts'
import { discVolumeTrack, readDiscVolumeLabel, type DiscVolumeTrack } from '../../formats/disc/volume-label.ts'
import { sessionVolume } from '../../formats/disc/session-volume.ts'
import { cueForm2Sectors } from '../../formats/disc/cue-sectors.ts'
import type { RawForm2Sectors } from '../../formats/disc/track.ts'
import { openDiscFilesystem, type DiscFilesystem } from '../../formats/disc/filesystem.ts'
import { openResourceSource, resourceReadBounds, resourceViewBounds } from './resource-source.ts'
import { ExecutionCancelled } from '../scheduler/control.ts'
import type { ArchiveReader, ByteSource, Resource } from '../ports/storage.ts'
import { TvpError } from '../system/tvp-error.ts'
import { discAddress, extractStorageName, storageFilePath, toPublicStoragePath } from './public-path.ts'
import type { AudioResourceSources, AudioSourceLease } from './audio-sources.ts'
import { StorageResolver } from './resolver.ts'
import { editionFile } from './distribution-path.ts'
import type { BootDiscPatches } from './boot-patches.ts'
import { isZipName } from '../../formats/archive-names.ts'

/** A ZIP distribution mounts its members at the import root. A binding may
 * use that root directly or spell out the selected outer ZIP's address. */
export function distributionDiscBindings(discs: readonly CddaDisc[] | undefined, distribution: string | undefined) {
  const copied = copyCddaDiscs(discs)
  if (!copied || distribution === undefined) return copied
  return copied.flatMap((disc) => {
    const member = distributionMember(disc.cue, distribution)
    if (member) return [{ ...disc, cue: toPublicStoragePath(member) }]
    // A fully qualified disc in another edition cannot bind this candidate.
    // Keep the resulting empty list distinct from automatic drive discovery.
    return disc.cue.indexOf('>') === disc.cue.lastIndexOf('>') ? [disc] : []
  })
}

function distributionMember(cue: string, distribution?: string): string | undefined {
  const split = cue.indexOf('>')
  if (!distribution || split < 0) return
  const edition = editionFile(cue)
  if (edition) return edition.distribution.toLowerCase() === distribution.toLowerCase() ? edition.member : undefined
  // A single separator here can still name a companion archive. Never
  // interpret a multi-package selection as one game storage address.
  if (distribution.includes('>')) return
  let outer: string
  try { outer = storageFilePath(cue.slice(0, split)) } catch { return }
  if (outer.toLowerCase() !== storageFilePath(distribution).toLowerCase()) return
  const path = storageFilePath(cue)
  return path.slice(path.indexOf('>') + 1)
}

type BoundDisc = CddaDisc & { imported?: boolean; picked?: StorageResolver; revision?: number }
function dataTrackKey(track: DiscVolumeTrack): string {
  return [track.first, track.firstByte, track.end, track.layout.bytes, track.layout.payload, !!track.scrambled,
    track.session?.lba, track.session?.recognitionEnd, track.session?.udf].join('/')
}
interface DiscFile { name: string; resource?: Resource; exact(name: string): Promise<Resource | undefined> }
interface DiscTracks {
  sheet: CueSheet
  file(name: string): Promise<Resource>
  recordedSource?(name: string): ByteSource
  neroForm2?: RawForm2Sectors
}
type OpenXa = NonNullable<DiscVolumeTrack['openRawForm2']>
type DiscImports = Pick<StorageResolver, 'find' | 'findAsync' | 'knownResources' | 'archiveEntries'>

async function opticalFiles(files: Iterable<Resource>, checkpoint: () => Promise<void>): Promise<string[]> {
  const sheets: string[] = [], images: string[] = []
  let scanned = 0
  for (const file of files) {
    if (++scanned % 4096 === 0) await checkpoint()
    if (isDiscSheet(file.name)) sheets.push(file.name)
    else if (isDiscImage(file.name) && images.length < 2) images.push(file.name)
    if (sheets.length === 2) break
  }
  return sheets.length ? sheets : images
}

type SelectedPart = ({ kind: 'silence'; frames: number } | {
  kind: 'file'; resource: Resource; encoding: 'encoded' | 's16le' | 's16be'; startFrame: number; endFrame?: number; byteOffset?: number
}) & { preEmphasis?: true }
export interface CddaSelection { readonly drive: string; readonly cue: string; readonly track: number; readonly parts?: readonly SelectedPart[]; readonly revision?: number }
/** Marks only this resolver's explicit-drive rejection, not provider errors. */
export class InvalidCddaDrive extends TvpError {
  constructor() { super('TVPInvalidCDDADrive') }
}
export interface CddaStorage {
  decodeName?(bytes: Uint8Array): string
  joinBlobs?: ArchiveReader['joinBlobs']
  /** Ordinary existing files retain the historical direct-file open path. */
  exists(name: string): Promise<boolean>
  exact(logical: string): Promise<Resource | undefined>
  cues(): Promise<string[]>
  read(resource: Resource): Promise<Uint8Array>
  decodeText(bytes: Uint8Array): string | Promise<string>
  checkpoint(): Promise<void>
  currentDirectory: string
}
export function discNameDecoder(reader?: ArchiveReader, encoding: LegacyNameEncoding = 'cp437') {
  return dosNameDecoder(encoding) ?? reader?.discNameDecoder?.(encoding) ??
    (() => { throw new Error('光盘文件名解码器不可用：' + encoding) })
}
export class CddaDiscs {
  private readonly supplied?: readonly CddaDisc[]
  constructor(private readonly storage: CddaStorage, discs?: readonly CddaDisc[],
    private readonly distribution?: string, private readonly imports?: DiscImports,
    private readonly patches?: BootDiscPatches) { this.supplied = copyCddaDiscs(discs) }
  private readonly sheets = new WeakMap<object, { sheet: CueSheet; image?: object; imageName?: string }>()
  private readonly nero = new WeakMap<object, DiscTracks>()
  private readonly flac = new WeakMap<object, CueSheet>()
  private readonly recorded = new WeakMap<CueSheet, { file: Resource; track: DiscVolumeTrack }>()
  private readonly singleTracks = new WeakMap<object, { file: Resource; track: DiscVolumeTrack }>()
  private readonly labels = new WeakMap<object, { geometry: string; value: string }>()
  private readonly filesystems = new WeakMap<object, { geometry: string; raw?: RawForm2Sectors | OpenXa; fs: DiscFilesystem }>()
  private readonly sectorMaps = new WeakMap<CueSheet, { keys: readonly (object | undefined)[];
    sizes: readonly (number | undefined)[]; open: OpenXa }>()
  private importedCues?: string[]
  private readonly overrides = new Map<string, BoundDisc | null>()
  private readonly revisions = new Map<string, number>()
  private readonly pending = new Map<string, object>()
  private disposed = false
  current(selection: { drive: string; revision?: number }): boolean {
    return !this.disposed && (selection.revision ?? 0) === (this.revisions.get(selection.drive) ?? 0)
  }
  dispose(): void {
    this.disposed = true
    this.pending.clear()
    for (const disc of this.overrides.values()) disc?.picked?.dispose()
    this.overrides.clear()
  }
  private async discoverImports(imports: DiscImports): Promise<string[]> {
    if (this.importedCues) return this.importedCues
    const files = imports.knownResources().filter((file) => !file.aliasOf && !file.name.includes('>'))
    const check = () => this.storage.checkpoint(), candidates = await opticalFiles(files, check)
    let failed = false
    if (!candidates.length) for (const file of files) {
      if (!isZipName(file.name)) continue
      try {
        candidates.push(...await opticalFiles(await imports.archiveEntries(file), check))
      } catch (error) {
        if (error instanceof ExecutionCancelled || error instanceof Error && error.name === 'AbortError') throw error
        await this.storage.checkpoint()
        failed = true // An unreadable optional ZIP must not hide a usable disc.
      }
      if (candidates.length > 1) break
    }
    if (!failed || candidates.length) this.importedCues = candidates
    return candidates
  }
  private async initialBindings(requireUnique: boolean): Promise<readonly BoundDisc[]> {
    if (this.supplied !== undefined) return this.supplied
    let cues = [...new Set(await this.storage.cues())]
    const imported = !cues.length && !!this.imports
    if (imported) cues = await this.discoverImports(this.imports!)
    if (cues.length > 1 && requireUnique && !this.overrides.size) throw new Error('Multiple imported CUE/CCD sheets or ISO/UDF/NRG images require explicit cddaDiscs bindings')
    return cues.length === 1 ? [{ drive: 'D', cue: toPublicStoragePath(cues[0]!), imported }] : []
  }
  private async bindings(requireUnique: boolean): Promise<readonly BoundDisc[]> {
    const initial = await this.initialBindings(requireUnique)
    const available = new Map(initial.map((disc) => [disc.drive, disc]))
    for (const [drive, disc] of this.overrides) {
      if (disc) available.set(drive, disc)
      else available.delete(drive)
    }
    return [...available.values()].map((disc) => ({ ...disc, revision: this.revisions.get(disc.drive) ?? 0 }))
  }
  private async readSheet(resource: Resource, binding: DiscFile, cached: boolean): Promise<CueSheet> {
    const key = resource.cacheToken ?? resource, old = cached ? this.sheets.get(key) : undefined
    const name = /\.ccd$/i.test(resource.name) ? extractStorageName(resource.name).slice(0, -4) + '.img' : undefined
    const image = name ? await this.cueFile(binding, name) : undefined, imageKey = image?.cacheToken ?? image
    if (old && old.image === imageKey && old.imageName === name) return old.sheet
    if (!Number.isSafeInteger(resource.size) || resource.size < 0 || resource.size > cueLimits.bytes)
      throw new Error(name ? 'CCD metadata exceeds the 1 MiB budget' : 'CUE metadata exceeds the 1 MiB budget')
    const bytes = await this.storage.read(resource)
    await this.storage.checkpoint()
    if (bytes.length !== resource.size) throw new Error(name ? 'Truncated CCD metadata' : 'Truncated CUE metadata')
    const text = await this.storage.decodeText(bytes)
    let sheet: CueSheet
    if (image && name) {
      let opened: Awaited<ReturnType<typeof openResourceSource>> | undefined
      sheet = await parseCloneCd(text, name, { size: image.size, read: async (offset, length) => {
        opened ??= await openResourceSource(image, { checkpoint: () => this.storage.checkpoint() })
        return opened.source.read(offset, length)
      } })
    } else sheet = parseCue(text)
    if (cached) this.sheets.set(key, { sheet, image: imageKey, imageName: name })
    return sheet
  }
  private async bindingFile(disc: BoundDisc): Promise<DiscFile> {
    if (disc.picked) {
      const name = storageFilePath(disc.cue), resource = disc.picked.find(name)
      return { name: resource?.name ?? name, resource, exact: async (path) => disc.picked!.find(path) }
    }
    const member = distributionMember(disc.cue, this.distribution)
    let importedPath: string | undefined
    if (this.imports && !member) {
      // A path such as ../Disc.cue can be valid relative to the game only.
      try { importedPath = storageFilePath(disc.cue) } catch { /* use the project directory below */ }
    }
    const imports = this.imports, delimiter = importedPath?.indexOf('>') ?? -1
    const locate = async (name: string, exact: DiscFile['exact']): Promise<DiscFile> => {
      const resource = await exact(name)
      return { name: resource?.name ?? name, resource, exact }
    }
    if (imports && importedPath) {
      if (disc.imported) return locate(importedPath, (file) => imports.findAsync(file))
      if (delimiter >= 0 && imports.find(importedPath.slice(0, delimiter))) {
        // Keep a formerly resolvable project archive ahead of a sibling
        // release of the same name. A relative path from inside an XP3
        // cannot name a second archive there.
        let local: string | undefined
        try { local = storageFilePath(disc.cue, this.storage.currentDirectory) } catch { /* no project address */ }
        if (local && !discAddress(local) && await this.storage.exact(local.slice(0, local.indexOf('>'))))
          return locate(local, (file) => this.storage.exact(file))
        return locate(importedPath, (file) => imports.findAsync(file))
      }
    }
    const path = member ?? storageFilePath(disc.cue, this.storage.currentDirectory)
    if (discAddress(path)) throw new Error('A drive binding must refer to imported media')
    const local = await locate(path, (file) => this.storage.exact(file))
    if (!local.resource && imports && importedPath && delimiter < 0)
      return locate(importedPath, (file) => imports.findAsync(file))
    return local
  }
  private async tracks(resource: Resource, binding: DiscFile, cached: boolean): Promise<DiscTracks> {
    if (isFlacDiscCandidate(resource.name)) {
      const key = resource.cacheToken ?? resource
      let sheet = this.flac.get(key)
      if (!sheet || sheet.files[0]!.name !== resource.name) {
        const checkpoint = () => this.storage.checkpoint()
        const { source } = await openResourceSource(resource, { checkpoint })
        sheet = await readFlacDisc(source, resource.name, { checkpoint })
        this.flac.set(key, sheet)
      }
      // Only the index is cached. Playing a track acquires the real file
      // through the ordinary audio source lease and its byte budget.
      return { sheet, file: async () => resource }
    }
    if (!/\.nrg$/i.test(resource.name)) return {
      sheet: await this.readSheet(resource, binding, cached), file: (name) => this.cueFile(binding, name),
    }
    const key = resource.cacheToken ?? resource, previous = this.nero.get(key)
    if (previous) return previous
    const open = () => openResourceSource(resource, { checkpoint: () => this.storage.checkpoint() })
    const opened = await open(), image = await readNeroLayout(opened.source), tracks = new Map<string, Resource>()
    const volume = image.rawForm2 && discVolumeTrack(image.sheet)
    for (const [name, extent] of image.files) {
      const track = neroTrackSource(opened.source, extent), size = track.size
      // Share the XA map's opening with its directory track. Byte-only
      // audio still needs its own per-voice fallback accounting.
      const source = opened.mode === 'range' || (volume && volume !== 'audio' && volume.file === name) ? track : undefined
      tracks.set(name, { name: resource.name, size, ...(source && { source }), read: async () => {
        resourceReadBounds(size, 0, size)
        const reader = source ?? neroTrackSource((await open()).source, extent)
        return reader.read(0, size)
      } })
    }
    // Use the same bounded opening for all the sessions in a byte-only
    // NRG. Public audio leases still account for their own track buffers.
    const result: DiscTracks = { sheet: image.sheet, neroForm2: image.rawForm2, file: async (name: string) => {
      const file = tracks.get(name)
      if (!file) throw new Error('Unknown Nero track: ' + name)
      return file
    } }
    if (image.sheet.tracks[0]?.recording && opened.mode === 'buffered') result.recordedSource = name => {
      const extent = image.files.get(name)
      if (!extent) throw new Error('Unknown Nero session track: ' + name)
      return neroTrackSource(opened.source, extent)
    }
    this.nero.set(key, result)
    return result
  }
  private async cueFile(sheet: DiscFile, name: string): Promise<Resource> {
    if (/^[\\/]|^[a-z][a-z0-9+.-]*:/i.test(name) || name.includes('>'))
      throw new Error('CUE FILE must be relative to its imported sheet directory')
    const cue = sheet.name, directory = cue.slice(0, Math.max(cue.lastIndexOf('/'), cue.lastIndexOf('>')) + 1)
    const logical = storageFilePath(name, directory), file = await sheet.exact(logical)
    if (!file) throw new TvpError('TVPCannotOpenStorage', [toPublicStoragePath(logical)])
    return file
  }
  private async cueSectorReader(tracks: DiscTracks): Promise<OpenXa | undefined> {
    const { sheet } = tracks
    const xa = sheet.tracks.filter(track => track.mode === 'MODE2/2336' || track.mode === 'MODE2/2352')
    if (!xa.length) return
    const needAddress = xa.some(track => track.mode === 'MODE2/2336')
    const volumeFile = sheet.tracks.find(track => track.mode !== 'AUDIO')!.file,
      resources: (Resource | undefined)[] = [], encoded: number[] = []
    for (const [index, file] of sheet.files.entries()) {
      const beforeVolume = index < volumeFile
      if ((beforeVolume && !needAddress) || !sheet.tracks.some(track => track.file === index)) continue
      if (file.type !== 'BINARY' && file.type !== 'MOTOROLA') {
        // Only open an encoded FILE when its duration locates a later XA
        // track. Ordinary music after the last movie stays completely lazy.
        if (index >= xa.at(-1)!.file || sheet.tracks.some(track => track.file === index && track.mode !== 'AUDIO')) break
        encoded.push(index)
      }
      try { resources[index] = await tracks.file(file.name) }
      catch (error) {
        // A missing optional later CD audio file did not previously prevent
        // mounting the first data track. Its unknown position cannot provide
        // a later XA extent, but earlier recorded data stays usable.
        if (error instanceof TvpError && error.tvpMessage.id === 'TVPCannotOpenStorage') {
          if (beforeVolume) continue
          break
        }
        throw error
      }
    }
    const keys = Array.from(resources, file => file && (file.cacheToken ?? file)), sizes = resources.map(file => file?.size),
      old = this.sectorMaps.get(sheet)
    if (old && keys.length === old.keys.length && keys.every((key, index) => key === old.keys[index] && sizes[index] === old.sizes[index]))
      return old.open
    // The opener also identifies the geometry in the filesystem cache. A
    // replacement of any contributing FILE gets a new opener, even if the
    // directory BIN and the sizes of all tracks stayed exactly the same.
    let pending: ReturnType<OpenXa> | undefined
    const open: OpenXa = () => pending ??= this.rawSectors(sheet, resources, encoded, volumeFile, () => {
      if (this.sectorMaps.get(sheet)?.keys === keys) this.sectorMaps.delete(sheet)
    }).catch(error => {
      pending = undefined
      throw error
    })
    this.sectorMaps.set(sheet, { keys, sizes, open })
    return open
  }
  private async rawSectors(sheet: CueSheet, resources: (Resource | undefined)[], encoded: number[],
    volumeFile: number, forget: () => void) {
    const audio: (number | undefined)[] = []
    for (const index of encoded) {
      const file = resources[index]
      if (!file) continue
      try {
        const opened = await openResourceSource(file, { checkpoint: () => this.storage.checkpoint() })
        audio[index] = await encodedCdFrames(opened.source, () => this.storage.checkpoint())
      } catch (error) {
        if (error instanceof ExecutionCancelled || error instanceof Error && error.name === 'AbortError') throw error
        // Preserve access to earlier tracks, but retry a failed read on the
        // next mount instead of retaining a partial map after transient I/O.
        await this.storage.checkpoint()
        forget()
      }
      if (index >= volumeFile && audio[index] === undefined) break
    }
    const sources = resources.map((file, index): ByteSource | undefined => {
      if (!file || encoded.includes(index)) return
      let opened: Promise<Awaited<ReturnType<typeof openResourceSource>>> | undefined
      return { size: file.size, read: async (offset, length) => {
        await this.storage.checkpoint()
        opened ??= openResourceSource(file, { checkpoint: () => this.storage.checkpoint() })
        const bytes = await (await opened).source.read(offset, length)
        await this.storage.checkpoint()
        return bytes
      } }
    })
    return cueForm2Sectors(sheet, sources, audio)
  }
  /** A sheet supplies the geometry of its own tracks. Only an independent
   * BIN/IMG needs detection, before the normal filesystem and label checks. */
  private async mountedVolume(disc: BoundDisc, labelOnly = false,
    checkReplacement?: () => void): Promise<{ medium: string; file: Resource; track?: DiscVolumeTrack } | undefined> {
    const binding = await this.bindingFile(disc)
    const cue = binding.resource
    if (!cue) return
    if (isCookedImage(cue.name)) return {
      medium: cue.name, file: cue, track: { file: cue.name, first: 0, layout: { bytes: 2048, payload: 0 } },
    }
    if (isTrackImage(cue.name)) {
      if (!possibleSingleTrack(cue.size)) return
      const key = cue.cacheToken ?? cue, cached = this.singleTracks.get(key)
      if (cached && cached.file.name === cue.name) return { medium: cue.name, ...cached }
      const { source, mode } = await openResourceSource(cue, { checkpoint: () => this.storage.checkpoint() })
      checkReplacement?.()
      const track = await readSingleTrack(source, cue.name)
      if (!track) return
      checkReplacement?.()
      // Reuse the bytes used for recognition, including a bounded fallback
      // snapshot when the provider has no range API.
      const file: Resource = mode === 'range' ? cue : { name: cue.name, size: cue.size, source, cacheToken: key,
        read: () => source.read(0, source.size) }
      const mounted = { file, track }
      this.singleTracks.set(key, mounted)
      return { medium: cue.name, ...mounted }
    }
    const tracks = await this.tracks(cue, binding, true), sheet = tracks.sheet
    if (checkReplacement) for (const file of sheet.files) {
      checkReplacement()
      await tracks.file(file.name)
    }
    const track = discVolumeTrack(sheet)
    if (track === 'audio' || (disc.volumeLabel !== undefined && labelOnly))
      return { medium: cue.name, file: await tracks.file(sheet.files[sheet.tracks[0]!.file]!.name) }
    if (track && sheet.tracks[0]?.recording) {
      // Sheet identity includes the companion IMG and changes when either
      // file is replaced. Do not let different TOCs share a directory cache.
      const old = this.recorded.get(sheet)
      if (old) return { medium: cue.name, ...old }
      const view = await sessionVolume(sheet, async name => {
        if (tracks.recordedSource) return tracks.recordedSource(name)
        const file = await tracks.file(name)
        return (await openResourceSource(file, { checkpoint: () => this.storage.checkpoint() })).source
      })
      const original = await tracks.file(track.file)
      const file: Resource = { name: original.name, size: view.source.size, source: view.source,
        async read() { throw new Error('Multi-session images require recorded sector ranges') } }
      const mounted = { file, track: view.track }
      this.recorded.set(sheet, mounted)
      return { medium: cue.name, ...mounted }
    }
    if (track) {
      // Unaddressed Nero files still support track-local Form 1 or CDDA.
      const xa = labelOnly ? {} : /\.nrg$/i.test(cue.name) ? { rawForm2: tracks.neroForm2 }
        : { openRawForm2: await this.cueSectorReader(tracks) }
      return { medium: cue.name, file: await tracks.file(track.file), track: { ...track, ...xa } }
    }
  }
  async drives(): Promise<string[]> {
    return [...new Set([...(await this.bindings(false)).map((disc) => disc.drive), ...this.overrides.keys()])]
  }
  async openDataDisc(drive: string): Promise<{ filesystem: DiscFilesystem; image: string } | undefined> {
    if (this.disposed) return
    const disc = (await this.bindings(false)).find((disc) => disc.drive === drive)
    if (!disc) return
    const mounted = await this.mountedVolume(disc).catch((error: unknown) => {
      if (error instanceof TvpError && error.tvpMessage.id === 'TVPCannotOpenStorage') return undefined
      throw error
    })
    if (!mounted?.track) return
    const result = await this.dataFilesystem(mounted.file, mounted.track)
    if (result && this.patches?.drive === drive && !this.overrides.has(drive) && this.current(disc)) {
      // A CUE/CCD binding names the sheet, even when its data track lives
      // in a different file. A user insertion never inherits this binding.
      if (mounted.medium !== this.patches.medium) throw new Error('启动光盘与所选补丁不匹配。')
      result.filesystem = await this.patches.view(result.filesystem, () => this.storage.checkpoint())
    }
    return this.current(disc) ? result : this.openDataDisc(drive)
  }
  private async dataFilesystem(file: Resource, track: DiscVolumeTrack) {
    const image = file.cacheToken ?? file
    const geometry = dataTrackKey(track)
    const cached = this.filesystems.get(image)
    const raw = track.rawForm2 ?? track.openRawForm2
    if (cached?.geometry === geometry && cached.raw === raw) return { filesystem: cached.fs, image: file.name }
    const { source } = await openResourceSource(file, { checkpoint: () => this.storage.checkpoint() })
    const fs = await openDiscFilesystem(source, track, this.storage.joinBlobs, this.storage.decodeName)
    if (fs) {
      this.filesystems.set(image, { geometry, raw, fs })
      return { filesystem: fs, image: file.name }
    }
  }
  async filesystem(drive: string): Promise<DiscFilesystem | undefined> {
    return (await this.openDataDisc(drive))?.filesystem
  }
  async change(change: DiscChange, load: (() => Promise<Resource[]>) | undefined,
    committed: (drive: string) => void | Promise<void>): Promise<void> {
    if (this.disposed) throw new Error('光驱已关闭。')
    if (!change || !['insert', 'eject', 'reset'].includes(change.kind) ||
        typeof change.drive !== 'string' || !/^[a-z]$/i.test(change.drive) || (load && change.kind !== 'insert'))
      throw new Error('请选择有效的光驱和换盘操作。')
    const drive = change.drive.toUpperCase(), token = {}
    const candidate: BoundDisc | undefined = change.kind === 'insert' ? copyCddaDiscs([change])![0] : undefined
    if (candidate && !isDriveMedium(candidate.cue)) throw new Error('请选择 ISO、UDF、NRG、单数据轨 BIN 或 IMG、CUE、CCD 或带 CD 曲目表的 FLAC 文件。')
    this.pending.set(drive, token)
    const check = () => {
      if (this.pending.get(drive) !== token) throw new Error('这次换盘已由更新的操作取代。')
    }
    let picked: StorageResolver | undefined
    try {
      if (change.kind === 'reset' && !this.overrides.has(drive) ||
          change.kind === 'eject' && this.overrides.get(drive) === null) return
      let replacement: BoundDisc | null = null
      if (candidate) {
        if (load) {
          const resources = await load()
          check()
          if (new Set(resources.map((file) => file.name)).size !== resources.length) throw new Error('所选光盘文件中有重名路径。')
          picked = new StorageResolver('', false)
          picked.mount(resources)
        }
        replacement = { ...candidate, picked }
        const mounted = await this.mountedVolume(replacement, false, check)
        check()
        const data = mounted?.track && await this.dataFilesystem(mounted.file, mounted.track)
        check()
        // Without a sheet, a plausible descriptor alone is insufficient to
        // retire the old disc. Read the root through the detected geometry.
        if (!mounted || mounted.track && (!data || isTrackImage(mounted.medium) && !await data.filesystem.list()))
          throw new Error('找不到光盘或无法读取光盘内容：' + candidate.cue)
      }
      await this.storage.checkpoint()
      check()
      const old = this.overrides.get(drive)
      if (change.kind === 'reset') this.overrides.delete(drive)
      else this.overrides.set(drive, replacement)
      picked = undefined
      old?.picked?.dispose()
      this.revisions.set(drive, (this.revisions.get(drive) ?? 0) + 1)
      await committed(drive)
    } finally {
      picked?.dispose()
      if (this.pending.get(drive) === token) this.pending.delete(drive)
    }
  }
  private async volumeLabel(disc: BoundDisc): Promise<string | undefined> {
    const mounted = await this.mountedVolume(disc, true)
    if (!mounted) return
    const { track, file } = mounted
    if (!track) return disc.volumeLabel ?? 'Audio CD'
    const image = file.cacheToken ?? file, geometry = dataTrackKey(track),
      cached = this.labels.get(image)
    if (cached?.geometry === geometry) return disc.volumeLabel ?? cached.value
    const { source } = await openResourceSource(file, { checkpoint: () => this.storage.checkpoint() }),
      value = await readDiscVolumeLabel(source, track, this.storage.decodeName)
    if (value !== undefined) {
      this.labels.set(image, { geometry, value })
      return disc.volumeLabel ?? value
    }
  }
  async searchVolume(label: string): Promise<string> {
    const folded = label.toUpperCase(), discs = [...await this.bindings(false)].sort((a, b) => a.drive.charCodeAt(0) - b.drive.charCodeAt(0))
    for (const disc of discs) {
      await this.storage.checkpoint()
      try {
        const volume = await this.volumeLabel(disc)
        if (this.current(disc) && volume !== undefined && volume.toUpperCase() === folded) return disc.drive
      } catch (error) {
        if (error instanceof ExecutionCancelled) throw error
        // Unreadable/missing media do not hide a later matching drive. A
        // cancelled session still exits before searching another resource.
        await this.storage.checkpoint()
      }
    }
    return ''
  }
  async prepare(name: string, selectedDrive?: (drive: string) => void): Promise<CddaSelection | undefined> {
    if (name.length > 4096 || name.includes('\0')) throw new Error('Invalid CDDA open name')
    const specified = name.length >= 2 && name[1] === ':'
    if (!specified && name !== '' && !/^\s*[+-]?\d/.test(name)) return undefined
    if (!specified && name && await this.storage.exists(name)) return undefined
    let drive: string | undefined
    if (specified) {
      const code = name.charCodeAt(0) & 31
      if (!code || code > 26) throw new InvalidCddaDrive()
      drive = String.fromCharCode(code + 64)
    }
    const discs = await this.bindings(true)
    const disc = drive ? discs.find((disc) => disc.drive === drive) : discs[0]
    if (!disc) { if (specified) throw new InvalidCddaDrive(); throw new TvpError('TVPCDDADriveNotFound') }
    if (!this.current(disc)) throw new Error('CD medium changed while selecting a track')
    const revision = disc.revision ?? 0
    const finish = (selection: CddaSelection): CddaSelection => {
      if (!this.current(disc)) throw new Error('CD medium changed while opening a track')
      return revision ? { ...selection, revision } : selection
    }
    selectedDrive?.(disc.drive)
    const match = /^\s*([+-]?\d+)/.exec(specified ? name.slice(2) : name), parsed = Number(match?.[1] ?? 0)
    if (!Number.isSafeInteger(parsed) || parsed < -0x80000000 || parsed > 0x7fffffff)
      throw new Error('CDDA track number exceeds the safe native integer range')
    const binding = await this.bindingFile(disc)
    const resource = binding.resource
    if (!resource) throw new TvpError('TVPCannotOpenStorage', [toPublicStoragePath(binding.name)])
    if (isCookedImage(resource.name) || isTrackImage(resource.name))
      return finish({ drive: disc.drive, cue: resource.name, track: parsed })
    const tracks = await this.tracks(resource, binding, false), sheet = tracks.sheet,
      parts = cueTrackParts(sheet, parsed), selected: SelectedPart[] = [],
      files = new Map<number, Resource>()
    if (parts) for (const part of parts) {
      if (part.kind === 'silence') { selected.push(part); continue }
      const { file: index, ...range } = part, file = sheet.files[index]!
      let audio = files.get(index)
      if (!audio) {
        audio = await tracks.file(file.name)
        files.set(index, audio)
      }
      selected.push({ ...range, resource: audio,
        encoding: file.type === 'BINARY' ? 's16le' : file.type === 'MOTOROLA' ? 's16be' : 'encoded' })
      await this.storage.checkpoint()
    }
    return finish({ drive: disc.drive, cue: resource.name, track: parsed, ...(parts ? { parts: selected } : {}) })
  }
}

/** Assemble borrowed ranges without copying a disc image. The original source
 * leases remain charged and alive until the backend closes all decoders. */
export async function openCddaSelection(selection: CddaSelection, sources: AudioResourceSources,
  valid: () => boolean): Promise<AudioSourceLease & { cdda: CddaPcmTrack }> {
  if (!selection.parts) throw new Error(`Imported CDDA track ${selection.track} is absent or is a data track`)
  const leases: { resource: Resource; lease: AudioSourceLease; offset: number }[] = [], parts: CddaPcmPart[] = []
  let size = 0, bufferedBytes = 0, released = false
  const release = () => {
    if (released) return
    released = true
    for (const entry of leases) entry.lease.release()
  }
  try {
    for (const part of selection.parts) {
      if (part.kind === 'silence') { parts.push(part); continue }
      const { resource, byteOffset, ...range } = part
      let entry = leases.find((entry) => entry.resource === resource)
      if (!entry) {
        const lease = await sources.open(resource, valid)
        entry = { resource, lease, offset: size }; leases.push(entry)
        size += lease.source.size; bufferedBytes += lease.bufferedBytes
        if (!Number.isSafeInteger(size)) throw new Error('Combined CDDA sources exceed safe byte offsets')
      }
      const fileSize = entry.lease.source.size
      if (byteOffset === undefined) parts.push({ ...range, offset: entry.offset, size: fileSize })
      else {
        const size = range.endFrame === undefined ? fileSize - byteOffset : (range.endFrame - range.startFrame) * 2352
        resourceViewBounds(fileSize, byteOffset, size)
        if (size % 2352) throw new Error('Raw CDDA interval ends in a partial audio sector')
        if (size) parts.push({ kind: 'file', encoding: range.encoding, offset: entry.offset + byteOffset, size, startFrame: 0,
          ...(range.preEmphasis && { preEmphasis: true }) })
      }
    }
    return { bufferedBytes, release, cdda: { parts }, source: { size, read: async (offset, length) => {
      if (released || !valid()) throw new Error('CDDA source owner has expired')
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 ||
          offset > size || length > size - offset || length > 65536) throw new Error('Invalid CDDA source read range')
      const bytes = new Uint8Array(length)
      for (const entry of leases) {
        const start = Math.max(offset, entry.offset), end = Math.min(offset + length, entry.offset + entry.lease.source.size)
        if (start >= end) continue
        const data = await entry.lease.source.read(start - entry.offset, end - start)
        if (released || !valid()) throw new Error('CDDA source owner expired during reading')
        if (data.length !== end - start) throw new Error('Truncated CDDA source read')
        bytes.set(data, start - offset)
      }
      return bytes
    } } }
  } catch (error) { release(); throw error }
}
