/** Fixed KAGParser.cpp 1692–1701 performs Macros.PropGet before executing
 * an included tag, even when its name is a built-in if/call/return control.
 * Built-ins keep their control behavior; only ordinary tags/emb use the body. */
export const kagMacroDirectoryFiles = {
  'directory-condition.ks': '@seed\n[if exp=directoryReady]Y[else]N[endif][done]\n',
  'directory-entry.ks': '*start\n@seed\n[call storage=directory-wrong.ks target=*wrong]HOME[done]\n',
  'directory-chapter.ks': '*entry\n[at]\n[return]\n',
  'directory-wrong.ks': '*wrong\n[wrong]\n',
  'directory-skip.ks': '@seed\n[hidden cond=false][if exp=false][hidden][endif][macro name=relay][hidden label=YES][endmacro][relay][done]\n',
  'directory-locked.ks': '@seed\n[macro name=locked]WRONG[endmacro][locked score=7][done]\n',
  'directory-write.ks': '@seed\n[macro name=receive]NEW[endmacro][receive score=7][done]\n',
  'directory-reenter.ks': '@seed\n[macro name=receive]NEW[endmacro]/[choice target=*right][done]\n',
  'directory-read-error.ks': '@seed\n[receive score=7][done]\n',
  'directory-write-error.ks': '@seed\n[macro name=receive]NEW[endmacro][done]\n',
}
export const kagMacroDirectoryExpected: Readonly<Record<string, string>> = {
  'macro-directory-condition': 'Y|if:directoryReady|0',
  'macro-directory-route': 'at|1|lookup-call,call:directory-chapter.ks:*entry|HOME|0|lookup-call,call:directory-chapter.ks:*entry,lookup-return,return,after',
  'macro-directory-skip': 'hidden|YES|lookup-hidden|done|1',
  'macro-directory-bookmark': 'at|1|at|1|HOME|0',
  'macro-directory-locked': 'choice|*right|7|read:locked|1|done|1',
  'macro-directory-write': 'receive|7|write:endmacro:NEW[macropop],end:kept|1|done|1',
  'macro-directory-reenter': 'choice|*right|write:endmacro:NEW[macropop],nested:ch:]:1:/|done|1',
  'macro-directory-read-error': 'directory-read|receive|]|ch:]|done|1',
  'macro-directory-write-error': 'directory-write|endmacro|]|ch:]|done|1',
}
export const kagMacroDirectorySource = String.raw`
var directoryHeld=void,directoryEvents=[],directoryReady=false,directoryCurrent=void;
class DirectoryParser extends KAGParser {
 function DirectoryParser(){super.KAGParser();debugLevel=tkdlNone;ignoreCR=true;}
 function onCall(tag){global.directoryEvents.add("call:"+tag.storage+":"+tag.target);return true;}
 function onReturn(tag){global.directoryEvents.add("return");return true;}
 function onAfterReturn(){global.directoryEvents.add("after");}
}
property directoryIf {getter(){
 global.directoryEvents.add(global.directoryHeld.tagname+":"+global.directoryHeld.exp);
 global.directoryReady=true;return "[wrong]";
}}
property directoryCall {getter(){
 global.directoryEvents.add("lookup-call");
 global.directoryHeld.storage="directory-chapter.ks";global.directoryHeld.target="*entry";
 return "[wrong]";
}}
property directoryReturn {getter(){global.directoryEvents.add("lookup-return");return "[wrong]";}}
property directoryHidden {getter(){global.directoryEvents.add("lookup-hidden");return void;}}
property directoryLocked {getter(){
 global.directoryEvents.add("read:"+global.directoryHeld.tagname);
 return "[choice target=*right score=%score][macropop]";
}}
property directorySink {setter(value){
 global.directoryEvents.add("write:"+global.directoryHeld.tagname+":"+value);
 global.directoryHeld.note="kept";
}}
property directoryEnd {getter(){global.directoryEvents.add("end:"+global.directoryHeld.note);return void;}}
property directoryReenter {setter(value){
 global.directoryEvents.add("write:"+global.directoryHeld.tagname+":"+value);
 // At PropSet the parser still points at ']' but recording has ended.
 // This nested read consumes that literal. The outer step consumes '/'.
 var parser=global.directoryCurrent,row=parser.getNextTag();
 global.directoryEvents.add("nested:"+row.tagname+":"+row.text+":"+int(row===global.directoryHeld)+":"+parser.curLineStr[parser.curPos]);
}}
property directoryThrow {
 getter(){throw new Exception("directory-read");}
 setter(value){throw new Exception("directory-write");}
}
function directorySeed(p,file){
 global.directoryEvents=[];global.directoryReady=false;global.directoryCurrent=p;p.loadScenario(file);global.directoryHeld=p.getNextTag();
 if(directoryHeld.tagname!="seed")throw new Exception("Missing macro directory seed");
 var macros=p.macros;&macros["if"]=&global.directoryIf;&macros["call"]=&global.directoryCall;&macros["return"]=&global.directoryReturn;
}
function directoryDrain(p){
 var text="";
 for(var i=0;i<50;i++){
  var row=p.getNextTag();if(row===void)throw new Exception("Missing macro directory terminator");
  if(row.tagname=="done")return text;
  if(row.tagname!="ch")throw new Exception("Unexpected macro directory tag: "+row.tagname);text+=row.text;
 }
 throw new Exception("Macro directory text exceeded its bound");
}
function directoryResume(p,data){
 p.restore(data);var row=p.getNextTag(),result=row.tagname+"|"+p.callStackDepth;
 return result+"|"+directoryDrain(p)+"|"+p.callStackDepth;
}
function kagMacroDirectoryRun(id,p,q){
 var row,result,macros;
 if(id=="macro-directory-locked"){
  directorySeed(p,"directory-locked.ks");macros=p.macros;&macros.locked=&global.directoryLocked;
  row=p.getNextTag();result=[row.tagname,row.target,row.score,directoryEvents.join(","),int((&macros.locked)===(&global.directoryLocked))].join("|");
  return result+"|"+p.getNextTag().tagname+"|"+int(p.macroParams===null);
 }
 if(id=="macro-directory-write"){
  directorySeed(p,"directory-write.ks");macros=p.macros;
  &macros.receive=&global.directorySink;&macros.endmacro=&global.directoryEnd;
  row=p.getNextTag();result=[row.tagname,row.score,directoryEvents.join(","),int((&macros.receive)===(&global.directorySink))].join("|");
  return result+"|"+p.getNextTag().tagname+"|"+int(p.macroParams===null);
 }
 if(id=="macro-directory-reenter"){
  directorySeed(p,"directory-reenter.ks");macros=p.macros;&macros.receive=&global.directoryReenter;
  row=p.getNextTag();result=[row.tagname,row.target,directoryEvents.join(",")].join("|");
  return result+"|"+p.getNextTag().tagname+"|"+int(p.macroParams===null);
 }
 if(id=="macro-directory-read-error" || id=="macro-directory-write-error"){
  directorySeed(p,id=="macro-directory-read-error"?"directory-read-error.ks":"directory-write-error.ks");
  macros=p.macros;&macros.receive=&global.directoryThrow;
  var failure="missing";try{p.getNextTag();}catch(e){failure=e.message;}
  result=[failure,directoryHeld.tagname,p.curLineStr[p.curPos]].join("|");
  row=p.getNextTag();result+="|"+row.tagname+":"+row.text;
  return result+"|"+p.getNextTag().tagname+"|"+int(p.macroParams===null);
 }
 if(id=="macro-directory-condition"){
  directorySeed(p,"directory-condition.ks");result=directoryDrain(p);
  return result+"|"+directoryEvents.join(",")+"|"+p.store().IfLevel;
 }
 if(id=="macro-directory-route"){
  directorySeed(p,"directory-entry.ks");row=p.getNextTag();result=row.tagname+"|"+p.callStackDepth+"|"+directoryEvents.join(",");
  result+="|"+directoryDrain(p)+"|"+p.callStackDepth;return result+"|"+directoryEvents.join(",");
 }
 if(id=="macro-directory-skip"){
  directorySeed(p,"directory-skip.ks");macros=p.macros;delete macros["if"];delete macros["call"];delete macros["return"];
  &macros.hidden=&global.directoryHidden;row=p.getNextTag();result=row.tagname+"|"+row.label+"|"+directoryEvents.join(",");
  return result+"|"+p.getNextTag().tagname+"|"+int(p.macroParams===null);
 }
 if(id=="macro-directory-bookmark"){
  directorySeed(p,"directory-entry.ks");row=p.getNextTag();result=row.tagname+"|"+p.callStackDepth;
  // Author materializes the selected route before saving ordinary progress.
  // The file contains no executable property, and a fresh VM resumes it.
  macros=p.macros;delete macros["if"];delete macros["call"];delete macros["return"];
  var saved=p.store();(Dictionary.saveStruct incontextof saved)("directory-bookmark.tjs");
  return result+"|"+directoryResume(q,Scripts.evalStorage("directory-bookmark.tjs"));
 }
 throw new Exception("Unknown macro directory control");
}
function kagMacroDirectoryObserve(id){
 var p=void,q=void,result,failed=false,primary,cleanup=[];
 try{p=new DirectoryParser();q=new DirectoryParser();result=kagMacroDirectoryRun(id,p,q);}catch(e){failed=true;primary=e;}
 global.directoryHeld=void;global.directoryCurrent=void;
 try{if(p!==void && isvalid p)invalidate p;}catch(e){cleanup.add(e.message);}
 try{if(q!==void && isvalid q)invalidate q;}catch(e){cleanup.add(e.message);}
 if(failed){if(cleanup.count)Debug.message("directory-cleanup:"+cleanup.join("|"));throw primary;}
 if(cleanup.count)throw new Exception(cleanup.join("|"));return result;
}
function kagMacroDirectoryResumeFile(path){
 var p=void,result,failed=false,primary;
 try{p=new DirectoryParser();result=directoryResume(p,Scripts.evalStorage(path));}catch(e){failed=true;primary=e;}
 try{if(p!==void && isvalid p)invalidate p;}catch(e){if(failed)Debug.message("directory-cleanup:"+e.message);else throw e;}
 if(failed)throw primary;return result;
}
`

