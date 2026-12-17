import { TvpError } from '../system/tvp-error.ts'
import { normalizeArchiveMemberSeparators } from '../../formats/archive-names.ts'

/** Public game storage addresses are names in one session, never network URLs. */
const publicRoot = 'game://./'
const fileRoot = 'file://./'
const scheme = /^[a-z][a-z0-9+.-]*:/i

/** Strict relative input for imports and persistence. Public media are not accepted here. */
export function normalizeResourcePath(input: string, allowRoot = false): string {
  return normalizeRelativePath(input, 'resource', allowRoot)
}

function normalizeRelativePath(input: string, kind: 'resource' | 'storage', allowRoot: boolean): string {
  if (input.includes('\0') || scheme.test(input) || /^[\\/]/.test(input))
    throw new Error(`Invalid resource path: ${input}`)
  const components: string[] = []
  for (const component of input.replaceAll('\\', '/').split('/')) {
    if (!component || component === '.') continue
    // KRKR storage addresses use three dots for two parents, four for three, etc.
    // Imported filenames are filesystem keys and retain longer all-dot components.
    if (component === '..' || (kind === 'storage' && /^\.{3,}$/.test(component))) {
      const parents = component.length - 1
      if (parents > components.length) throw new Error('Resource path escapes game root')
      components.length -= parents
    } else components.push(component)
  }
  const normalized = components.join('/')
  // Dot elimination must not reveal a new media/drive prefix. This also makes
  // a validated internal key safe to pass through the boundary a second time.
  if (scheme.test(normalized)) throw new Error(`Invalid resource path: ${input}`)
  if (!allowRoot && !normalized) throw new Error('Empty resource path')
  return normalized
}

