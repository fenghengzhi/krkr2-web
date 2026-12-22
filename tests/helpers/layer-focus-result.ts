/** Fixed LayerIntf.cpp focus (7890–7898): omitted direction=true, supplied
 * direction=variant bool, return integer SetFocusTo result. LayerManager.cpp
 * 646–703 rejects nonfocusable/unchanged targets after ordinary redirection.
 * SetModeTo at 734 uses SearchFirstFocusable's default ignore-chain=true;
 * ordinary next/previous searches still require JoinFocusChain. */
export const layerFocusCases = [
  { id: 'focus-result-change', expected: '1,0,0,0,0,1|1|before:A:1,focus:A:1,before:A:1,before:B:1,focus:B:1' },
  { id: 'focus-result-direction', expected: '1,1,1,1,1,1,1|1,1,1,0,0,0,1|1' },
  { id: 'focus-result-redirect', expected: '0,1,1|1|before:B:1,before:B:0,focus:C:0,before:A:1' },
  { id: 'focus-modal-self-scope', expected: '1|1|0|1|1|1|0|1' },
  { id: 'focus-modal-child-scope', expected: '1|1|0|0|1|1|1|1' },
  { id: 'focus-modal-chain', expected: '1|1|1|1|1' },
  { id: 'focus-modal-waiting', expected: '1|1|0|0|0|1|1|1|1' },
  { id: 'focus-modal-rejected', expected: 'panel unavailable|1|panel unavailable|1|panel unavailable|panel unavailable|1' },
  { id: 'focus-panel-hide', expected: '1|1|panel|before:B:1,focus:B:1|1|1|1' },
  { id: 'focus-panel-disable', expected: '1|1|panel|before:B:1,focus:B:1|1|1|1' },
  { id: 'focus-panel-outside', expected: '1|1|0|1' },
  { id: 'focus-neighbor-single', expected: '1|1|1|1|1|next:none,prev:none,next:none,prev:none|1|1|1|next:none' },
  { id: 'focus-neighbor-child', expected: '1|1|1|1|1|next:root,prev:root,next:root,prev:root' },
  { id: 'focus-neighbor-mode', expected: '1|1|next:none|1|1|next:root' },
  { id: 'focus-passthrough-limit', expected: 'rejected|1|1|1|1|1' },
  { id: 'focus-rejoin-manager', expected: '0|1|1|1|0|0|0|1|1|1|1|before:button:1,focus:button:1' },
  { id: 'focus-rejoin-modal', expected: '1|1|1|1|1|1|1|before:first:1,focus:first:1,before:last:1,focus:last:1' },
  { id: 'focus-locked-callbacks', expected: '1|1|1|1|blur:0,focus pending,focus:0,focus pending' },
] as const

