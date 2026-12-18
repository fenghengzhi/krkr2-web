import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

/** Both editions use the same script addresses. The original caller's
 * physical line differs, so a return into the wrong edition loses sync. */
export function chapterDisc(edition: 'A' | 'B') {
  const root = new URL('../../out/verification/disc-volumes/', import.meta.url)
  const manifest: { file: string; sha256: string; members: Record<string, string> }[] =
    JSON.parse(readFileSync(new URL('swap-discs.json', root), 'utf8'))
  const file = 'swap-' + edition + '.iso', item = manifest.find(row => row.file === file)
  const buffer = readFileSync(new URL(file, root))
  if (!item || createHash('sha256').update(buffer).digest('hex') !== item.sha256 ||
      !item.members['Routes/act.ks'] || !item.members['Archive.zip>packed.ks'] ||
      !!item.members['Archive.zip>priority.ks'] !== (edition === 'B'))
    throw new Error('Incomplete replacement disc: ' + file)
  return { buffer, item }
}

export const chapterSource = String.raw`
System.exitOnNoWindowStartup=false;
class DiscReader extends KAGParser {
 var loads=0,body=void;
 function DiscReader(){super.KAGParser();debugLevel=tkdlNone;}
 function onScenarioLoad(name){loads++;return body;}
}
function chapterTag(p,expected){
 var tag=p.getNextTag();
 if(tag===void || tag.tagname!=expected)throw new Exception("Missing "+expected+" in "+p.curStorage);
 return tag.disc;
}
function chapterSign(p,name){
 p.loadScenario(name);
 return chapterTag(p,"sign");
}
var actBook=new DiscReader(),copyBook=new DiscReader(),packedBook=new DiscReader();
var directBook=new DiscReader(),priorityBook=new DiscReader(),virtualBook=new DiscReader();
var actPath="act.ks",packedPath="D:/Archive.zip>packed.ks",directPath="D:/Routes/act.ks";
function enterChapter(){
 Storages.addAutoPath("game://./Fallback/");
 Storages.addAutoPath("D:/Routes/");
 Storages.addAutoPath("D:/Archive.zip>");
 virtualBook.body="[sign disc=virtual]";
 var sign=chapterSign(actBook,actPath),room=chapterTag(actBook,"inside");
 copyBook.assign(actBook);
 var archive=chapterSign(packedBook,packedPath),direct=chapterSign(directBook,directPath);
 var other=chapterSign(priorityBook,"priority.ks"),supplied=chapterSign(virtualBook,directPath);
 virtualBook.body="[sign disc=changed]";
 return [sign,room,actBook.callStackDepth,copyBook.callStackDepth,archive,direct,other,supplied].join("|");
}
function resumeChapter(){
 var old=chapterTag(actBook,"resume"),copied=chapterTag(copyBook,"resume"),tail=chapterTag(packedBook,"end");
 return [old,copied,tail,actBook.callStackDepth,copyBook.callStackDepth,actBook.loads,copyBook.loads].join("|");
}
function changeChapter(){
 // Local labels stay on the running disc. An explicit storage jump in
 // that same scenario reopens its name against the new disc.
 actBook.goToLabel("*reload");
 var jumped=chapterTag(actBook,"sign"),assigned=chapterSign(copyBook,actPath);
 var archive=chapterSign(packedBook,packedPath),direct=chapterSign(directBook,directPath);
 var other=chapterSign(priorityBook,"priority.ks"),supplied=chapterSign(virtualBook,directPath);
 return [jumped,assigned,archive,direct,other,supplied,actBook.loads,copyBook.loads,
   packedBook.loads,directBook.loads,priorityBook.loads,virtualBook.loads].join("|");
}
function saveChapter(binary){
 var data=actBook.store();
 (Dictionary.saveStruct incontextof data)(System.dataPath+"chapter.kdt",binary?"b":"");
 return data.storageName+"|"+data.curLabel;
}
function restoreChapter(){
 var data=Scripts.evalStorage(System.dataPath+"chapter.kdt");
 actBook.restore(data);
 return [chapterTag(actBook,"sign"),actBook.curStorage,actBook.curLabel,actBook.callStackDepth].join("|");
}
function emptyDrive(){
 var status=[];
 try{chapterSign(packedBook,packedPath);status.add("old");}catch(e){status.add("missing");}
 try{chapterSign(directBook,directPath);status.add("old");}catch(e){status.add("missing");}
 return [status.join(","),chapterSign(priorityBook,"priority.ks"),chapterSign(virtualBook,directPath)].join("|");
}
function resetChapter(){
 return [chapterSign(actBook,actPath),chapterSign(copyBook,actPath),chapterSign(packedBook,packedPath),
   chapterSign(directBook,directPath),chapterSign(priorityBook,"priority.ks"),chapterSign(virtualBook,directPath)].join("|");
}
`

export const chapterResults = {
  enter: 'A|A|1|1|A|A|local|virtual',
  resume: 'A|A|A|0|0|1|0',
  change: 'B|B|B|B|bonus|virtual|2|1|2|2|2|1',
  saved: 'act.ks|*gate',
  empty: 'missing,missing|local|virtual',
  reset: 'A|A|A|A|local|virtual',
}

export const chapterStartup = (binary: boolean) => (binary
  ? 'Scripts.compileStorage("reading.tjs",System.dataPath+"reading.cjs",false,true,false);Scripts.execStorage(System.dataPath+"reading.cjs");'
  : 'Scripts.execStorage("reading.tjs");')