function relativeInput(input: string): string {
  const slashes = input.replaceAll('\\', '/')
  if (/^game:\/\/\.\//i.test(slashes)) return slashes.slice(publicRoot.length)
  if (/^game:\/\/\//i.test(slashes)) return slashes.slice('game:///'.length)
  if (scheme.test(slashes)) throw new TvpError('TVPUnsupportedMediaName',
    [slashes.slice(0, slashes.indexOf(':')).toLowerCase()], `Unsupported storage media: ${input}`)
  if (slashes.startsWith('//./')) return slashes.slice(4)
  if (slashes.startsWith('///')) return slashes.slice(3)
  if (slashes.startsWith('//')) throw new Error(`Unsupported storage domain: ${input}`)
  if (slashes.startsWith('/')) return slashes.slice(1)
  return slashes
}

function directoryEnding(path: string): boolean {
  return /\/$/.test(path) || /(?:^|\/)\.+$/.test(path)
}

/** Decode either a public name or a legacy relative name into a logical address.
 * Directory delimiters survive; archives and members have separate root bounds.
 * Percent escapes, # and ? have no URL semantics. Paths preserve their spelling.
 */
function normalizeComponents(path: string): string {
  const delimiter = path.indexOf('>')
  if (delimiter < 0) {
    const normalized = normalizeRelativePath(path, 'storage', true)
    return normalized + (normalized && directoryEnding(path) ? '/' : '')
  }
  if (path.indexOf('>', delimiter + 1) >= 0)
    throw new Error('Nested archive addresses are not supported')
  const archive = normalizeRelativePath(path.slice(0, delimiter), 'storage', false)
  const member = normalizeArchiveMemberSeparators(path.slice(delimiter + 1))
  const normalized = normalizeRelativePath(member, 'storage', true)
  return archive + '>' + normalized + (normalized && directoryEnding(member) ? '/' : '')
}

/** Only an explicitly bound virtual drive can translate an OS-style input.
 * Canonical file-medium names also serve as logical keys, disjoint from imports. */
export function discAddress(input: string): { drive: string; path: string } | undefined {
  const slashes = input.replaceAll('\\', '/')
  const match = /^file:\/\/\.\/([a-z])\/(.*)$/is.exec(slashes)
  return match ? { drive: match[1]!.toUpperCase(), path: match[2]! } : undefined
}
export function discStoragePath(drive: string, relative: string): string {
  return fileRoot + drive.toLowerCase() + '/' + normalizeComponents(relative).replace(/[A-Z]/g, (c) => c.toLowerCase())
}
export function nativeDiscPath(input: string): string | undefined {
  const match = /^([a-z]):\/(.*)$/is.exec(input.replaceAll('\\', '/'))
  return match ? discStoragePath(match[1]!, match[2]!) : undefined
}
export function parseStoragePath(input: string, currentDirectory = ''): string {
  const disc = discAddress(input)
  if (disc) return discStoragePath(disc.drive, disc.path)
  const absolute = /^(?:game:\/\/(?:\.\/|\/)|\/)/i.test(input.replaceAll('\\', '/'))
  const relative = relativeInput(input)
  const base = !absolute && discAddress(currentDirectory)
  if (base) return discStoragePath(base.drive, base.path + relative)
  return normalizeComponents((absolute ? '' : currentDirectory) + relative)
}

export function toPublicStoragePath(logical: string, currentDirectory = ''): string {
  const path = parseStoragePath(logical, currentDirectory)
  return discAddress(path) ? path : publicRoot + path
}

export function getFullStoragePath(input: string, currentDirectory = ''): string {
  return input === '' ? '' : toPublicStoragePath(input, currentDirectory)
}

/** Validate a file operation without accidentally writing a directory or root. */
export function storageFilePath(input: string, currentDirectory = ''): string {
  const path = parseStoragePath(input, currentDirectory)
  if (!path || path.endsWith('/') || path.endsWith('>'))
    throw new Error('Expected a storage file path')
  return path
}

/** Registration checks the caller's delimiter before any normalization. */
export function storageDirectoryPath(input: string, currentDirectory = ''): string {
  if (!/[\\/>]$/.test(input)) throw new TvpError('TVPMissingPathDelimiterAtLast', [], 'Missing storage directory delimiter at end')
  const path = parseStoragePath(input, currentDirectory)
  return path && !/[/>]$/.test(path) ? path + '/' : path
}

export function storageWritePath(input: string, currentDirectory = ''): string {
  const path = storageFilePath(input, currentDirectory)
  if (path.includes('>')) throw new TvpError('TVPCannotWriteToArchive', [], 'Archive storage is read-only')
  if (discAddress(path)) throw new TvpError('TVPCannotOpenStorage', [input], 'CD storage is read-only')
  return path
}

/** Only scripts use -arcdelim. Imported names, package indexes, saved project
 * roots and host dialogs keep one stable spelling across sessions. */
export class ScriptStoragePaths {
  readonly delimiter: string
  constructor(option?: string) {
    const first = option?.[0]
    if (first && /[\x00-\x1f.:/\\\ud800-\udfff]/.test(first))
      throw new Error('Invalid archive delimiter in -arcdelim')
    this.delimiter = first || '>'
  }
  private prefixLength(path: string): number {
    // A drive or medium is separate from its path. In particular, a
    // delimiter letter must never rewrite "game" into a new storage scheme.
    return /^(?:file:[\\/]{2}\.[\\/][a-z][\\/]|game:[\\/]{2}|[a-z]:[\\/])/i.exec(path)?.[0].length ?? 0
  }
  fromScript(path: string): string {
    if (this.delimiter === '>') return path
    // '>' is reserved by the internal address space. Accepting it as a
    // second delimiter would open an archive the script never addressed.
    if (path.includes('>')) throw new TvpError('TVPCannotFindStorage', [path], 'Reserved storage character')
    const start = this.prefixLength(path)
    return path.slice(0, start) + path.slice(start).replaceAll(this.delimiter, '>')
  }
  toScript(path: string): string {
    if (this.delimiter === '>') return path
    if (path.includes(this.delimiter, this.prefixLength(path)))
      throw new Error('Storage name contains the configured archive delimiter')
    return path.replaceAll('>', () => this.delimiter)
  }
}

function separator(character: string | undefined, delimiter: string): boolean {
  return character === '/' || character === '\\' || character === delimiter
}
function basenameStart(path: string, delimiter: string): number {
  for (let i = path.length - 1; i >= 0; i--) if (separator(path[i], delimiter)) return i + 1
  return 0
}
function extensionStart(path: string, delimiter: string): number {
  for (let i = path.length - 1; i >= 0; i--) {
    if (separator(path[i], delimiter)) break
    if (path[i] === '.') return i
  }
  return path.length
}

// These are lexical TJS operations, deliberately independent of media validation.
export function extractStorageExt(path: string, delimiter = '>'): string {
  return path.slice(extensionStart(path, delimiter))
}
export function extractStorageName(path: string, delimiter = '>'): string {
  return path.slice(basenameStart(path, delimiter))
}
export function extractStoragePath(path: string, delimiter = '>'): string {
  return path.slice(0, basenameStart(path, delimiter))
}
export function chopStorageExt(path: string, delimiter = '>'): string {
  return path.slice(0, extensionStart(path, delimiter))
}
