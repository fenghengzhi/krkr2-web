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
for (const [name, expected] of Object.entries(source.files)) {
  const response = await fetch(source.base + name, { signal: AbortSignal.timeout(90000) })
  if (!response.ok) throw new Error('Could not download LZMA source ' + name + ': ' + response.status)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (hash(bytes) !== expected) throw new Error('Pinned LZMA source hash mismatch: ' + name)
  writeFileSync(resolve(build, name), bytes)
}
const modulePath = resolve(output, 'zip-lzma.mjs'),
  args = [resolve(root, 'native/zip-lzma/decoder.c'), resolve(build, 'LzmaDec.c'),
    '-I' + build, '-std=c11', '-O2', '-flto', '--no-entry',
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
  inputPageBytes: 65536, outputPageBytes: 65536, maxDictionaryBytes: 33554432, maxMemoryBytes: 67108864 }, null, 2))
