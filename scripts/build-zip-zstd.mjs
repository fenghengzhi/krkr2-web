import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
  throw new Error('Build ZIP Zstandard only on GitHub-hosted Actions')
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  build = resolve(root, 'out/native/zip-zstd'), output = resolve(root, '.generated/zip-zstd'),
  sdk = process.env.EMSDK ?? resolve(root, '../toolchains/krkr2/emsdk'),
  compiler = resolve(sdk, 'upstream/emscripten/emcc'), version = '1.5.7', folder = 'zstd-' + version,
  url = 'https://github.com/meta/zstd/releases/download/v' + version + '/' + folder + '.tar.gz',
  digest = 'eb33e51f49a15e023950cd7825ca74a4a2b43db8354825ac24fc1b7ee09e6fa3',
  hash = bytes => createHash('sha256').update(bytes).digest('hex')
mkdirSync(build, { recursive: true }); mkdirSync(output, { recursive: true })
const response = await fetch(url, { signal: AbortSignal.timeout(90000) })
if (!response.ok) throw new Error('Could not download libzstd: ' + response.status)
const archive = new Uint8Array(await response.arrayBuffer())
if (hash(archive) !== digest) throw new Error('libzstd release hash mismatch')
writeFileSync(resolve(build, folder + '.tar.gz'), archive)
function run(command, args) {
  const result = spawnSync(command, args, { cwd: build, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(command + ' failed (' + result.status + ')')
}
run('tar', ['-xzf', folder + '.tar.gz', folder + '/LICENSE', folder + '/lib'])
const license = readFileSync(resolve(root, 'public/licenses/zstd/LICENSE.txt'))
if (!readFileSync(resolve(build, folder, 'LICENSE')).equals(license))
  throw new Error('The bundled Zstandard license differs from the pinned release')
const lib = resolve(build, folder, 'lib'), sources = ['common', 'decompress'].flatMap(dir =>
  readdirSync(resolve(lib, dir)).filter(name => name.endsWith('.c')).sort().map(name => resolve(lib, dir, name))),
  wrapper = resolve(root, 'native/zip-zstd/decoder.c'), modulePath = resolve(output, 'zip-zstd.mjs'),
  args = [wrapper, ...sources, '-I' + lib, '-std=c11', '-DZSTD_LEGACY_SUPPORT=0', '-DZSTD_DISABLE_ASM',
    '-O2', '-flto', '--no-entry',
    '-sMODULARIZE=1', '-sEXPORT_ES6=1', '-sEXPORT_NAME=createZipZstd', '-sSINGLE_FILE=1', '-sSINGLE_FILE_BINARY_ENCODE=0',
    '-sENVIRONMENT=web,worker,node', '-sFILESYSTEM=0', '-sMALLOC=emmalloc', '-sABORTING_MALLOC=0',
    '-sSTACK_SIZE=131072', '-sINITIAL_MEMORY=2097152', '-sALLOW_MEMORY_GROWTH=1', '-sMAXIMUM_MEMORY=134217728',
    "-sEXPORTED_RUNTIME_METHODS=['HEAPU8']", '-o', modulePath]
writeFileSync(resolve(build, 'compile-command.json'), JSON.stringify({ compiler, args }, null, 2))
run(compiler, args)
writeFileSync(resolve(output, 'source.json'), JSON.stringify({ version, url, sha256: digest,
  moduleSha256: hash(readFileSync(modulePath)), wrapperSha256: hash(readFileSync(wrapper)), licenseSha256: hash(license),
  inputPageBytes: 65536, outputPageBytes: 65536, maxWindowBytes: 67108864, maxMemoryBytes: 134217728 }, null, 2))
