import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  build = resolve(root, 'out/native/zip-bzip2'), output = resolve(root, '.generated/zip-bzip2'),
  sdk = process.env.EMSDK ?? resolve(root, '../toolchains/krkr2/emsdk'),
  compiler = resolve(sdk, 'upstream/emscripten/emcc'), version = '1.0.8',
  url = 'https://sourceware.org/pub/bzip2/bzip2-1.0.8.tar.gz',
  digest = 'ab5a03176ee106d3f0fa90e381da478ddae405918153cca248e682cd0c4a2269',
  hash = bytes => createHash('sha256').update(bytes).digest('hex'),
  sources = ['bzlib.c', 'decompress.c', 'huffman.c', 'randtable.c', 'crctable.c', 'compress.c', 'blocksort.c']
mkdirSync(build, { recursive: true }); mkdirSync(output, { recursive: true })
const response = await fetch(url, { signal: AbortSignal.timeout(90000) })
if (!response.ok) throw new Error('Could not download libbz2: ' + response.status)
const archive = new Uint8Array(await response.arrayBuffer())
if (hash(archive) !== digest) throw new Error('libbz2 release hash mismatch')
const archivePath = resolve(build, 'bzip2.tar.gz'), directory = resolve(build, 'bzip2-' + version)
writeFileSync(archivePath, archive)
function run(command, args) {
  const result = spawnSync(command, args, { cwd: build, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(command + ' failed (' + result.status + ')')
}
run('tar', ['-xzf', archivePath, ...[...sources, 'bzlib.h', 'bzlib_private.h', 'LICENSE'].map(name => 'bzip2-' + version + '/' + name)])
if (!readFileSync(resolve(directory, 'LICENSE')).equals(readFileSync(resolve(root, 'public/licenses/bzip2/LICENSE.txt'))))
  throw new Error('The bundled libbz2 license differs from the pinned source')
const modulePath = resolve(output, 'zip-bzip2.mjs')
run(compiler, [resolve(root, 'native/zip-bzip2/decoder.c'), ...sources.map(name => resolve(directory, name)),
  '-I' + directory, '-include', 'string.h', '-DBZ_NO_STDIO', '-O2', '-flto', '--no-entry',
  '-sMODULARIZE=1', '-sEXPORT_ES6=1', '-sEXPORT_NAME=createZipBzip2', '-sSINGLE_FILE=1', '-sSINGLE_FILE_BINARY_ENCODE=0',
  '-sENVIRONMENT=web,worker,node', '-sFILESYSTEM=0', '-sMALLOC=emmalloc', '-sABORTING_MALLOC=0',
  '-sSTACK_SIZE=131072', '-sINITIAL_MEMORY=2097152', '-sALLOW_MEMORY_GROWTH=1', '-sMAXIMUM_MEMORY=67108864',
  "-sEXPORTED_RUNTIME_METHODS=['HEAPU8']", '-o', modulePath])
writeFileSync(resolve(output, 'source.json'), JSON.stringify({ version, url, sha256: digest,
  moduleSha256: hash(readFileSync(modulePath)), wrapperSha256: hash(readFileSync(resolve(root, 'native/zip-bzip2/decoder.c'))) }, null, 2))
