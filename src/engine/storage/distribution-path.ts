import { isZipName, isZipOrExecutableName } from '../../formats/archive-names.ts'
import { discAddress, normalizeResourcePath, storageFilePath } from './public-path.ts'

/** A host distribution has a physical name and at most one ZIP edition.
 * Preserve the exact imported spelling across library reopen and save IDs. */
export function distributionPath(value: unknown): string {
  if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid distribution ZIP path')
  const [outer, inner, extra] = value.split('>'), name = storageFilePath(outer!)
  if (discAddress(name) || extra !== undefined) throw new Error('Expected an imported distribution ZIP')
  if (inner === undefined) return name
  if (!isZipOrExecutableName(name) || !isZipName(inner)) throw new Error('Expected a ZIP inside a distribution ZIP')
  return name + '>' + normalizeResourcePath(inner)
}

/** Only the player's launch, disc and registry settings can qualify a file
 * with both ZIPs. Remove the whole prefix before resolving installed data. */
export function editionFile(path: string): { distribution: string; member: string } | undefined {
  const split = path.lastIndexOf('>')
  if (split === path.indexOf('>')) return
  const distribution = distributionPath(path.slice(0, split)), input = path.slice(split + 1)
  if (/(?:^|[\\/])\.*$/.test(input)) throw new Error('Expected a file inside the game ZIP')
  const member = storageFilePath(normalizeResourcePath(input))
  return { distribution, member }
}
