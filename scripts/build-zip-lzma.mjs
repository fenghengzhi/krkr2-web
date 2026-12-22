import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
  throw new Error('Build ZIP LZMA only on GitHub-hosted Actions')
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  build = resolve(root, 'out/native/zip-lzma'), output = resolve(root, '.generated/zip-lzma'),
  sdk = process.env.EMSDK ?? resolve(root, '../toolchains/krkr2/emsdk'),
  compiler = resolve(sdk, 'upstream/emscripten/emcc'),
  source = JSON.parse(readFileSync(resolve(root, 'native/zip-lzma/source.json'), 'utf8')),
  hash = bytes => createHash('sha256').update(bytes).digest('hex')
mkdirSync(build, { recursive: true }); mkdirSync(output, { recursive: true })
const names = Object.keys(source.files)
async function fetchSource(name) {
  let bytes
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(source.base + name, { signal: AbortSignal.timeout(30000) })
      if (!response.ok) throw new Error('Could not download LZMA source ' + name + ': ' + response.status)
      bytes = new Uint8Array(await response.arrayBuffer())
      break
    } catch (error) {
      if (attempt === 3) throw error
      await new Promise(resolve => setTimeout(resolve, 1000 * attempt))
    }
  }
  if (hash(bytes) !== source.files[name]) throw new Error('Pinned LZMA source hash mismatch: ' + name)
  writeFileSync(resolve(build, name), bytes)
}
for (let i = 0; i < names.length; i += 4) await Promise.all(names.slice(i, i + 4).map(fetchSource))
// decoder.c includes XzDec.c with per-member dictionary and integrity limits.
const sources = names.filter(name => name.endsWith('.c') && name !== 'XzDec.c').map(name => resolve(build, name))
const modulePath = resolve(output, 'zip-lzma.mjs'),
  args = [resolve(root, 'native/zip-lzma/decoder.c'), ...sources,
    '-I' + build, '-DZ7_ST', '-std=c11', '-O2', '-flto', '--no-entry',
    '-sMODULARIZE=1', '-sEXPORT_ES6=1', '-sEXPORT_NAME=createZipLzma', '-sSINGLE_FILE=1', '-sSINGLE_FILE_BINARY_ENCODE=0',
    '-sENVIRONMENT=web,worker,node', '-sFILESYSTEM=0', '-sMALLOC=emmalloc', '-sABORTING_MALLOC=0',
    '-sSTACK_SIZE=131072', '-sINITIAL_MEMORY=2097152', '-sALLOW_MEMORY_GROWTH=1', '-sMAXIMUM_MEMORY=67108864',
    "-sEXPORTED_RUNTIME_METHODS=['HEAPU8']", '-o', modulePath]
writeFileSync(resolve(build, 'compile-command.json'), JSON.stringify({ compiler, args }, null, 2))
const result = spawnSync(compiler, args, { cwd: build, stdio: 'inherit' })
if (result.error) throw result.error
if (result.status !== 0) throw new Error('ZIP LZMA build failed (' + result.status + ')')
writeFileSync(resolve(output, 'source.json'), JSON.stringify({ ...source,
  moduleSha256: hash(readFileSync(modulePath)), wrapperSha256: hash(readFileSync(resolve(root, 'native/zip-lzma/decoder.c'))),
  licenseSha256: hash(readFileSync(resolve(root, 'public/licenses/zip-lzma/LICENSE.txt'))),
  zipMethods: [14, 95, 98], inputPageBytes: 65536, outputPageBytes: 65536,
  ppmd: { maxModelBytes: 33554432, orders: [2, 16], restorationMethods: [0, 1] },
  maxDictionaryBytes: 33554432, maxMemoryBytes: 67108864 }, null, 2))
