import { isZipName, isZipOrExecutableName } from '../../formats/archive-names.ts'
import { discAddress, normalizeResourcePath, storageFilePath, toPublicStoragePath } from './public-path.ts'

// Bound the chain of compressed containers kept alive by an installed file.
// The game's own XP3 and any disc filesystem are separate from these wrappers.
export const maxDistributionDepth = 4

// Stop discovery at the second playable release. Carry the two paths
// separately so filenames never have to be parsed out of a localized error.
export class DistributionChoiceError extends Error {
  constructor(readonly choices: readonly [string, string]) {
    const reason = choices.some(path => path.includes('>')) ? '发行包包含多个游戏' : '找到多个 ZIP 游戏发行包'
    super(reason + '，请在“游戏程序名或发行包”填写完整路径，例如“' + choices[0] + '”或“' + choices[1] + '”。')
  }
}

/** A distribution is a player selection, not a script storage address.
 * Every inner filename belongs to a fresh archive root. */
export function distributionPath(value: unknown): string {
  if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid distribution ZIP path')
  const [outer, ...members] = value.split('>'), name = storageFilePath(outer!)
  if (discAddress(name)) throw new Error('Expected an imported distribution ZIP')
  if (!members.length) return name
  if (members.length >= maxDistributionDepth) throw new Error('发行包最多支持 ' + maxDistributionDepth + ' 层 ZIP。')
  if (!isZipOrExecutableName(name) || !members.every(isZipName))
    throw new Error('Expected a ZIP inside a distribution ZIP')
  return [name, ...members.map(member => normalizeResourcePath(member))].join('>')
}

export function publicDistributionPath(distribution: string): string {
  const [outer, ...members] = distributionPath(distribution).split('>')
  return [toPublicStoragePath(outer!), ...members].join('>')
}

/** Remove the entire chain before resolving installed disc or registry data. */
export function editionFile(path: string): { distribution: string; member: string } | undefined {
  const split = path.lastIndexOf('>')
  if (split === path.indexOf('>')) return
  const distribution = distributionPath(path.slice(0, split)), input = path.slice(split + 1)
  if (/(?:^|[\\/])\.*$/.test(input)) throw new Error('Expected a file inside the game ZIP')
  const member = storageFilePath(normalizeResourcePath(input))
  return { distribution, member }
}
