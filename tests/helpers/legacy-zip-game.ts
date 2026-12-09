import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { legacyZip } from './legacy-zip-names.ts'
import { xp3Fixture } from './xp3-fixtures.ts'

export const legacyGamePaths = [
  'game://./ソ/', 'game://./ソ/savedata/', 'game://./ソ/data.xp3>startup.tjs',
  'game://./ソ/patch.xp3>first.ks', 'game://./ソ/chapters.zip>表.ks', 'game://./ソ/表.txt', 'EXTERNAL 表',
].join('|')

export const legacyGameFirst = String.raw`[eval exp="f.legacyProgress=0"]
*choice|Japanese ZIP release
[cm][hr][nowait]ARCHIVE READY[endnowait]
[iscript]
global.legacyRendered=global.kag.historyLayer.currentLine;global.legacyVisits++;
[endscript]
[r][link target=*selected]Read chapter[endlink] / [link target=*load]Load slot[endlink]
[s]
*selected
[eval exp="f.legacyProgress=7"]
[jump storage=表.ks target=*checkpoint]
*load
[load place=0 ask=false]
`

export const legacyGameChapter = String.raw`*checkpoint|Japanese chapter
[cm][hr][nowait]CHAPTER 表 [emb exp="f.legacyProgress"][endnowait]
[iscript]
global.legacyRendered=global.kag.historyLayer.currentLine;global.legacyVisits++;
[endscript]
[r][link target=*save]Save slot[endlink] / [link target=*change]Change[endlink] / [link target=*load]Load slot[endlink]
[s]
*save
[save place=0 ask=false]
[jump target=*checkpoint]
*change
[eval exp="f.legacyProgress=99"]
[jump target=*checkpoint]
*load
[load place=0 ask=false]
`

export const legacyGameObserver = String.raw`
Storages.addAutoPath(System.exePath+"chapters.zip>");
kag.saveThumbnail=false;kag.saveDataMode="";kag.dataName="legacy";kag.saveDataLocation=System.dataPath;
var legacyVisits=0,legacyRendered="",legacyOuterText=[].load(System.exePath+"表.txt","utf-8")[0];
function legacyPaths(){
 return [System.exePath,System.dataPath,Storages.getPlacedPath("startup.tjs"),Storages.getPlacedPath("first.ks"),
  Storages.getPlacedPath("表.ks"),Storages.getPlacedPath(System.exePath+"表.txt"),global.legacyOuterText].join("|");
}
function legacyState(){
 return [f.legacyProgress,global.legacyRendered,global.legacyVisits,kag.currentLabel,kag.current.numLinks,kag.conductor.status].join("|");
}
function legacyStoredState(){
 var saved=Scripts.evalStorage(kag.getBookMarkFileNameAtNum(0));
 return [saved.user.legacyProgress,saved.core.mainConductor.curLabel].join("|");
}
Debug.message("legacy-zip-game-ready");
`

const legacyLocales = {
  shift_jis: { root: 'ソ', rootHex: '835c', chapter: '表', chapterHex: '955c', language: 'Japanese' },
  // Literal bytes from WHATWG's 2024-09-18 Windows single-byte indexes.
  'windows-1250': { root: 'Łódź', rootHex: 'a3f3649f', chapter: 'Łódź', chapterHex: 'a3f3649f', language: 'Polish' },
  'windows-1254': { root: 'İğdır', rootHex: 'ddf064fd72', chapter: 'İğdır', chapterHex: 'ddf064fd72', language: 'Turkish' },
} as const

export async function legacyGameDistribution(binary: boolean, encoding: keyof typeof legacyLocales = 'shift_jis') {
  const original = await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url)),
    sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex'), originalSha = sha(original)
  if (originalSha !== '5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644')
    throw new Error('The fixed original KAG template changed')
  const locale = legacyLocales[encoding],
    localized = (text: string) => text.replaceAll('ソ', locale.root).replaceAll('表', locale.chapter).replaceAll('Japanese', locale.language),
    utf16 = (text: string) => Buffer.from('\ufeff' + localized(text), 'utf16le'),
    // Literal on-disk names, never encoded with the product decoder. CP932
    // retains its two 5c trail bytes; CP1250/1254 exercise distinct diacritics.
    root = Buffer.concat([Buffer.from(locale.rootHex, 'hex'), Buffer.from('/')]), table = Buffer.from(locale.chapterHex, 'hex'),
    name = (suffix: string) => Buffer.concat([root, Buffer.from(suffix, 'ascii')]),
    chapterName = Buffer.concat([table, Buffer.from('.ks')]),
    chapters = legacyZip([{ name: chapterName, bytes: utf16(legacyGameChapter) }]),
    patch = xp3Fixture({ 'first.ks': utf16(legacyGameFirst) }, { compressed: true }),
    files = [
      { logicalName: 'ソ/data.xp3', name: name('data.xp3'), bytes: original },
      { logicalName: 'ソ/patch.xp3', name: name('patch.xp3'), bytes: patch.bytes },
      { logicalName: 'ソ/chapters.zip', name: name('chapters.zip'), bytes: chapters },
      { logicalName: 'ソ/表.txt', name: Buffer.concat([root, table, Buffer.from('.txt')]), bytes: Buffer.from(localized('EXTERNAL 表\n')) },
      { logicalName: 'ソ/legacy-observer.tjs', name: name('legacy-observer.tjs'), bytes: utf16(legacyGameObserver) },
      { logicalName: 'ソ/AfterInit2.tjs', name: name('AfterInit2.tjs'), bytes: utf16(binary
        ? 'Scripts.compileStorage(System.exePath+"legacy-observer.tjs",System.dataPath+"legacy-observer.cjs",false,true,false);Scripts.execStorage(System.dataPath+"legacy-observer.cjs");'
        : 'Scripts.execStorage(System.exePath+"legacy-observer.tjs");') },
    ], bytes = legacyZip(files)
  return { bytes, root: locale.root, chapter: locale.chapter, language: locale.language,
    paths: localized(legacyGamePaths), source: localized(legacyGameFirst + '\n' + legacyGameChapter + '\n' + legacyGameObserver),
    evidence: { encoding, originalSha256: originalSha, zipSha256: sha(bytes), zipBytes: bytes.length,
    chapterNameHex: chapterName.toString('hex'), files: files.map((file) => ({ logicalName: localized(file.logicalName),
      nameHex: file.name.toString('hex'), bytes: file.bytes.length, sha256: sha(file.bytes) })),
    scope: 'Literal unflagged filenames in the outer distribution and an inner chapter ZIP, decoded with the selected code page. The original KAG template retains its bytes and automatic script decoding; authored chapters/observer have UTF-16 BOMs. Only the authored observer is compiled. Separate Session tests cover BOM-less game text and compileStorage under the selected player encoding.' } }
}
