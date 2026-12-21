/** The stock KAG template owns every System/History/Save/Load/Confirm handler.
 * Only this small story and observer/settings script are supplied by the game. */
export const menuAccessStory = String.raw`*title|Keyboard title
[eval exp="f.keyboardProgress=0"]
[cm][hr][nowait]TITLE[endnowait]
[startanchor]
[r][link target=*chapter]Continue[endlink]
[s]
*chapter
[eval exp="f.keyboardProgress=7"]
*checkpoint|Keyboard chapter
[cm][hr][nowait]CHAPTER [emb exp="f.keyboardProgress"][endnowait]
[r][link target=*change]Change[endlink] / [link target=*continue]Continue[endlink]
[s]
*change
[eval exp="f.keyboardProgress=99"]
[jump target=*checkpoint]
*continue
[cm][hr][nowait]CONTINUE [emb exp="f.keyboardProgress"][endnowait]
[l]
[jump target=*checkpoint]
`

// The constructor loads system variables and builds bookmark menu captions
// before AfterInit2. Configure the save namespace through its stock hook.
export const menuAccessConfigSource = String.raw`
function KAGWindow_config_override(){
 saveThumbnail=false;saveDataMode="";dataName="keyboard";saveDataLocation=System.dataPath;
}
`

export const menuAccessGameSource = String.raw`
kag.goToStartMenuItem.shortcut="Shift+Esc";
kag.showHistoryMenuItem.shortcut="Ctrl+;";
var keyboardActions="";
var keyboardMenu=new MenuItem(kag,"Access(&Z)");kag.menu.add(keyboardMenu);
var keyboardOnce=new MenuItem(kag,"Once(&O)"),keyboardDisabled=new MenuItem(kag,"Disabled(&D)"),
 keyboardFirst=new MenuItem(kag,"First(&D)"),keyboardSecond=new MenuItem(kag,"Second(&D)"),
 keyboardHidden=new MenuItem(kag,"Hidden(&D)");
keyboardMenu.add(keyboardOnce);keyboardMenu.add(keyboardDisabled);keyboardMenu.add(new MenuItem(kag,"-"));
keyboardMenu.add(keyboardFirst);keyboardMenu.add(keyboardSecond);keyboardMenu.add(keyboardHidden);
// Author progress and an available route object are ordinary TJS truth values.
// Decimal strings retain TJS's integer-string conversion and stay false.
keyboardMenu.enabled=0.5;keyboardMenu.visible=%[];
keyboardOnce.enabled=-0.5;keyboardOnce.visible=0.5;keyboardOnce.radio=0.5;keyboardOnce.checked=%[];
keyboardDisabled.enabled="0.5";keyboardHidden.visible="0.5";keyboardOnce.shortcut="Shift+F6";
keyboardOnce.onClick=function(){global.keyboardActions+="O";Debug.message("keyboard-actions:"+global.keyboardActions);};
keyboardDisabled.onClick=function(){throw new Exception("Disabled menu was invoked");};
keyboardHidden.onClick=function(){throw new Exception("Hidden menu was invoked");};
keyboardFirst.onClick=function(){global.keyboardActions+="1";Debug.message("keyboard-actions:"+global.keyboardActions);};
keyboardSecond.onClick=function(){global.keyboardActions+="2";Debug.message("keyboard-actions:"+global.keyboardActions);};
var keyboardPopup=new MenuItem(kag,"Popup(&P)");kag.menu.add(keyboardPopup);
keyboardPopup.onClick=function(){global.keyboardMenu.popup(0,40,40);Debug.message("keyboard-popup-closed");};
var keyboardHint=new MenuItem(kag,"Chapter key\tShift+F7"),keyboardHintClicks=0,keyboardRouteKeys=0,keyboardSystemKeys=0;
keyboardMenu.add(keyboardHint);keyboardHint.shortcut="sHiFt+f7";
keyboardHint.onClick=function(){global.keyboardHintClicks++;global.keyboardHint.shortcut="";
 Debug.message("keyboard-hint:"+global.keyboardHintClicks);};
var keyboardChapters=new MenuItem(kag,"Story routes"),keyboardChapterList=new MenuItem(kag,"Chapters"),
 keyboardStay=new MenuItem(kag,"Stay here"),keyboardChange=new MenuItem(kag,"Change route"),
 keyboardRoutePicker=new MenuItem(kag,"Choose chapter"),keyboardRoutePopups=0;
keyboardMenu.add(keyboardChapters);keyboardChapters.add(keyboardChapterList);
keyboardChapterList.add(keyboardStay);keyboardChapterList.add(keyboardChange);
keyboardMenu.add(keyboardRoutePicker);keyboardRoutePicker.shortcut="Shift+F8";
keyboardRoutePicker.onClick=function(){
 global.keyboardRoutePopups++;
 if(global.keyboardRoutePopups==1)global.keyboardChapters.popup(tpmRightAlign|tpmBottomAlign,-9999,-9999);
 else global.keyboardChapters.popup(tpmRightButton,9999,9999);
 Debug.message("chapter-picker-closed:"+global.keyboardRoutePopups);
};
keyboardStay.onClick=function(){Debug.message("chapter-picker-stay");};
keyboardChange.onClick=function(){Debug.message("chapter-picker-change");global.kag.process("","*change");};
var keyboardOriginalKeyDown=kag.onKeyDown;
kag.onKeyDown=function(key,shift){
 if((key==VK_F1 || key==VK_F4) && shift==ssShift)global.keyboardSystemKeys++;
 if(key==VK_F7 && shift==ssShift && global.kag.currentLabel=="*title"){
  global.keyboardRouteKeys++;global.kag.process("","*chapter");return;
 }
 global.keyboardOriginalKeyDown(key,shift);
};
function keyboardShortcutState(){return [global.keyboardHintClicks,global.keyboardRouteKeys,
 global.keyboardHint.shortcut,global.keyboardHint.caption].join("|");}
function keyboardOptionState(){return [global.keyboardMenu.enabled,global.keyboardMenu.visible,
 global.keyboardOnce.enabled,global.keyboardOnce.visible,global.keyboardOnce.radio,global.keyboardOnce.checked,
 global.keyboardDisabled.enabled,global.keyboardHidden.visible].join("|");}
function keyboardGameState(){var k=global.kag;
 return [f.keyboardProgress,k.currentLabel,k.current.numLinks,k.conductor.status,int(k.historyLayer.visible),
  global.keyboardActions].join("|");
}
function keyboardSaved(){var d=Scripts.evalStorage(kag.getBookMarkFileNameAtNum(0));
 return [d.user.keyboardProgress,d.core.mainConductor.curLabel].join("|");}
Debug.message("keyboard-game-ready");
`
