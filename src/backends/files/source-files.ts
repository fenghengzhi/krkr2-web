import type { ByteSource } from '../../engine/ports/storage.ts'
import { normalizePath } from '../../engine/storage/resolver.ts'
import type { GameFile } from '../../protocol/session.ts'
import { BlobSource } from './blob-source.ts'
import { HttpRangePool, remoteUrl } from './http-range.ts'

export interface SourceFile {
  path: string
  source: ByteSource
  remoteIdentity?: string
  /** Reopenable ranges pinned to a strong validator. */
  resumable?: boolean
}

/** Only an immutable chooser/drop Blob can share its identity sample with
 * archive detection. Always go back to the file for identity and library
 * copies. Retain just the longest signature, never the 64 KiB sample. */
export class LocalGameSource extends BlobSource {
  private signature?: Uint8Array

  async readSample(length: number): Promise<Uint8Array> {
    const bytes = await this.read(0, length)
    this.signature = bytes.slice(0, 11)
    return bytes
  }

  async readImportedRange(offset: number, length: number): Promise<Uint8Array> {
    if (offset === 0 && this.signature && Number.isSafeInteger(length) && length >= 0 && length <= this.signature.length)
      return this.signature.slice(0, length)
    return this.read(offset, length)
  }
}

/** The caller owns remote source lifetimes, including failed or cancelled batches. */
export async function resolveFiles(
  files: GameFile[],
  checkpoint: () => Promise<void>,
  pool?: HttpRangePool,
): Promise<SourceFile[]> {
  if (files.length > 10000) throw new Error('Import exceeds 10,000 source files')
  // Validate the whole batch before opening a network connection.
  for (const file of files) {
    await checkpoint()
    if (normalizePath(file.path).includes('>'))
      throw new Error('Input filename contains an archive address delimiter')
    if ('url' in file) {
      remoteUrl(file.url)
      if (!pool) throw new Error('Remote files require a session-owned HTTP pool')
    }
  }
  const resolved: SourceFile[] = []
  for (const file of files) {
    await checkpoint()
    if ('blob' in file) resolved.push({ path: file.path, source: new LocalGameSource(file.blob) })
    else {
      const source = await pool!.open(file.url)
      await checkpoint()
      resolved.push({ path: file.path, source, remoteIdentity: source.identity, resumable: source.mode === 'range' })
    }
  }
  await checkpoint()
  return resolved
}
