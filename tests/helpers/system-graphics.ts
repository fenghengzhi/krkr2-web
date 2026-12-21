// Independently authored Windows bitmaps. A distinct red component on every
// row makes dropped, repeated or reversed rows visible.
export function routeBitmap(width: number, height: number): Buffer {
  const image = Buffer.alloc(54 + width * height * 4)
  image.write('BM')
  image.writeUInt32LE(image.length, 2); image.writeUInt32LE(54, 10)
  image.writeUInt32LE(40, 14); image.writeInt32LE(width, 18); image.writeInt32LE(height, 22)
  image.writeUInt16LE(1, 26); image.writeUInt16LE(32, 28)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      image.writeUInt32LE(0xff000000 + (16 + y) * 65536 + (32 + (x % 160)) * 256 + 64,
        54 + 4 * ((height - 1 - y) * width + x))
  return image
}

export const systemGraphicsCases = [
  { id: 'system-touch-index', expected: '0,1,2|1|1|1' },
  { id: 'system-touch-void', expected: '1|1|1' },
  { id: 'system-touch-throw', expected: 'stop-lookup|0,1' },
  { id: 'system-draw-controls', expected: '1,1,1,3,0,1' },
] as const

export const systemGraphicsSource = String.raw`
var preloadKeys=[],preloadThrow=false;
function preloadMissing(setting,name,result){
 if(setting)return false;
 global.preloadKeys.add(name);
 if(global.preloadThrow && name=="1")throw new Exception("stop-lookup");
 if(name=="0" || name=="1")*result="route-panel.bmp";
 else *result=void;
 return true;
}
function systemGraphicsObserve(kind){
 if(kind=="system-draw-controls"){
  var rows=[int(System.processorNum>0),System.drawThreadNum],n=System.drawThreadNum;
  try{System.processorNum=0;rows.add(0);}catch(e){rows.add(1);}
  System.drawThreadNum=0x20000000000003;rows.add(System.drawThreadNum);
  System.drawThreadNum=0;rows.add(System.drawThreadNum);
  System.drawThreadNum=n;rows.add(System.drawThreadNum);
  return rows.join(",");
 }
 var list=%[count:0,missing:global.preloadMissing],old=System.graphicCacheLimit,result="",error=void;
 global.preloadKeys.clear();global.preloadThrow=kind=="system-touch-throw";
 Scripts.setCallMissing(list);
 try{
  System.graphicCacheLimit=1048576;
  if(kind=="system-touch-index"){
   var returned=System.touchImages(list,0x20000000000004,void,<%00%>);
   var line=Debug.getLastLog(1);
   result=global.preloadKeys.join(",")+"|"+int(returned===void)+"|"+
    int(line.indexOf("(info) Touching route-panel.bmp ... aborted [limit bytes exceeded]")>=0)+"|"+
    int(line.indexOf(" (elapsed ")>=0);
  }else if(kind=="system-touch-void"){
   var returned=System.touchImages(%["0"=>"route-panel.bmp","1"=>void,"2"=>"later.bmp"]);
   var line=Debug.getLastLog(1);
   result=int(returned===void)+"|"+int(line.indexOf("Touching route-panel.bmp (elapsed ")>=0)+"|"+
    int(line.indexOf("later.bmp")<0);
  }else{
   try{System.touchImages(list,<%00%>);result="missing";}
   catch(e){result=e.message+"|"+global.preloadKeys.join(",");}
  }
 }catch(e){error=e;}
 System.graphicCacheLimit=old;
 if(error!==void)throw error;
 return result;
}
`

// A storage read inside an indexed getter and inside the completion log
// both suspend the same native call. The log handler loads the image just
// warmed by the preload. A click saves the shaded panel for the next boot.
export const routePanelSource = String.raw`
System.exitOnWindowClose=false;
var routeWindow=new Window();routeWindow.caption="Station";routeWindow.borderStyle=bsNone;
routeWindow.innerSunken=false;routeWindow.setInnerSize(256,128);
var routeBase=new Layer(routeWindow,null),routeCard=new Layer(routeWindow,routeBase);
routeWindow.add(routeBase);routeWindow.add(routeCard);
routeBase.setSize(256,128);routeCard.type=ltOpaque;routeCard.setSize(256,128);routeCard.face=dfAlpha;
var routeTrace=[],routeFile=System.dataPath+"ticket.bmp",restored=Storages.isExistentStorage(routeFile);
function readRouteName(setting,name,value){
 if(setting)return false;
 global.routeTrace.add(name);
 if(name=="0")*value=global.Scripts.evalStorage("panel-name.tjs");
 else *value=void;
 return true;
}
function panelReady(line){
 if(line.indexOf("(info) Touching route-panel.bmp (elapsed ")<0)return;
 global.Debug.removeLoggingHandler(global.panelReady);
 global.routeTrace.add("ready");
 global.Scripts.execStorage("panel-load.tjs");
}
if(restored){
 routeBase.loadImages("route-panel.bmp");routeCard.loadImages(routeFile);routeTrace.add("restored");
}else{
 System.graphicCacheLimit=1048576;
 var routeNames=%[count:0,missing:global.readRouteName];
 Scripts.setCallMissing(routeNames);
 Debug.addLoggingHandler(global.panelReady);
 System.touchImages(routeNames);
 routeTrace.add("returned");
 routeCard.assignImages(routeBase);
}
function selectRoute(){
 System.drawThreadNum=3;
 routeCard.setClip(11,7,231,115);
 routeCard.colorRect(-10,0,300,150,0xd09020,128);
 routeCard.saveLayerImage(routeFile,"bmp32");
 routeWindow.update();
 routeTrace.add("saved");Debug.message("station-saved");
}
routeCard.onClick=function(x,y){if(!global.restored)global.selectRoute();};
routeCard.visible=true;routeWindow.visible=true;routeWindow.update();
`
export const routePanelFiles = () => ({
  'route-panel.bmp': routeBitmap(256, 128),
  'panel-name.tjs': Buffer.from('"route-panel.bmp"'),
  'panel-load.tjs': Buffer.from('global.routeBase.loadImages("route-panel.bmp");global.routeTrace.add("loaded");'),
})

// At alpha=255 the native opacity table chooses 128. No engine decoder
// or compositing code supplies the expected pixel values.
export function routePixels(shaded: boolean): Buffer {
  const data = Buffer.alloc(256 * 128 * 4)
  for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) {
    const at = (y * 256 + x) * 4, red = 16 + y, green = 32 + x % 160
    const selected = shaded && x >= 11 && x < 242 && y >= 7 && y < 122
    data[at] = selected ? Math.floor((red + 208) / 2) : red
    data[at + 1] = selected ? Math.floor((green + 144) / 2) : green
    data[at + 2] = selected ? 48 : 64
    data[at + 3] = 255
  }
  return data
}