export const layerFocusSource = String.raw`
var focusResultLog=[],focusResultDirections=[],focusResultRedirect=void,focusPanelSearch=[];
// LayerIntf.cpp 1040/1061 and 3042-3118: a single root has no adjacent
// candidate, but the public properties/methods still send onSearch*Focusable.
// With another tree node, the search may wrap back to its starting layer.
function focusNeighborFailure(error,phase){
 var trace="";try{if(error.trace!==void)trace=string(error.trace);}catch(ignored){}
 return phase+": "+error.message+(trace==""?"":" | "+trace.split("\r").join("").split("\n").join(" <- "));
}
class FocusNeighborLayer extends Layer {
 var searches=[],openChoices=false,choice=null,searchError=void;
 function FocusNeighborLayer(w){super.Layer(w,null);name="root";setSize(80,40);visible=true;focusable=true;joinFocusChain=true;}
 function onSearchNextFocusable(layer){
  var phase="next:candidate";
  try{
   searches.add("next:"+(layer===null?"none":layer.name));
   if(openChoices && layer===null){
    phase="next:create-choice";
    // Inside a Layer subclass, the inherited constructor method shadows the
    // global class. Stock KAGLayer.tjs uses global.Layer for this same reason.
    choice=new global.Layer(window,this);window.add(choice);choice.name="choice";
    phase="next:configure-choice";
    choice.setSize(40,20);choice.visible=true;choice.focusable=true;
    choice.holdAlpha=false;choice.fillRect(0,0,40,20,0xff336699);layer=choice;
   }
   phase="next:redirect";super.onSearchNextFocusable(layer);
  }catch(e){if(searchError===void)searchError=focusNeighborFailure(e,phase);}
 }
 function onSearchPrevFocusable(layer){
  var phase="prev:candidate";
  try{
   searches.add("prev:"+(layer===null?"none":layer.name));
   phase="prev:redirect";super.onSearchPrevFocusable(layer);
  }catch(e){if(searchError===void)searchError=focusNeighborFailure(e,phase);}
 }
 // Native immediate events report uncaught callback errors to the application
 // handler before the outer case can catch them. Re-throw after the public
 // call so its existing per-case record stays red and later controls still run.
 function checkSearch(){if(searchError!==void)throw new Exception(searchError);}
}
function focusNeighborRun(id,owned){
 var w=new Window();owned.add(w);var root=new FocusNeighborLayer(w);w.add(root);root.focus();
 var expected=null,caller=root,result=[];
 if(id=="focus-neighbor-mode"){
  // LayerManager.cpp:749-768 assigns the next focus even when it is null.
  root.setMode();result.add(int(w.focusedLayer===root));
  root.removeMode();root.checkSearch();result.add(int(w.focusedLayer===null));
  result.add(root.searches.join(","));root.searches.clear();
  var child=new Layer(w,root);w.add(child);child.visible=true;child.focusable=false;
  root.setMode();result.add(int(w.focusedLayer===root));
  root.removeMode();root.checkSearch();result.add(int(w.focusedLayer===root));
  result.add(root.searches.join(","));return result.join("|");
 }
 if(id=="focus-neighbor-child"){
  var decoration=new Layer(w,root);w.add(decoration);decoration.visible=true;decoration.focusable=false;
  expected=root;caller=decoration;
 }
 result.add(int(root.nextFocusable===expected));root.checkSearch();
 result.add(int(root.prevFocusable===expected));root.checkSearch();
 // Methods navigate from the manager's current focus, even when invoked on
 // the nonfocusable decoration; properties above query their own receiver.
 result.add(int(caller.focusNext()===expected));root.checkSearch();
 result.add(int(caller.focusPrev()===expected));root.checkSearch();
 result.add(int(w.focusedLayer===root));result.add(root.searches.join(","));
 if(id=="focus-neighbor-single"){
  // A bitmap-only title can build its first selectable control when keyboard
  // navigation has no candidate, then redirect the same ordinary search.
  root.openChoices=true;root.searches.clear();var selected=root.focusNext();root.checkSearch();
  result.add(int(selected===root.choice));result.add(int(w.focusedLayer===root.choice));
  result.add(int(root.choice!==null && root.choice.visible && root.choice.parent===root));
  result.add(root.searches.join(","));
 }
 return result.join("|");
}
class FocusResultLayer extends Layer {
 function FocusResultLayer(w,p,n){super.Layer(w,p);name=n;setSize(8,8);visible=true;focusable=true;}
 function onBeforeFocus(layer,previous,direction){
  global.focusResultLog.add("before:"+name+":"+int(direction));
  super.onBeforeFocus(global.focusResultRedirect===void?layer:global.focusResultRedirect,previous,direction);
 }
 function onFocus(previous,direction){
  global.focusResultLog.add("focus:"+name+":"+int(direction));global.focusResultDirections.add(int(direction));
 }
}
// Stock LayerIntf SetVisible/SetEnabled calls LayerManager::BlurTree(this).
// Its GetNextFocusable query belongs to the panel root, not the focused field.
class FocusReturnLayer extends FocusResultLayer {
 var redirect=null;
 function FocusReturnLayer(w,p,n){super.FocusResultLayer(w,p,n);}
 function onSearchNextFocusable(layer){
  global.focusPanelSearch.add(name);
  super.onSearchNextFocusable(redirect===null?layer:redirect);
 }
}
// The stock Window selects PassThroughDrawDevice. The pinned SDK can
// surface its failed registration through the subsequent RemoveLayerManager
// error. Keep the actual diagnostic and verify the existing tree survives.
function focusPassThroughRun(owned){
 var w=new Window();owned.add(w);
 var cover=new Layer(w,null);w.add(cover);cover.focusable=true;cover.focus();
 var state="accepted",extra=null;
 try{extra=new Layer(w,null);}
 catch(e){
  var text=string(e.message);Debug.message("focus-primary-error:"+text);
  if(text.indexOf("does not support layer manager more than 1")<0 && text.indexOf("DrawDevice.cpp line 121")<0)throw e;
  state="rejected";
 }
 if(extra!==null)w.add(extra);
 var r=[state,int(w.primaryLayer===cover),int(w.focusedLayer===cover && cover.focused)];
 var link=new Layer(w,cover);w.add(link);link.visible=link.focusable=true;
 r.add(int(link.focus() && w.focusedLayer===link));
 invalidate link;invalidate cover;
 System.assignMessage("TVPWindowHasNoLayer","no chapter page");
 var missing=false;
 try{var gone=w.primaryLayer;}catch(e){if(e.message!="no chapter page")throw e;missing=true;}
 r.add(int(missing && w.focusedLayer===null));
 var menu=new Layer(w,null);w.add(menu);menu.focusable=true;
 r.add(int(w.primaryLayer===menu && menu.focus() && menu.focused));
 return r.join("|");
}
// The Web extension keeps the full staged-menu contract separately.
function focusStagedRun(owned){
 var w=new Window();owned.add(w);
 var cover=new Layer(w,null);w.add(cover);cover.focusable=true;cover.focus();
 var menu=new Layer(w,null),panel=new Layer(w,menu);w.add(menu);w.add(panel);
 var first=new FocusResultLayer(w,panel,"first"),last=new FocusResultLayer(w,panel,"last");
 w.add(first);w.add(last);first.joinFocusChain=last.joinFocusChain=true;
 var result=[];
 panel.setMode();
 result.add(int(first.focused));result.add(int(first.nextFocusable===last));
 result.add(int(last.prevFocusable===first));result.add(int(menu.focusNext()===last));
 result.add(int(last.focused && !first.focused));result.add(int(!menu.nodeEnabled && panel.nodeEnabled));
 result.add(int(cover.focused && cover.nodeEnabled));result.add(int(w.primaryLayer===cover && w.focusedLayer===cover));
 invalidate cover;
 result.add(int(w.primaryLayer===menu));result.add(int(w.focusedLayer===last && last.focused));
 result.add(int(!menu.nodeEnabled && panel.nodeEnabled));result.add(int(panel.focusPrev()===first && w.focusedLayer===first));
 return result.join("|");
}
// LayerIntf.cpp Part detaches surviving children without releasing their
// managers. Join has no second Part when the new child has no parent.
function focusRejoinRun(owned){
 var w=new Window();owned.add(w);
 var root=new Layer(w,null),oldPage=new Layer(w,root),page=new Layer(w,root);
 var button=new FocusResultLayer(w,oldPage,"button"),r=[];
 w.add(root);w.add(oldPage);w.add(page);w.add(button);
 oldPage.visible=false;page.visible=true;
 r.add(int(button.nodeFocusable));
 invalidate oldPage;
 r.add(int(button.parent===null));r.add(int(button.window===w));r.add(int(button.nodeFocusable));
 page.setMode();
 r.add(int(button.nodeEnabled));r.add(int(button.nodeFocusable));r.add(int(button.focus()));
 page.removeMode();
 global.focusResultLog.clear();
 r.add(int(button.focus()));r.add(int(w.focusedLayer===button && button.focused));
 button.parent=page;
 r.add(int(button.parent===page && button.nodeFocusable));r.add(int(w.focusedLayer===button && button.focused));
 r.add(global.focusResultLog.join(","));return r.join("|");
}
function focusRejoinModalRun(owned){
 var w=new Window();owned.add(w);
 var root=new Layer(w,null),oldPage=new Layer(w,root),panel=new Layer(w,oldPage),r=[];
 var first=new FocusResultLayer(w,panel,"first"),last=new FocusResultLayer(w,panel,"last");
 w.add(root);w.add(oldPage);w.add(panel);w.add(first);w.add(last);
 root.focusable=true;root.focus();oldPage.visible=false;panel.visible=true;
 invalidate oldPage;
 r.add(int(panel.parent===null && first.parent===panel && last.parent===panel));
 global.focusResultLog.clear();panel.setMode();
 r.add(int(w.focusedLayer===first && first.focused));
 r.add(int(!root.nodeEnabled && panel.nodeEnabled && last.nodeFocusable));
 r.add(int(last.focus()));r.add(int(!root.focus() && last.focused));
 panel.parent=root;
 r.add(int(w.focusedLayer===last && last.focused && !root.focus()));
 r.add(int(!root.nodeEnabled && panel.nodeEnabled && last.nodeFocusable));
 r.add(global.focusResultLog.join(","));return r.join("|");
}
class FocusGuardLayer extends Layer {
 var checking=false;
 function FocusGuardLayer(w,p){super.Layer(w,p);visible=true;focusable=true;}
 function onBlur(next){
  if(!checking)return;
  global.focusResultLog.add("blur:"+int(next.focus()));
  try{focus();}catch(e){global.focusResultLog.add(e.message);}
 }
 function onFocus(previous,direction){
  if(!checking)return;
  global.focusResultLog.add("focus:"+int(focus()));
  try{previous.focus();}catch(e){global.focusResultLog.add(e.message);}
 }
}
function focusLockedRun(owned){
 System.assignMessage("TVPCannotChangeFocusInProcessingFocus","focus pending");
 var w=new Window();owned.add(w);
 var root=new Layer(w,null),a=new FocusGuardLayer(w,root),b=new FocusGuardLayer(w,root),r=[];
 w.add(root);w.add(a);w.add(b);a.focus();a.checking=b.checking=true;
 try{r.add(int(b.focus()));r.add(int(w.focusedLayer===b && b.focused && !a.focused));}
 catch(e){a.checking=b.checking=false;throw e;}
 a.checking=b.checking=false;
 r.add(int(a.focus()));r.add(int(w.focusedLayer===a));
 r.add(global.focusResultLog.join(","));return r.join("|");
}
function layerFocusRun(id,owned){
 global.focusResultLog.clear();global.focusResultDirections.clear();global.focusResultRedirect=void;
 if(id=="focus-passthrough-limit")return focusPassThroughRun(owned);
 if(id=="focus-staged-manager")return focusStagedRun(owned);
 if(id=="focus-rejoin-manager")return focusRejoinRun(owned);
 if(id=="focus-rejoin-modal")return focusRejoinModalRun(owned);
 if(id=="focus-locked-callbacks")return focusLockedRun(owned);
 if(id.substr(0,15)=="focus-neighbor-")return focusNeighborRun(id,owned);
 var w=new Window();owned.add(w);var root=new Layer(w,null);w.add(root);root.setSize(8,8);root.visible=true;
 var a=new FocusResultLayer(w,root,"A"),b=new FocusResultLayer(w,root,"B"),c=new FocusResultLayer(w,root,"C");
 w.add(a);w.add(b);w.add(c);var results=[];
 if(id.substr(0,12)=="focus-panel-"){
  var panel=new FocusReturnLayer(w,root,"panel"),body=new Layer(w,panel);
  var field=new FocusReturnLayer(w,body,"field");w.add(panel);w.add(body);w.add(field);
  panel.focusable=false;body.visible=true;panel.redirect=b;field.redirect=c;
  var other=new Window();owned.add(other);var otherRoot=new Layer(other,null);
  var otherField=new FocusResultLayer(other,otherRoot,"other");other.add(otherRoot);other.add(otherField);
  otherField.focus();
  if(id=="focus-panel-outside")a.focus();else field.focus();
  global.focusPanelSearch.clear();global.focusResultLog.clear();
  if(id=="focus-panel-outside"){
   panel.visible=false;panel.enabled=false;panel.visible=false;panel.enabled=false;
   results.add(int(w.focusedLayer===a));results.add(int(other.focusedLayer===otherField));
   results.add(global.focusPanelSearch.count);results.add(int(global.focusResultLog.count==0));
   return results.join("|");
  }
  if(id=="focus-panel-hide")panel.visible=false;else panel.enabled=false;
  results.add(int(w.focusedLayer===b));results.add(int(other.focusedLayer===otherField));
  results.add(global.focusPanelSearch.join(","));results.add(global.focusResultLog.join(","));
  // Same-value writes and restoring the panel do not perform another search
  // or acquire focus. The other Window keeps its own focused field throughout.
  if(id=="focus-panel-hide"){panel.visible=false;panel.visible=true;}
  else{panel.enabled=false;panel.enabled=true;}
  results.add(int(w.focusedLayer===b));results.add(int(global.focusPanelSearch.count==1));
  results.add(int(other.focusedLayer===otherField));return results.join("|");
 }
 if(id=="focus-modal-waiting" || id=="focus-modal-rejected"){
  var group=new FocusResultLayer(w,root,"group"),body=new FocusResultLayer(w,group,"body");
  var dialog=new FocusResultLayer(w,body,"dialog"),item=new FocusResultLayer(w,dialog,"item");
  w.add(group);w.add(body);w.add(dialog);w.add(item);a.focus();
  if(id=="focus-modal-waiting"){
   group.enabled=false;dialog.visible=false;dialog.setMode();
   results.add(int(dialog.visible));results.add(int(w.focusedLayer===null));
   results.add(int(a.nodeEnabled));results.add(int(dialog.nodeEnabled));
   group.left=1;results.add(int(a.focus()));
   group.enabled=true;results.add(int(dialog.nodeEnabled && !a.nodeEnabled));
   results.add(int(dialog.focus() && w.focusedLayer===dialog));
   dialog.removeMode();a.focus();results.add(int(w.focusedLayer===a));
   group.enabled=false;dialog.setMode();body.enabled=false;
   a.focus();results.add(int(a.nodeEnabled && w.focusedLayer===a));
  }else{
   System.assignMessage("TVPCannotSetModeToDisabledOrModal","panel unavailable");
   var attempt=function(layer){try{layer.setMode();return "accepted";}catch(e){return e.message;}};
   dialog.visible=false;dialog.enabled=false;results.add(attempt(dialog));results.add(int(dialog.visible));
   dialog.enabled=true;group.visible=false;results.add(attempt(dialog));results.add(int(a.nodeEnabled));
   group.visible=true;dialog.setMode();results.add(attempt(dialog));results.add(attempt(item));
   dialog.removeMode();results.add(int(a.nodeEnabled));
  }
  return results.join("|");
 }
 if(id.substr(0,12)=="focus-modal-"){
  var panel=new FocusResultLayer(w,root,"panel");w.add(panel);panel.joinFocusChain=false;
  var hidden=new FocusResultLayer(w,panel,"hidden"),disabled=new FocusResultLayer(w,panel,"disabled");
  var reader=new FocusResultLayer(w,panel,"reader"),button=new FocusResultLayer(w,panel,"button");
  w.add(hidden);w.add(disabled);w.add(reader);w.add(button);
  hidden.visible=false;disabled.enabled=false;reader.joinFocusChain=false;
  a.focus();
  if(id!="focus-modal-self-scope")panel.focusable=false;
  panel.setMode();
  if(id=="focus-modal-self-scope"){
   results.add(int(w.focusedLayer===panel));results.add(int(!a.focus() && w.focusedLayer===panel));
   results.add(int(a.nodeEnabled));results.add(int(button.nodeEnabled));
   results.add(int(panel.focusNext()===button));results.add(int(w.focusedLayer===button));
   results.add(int(panel.joinFocusChain));panel.removeMode();a.focus();results.add(int(w.focusedLayer===a));
   return results.join("|");
  }
  if(id=="focus-modal-child-scope"){
   results.add(int(w.focusedLayer===reader));results.add(int(!a.focus() && w.focusedLayer===reader));
   results.add(int(hidden.nodeFocusable));results.add(int(disabled.nodeFocusable));
   results.add(int(reader.nodeFocusable));results.add(int(reader.focusNext()===button));
   results.add(int(w.focusedLayer===button));panel.removeMode();a.focus();results.add(int(w.focusedLayer===a));
   return results.join("|");
  }
  results.add(int(w.focusedLayer===reader));results.add(int(reader.nextFocusable===button));
  button.focus();results.add(int(button.prevFocusable===button));
  results.add(int(button.focusPrev()===button));results.add(int(w.focusedLayer===button));
  return results.join("|");
 }
 if(id=="focus-result-change"){
  results.add(a.focus());results.add(a.focus());
  b.visible=false;results.add(b.focus());b.visible=true;
  b.enabled=false;results.add(b.focus());b.enabled=true;
  b.focusable=false;results.add(b.focus());b.focusable=true;
  results.add(b.focus());
  return results.join(",")+"|"+int(w.focusedLayer===b)+"|"+global.focusResultLog.join(",");
 }
 if(id=="focus-result-direction"){
  results.add(a.focus());results.add(b.focus(true));results.add(a.focus(0.5));
  results.add(b.focus(void));results.add(a.focus(false));results.add(b.focus(0));results.add(a.focus(-0.5));
  return results.join(",")+"|"+global.focusResultDirections.join(",")+"|"+int(w.focusedLayer===a);
 }
 if(id=="focus-result-redirect"){
  a.focus();global.focusResultLog.clear();
  global.focusResultRedirect=a;results.add(b.focus());
  global.focusResultRedirect=c;results.add(b.focus(false));
  global.focusResultRedirect=null;results.add(a.focus());
  return results.join(",")+"|"+int(w.focusedLayer===null)+"|"+global.focusResultLog.join(",");
 }
 throw new Exception("Unknown focus result case");
}
function layerFocusObserve(id){
 var owned=[],result,failed=false,primary,cleanup=[];
 try{result=layerFocusRun(id,owned);}catch(e){failed=true;primary=e;}
 global.focusResultRedirect=void;
 for(var i=owned.count-1;i>=0;i--){try{if(owned[i]!==void && isvalid owned[i])invalidate owned[i];}catch(e){cleanup.add(e.message);}}
 if(failed){if(cleanup.count)Debug.message("focus-result-cleanup:"+cleanup.join("|"));throw primary;}
 if(cleanup.count)throw new Exception("Focus result cleanup failed: "+cleanup.join("|"));return result;
}
`

