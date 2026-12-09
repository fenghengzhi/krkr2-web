/** Original MainWindow [input] uses System.inputString, then assigns only a
 * confirmed string to its named game variable. The author does not replace
 * the input handler, bookmark code or dialog response path. */
export const inputNameSource = String.raw`
kag.saveThumbnail=false;kag.saveDataMode="";kag.dataName="inputhero";kag.saveDataLocation=System.dataPath;
var inputNameVisits=0,inputNameRendered="";
function inputNameState(){return [f.hero,global.inputNameRendered,global.inputNameVisits,
 kag.currentLabel,kag.current.numLinks,kag.conductor.status].join("|");}
function inputNameStored(){var data=Scripts.evalStorage(kag.getBookMarkFileNameAtNum(0));
 return data.user.hero+"|"+data.core.mainConductor.curLabel;}
Debug.message("input-name-ready");
`

export const inputNameStory = String.raw`[eval exp="f.hero='DEFAULT'"]
*menu|Choose a hero
[cm][hr][nowait]NAME YOUR HERO[endnowait][r]
[link target=*name]Name hero[endlink] / [link target=*load]Load hero[endlink]
[s]
*name
[input name=f.hero title="Hero name" prompt="Name your hero"]
[jump target=*chapter cond="f.hero==='ALICE'"]
[jump target=*wrong]
*chapter|Named chapter
[cm][hr][nowait]HELLO [emb exp=f.hero][endnowait]
[iscript]
global.inputNameRendered=kag.historyLayer.currentLine;global.inputNameVisits++;
[endscript]
[r][link target=*save]Save hero[endlink] / [link target=*rename]Rename hero[endlink] / [link target=*load]Load hero[endlink]
[s]
*save
[save place=0 ask=false]
[jump target=*chapter]
*rename
[input name=f.hero title="Rename hero" prompt="Choose a replacement name"]
[jump target=*chapter]
*load
[load place=0 ask=false]
*wrong
[eval exp="throw new Exception('The typed name did not replace the original default')"]
`
