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
  { id: 'system-touch-index', expected: '0,1,2|1|route-panel.bmp ... aborted [limit bytes exceeded]' },
  { id: 'system-touch-void', expected: '1|route-panel.bmp' },
  { id: 'system-touch-throw', expected: 'stop-lookup|0,1|quiet' },
  { id: 'system-touch-grow', expected: '1|2|1|route-panel.bmp, route-later.bmp' },
  { id: 'system-touch-shrink', expected: '1|1|1|route-panel.bmp' },
  { id: 'system-touch-reserve', expected: '1|route-panel.bmp, route-panel.bmp ... aborted [limit bytes exceeded]' },
  { id: 'system-touch-disabled', expected: '0,1,2|1|quiet' },
  { id: 'system-draw-controls', expected: '1,1,1,3,0,1' },
]

// Windows 2.32r2 has no Debug.getLastLog. Use the same pair of markers in
// both players and keep the unfiltered lines for diagnosing extra activity.
export function graphicsObservation(id: string) {
  if (!id.startsWith('system-touch-')) return `systemGraphicsObserve("${id}")`
  return `(function(){
    Debug.message("preload-start:${id}");
    var status=systemGraphicsObserve("${id}");
    Debug.message("preload-stop:${id}");
    return status;
  })()`
}

export function graphicsJournal(bytes: Uint8Array, id: string, status: string) {
  const lines = new TextDecoder('utf-16le').decode(bytes).split(/\r?\n/)
    .map(line => line.replace(/^\d{2}:\d{2}:\d{2} /, ''))
  const begin = 'preload-start:' + id, end = 'preload-stop:' + id
  const first = lines.indexOf(begin), last = lines.indexOf(end)
  const messages = first >= 0 && last > first ? lines.slice(first + 1, last) : []
  const invalid = { messages, status, observed: undefined }
  if (!id.startsWith('system-touch-') || first < 0 || last <= first ||
    first !== lines.lastIndexOf(begin) || last !== lines.lastIndexOf(end) || !status || status.startsWith('error:')) return invalid
  const reports = messages.filter(line => line.startsWith('(info) Touching'))
  if (!reports.length) return { messages, status, observed: status + '|quiet' }
  const match = /^\(info\) Touching (.*) \(elapsed (\d+)ms\)$/.exec(reports[0]!)
  if (reports.length !== 1 || !match) return invalid
  return { messages, status, observed: status + '|' + match[1], elapsed: Number(match[2]) }
}

export const systemGraphicsSource = String.raw`
var preloadKeys=[],preloadThrow=false,preloadGrowing=[],preloadReads=0,preloadShrink=false;
property preloadCurrent {
 getter(){
  global.preloadReads++;
  if(global.preloadShrink)global.preloadGrowing.count=1;
  else global.preloadGrowing.add("route-later.bmp");
  return "route-panel.bmp";
 }
}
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
   result=global.preloadKeys.join(",")+"|"+int(returned===void);
  }else if(kind=="system-touch-void"){
   result=int(System.touchImages(%["0"=>"route-panel.bmp","1"=>void,"2"=>"later.bmp"])===void);
  }else if(kind=="system-touch-grow" || kind=="system-touch-shrink"){
   global.preloadReads=0;global.preloadShrink=kind=="system-touch-shrink";
   global.preloadGrowing=[];
   if(global.preloadShrink)global.preloadGrowing[1]="route-later.bmp";
   global.preloadGrowing[0]=&global.preloadCurrent;
   var returned=System.touchImages(global.preloadGrowing);
   result=[global.preloadReads,global.preloadGrowing.count,int(returned===void)].join("|");
  }else if(kind=="system-touch-reserve"){
   System.graphicCacheLimit=32;
   result=int(System.touchImages(["route-panel.bmp","route-panel.bmp","route-later.bmp"],-24)===void);
  }else if(kind=="system-touch-disabled"){
   System.graphicCacheLimit=0;
   var returned=System.touchImages(list);
   result=global.preloadKeys.join(",")+"|"+int(returned===void);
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
