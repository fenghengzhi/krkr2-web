import { MAX_RESOURCE_BYTES, type Resource } from '../ports/storage.ts'
import { launcherConfigKey, projectExecutableResource, type GameProject } from '../storage/project.ts'
import { matchingSpellings } from '../storage/spelling.ts'
import { chopStorageExt, extractStorageName, extractStoragePath } from '../storage/public-path.ts'
import { parseEngineConfig } from './config-file.ts'
import { ProgramArguments } from './program-arguments.ts'
import { launcherAllowsMessageMap, readEmbeddedConfig } from './embedded-config.ts'
import { normalizeSystemDataPath } from './environment.ts'

interface ConfigReader {
  saved(name: string): Resource | undefined
  decode(bytes: Uint8Array): Promise<string>
  check(): void | Promise<void>
  warn(message: string): void
}

/** SysInitImpl reads the default file before locating the per-user file.
 * Only the final argument lookup includes the user file's -datapath. */
export async function readProjectConfig(
  project: GameProject,
  files: readonly Resource[],
  host: ReadonlyMap<string, string>,
  { saved, decode, check, warn }: ConfigReader,
) {
  const launcher = projectExecutableResource(files, project)
  if (!launcher) return
  const executable = launcher.name
  const installed = (name: string) => {
    const key = launcherConfigKey(name)
    return files.filter(entry => !entry.aliasOf && launcherConfigKey(entry.name) === key)
  }
  const loose = (name: string, matches = installed(name)) => {
    const choices = matchingSpellings(matches, name, entry => entry.name)
    if (choices.length > 1) throw new Error('Ambiguous engine configuration: ' + name)
    return choices[0]
  }
  const options = async (name: string, repeats: Map<string, string[]>) => {
    await check()
    const file = saved(name) ?? loose(name)
    if (!file) return new Map<string, string>()
    let text: string
    try {
      if (file.size > MAX_RESOURCE_BYTES) throw new Error('Configuration exceeds 64 MiB')
      const bytes = await file.read()
      if (bytes.length !== file.size) throw new Error('Incomplete configuration read')
      // SysInitImpl uses a Windows ANSI reader independent of TJS encoding.
      text = await decode(bytes)
    } catch (error) {
      await check()
      warn(`Unable to read engine configuration ${file.name}: ${String(error)}`)
      return new Map<string, string>()
    }
    await check()
    return parseEngineConfig(text, repeats)
  }
  const embeddedRows = new Map<string, string[]>(), defaultRows = new Map<string, string[]>(),
    userRows = new Map<string, string[]>()
  const embedded = await readEmbeddedConfig(launcher, { decode, checkpoint: check, warn, repeats: embeddedRows })
  const stem = chopStorageExt(executable), defaults = await options(stem + '.cf', defaultRows)
  const dataDirectory = normalizeSystemDataPath(host.get('-datapath') ?? defaults.get('-datapath') ?? embedded.get('-datapath'),
    extractStoragePath(executable))
  const user = await options(dataDirectory + extractStorageName(stem) + '.cfu', userRows)
  const commandLine = new ProgramArguments(host)
  commandLine.append(user, userRows)
  commandLine.append(defaults, defaultRows)
  commandLine.append(embedded, embeddedRows)
  // Do not resolve the pre-start script through saves, archive aliases,
  // project-relative search or AutoPaths. Only the installed sibling counts.
  const mapName = extractStoragePath(executable) + 'msgmap.tjs', candidates = installed(mapName)
  const messageMap = candidates.length && await launcherAllowsMessageMap(launcher, { checkpoint: check, warn })
    ? loose(mapName, candidates) : undefined
  return { executable, dataDirectory, arguments: commandLine.options, commandLine, messageMap }
}
