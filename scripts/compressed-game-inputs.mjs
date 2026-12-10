import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** The independent ZIP authors consume identical original game/save bytes
 * and numbered large-file blocks. Compression and readback stay with each
 * author; this helper only prepares their ordinary input files. */
export async function compressedGameFixtureInputs() {
  const { customEntryDistribution } = await import('../tests/helpers/custom-entry-distribution.ts'),
    { nativeSdkSaveFiles, nativeSdkSaveReference } = await import('../tests/helpers/native-saves.ts'),
    { bzip2LargeSize, bzip2PatternBytes, bzip2PatternBlock } = await import('../tests/helpers/bzip2-game.ts'),
    hash = bytes => createHash('sha256').update(bytes).digest('hex'), seed = bzip2PatternBlock()
  return {
    nativeReference: nativeSdkSaveReference,
    large: { size: bzip2LargeSize, blockBytes: bzip2PatternBytes, seedSha256: hash(seed) },
    async prepare(directory) {
      const games = [], reference = []
      for (const binary of [false, true]) {
        const id = binary ? 'bytecode' : 'source', fixture = await customEntryDistribution(binary),
          file = join(directory, id + '-base.zip')
        writeFileSync(file, fixture.bytes)
        games.push({ id, file, inputs: fixture.evidence.files, originalSha256: fixture.evidence.originalSha256 })
      }
      for (const [name, bytes] of nativeSdkSaveFiles()) {
        const file = join(directory, name)
        writeFileSync(file, bytes)
        reference.push({ name, file, size: bytes.length, sha256: hash(bytes) })
      }
      const seedFile = join(directory, 'pattern.bin')
      writeFileSync(seedFile, seed)
      return { games, reference, seedFile, largeSize: bzip2LargeSize }
    },
  }
}
