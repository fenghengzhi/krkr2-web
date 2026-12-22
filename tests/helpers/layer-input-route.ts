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