export const nameFocusSource = String.raw`
kag.saveThumbnail=false;kag.saveDataMode="";kag.dataName="hero";kag.saveDataLocation=System.dataPath;
var nameFocusAccepted=void,nameStage="",nameRendered="",nameVisits=0;
var nameOriginalKeyDown=kag.onKeyDown;
kag.onKeyDown=function(key,shift){
 if(key==VK_F8 && global.kag.currentLabel=="*chapter" && System.getKeyState(VK_CONTROL)){
  var left=System.getKeyState(VK_LCONTROL),right=System.getKeyState(VK_RCONTROL);
  if(left!=right){
   var target=left?"*change":"*load";Debug.message("hero-shortcut:"+target);
   global.kag.process("",target);return;
  }
 }
 global.nameOriginalKeyDown(key,shift);
};
function nameFocusState(){return [global.nameStage,global.nameFocusAccepted,f.hero,global.nameRendered,
 global.nameVisits,kag.currentLabel,kag.current.numLinks,kag.conductor.status].join("|");}
function nameFieldState(){var field=kag.current.links[0].object;
 return [field.text,f.hero,int(field.focused),kag.current.keyLink,int(kag.focusedLayer===kag.current)].join("|");}
function nameStored(){var data=Scripts.evalStorage(kag.getBookMarkFileNameAtNum(0));
 return data.user.hero+"|"+data.core.mainConductor.curLabel;}
Debug.message("name-focus-ready");
`

