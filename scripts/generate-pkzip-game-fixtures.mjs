import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { crc32 } from 'node:zlib'
import { distributionZip } from '../tests/helpers/deflated-distribution.ts'
import { launcherStory } from '../tests/helpers/launcher-story.ts'
import { nativeSdkSaveFiles, saveBytesDigest } from '../tests/helpers/native-saves.ts'
import { hwzipSource, hwzipDigest, pkzipModes, pkzipInputs, pkzipPattern } from '../tests/helpers/pkzip-game.ts'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
  throw new Error('PKZIP verification requires a GitHub-hosted runner')

const directory = resolve('out/verification/pkzip-games'), work = mkdtempSync(join(tmpdir(), 'hwzip-')),
  driver = resolve('tests/native/legacy-zip.c'), manifest = {
    commit: process.env.GITHUB_SHA, status: 'preparing', source: hwzipSource, expectedDigest: hwzipDigest,
    driverDigest: saveBytesDigest(readFileSync(driver)), commands: [], archives: [],
  }
mkdirSync(directory, { recursive: true })
const save = () => writeFileSync(join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
function run(program, args, input) {
  manifest.commands.push({ program, args, inputSha256: input && saveBytesDigest(input) })
  save()
  const out = execFileSync(program, args, { cwd: work, input, stdio: ['pipe', 'pipe', 'inherit'],
    timeout: 100000, maxBuffer: 16 * 1024 ** 2 })
  manifest.commands.at(-1).status = 0
  return out
}

function pack(id, inputs) {
  const entries = []
  const files = inputs.map(({ name, bytes, method, flags }) => {
    console.log(id, name, 'method', method, 'flags', flags, 'input', bytes.length)
    const packed = run('./pkzip', [String(method), String(flags), String(bytes.length)], bytes)
    const crc = crc32(bytes)
    entries.push({ name, method, flags, size: bytes.length, packed: packed.length, crc,
      sha256: saveBytesDigest(bytes), packedSha256: saveBytesDigest(packed) })
    return { name, method, implodeFlags: flags, size: bytes.length, packed, crc }
  })
  const file = id + '.zip', bytes = distributionZip(files)
  writeFileSync(join(directory, file), bytes)
  manifest.archives.push({ id, file, bytes: bytes.length, sha256: saveBytesDigest(bytes), entries })
  save()
}

try {
  run('curl', ['-fsSL', '--max-time', '25', '--retry', '2', '--proto', '=https', hwzipSource, '-o', 'hwzip.zip'])
  manifest.digest = saveBytesDigest(readFileSync(join(work, 'hwzip.zip')))
  if (manifest.digest !== hwzipDigest) throw new Error('HWZip 2.4 source digest mismatch')
  const sources = ['shrink.c', 'reduce.c', 'implode.c', 'huffman.c', 'lz77.c']
  run('unzip', ['-q', 'hwzip.zip', '*.h', 'generate_tables.c', ...sources])
  manifest.compiler = run('cc', ['--version']).toString().trim()
  run('cc', ['-std=c11', 'generate_tables.c', '-o', 'generate_tables'])
  const tables = run('./generate_tables', [])
  manifest.tablesDigest = saveBytesDigest(tables)
  writeFileSync(join(work, 'tables.c'), tables)
  run('cc', ['-std=c11', '-O2', '-I.', driver, ...sources, 'tables.c', '-o', 'pkzip'])
  manifest.status = 'generating'
  for (const binary of [false, true]) {
    const id = binary ? 'bytecode' : 'source'
    pack(id, (await pkzipInputs(binary)).inputs)
    const files = launcherStory(binary)
    for (const [name, data] of nativeSdkSaveFiles()) files['Release/Reference/' + name] = data
    const settings = {
      'Release/data.xp3': [6, binary ? 2 : 4], 'Release/routes.xp3': [1, 0],
      'Release/Novel.cf': [2, 0], 'Release/MsGmAp.TJS': [3, 0],
      'Release/messages.xp3': [4, 0], 'Release/Reference/native-bookmark.tjs': [5, 0],
    }
    pack('routes-' + id, Object.entries(files).map(([name, bytes]) => {
      const [method, flags] = settings[name] ?? [6, 6]
      return { name, bytes, method, flags }
    }))
  }
  const bytes = pkzipPattern()
  pack('patterns', pkzipModes.map(([method, flags]) => ({ name: `voice-${method}-${flags}.bin`, method, flags, bytes })))
  manifest.status = 'complete'
} catch (error) {
  manifest.status = 'failed'
  manifest.error = String(error)
  throw error
} finally { save() }
