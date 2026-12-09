import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { distributionZip, member } from './deflated-distribution.ts'

export const customEntryPaths = [
  'game://./Release/', 'game://./Release/savedata/',
  'game://./Release/data/boot.tjs', 'game://./Release/data/first.ks',
  'game://./Release/data/engine.xp3>system/Initialize.tjs',
  'game://./Release/data/engine.xp3>system/Config.tjs',
].join('|')
// Stock AutoPath indexes only immediate children, then looks up the basename.
// Our boot lives beside the independently named original archive. Register its
// actual directories before stock startup requests system/Initialize.tjs. The
// original Initialize continues to add the ordinary loose/patch paths itself.
export const customEntryBootstrap = String.raw`
var customBootstrapArchive=System.exePath+"data/engine.xp3>";
Storages.addAutoPath(customBootstrapArchive);
Storages.addAutoPath(customBootstrapArchive+"scenario/");
Storages.addAutoPath(customBootstrapArchive+"system/");
Scripts.execStorage(customBootstrapArchive+"startup.tjs");
`
export const customEntryStory = String.raw`[eval exp="f.customProgress=0"]
*choice|Custom entry opening
[cm][hr][nowait]CUSTOM ENTRY[endnowait]
[iscript]
global.customRendered=global.kag.historyLayer.currentLine;global.customVisits++;
[endscript]
[r][link target=*selected]Choose route[endlink] / [link target=*load]Load slot[endlink]
[s]
*selected
[eval exp="f.customProgress=7"]
[jump target=*checkpoint]
*checkpoint|Custom entry chapter
[cm][hr][nowait]CHAPTER [emb exp=f.customProgress][endnowait]
[iscript]
global.customRendered=global.kag.historyLayer.currentLine;global.customVisits++;
[endscript]
[r][link target=*save]Save slot[endlink] / [link target=*change]Change[endlink] / [link target=*load]Load slot[endlink]
[s]
*save
[save place=0 ask=false]
[jump target=*checkpoint]
*change
[eval exp="f.customProgress=99"]
[jump target=*checkpoint]
*load
[load place=0 ask=false]
`
export const customEntryObserver = String.raw`
kag.saveThumbnail=false;kag.saveDataMode="";kag.dataName="custom";kag.saveDataLocation=System.dataPath;
var customVisits=0,customRendered="";
function customPaths(){return [System.exePath,System.dataPath,Storages.getPlacedPath("boot.tjs"),Storages.getPlacedPath("first.ks"),Storages.getPlacedPath("system/Initialize.tjs"),Storages.getPlacedPath("Config.tjs")].join("|");}
function customState(){return [f.customProgress,global.customRendered,global.customVisits,kag.currentLabel,kag.current.numLinks,kag.conductor.status].join("|");}
function customStored(){var saved=Scripts.evalStorage(kag.getBookMarkFileNameAtNum(0));return [saved.user.customProgress,saved.core.mainConductor.curLabel].join("|");}
Debug.message("custom-entry-game-ready");
`
export async function customEntryDistribution(binary: boolean, container: 'zip' | 'sfx' | 'deflate64' = 'zip') {
  const original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url)),
    hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex'),
    originalSha256 = hash(original), wide = (text: string) => Buffer.from('\ufeff' + text, 'utf16le')
  if (originalSha256 !== '5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
    throw new Error('The fixed original KAG template changed')
  const files = [
    { name: 'Release/data/engine.xp3', bytes: original },
    { name: 'Release/data/boot.tjs', bytes: wide(customEntryBootstrap) },
    { name: 'Release/data/first.ks', bytes: wide(customEntryStory) },
    { name: 'Release/observer.tjs', bytes: wide(customEntryObserver) },
    { name: 'Release/AfterInit2.tjs', bytes: wide(binary
      ? 'Scripts.compileStorage(System.exePath+"observer.tjs",System.dataPath+"custom-observer.cjs",false,true,false);Scripts.execStorage(System.dataPath+"custom-observer.cjs");'
      : 'Scripts.execStorage(System.exePath+"observer.tjs");') },
    { name: 'Release/Tools/startup.tjs', bytes: wide('throw new Exception("A bundled tools sample was launched instead of boot.tjs");') },
    { name: 'Extras/Tools/startup.tjs', bytes: wide('throw new Exception("A sibling tools sample was launched instead of boot.tjs");') },
    { name: 'Readme.txt', bytes: wide('Start the game with boot.tjs. Both Tools folders contain unrelated examples.') },
  ], inputs = files.map((file) => ({ name: file.name, bytes: file.bytes.length, sha256: hash(file.bytes) })),
    prefix = container === 'sfx' ? Buffer.alloc(4096) : Buffer.alloc(0)
  let zip: Buffer, reference: unknown
  if (container === 'deflate64') {
    // The shared Ubuntu build authored and independently tested these bytes
    // with 7-Zip. Browser runners never need to encode or install a codec.
    const directory = new URL('../../out/verification/deflate64-games/', import.meta.url),
      manifest = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8')) as {
        version: number; status: string; tool: string; games: {
          id: string; file: string; bytes: number; sha256: string; inputs: typeof inputs; methods: number[]
          entries: { name: string; method: number }[]
        }[]
      }, id = binary ? 'bytecode' : 'source', record = manifest.games.find((game) => game.id === id)
    if (manifest.version !== 1 || manifest.status !== 'complete' || !record || record.file !== id + '.zip' ||
        record.inputs.length !== inputs.length || inputs.some((file, i) =>
          file.name !== record.inputs[i].name || file.bytes !== record.inputs[i].bytes || file.sha256 !== record.inputs[i].sha256) ||
        !record.methods.includes(9) || record.methods.some((method) => method !== 0 && method !== 9) ||
        !record.entries.some((entry) => entry.method === 9 &&
          ['Release/data/engine.xp3', 'Release/data/first.ks', 'Release/observer.tjs'].includes(entry.name)))
      throw new Error('Shared Deflate64 game reference does not match this authored game')
    zip = await readFile(new URL(record.file, directory))
    if (zip.length !== record.bytes || hash(zip) !== record.sha256) throw new Error('Shared Deflate64 game bytes changed')
    reference = { tool: manifest.tool, ...record }
  } else zip = distributionZip(files.map((file) => member(file.name, file.bytes)))
  // This deliberately is not an executable PE image. The browser receives
  // it only as archive bytes. ZIP offsets remain relative to the ZIP payload.
  if (prefix.length) prefix.write('MZ inert SFX fixture; do not execute. ZIP starts at byte 4096.\r\n', 'ascii')
  const bytes = Buffer.concat([prefix, zip]), name = 'custom-entry.' + (container === 'sfx' ? 'exe' : 'zip'),
    mimeType = container === 'sfx' ? 'application/octet-stream' : 'application/zip'
  return { bytes, name, mimeType, evidence: { originalSha256, originalBytes: original.length,
    container, prefixBytes: prefix.length, prefixSha256: hash(prefix), inputSha256: hash(bytes), inputBytes: bytes.length,
    zipSha256: hash(zip), zipBytes: zip.length, ...(reference ? { deflate64Reference: reference } : {}),
    bootstrap: { file: 'Release/data/boot.tjs', source: customEntryBootstrap,
      expectedPaths: customEntryPaths.split('|'),
      scope: 'Explicit root/system/scenario AutoPaths in the independently named original archive; current loose first.ks wins before basename search. Stock startup and Initialize bytes are unchanged. The chosen boot.tjs identifies the game despite nested and sibling examples with ordinary startup.tjs.' },
    files: inputs,
    scope: 'Unmodified original KAG template in an independently named archive, started by an authored boot.tjs and public auto-path/exec APIs. An unrelated tools startup is retained as a negative control. Only the observer is compiled in the bytecode arm. The optional MZ prefix is inert input and is never executed.' } }
}