export const nameFocusStory = String.raw`*name|Hero name
[cm][hr][eval exp="f.hero=''"][eval exp="global.nameStage='input'"]
[nowait]NAME YOUR HERO[endnowait][r]
[edit name=f.hero length=240 maxchars=16 opacity=80 bgcolor=0x000000 color=0xffffff]
[iscript]
global.nameFocusAccepted=kag.current.links[0].object.focus();
[endscript]
[if exp="global.nameFocusAccepted===1"]
 [link target=*confirm]Confirm name[endlink]
[else]
 [link target=*name]Input unavailable - retry[endlink]
[endif]
[if exp="Storages.isExistentStorage(kag.getBookMarkFileNameAtNum(0))"]
[r][link target=*load]Load hero[endlink]
[endif]
[s]
*confirm
[commit]
[jump target=*chapter cond="f.hero==='ALICE'"]
[jump target=*name]
*chapter|Hero chapter
[cm][hr][eval exp="global.nameStage='chapter'"][nowait]HELLO [emb exp=f.hero][endnowait]
[iscript]
global.nameRendered=kag.historyLayer.currentLine;global.nameVisits++;
[endscript]
[r][link target=*save]Save hero[endlink] / [link target=*change]Change hero[endlink] / [link target=*load]Load hero[endlink]
[r][link target=*continue]Continue[endlink]
[s]
*save
[save place=0 ask=false]
[jump target=*chapter]
*change
[eval exp="f.hero='BOB'"]
[jump target=*chapter]
*load
[load place=0 ask=false]
*continue
[cm][hr][nowait]ADVENTURE [emb exp=f.hero][endnowait][l]
[jump target=*chapter]
`
