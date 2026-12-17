import { xp3Fixture } from './xp3-fixtures.ts'

const wide = (source: string) => Buffer.from('\ufeff' + source, 'utf16le')

/** The stock process starts with its OS working directory set to game/.
 * Only the engine's launcher directory can find the correct language file. */
export const launcherMessageMap = `
System.assignMessage("TJSMemberNotFound",Scripts.evalStorage("locale.tjs"));
Storages.addAutoPath("messages.xp3#");
`

export function launcherFiles() {
  return {
    'msgmap.tjs': wide(launcherMessageMap),
    'locale.tjs': wide('"localized %1"'),
    'messages.xp3': xp3Fixture({ 'notice.tjs': wide('"welcome"') }, { compressed: true }).bytes,
    'game/locale.tjs': wide('"project %1"'),
    'game/msgmap.tjs': wide('throw new Exception("Selected the project map");'),
    'game/story.xp3': xp3Fixture({ 'start.tjs': wide('21*2'), 'end': wide('17') }, { compressed: true }).bytes,
  }
}

export const launcherTraceSource = String.raw`
class LocalizedObject {}
function launcherMessage(){
 var item=new global.LocalizedObject();
 try{return item.missing;}catch(e){return e.message;}
}
function launcherTrace(){
 var path="story.xp3#start.tjs",folder="story.xp3#",placed=Storages.getPlacedPath(path);
 var result=[launcherMessage(),Scripts.evalStorage("notice.tjs"),Scripts.evalStorage("locale.tjs"),
   System.getArgument("-arcdelim"),Storages.extractStorageName(path),Storages.extractStoragePath(path),
   Storages.extractStorageExt(path),Storages.chopStorageExt(path),Storages.extractStorageName("old>name"),
   int(Storages.extractStorageExt("story.xp3#end")==""),int(placed==Storages.getFullPath(path)),
   int(Storages.isExistentStorage(path)),Scripts.evalStorage(placed)];
 System.setArgument("-arcdelim","!");
 Storages.addAutoPath(folder);
 result.add(System.getArgument("-arcdelim"));
 result.add(Scripts.evalStorage("start.tjs"));
 result.add(Scripts.evalStorage("story.xp3#end"));
 Storages.removeAutoPath(folder);
 result.add(int(Storages.isExistentStorage("start.tjs")));
 return result.join("|");
}
`
export const launcherExpected = [
  'localized missing', 'welcome', 'project %1', '#more', 'start.tjs', 'story.xp3#', '.tjs',
  'story.xp3#start', 'old>name', '1', '1', '1', '42', '!', '42', '17', '0',
].join('|')
