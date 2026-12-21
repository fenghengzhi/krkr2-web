import { createHash } from 'node:crypto'
import { xp3Fixture } from './xp3-fixtures.ts'
import { largeXp3Index } from './xp3-index-fixtures.ts'
import { combinedLauncherObserver, combinedLauncherStory } from './combined-launcher.ts'

export const xp3PathMenu = String.raw`; XP3 PATH MENU
*choice|XP3 path choices
[eval exp="f.combinedProgress=0"]
[cm][hr][nowait]LAUNCHER READY[endnowait]
[iscript]
global.combinedRendered=kag.historyLayer.currentLine;global.combinedVisits++;
[endscript]
[r][link storage="&System.exePath+'patch.xp3>chapters/opening.ks'" target=*selected]Normal route[endlink]
[r][link storage="&System.exePath+'patch.xp3>//chapters/opening.ks'" target=*selected]Rooted route[endlink]
[r][link target=*load]Load slot[endlink]
[s]
*load
[load place=0 ask=false]
`

export const xp3PathChapter = '; XP3 PATH CHAPTER\n' + combinedLauncherStory.slice(combinedLauncherStory.indexOf('*selected\n'))
  .replace('[link target=*load]Load slot[endlink]',
    String.raw`[link target=*load]Load slot[endlink] / [link storage="&System.exePath+'patch.xp3>routes/next.ks'" target=*menu]Other route[endlink]`)
export const xp3PathReturn = String.raw`; XP3 PATH RETURN
*menu
[jump storage="&System.exePath+'patch.xp3>first.ks'" target=*choice]
`

export const xp3PathReadSource = String.raw`
function xp3PathRead(prefix){
 var normal=[].load(prefix+"chapters/opening.ks"),rooted=[].load(prefix+"//chapters/opening.ks");
 return [[].load(prefix+"first.ks")[0],normal[0],[].load(prefix+"routes/next.ks")[0],
  Scripts.evalStorage(prefix+"scripts/route.tjs"),Scripts.evalStorage(prefix+"//scripts/route.tjs"),
  int(normal.join("\n")==rooted.join("\n"))].join("~");
}
`
export const xp3PathExpected = '; XP3 PATH MENU~; XP3 PATH CHAPTER~; XP3 PATH RETURN~7~7~1'
export const xp3PathGameSource = combinedLauncherObserver + xp3PathReadSource +
  '\nDebug.message("xp3-path-game-ready:"+xp3PathRead(System.exePath+"patch.xp3>"));\n'

/** Names are written verbatim into an independent XP3 index. No continuation
 * chain or production path parser is used to author the package. */
export async function xp3PathArchive(compressed: boolean, extended = false) {
  const inputs = {
    '/first.ks': xp3PathMenu,
    '\\chapters\\opening.ks': xp3PathChapter,
    'routes//next.ks': xp3PathReturn,
    '\\scripts\\route.tjs': '7',
  }, files = Object.fromEntries(Object.entries(inputs).map(([name, text]) => [name, Buffer.from('\ufeff' + text, 'utf16le')])),
    base = xp3Fixture(files, { compressed, segmentFlags: 32 }),
    large = extended ? await largeXp3Index(base.bytes) : undefined, bytes = large?.bytes ?? base.bytes,
    sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
  return { bytes, evidence: { compressed, segmentFlags: 32 | Number(compressed), compressedIndex: compressed || extended,
    bytes: bytes.length, sha256: sha(bytes), indexOffsets: base.indexOffsets,
    ...(large && { extended: { ...large.evidence, baseArchiveSha256: sha(base.bytes) } }),
    members: Object.entries(files).map(([name, bytes]) => ({ name, bytes: bytes.length, sha256: sha(bytes) })) } }
}
