import { LocalGameSource, type SourceFile } from '../backends/files/source-files.ts'
import { copyGameProject, type GameProject } from '../engine/storage/project.ts'
import { discAddress } from '../engine/storage/public-path.ts'
/** Existing collection identities remain unchanged. Project namespaces
 * isolate saves when one imported collection contains several games. */
export async function projectIdentity(base: string, project?: GameProject): Promise<string> {
  if (!/^game-[a-f0-9]{64}$/.test(base)) throw new Error('Invalid source game identity')
  const clean = copyGameProject(project)
  if (!clean) return base
  const key = clean.bootDisc ? ['krkr2-disc-project-v1', base, clean.bootDisc,
    discAddress(clean.directory)!.path, discAddress(clean.executableDirectory)!.path]
    : ['krkr2-project-v1', base, clean.directory, clean.executableDirectory]
  if (clean.distribution !== undefined) key.push(clean.distribution)
  if (clean.externalPatches) key.push('external-patches-v1', ...clean.externalPatches)
  const data = new TextEncoder().encode(JSON.stringify(key)),
    hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return 'game-' + [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const sampleSize = 65536
const localBatchSize = 4

// Drain every admitted operation before releasing the source or reporting an
// error. Input order determines both the saved identity and the first error.
async function settled<T>(pending: Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(pending)
  return results.map((result) => {
    if (result.status === 'rejected') throw result.reason
    return result.value
  })
}

export async function gameIdentity(
  files: SourceFile[],
  checkpoint: () => Promise<void> = async () => {},
): Promise<string> {
  const digests: { path: string; size: number; sample: string; remote?: string }[] = []
  const hash = async (data: ArrayBuffer) =>
    [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
  const ordered = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  for (let i = 0; i < ordered.length;) {
    await checkpoint()
    const file = ordered[i]!
    if (file.remoteIdentity !== undefined) {
      digests.push({
        path: file.path.replaceAll('\\', '/'),
        size: file.source.size,
        sample: '',
        remote: file.remoteIdentity,
      })
      i++
      continue
    }
    // OPFS leases and embedding-defined readers keep their serial access
    // contract. Only independent local Blobs can overlap. Keep checkpoints
    // serial too, including the boundary before any disjoint tail reads.
    let end = i + 1
    if (file.source instanceof LocalGameSource) {
      while (end < ordered.length && end - i < localBatchSize &&
        ordered[end]!.remoteIdentity === undefined && ordered[end]!.source instanceof LocalGameSource) end++
    }
    const batch = ordered.slice(i, end)
    const heads = await settled(batch.map(async ({ source }) => {
      // The previous first/last ranges touch for files up to 128 KiB.
      // A single Blob read then supplies exactly the same bytes.
      const length = source instanceof LocalGameSource && source.size <= sampleSize * 2
        ? source.size : Math.min(sampleSize, source.size)
      const first = source instanceof LocalGameSource ? await source.readSample(length) : await source.read(0, length)
      return { first, tail: Math.min(sampleSize, source.size - length) }
    }))
    await checkpoint()
    const results = await settled(batch.map(async ({ path, source }, index) => {
      const { first, tail } = heads[index]!
      let data: ArrayBuffer
      if (tail) {
        const last = await source.read(source.size - tail, tail)
        const samples = new Uint8Array(first.length + last.length)
        samples.set(first)
        samples.set(last, first.length)
        data = samples.buffer
      } else {
        // An arbitrary reader can return a view into a larger allocation.
        data = first.buffer instanceof ArrayBuffer && first.byteLength === first.buffer.byteLength
          ? first.buffer : Uint8Array.from(first).buffer
      }
      return { path: path.replaceAll('\\', '/'), size: source.size, sample: await hash(data) }
    }))
    digests.push(...results)
    i = end
  }
  await checkpoint()
  const identity = 'game-' + (await hash(new TextEncoder().encode(JSON.stringify(digests)).buffer))
  await checkpoint()
  return identity
}
