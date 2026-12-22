import { xp3Fixture } from './xp3-fixtures.ts'

// Keep both forms literal at the TJS boundary. Only the caller spells the
// Japanese names with precomposed kana. The XP3 also contains a composed
// Latin filename that the script looks up in its decomposed form.
export const chapterPackage = 'ハ\u309aック.xp3'
export const chapterDirectory = 'ホ\u309aート/'
export const chapterScript = 'カ\u3099イト\u3099.tjs'
export const chapterSave = 'savedata/セーフ\u3099.txt'

export function spellingArchive() {
  return xp3Fixture({
    [chapterDirectory + chapterScript]: '40+2',
    [chapterDirectory + 'café.tjs']: '7',
    [chapterDirectory + '奥/next.ks']: 'later',
  }, { compressed: true, continuation: true }).bytes
}

export const spellingProgram = `
function spellingCheck(ok,label){if(!ok)throw new Exception("storage-spelling:"+label);}
var requestedChapter="パック.xp3>ポート/ガイド.tjs", chapterRoot="パック.xp3>ポート/";
var storedChapter="game://./${chapterPackage}>${chapterDirectory}${chapterScript}";
spellingCheck(Storages.getFullPath(requestedChapter)==="game://./"+requestedChapter,"lexical");
spellingCheck(Storages.getPlacedPath(requestedChapter)===storedChapter,"placed");
spellingCheck(Scripts.evalStorage(requestedChapter)==42 && Scripts.evalStorage(storedChapter)==42,"explicit");
Storages.addAutoPath(chapterRoot);
spellingCheck(Storages.getPlacedPath("ガイド.tjs")===storedChapter,"autopath");
spellingCheck(Scripts.evalStorage("cafe\u0301.TJS")==7,"reverse");
spellingCheck(!Storages.isExistentStorage("next.ks"),"nonrecursive");
Storages.removeAutoPath(chapterRoot);
spellingCheck(!Storages.isExistentStorage("ガイド.tjs"),"removed");
var chapterSlot="savedata/セーブ.txt", chapterVisits=0;
if(Storages.isExistentStorage(chapterSlot)){
 chapterVisits=int([].load(chapterSlot,"utf-8")[0]);
 spellingCheck(chapterVisits==1,"resume");
}
chapterVisits++;
[string(chapterVisits)].save(chapterVisits==1?"${chapterSave}":chapterSlot,"utf-8");
spellingCheck(Storages.getPlacedPath(chapterSlot)==="game://./${chapterSave}","slot-name");
spellingCheck([].load(chapterSlot,"utf-8")[0]==string(chapterVisits),"slot-read");
Debug.message("storage-public-paths:chapter:"+chapterVisits);
`