export const kagMacroDirectoryGameSource = String.raw`
kag.saveThumbnail=false;kag.saveDataMode="";kag.dataName="directory";kag.saveDataLocation=System.dataPath;
var directoryGameHeld=void,directoryGameReads=[],directoryGameVisits=0,directoryGameRendered="",directoryGameReturns=0;
var directoryGameRegistrations=[],directoryGameChapter="";
property directoryGameCapture {setter(value){
 global.directoryGameRegistrations.add("write:"+global.directoryGameHeld.tagname+":"+value);
 global.directoryGameChapter=value.substr(0,value.indexOf("[macropop]"));
}}
property directoryGameRoute {getter(){
 global.directoryGameRegistrations.add("read:"+global.directoryGameHeld.tagname);
 return "[directoryhook score=%score][macropop]";
}}
property directoryGameCall {getter(){
 if(global.directoryGameHeld.tagname!="call")throw new Exception("Macro lookup did not receive the live call tag");
 global.directoryGameReads.add("call");global.directoryGameHeld.storage=global.directoryGameChapter;global.directoryGameHeld.target="*entry";
 return "[eval exp='f.directoryProgress=999']";
}}
kag.tagHandlers.directoryseed=function(tag){
 global.directoryGameHeld=tag;var macros=global.kag.conductor.macros;
 &macros.directoryhook=&global.directoryGameCapture;&macros.directoryroute=&global.directoryGameRoute;
 &macros["call"]=&global.directoryGameCall;return 0;
};
kag.tagHandlers.directoryhook=function(tag){
 global.directoryGameRegistrations.add("selected:"+tag.score);
 global.f.directoryProgress=int(tag.score);
 var macros=global.kag.conductor.macros;delete macros.directoryhook;delete macros.directoryroute;return 0;
};
kag.tagHandlers.directorymaterialize=function(tag){
 if(global.directoryGameReads.join(",")!="call")throw new Exception("Dynamic call macro was not queried exactly once");
 var macros=global.kag.conductor.macros;delete macros["call"];global.directoryGameHeld=void;
 return 0;
};
function directoryGameState(){return [f.directoryProgress,global.directoryGameRendered,global.directoryGameVisits,kag.currentLabel,kag.current.numLinks,kag.conductor.status,kag.conductor.callStackDepth,global.directoryGameReturns,global.directoryGameReads.join(",")].join("|");}
function directoryGameStored(){
 var saved=Scripts.evalStorage(kag.getBookMarkFileNameAtNum(0)),parser=saved.core.mainConductor,macros=parser.macros;
 return [saved.user.directoryProgress,parser.storageName,parser.curLabel,parser.callStack.count,
  int(macros["call"]===void),int(macros.directoryhook===void),int(macros.directoryroute===void),parser.macroArgStackDepth].join("|");
}
Debug.message("macro-directory-game-ready");
`
export const kagMacroDirectoryStory = String.raw`[eval exp="f.directoryProgress=0"]
*choice|Select a dynamic chapter
[hr][cm][nowait]CHOOSE[endnowait]
[iscript]
global.directoryGameRendered=global.kag.historyLayer.currentLine;global.directoryGameVisits++;
[endscript]
[r][link target=*selected]Continue 7[endlink] / [link target=*load]Load slot[endlink]
[s]
*selected
[directoryseed]
[macro name=directoryhook]directory-game-chapter.ks[endmacro]
[macro name=directoryroute][wrong][endmacro]
[directoryroute score=7]
[call storage=directory-game-wrong.ks target=*wrong]
[eval exp="global.directoryGameReturns++"]
[jump target=*returned]
*returned|Return to the caller
[hr][cm][nowait]RETURN [emb exp=f.directoryProgress][endnowait]
[iscript]
global.directoryGameRendered=global.kag.historyLayer.currentLine;global.directoryGameVisits++;
[endscript]
[s]
*load
[load place=0 ask=false]
`
export const kagMacroDirectoryChapter = String.raw`*entry
[directorymaterialize]
*checkpoint|Dynamically selected chapter
[hr][cm][nowait]CHAPTER [emb exp=f.directoryProgress][endnowait]
[iscript]
global.directoryGameRendered=global.kag.historyLayer.currentLine;global.directoryGameVisits++;
[endscript]
[r][link target=*save]Save slot[endlink] / [link target=*change]Change[endlink] / [link target=*load]Load slot[endlink] / [link target=*return]Return[endlink]
[s]
*save
[save place=0 ask=false]
[jump target=*checkpoint]
*change
[eval exp="f.directoryProgress=99"]
[jump target=*checkpoint]
*load
[load place=0 ask=false]
*return
[return]
`
