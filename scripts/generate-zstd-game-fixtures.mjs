import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { compressedGameFixtureInputs } from './compressed-game-inputs.mjs'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
  throw new Error('Independent Zstandard ZIP authoring requires a GitHub-hosted runner')

const inputs = await compressedGameFixtureInputs(), output = resolve('out/verification/zstd-games'),
  manifest = { version: 1, codec: 'zstd', methods: [93, 20], status: 'generating',
    commit: process.env.GITHUB_SHA, records: [], commands: [], nativeReference: inputs.nativeReference,
    large: inputs.large, author: 'Python 3.14+ zipfile.ZIP_ZSTANDARD (method 93), compression level 3',
    reference: 'https://docs.python.org/3.14/library/zipfile.html#zipfile.ZIP_ZSTANDARD',
    method20: 'Copies each independently authored method-93 ZIP and changes only local/central method fields to deprecated ID 20. Readback preserves ZipInfo method20 and uses zipfile for the directory plus compression.zstd.ZstdFile for the bounded payload; every decoded CRC/SHA and compressed member SHA must stay identical.',
    method20ReaderSource: 'https://github.com/python/cpython/blob/v3.14.0/Lib/zipfile/__init__.py#L852',
    scope: 'Unmodified original KAG release and fixed SDK bookmarks; streamed 72 MiB numbered resource. No product codec or ZIP reader authors or verifies these packages.' }
mkdirSync(output, { recursive: true })
const save = () => writeFileSync(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
let temporary
save()
try {
  temporary = mkdtempSync(join(process.env.RUNNER_TEMP, 'krkr-zstd-game-'))
  const input = join(temporary, 'inputs.json'), author = join(output, 'author.py')
  writeFileSync(input, JSON.stringify(await inputs.prepare(temporary)))
  writeFileSync(author, readFileSync(new URL('./generate-zstd-game-fixtures.py', import.meta.url)))
  const executable = process.env.KRKR_ZSTD_PYTHON || 'python3', args = [author, input, output],
    result = spawnSync(executable, args, { encoding: 'utf8', timeout: 180000, maxBuffer: 2 * 1024 * 1024 })
  writeFileSync(join(output, 'author.stdout.log'), result.stdout ?? '')
  writeFileSync(join(output, 'author.stderr.log'), result.stderr ?? '')
  manifest.commands.push({ program: executable, args, status: result.status, signal: result.signal, error: result.error?.message })
  if (existsSync(join(output, 'readback.json'))) Object.assign(manifest, JSON.parse(readFileSync(join(output, 'readback.json'), 'utf8')))
  if (result.error || result.status !== 0) throw new Error('Hosted Python Zstandard ZIP author/readback failed', { cause: result.error })
  if (manifest.records.length !== 8) throw new Error('Incomplete Zstandard ZIP author inventory')
  manifest.status = 'complete'
} catch (error) { manifest.status = 'failed'; manifest.error = String(error); throw error }
finally { save(); if (temporary) rmSync(temporary, { recursive: true, force: true }) }
