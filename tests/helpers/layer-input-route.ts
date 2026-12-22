// Shared input and persistence scenario. The return from check.ks must
// continue at the selected branch after the whole player has been closed.
export const inputScenarios = {
  'routes.ks': '*harbor\n@call storage=check.ks target=*stamp\n@scene place=PORT\n' +
    '*forest\n@call storage=check.ks target=*stamp\n@scene place=GROVE\n',
  'check.ks': '*stamp\n@scene place=TICKET\n@return\n',
}

export const inputRoute = String.raw`
var routeWin=new Window();routeWin.caption="Crossroads";routeWin.innerSunken=false;routeWin.setInnerSize(160,80);
var mapRoot=new Layer(routeWin,null);routeWin.add(mapRoot);mapRoot.setSize(160,80);
mapRoot.face=dfAlpha;mapRoot.fillRect(0,0,160,80,0xff132033);
var routeReader=new KAGParser(),routeFile=System.dataPath+"path.ksd",stampReads=0,routeEvents="",routeReturn=0;
routeReader.ignoreCR=true;routeReader.debugLevel=tkdlNone;
property routeStamp {getter(){global.stampReads++;throw new Exception("Unexpected stamp read");}}
class TrailCard extends Layer {
 function TrailCard(label,leftEdge,ink){
  super.Layer(global.routeWin,global.mapRoot);
  name=label;setPos(leftEdge,16,64,48);type=ltOpaque;holdAlpha=false;
  fillRect(0,0,64,48,ink);focusable=joinFocusChain=visible=true;
 }
 function onHitTest(x,y,hit){
  // These are intentionally opaque property objects. Only the last
  // argument controls acceptance. The right margin passes through.
  super.onHitTest(&global.routeStamp,&global.routeStamp,x<56);
 }
 function onClick(x,y){
  if(getLayerAt(x,y)!==this)return;
  if(super.onClick(&global.routeStamp,y)!=="marked")throw new Exception("Lost action result");
  focus();
  Debug.message("route-marked:"+name+":"+global.routeEvents);
 }
 function onKeyDown(k,s,p){
  if(k!=13){super.onKeyDown(k,s,p);return;}
  var answer=super.onKeyDown(k,s,&global.routeStamp);
  if(answer!=="checked" || global.routeReturn!=1)throw new Exception("Lost default key processing");
  Debug.message("route-saved:"+global.routeEvents+":"+global.stampReads);
 }
}
var harbor,forest;
routeWin.action=function(e){
 if(e.target!==global.harbor && e.target!==global.forest)return;
 if(e.type=="onClick"){
  if((&e.x)!==(&global.routeStamp))throw new Exception("Lost stamp");
  global.routeEvents+="M";return "marked";
 }
 if(e.type=="onKeyDown" && e.key==13){
  if((&e.process)!==(&global.routeStamp))throw new Exception("Lost process flag");
  global.routeEvents+="K";return "checked";
 }
};
mapRoot.onKeyDown=function(k,s,p){
 if(k!=13 || !p)return;
 var reader=global.routeReader,target=global.routeWin.focusedLayer;
 global.routeReturn++;global.routeEvents+="R";
 reader.loadScenario("routes.ks");reader.goToLabel("*"+target.name);
 var row=reader.getNextTag();
 if(row.place!="TICKET" || reader.callStackDepth!=1)throw new Exception("Lost caller");
 var mark=reader.store();
 (Dictionary.saveStruct incontextof mark)(global.routeFile,"b");
};
if(Storages.isExistentStorage(routeFile)){
 routeReader.restore(Dictionary.loadStruct(routeFile));
 // Restore re-enters *stamp. Check the saved scene before @return
 // advances to the selected caller's continuation.
 var stamp=routeReader.getNextTag();
 if(stamp.tagname!="scene" || stamp.place!="TICKET" || routeReader.callStackDepth!=1)
  throw new Exception("Lost ticket checkpoint");
 Debug.message("route-loaded:"+stamp.place+":"+routeReader.callStackDepth);
 var nextPlace=routeReader.getNextTag().place;
 mapRoot.fillRect(0,0,160,80,nextPlace=="GROVE"?0xff217650:0xff2464a2);
 Debug.message("route-returned:"+nextPlace+":"+routeReader.callStackDepth);
}else{
 harbor=new TrailCard("harbor",8,0xff2464a2);forest=new TrailCard("forest",88,0xff217650);
 routeWin.add(harbor);routeWin.add(forest);
 // A hit on the margin must reach the root, including on a borrowed call.
 if((forest.getLayerAt incontextof harbor)(60,20)!==mapRoot)throw new Exception("Covered margin");
 Debug.message("route-ready");
}
routeWin.visible=true;routeWin.update();
`

