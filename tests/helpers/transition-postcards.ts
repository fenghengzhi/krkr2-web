// A click turns the page. Its new stamp is a child of the incoming page.
// Saving happens in the synchronous completion call, inside the KAG chapter.
export const postcardFiles = {
  'album.ks': '*evening\n@call storage=harbor.ks target=*stamp\n@scene place=LIGHTHOUSE\n',
  'harbor.ks': '*stamp\n@scene place=QUAY\n@return\n',
  'duration.tjs': 'global.postcardReads+="T";global.postcardDuration=8;',
}

export const postcardSource = String.raw`
var albumWindow=new Window();albumWindow.caption="Postcards";albumWindow.innerSunken=false;
albumWindow.setInnerSize(160,80);
var albumRoot=new Layer(albumWindow,null);albumRoot.setSize(160,80);albumWindow.add(albumRoot);
function card(parent,x,y,width,height,ink){
 var layer=new Layer(global.albumWindow,parent);global.albumWindow.add(layer);
 layer.type=ltOpaque;layer.holdAlpha=false;layer.setPos(x,y,width,height);
 layer.fillRect(0,0,width,height,ink);layer.visible=true;
 return layer;
}
var afternoon=card(albumRoot,0,0,160,80,0xffa04020),evening=card(albumRoot,0,0,160,80,0xff2070b0);
var sun=card(afternoon,20,20,20,20,0xffffd060),moon=card(evening,120,20,20,20,0xffd0f0ff);
// The game's own public identifiers do not identify an engine layer.
afternoon.__id=evening.__id=albumRoot.__id;
var albumReader=new KAGParser(),albumMark=System.dataPath+"quay.ksd";
albumReader.ignoreCR=true;albumReader.debugLevel=tkdlNone;
var postcardReads="",postcardDuration=0,postcardCompletions=0,postcardStage=0;
var pageClock=%[tick:0,read:function(){return this.tick;}];
property postcardTree {getter(){throw new Exception("Unexpected tree read");}}
property postcardTime {getter(){
 if(this!==global.pageClock)throw new Exception("Lost clock receiver");
 // The provider can suspend and return to the same beginTransition call.
 global.Scripts.execStorage("duration.tjs");
 return global.postcardDuration;
}}
var pageOptions=%[selfupdate:true,from:0,stay:0,callback:(pageClock.read incontextof pageClock)];
&pageOptions.time=(&global.postcardTime) incontextof null;
afternoon.onClick=function(x,y){
 var a=global.afternoon,b=global.evening,c=global.pageClock;
 if(global.postcardStage==0){
  (b.beginTransition incontextof a)("scroll",&global.postcardTree,
   (b incontextof global.sun),(global.pageOptions incontextof c));
  c.tick=4;global.postcardStage=1;a.update();
  global.Debug.message("postcard-middle:"+global.postcardReads+":"+global.postcardCompletions);
 }else if(global.postcardStage==1){
  if(x<80){
   (b.stopTransition incontextof a)(&global.postcardTree);
   if(global.postcardStage!=2)throw new Exception("Late manual completion");
  }else{
   c.tick=8;a.update();
  }
 }
};
afternoon.onTransitionCompleted=function(dest,src){
 if(dest!==global.afternoon || src!==global.evening || dest.visible || !src.visible ||
    global.sun.parent!==dest || global.moon.parent!==src)throw new Exception("Wrong page");
 if(++global.postcardCompletions!=1)throw new Exception("Duplicate page");
 var reader=global.albumReader,row=reader.getNextTag();
 if(row.place!="QUAY" || reader.callStackDepth!=1)throw new Exception("Wrong chapter");
 var mark=reader.store();
 (global.Dictionary.saveStruct incontextof mark)(global.albumMark,"b");
 global.postcardStage=2;
 global.Debug.message("postcard-saved:"+row.place+":"+reader.callStackDepth);
};
moon.onClick=function(x,y){
 if(global.postcardStage!=2)throw new Exception("Early stamp");
 var reader=global.albumReader,row=reader.getNextTag();
 global.postcardStage=3;
 global.evening.fillRect(0,0,160,80,0xff217650);
 global.moon.visible=false;
 global.Debug.message("postcard-return:"+row.place+":"+reader.callStackDepth);
};
if(Storages.isExistentStorage(albumMark)){
 albumReader.restore(Dictionary.loadStruct(albumMark));
 var quay=albumReader.getNextTag();
 if(quay.tagname!="scene" || quay.place!="QUAY" || albumReader.callStackDepth!=1)
  throw new Exception("Lost postcard checkpoint");
 afternoon.visible=false;postcardStage=2;
 Debug.message("postcard-loaded:"+albumReader.callStackDepth+":"+quay.place);
}else{
 evening.visible=false;
 albumReader.loadScenario("album.ks");albumReader.goToLabel("*evening");
 Debug.message("postcard-open");
}
albumWindow.visible=true;albumWindow.update();
`
