import type { LegacyNameEncoding } from '../../formats/text/legacy-names.ts'

export const MAX_RESOURCE_BYTES = 64 * 1024 * 1024

/** Identity of one drive's current contents, including an empty tray.
 * A retired marker retains neither the media nor a resource provider. */
export interface DiscRevision { readonly current: boolean }

/** DOM-independent immutable Blob view. This does not grant whole-buffer reads
 * to ordinary storage consumers; those retain their existing read budgets. */
export interface ImmutableBlob {
  readonly size: number
  slice(start?: number, end?: number, contentType?: string): ImmutableBlob
  arrayBuffer(): Promise<ArrayBuffer>
}
export interface ByteSource {
  readonly size: number
  /** Number of enclosing archives needed to read this byte range. Kept
   * across volume joins and subviews so decompression can await its input. */
  readonly archiveDepth?: number
  read(offset: number, length: number): Promise<Uint8Array>
  /** Borrow existing immutable backing, after the resource's required integrity
   * checks. Implementations must not materialize new byte buffers as a borrowed
   * source. The view is independent of the lifetime of a particular reader. */
  borrowBlob?(offset: number, length: number, checkpoint?: () => void | Promise<void>): Promise<ImmutableBlob>
}
export interface Resource {
  readonly name: string
  readonly size: number
  /** Import-only compatibility alias for an archive member. This is not a
   * loose file: normal paths and registered auto paths take precedence, and
   * successful lookup returns the canonical archive resource/identity. */
  readonly aliasOf?: string
  /** False hides this container's bare member aliases. True also admits a
   * byte-only container without a standard suffix when looking for optional
   * image companions and audio loop information. Explicit container addresses remain available. */
  readonly archiveAliases?: boolean
  /** Successfully indexed container; present even when the archive is empty. */
  readonly archiveKind?: 'xp3' | 'zip'
  /** Logical start of each physical PKZIP disk, in disk-number order. */
  readonly zipDiskOffsets?: readonly number[]
  /** Identity of these immutable bytes, without retaining the resource's input buffer. */
  readonly cacheToken?: object
  /** Optional immutable byte source. Opening this capability does not imply
   * payload verification; an archive source may verify before its first read.
   * Its underlying storage lifetime belongs to the Session, not one reader. */
  readonly source?: ByteSource
  read(): Promise<Uint8Array>
}
export interface ArchiveIndex {
  readonly kind: 'xp3' | 'zip'
  readonly entries: readonly Resource[]
  /** Explicit ordinary directories relative to the archive, without trailing separators. */
  readonly directories?: readonly string[]
}
/** Opening is explicit and asynchronous. A raw file can exist without being
 * a valid archive; undefined means unrecognized format, never corrupt index. */
export interface ArchiveReader {
  /** Join slices of existing immutable storage without reading their payloads. */
  joinBlobs?(parts: ImmutableBlob[]): ImmutableBlob
  joinVolumes?(files: readonly Resource[], checkpoint: () => Promise<void>): Promise<Resource[]>
  /** Decode disc metadata with BOM precedence. Without a BOM, honor the
   * selected code page or use automatic UTF-8/Shift-JIS decoding. */
  decodeText?(bytes: Uint8Array, fallbackEncoding?: string): string | Promise<string>
  /** Decode a complete primary ISO field using the selected Windows/OEM code page. */
  discNameDecoder?(encoding: LegacyNameEncoding): (bytes: Uint8Array) => string
  /** Release shared decoded segment caches. Open resource handles stay usable. */
  compact?(): void
  /** Disable shared XP3 segment retention for this game, including installed archives. */
  useLowMemory?(): void
  open(resource: Resource, checkpoint: () => Promise<void>): Promise<ArchiveIndex | undefined>
  /** Inspect a prospective ZIP installer without indexing a native combined EXE. */
  openDistribution?(resource: Resource, checkpoint: () => Promise<void>): Promise<ArchiveIndex | undefined>
  probeXp3(resource: Resource, checkpoint: () => Promise<void>): Promise<boolean>
  probeArchive?(resource: Resource, checkpoint: () => Promise<void>): Promise<boolean>
}
export type Inflater = (bytes: Uint8Array, expectedLength: number) => Promise<Uint8Array>