// The chapter menu is built behind a cover in the same Window. Its choices
// and modal panel must survive the removal of the first primary Layer.
const chapterStartup = String.raw`
System.exitOnWindowClose=false;
var stageWin=new Window();stageWin.caption="Staged chapters";stageWin.innerSunken=false;stageWin.setInnerSize(160,80);
var cover=new Layer(stageWin,null);stageWin.add(cover);cover.setSize(160,80);cover.face=dfAlpha;
var stageMenu,stagePanel,westChoice,eastChoice,stageSaves=0;
var stageHolder,stageVisits=0,stageLeaves=0;
var stageReader=new KAGParser(),stageFile=System.dataPath+"chapter.ksd";
stageReader.ignoreCR=true;stageReader.debugLevel=tkdlNone;
function stageChoice(label,x,ink){
 var button=new Layer(global.stageWin,global.stagePanel);
 global.stageWin.add(button);button.name=label;button.setPos(x,0,80,80);
 button.type=ltOpaque;button.holdAlpha=false;button.fillRect(0,0,80,80,ink);
 button.focusable=button.joinFocusChain=button.visible=true;
 return button;
}
function revealChapters(){
 invalidate global.cover;
 if(stageWin.primaryLayer!==stageMenu || stageWin.focusedLayer!==eastChoice ||
    stageWin.currentModalLayer!==stagePanel || !eastChoice.focused || stageMenu.nodeEnabled)
  throw new Exception("Chapter focus or modal panel was lost");
 stageWin.update();
 Debug.message("stage-page:"+stageWin.focusedLayer.name);
}
function saveChapter(k,s,p){
 if(k!=13 || !p)return;
 var reader=global.stageReader,target=global.stageWin.focusedLayer;
 if(++global.stageSaves!=1 || (target!==global.eastChoice && target!==global.westChoice))
  throw new Exception("Unexpected chapter selection");
 reader.loadScenario("routes.ks");reader.goToLabel("*"+target.name);
 var stamp=reader.getNextTag();
 if(stamp.place!="TICKET" || reader.callStackDepth!=1)throw new Exception("Lost chapter caller");
 var mark=reader.store();
 (Dictionary.saveStruct incontextof mark)(global.stageFile,"b");
 Debug.message("stage-saved:"+target.name);
}
if(Storages.isExistentStorage(stageFile)){
 stageReader.restore(Dictionary.loadStruct(stageFile));
 var stamp=stageReader.getNextTag();
 if(stamp.place!="TICKET" || stageReader.callStackDepth!=1)throw new Exception("Lost chapter checkpoint");
 var place=stageReader.getNextTag().place;
 cover.fillRect(0,0,160,80,place=="GROVE"?0xff217650:0xff2464a2);
 Debug.message("stage-returned:"+place+":"+stageReader.callStackDepth);
}else{
 cover.fillRect(0,0,160,80,0xff132033);cover.focusable=true;cover.focus();
`

export const stagedInputRoute = chapterStartup + String.raw`
 System.setArgument("-webmultiroot","yes");
 cover.onClick=function(x,y){global.revealChapters();};
 stageMenu=new Layer(stageWin,null);stageWin.add(stageMenu);stageMenu.setSize(160,80);
 stagePanel=new Layer(stageWin,stageMenu);stageWin.add(stagePanel);stagePanel.setSize(160,80);
 stagePanel.onKeyDown=saveChapter;
 westChoice=stageChoice("harbor",0,0xff2464a2);eastChoice=stageChoice("forest",80,0xff217650);
 stagePanel.setMode();
 if(!westChoice.focused || westChoice.nextFocusable!==eastChoice || eastChoice.prevFocusable!==westChoice)
  throw new Exception("Chapter choices escaped their manager");
 stageMenu.focusNext();
 if(!eastChoice.focused || westChoice.focused || stageMenu.nodeEnabled || !cover.nodeEnabled ||
    !cover.focused || stageWin.primaryLayer!==cover || stageWin.focusedLayer!==cover || stageWin.currentModalLayer!==null)
  throw new Exception("Preparing chapters moved the cover focus");
 Debug.message("stage-cover");
}
stageWin.visible=true;stageWin.update();
`

// The old page is discarded while its chapter panel lives on. Enter
// attaches that same panel and a second Enter confirms its selection.
export const rejoiningInputRoute = chapterStartup + String.raw`
 stageHolder=new Layer(stageWin,cover);
 stageWin.add(stageHolder);stageHolder.visible=false;
 stagePanel=new Layer(stageWin,stageHolder);stageWin.add(stagePanel);stagePanel.setSize(160,80);stagePanel.visible=true;
 westChoice=stageChoice("harbor",0,0xff2464a2);eastChoice=stageChoice("forest",80,0xff217650);
 eastChoice.onFocus=function(previous,direction){global.stageVisits++;};
 eastChoice.onBlur=function(next){global.stageLeaves++;};
 stagePanel.onKeyDown=function(k,s,p){
  if(k!=13 || !p)return;
  if(global.stagePanel.parent!==null || !global.eastChoice.focused)throw new Exception("Unexpected chapter key");
  global.stagePanel.parent=global.cover;
  if(global.stageWin.currentModalLayer!==global.stagePanel || global.stageWin.focusedLayer!==global.eastChoice ||
      global.stageVisits!=1 || global.stageLeaves!=0 || global.stageSaves!=0)
   throw new Exception("Chapter panel lost focus on attachment");
  global.stagePanel.onKeyDown=global.saveChapter;
  global.stageWin.update();
  Debug.message("stage-page:"+global.stageWin.focusedLayer.name);
 };
 cover.onClick=function(x,y){
  if(global.eastChoice.nodeFocusable)throw new Exception("Hidden chapter received focus");
  invalidate global.stageHolder;
  if(global.stagePanel.parent!==null || global.stagePanel.window!==global.stageWin ||
     !global.eastChoice.nodeFocusable || global.cover.getLayerAt(120,40)!==global.cover)
   throw new Exception("Unexpected chapter tree after removing the page");
  global.cover.fillRect(0,0,160,80,0xff403050);
  global.stagePanel.setMode();
  if(!global.westChoice.focused || !global.eastChoice.focus() || global.cover.nodeEnabled ||
     global.stageWin.currentModalLayer!==global.stagePanel || global.stageWin.focusedLayer!==global.eastChoice)
   throw new Exception("Cannot focus the retained chapter panel");
  global.stageWin.update();
  Debug.message("stage-waiting:"+global.stageWin.focusedLayer.name);
 };
 Debug.message("stage-cover");
}
stageWin.visible=true;stageWin.update();
`
