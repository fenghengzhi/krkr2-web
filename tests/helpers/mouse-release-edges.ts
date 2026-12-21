// Points in native PaintBox coordinates. The Window adds a 16-pixel
// margin on all sides, so even the outside samples hit the owned game.
export const releaseEdges = [
  { from: 40, x: 320, y: 90, click: false },
  { from: 240, x: 40, y: 180, click: false },
  { from: 40, x: -1, y: 90, click: false },
  { from: 240, x: 40, y: -1, click: false },
  { from: 40, x: 319, y: 179, click: true },
  { from: 240, x: 0, y: 0, click: true },
  // A cancelled attempt to select left must also preserve an existing right bookmark.
  { from: 40, x: 320, y: 180, click: false },
] as const

export function releaseEdgeEvents({ from, x, y, click }: typeof releaseEdges[number]) {
  const left = from < 160 ? 0 : 160, side = left ? 'right' : 'left'
  return [
    `window|down|${from}|30|0|8`, `${side}|down|${from - left}|30|0|8`,
    ...(click ? [`window|click|${from}|30|-1|0`, `${side}|click|${from - left}|30|-1|0`] : []),
    `window|up|${x}|${y}|0|0`, `${side}|up|${x - left}|${y}|0|0`,
  ]
}

// The original player and the browser use the same Window and Layer controls.
export const releaseEdgeControls = String.raw`
var probeWindow=new Window();probeWindow.caption="KRKR original mouse input";probeWindow.setInnerSize(352,212);
var probeRoot=new Layer(probeWindow,null);probeWindow.add(probeRoot);probeRoot.setSize(320,180);probeRoot.holdAlpha=false;
probeRoot.fillRect(0,0,320,180,0xff102030);
class MouseReferenceLayer extends Layer {
 function MouseReferenceLayer(label,x){super.Layer(global.probeWindow,global.probeRoot);name=label;
  setSize(160,180);setPos(x,0);holdAlpha=false;fillRect(0,0,160,180,0xff306090);visible=true;}
 function onMouseDown(x,y,button,shift){global.mouseRecord(name,"down",x,y,button,shift);}
 function onMouseUp(x,y,button,shift){global.mouseRecord(name,"up",x,y,button,shift);}
 function onClick(x,y){global.mouseRecord(name,"click",x,y);}
 function onDoubleClick(x,y){global.mouseRecord(name,"double",x,y);}
}
var probeLeft=new MouseReferenceLayer("left",0),probeRight=new MouseReferenceLayer("right",160);
probeWindow.add(probeLeft);probeWindow.add(probeRight);
probeWindow.setLayerPos(16,16);
probeWindow.onMouseDown=function(x,y,button,shift){global.mouseRecord("window","down",x,y,button,shift);};
probeWindow.onClick=function(x,y){global.mouseRecord("window","click",x,y);};
probeWindow.onDoubleClick=function(x,y){global.mouseRecord("window","double",x,y);};
`

export const releaseEdgeGame = String.raw`
var edgeSave="savedata/selected-route.txt",edgeRows=[],edgeActions=0,edgeReleases=0;
function edgeRoute(){
 return Storages.isExistentStorage(global.edgeSave)?[].load(global.edgeSave,"utf-8")[0]:"none";
}
function showRoute(route){
 global.probeLeft.fillRect(0,0,160,180,route=="left"?0xff287448:0xff306090);
 global.probeRight.fillRect(0,0,160,180,route=="right"?0xff985028:0xff306090);
 global.probeWindow.update();
}
function mouseRecord(role,kind,x,y,button=-1,shift=0){
 if(role=="window" && kind=="down")global.edgeRows.clear();
 global.edgeRows.add([role,kind,x,y,button,shift].join("|"));
 if(role=="window")return;
 if(kind=="click"){
  [role].save(global.edgeSave,"utf-8");
  global.edgeActions++;
  global.showRoute(role);
 }
 if(kind=="up"){
  global.edgeReleases++;
  Debug.message("release-"+global.edgeReleases+":"+global.edgeRows.join(","));
 }
}
${releaseEdgeControls}
probeWindow.caption="Choose a route";
probeWindow.onMouseUp=function(x,y,button,shift){global.mouseRecord("window","up",x,y,button,shift);};
probeWindow.visible=true;
showRoute(edgeRoute());
Debug.message("route-opened:"+edgeRoute());
`
