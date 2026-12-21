import { routeBitmap } from './system-graphics.ts'

/** The main BMP is complete. Only the companion's dimensions are wrong.
 * The same assets and observations are passed to the Windows 2.32r2 SDK. */
export function recoveryImages() {
  return {
    'panel-error.bmp': routeBitmap(3, 2),
    'panel-error_m.bmp': routeBitmap(2, 1),
    'panel-good.bmp': routeBitmap(3, 2),
  }
}

export const imageRecoveryCases = [
  { id: 'recovery-planes', expected: 'mask|3,2,5,3,0|3,2,1,4,5,8,7,6,9,10,11,12,13,14,15|8,7,6,4,5,3,2,1,9,10,11,12,13,14,15|1,2,3,4,5,6,7,8,9,10,11,12,13,14,15|1,1,1' },
  { id: 'recovery-grow', expected: 'mask|bounds,1,0,bounds,1,0,1,2' },
  { id: 'recovery-thumbnail', expected: 'mask|1,1,1,1,1' },
  { id: 'recovery-write', expected: 'mask|1,61,1,255,77,outside,2,3,1' },
  { id: 'recovery-effects', expected: 'mask|1,1,1,1,1,1' },
  { id: 'recovery-empty', expected: 'mask|0,1,0,3,2,0,area' },
  { id: 'recovery-key', expected: '255,255,0,255' },
] as const

export const imageRecoverySource = String.raw`
function recoveryIds(a){
 var ids=[];
 for(var y=0;y<3;y++)for(var x=0;x<5;x++)ids.add(a.getProvincePixel(x,y));
 return ids.join(",");
}
function recoveryStill(a){
 return int(a.getMainPixel(0,1)==0x112040 && a.getMainPixel(1,1)==0x112140);
}
function recoveryRead(id,a,b,root){
 System.assignMessage("TVPMaskSizeMismatch","mask");
 System.assignMessage("TVPSrcRectOutOfBitmap","bounds");
 System.assignMessage("TVPOutOfRectangle","outside");
 System.assignMessage("TVPBoxBlurAreaMustBeSmallerThan16Million","area");
 var row=[],failure="unexpected success";
 if(id=="recovery-key"){
  a.clNone=0x102040;
  a.loadImages("panel-good.bmp");row.add(a.getMaskPixel(0,0));
  a.loadImages("panel-good.bmp",void);row.add(a.getMaskPixel(0,0));
  a.loadImages("panel-good.bmp",a.clNone);
  row.add(a.getMaskPixel(0,0));row.add(a.getMaskPixel(1,0));
  return row.join(",");
 }
 var w=id=="recovery-grow"?2:5,h=id=="recovery-grow"?1:3;
 a.setSize(w,h);a.setImageSize(w,h);a.setClip();a.face=dfAlpha;
 for(var y=0;y<h;y++)for(var x=0;x<w;x++)a.setProvincePixel(x,y,1+y*w+x);
 b.assignImages(a);
 if(id=="recovery-write" || id=="recovery-effects")a.setClip(2,0,3,1);
 if(id=="recovery-empty")a.setClip(4,0,1,2);
 a.imageModified=false;
 try{a.loadImages("panel-error.bmp");}catch(e){failure=e.message;}
 if(id=="recovery-planes"){
  var before=[a.imageWidth,a.imageHeight,a.clipWidth,a.clipHeight,int(a.imageModified)].join(",");
  a.flipLR();var lr=recoveryIds(a);row.add(int(a.getMainPixel(0,0)==0x102240));
  a.flipUD();row.add(int(a.getMainPixel(0,0)==0x112240));row.add(int(a.imageModified));
  return failure+"|"+before+"|"+lr+"|"+recoveryIds(a)+"|"+recoveryIds(b)+"|"+row.join(",");
 }
 if(id=="recovery-thumbnail"){
  root.face=dfAlpha;root.fillRect(0,0,5,3,0xff445566);
  a.fillRect(0,0,3,2,0xff448899);a.visible=true;b.visible=false;
  b.setClip();b.piledCopy(0,0,root,0,0,5,3);
  row.add(int(b.getMainPixel(0,0)==0x448899));row.add(int(b.getMainPixel(2,1)==0x448899));
  row.add(int(b.getMainPixel(3,0)==0x445566));row.add(int(b.getMainPixel(4,1)==0x445566));
  row.add(int(b.getMainPixel(0,2)==0x445566));
 }else if(id=="recovery-grow"){
  try{a.flipLR();row.add("missing");}catch(e){row.add(e.message);}
  row.add(int(a.getMainPixel(0,0)==0x102240));row.add(int(a.imageModified));
  try{a.flipUD();row.add("missing");}catch(e){row.add(e.message);}
  row.add(int(a.getMainPixel(0,0)==0x112240));row.add(int(a.imageModified));
  row.add(a.getProvincePixel(0,0));row.add(a.getProvincePixel(1,0));
 }else if(id=="recovery-write"){
  a.fillRect(2,0,3,1,0xffabcdef);
  a.face=dfMask;a.fillRect(2,0,3,1,61);
  row.add(int(a.getMainPixel(2,0)==0xabcdef));row.add(a.getMaskPixel(2,0));
  row.add(recoveryStill(a));row.add(a.getMaskPixel(0,1));
  a.face=dfProvince;a.fillRect(2,0,3,1,77);row.add(a.getProvincePixel(4,0));
  try{a.setMainPixel(3,0,0x101010);row.add("missing");}catch(e){row.add(e.message);}
  row.add(a.clipLeft);row.add(a.clipWidth);row.add(a.clipHeight);
 }else if(id=="recovery-effects"){
  a.colorRect(2,0,3,1,0x335577,255);row.add(recoveryStill(a));
  a.copyRect(2,0,b,0,0,3,1);row.add(recoveryStill(a));
  a.fillRect(2,0,1,1,0xff112233);
  a.adjustGamma(1,255,255,1,0,0,1,0,0);row.add(int(a.getMainPixel(2,0)==0xff0000));row.add(recoveryStill(a));
  a.doGrayScale();row.add(recoveryStill(a));
  a.doBoxBlur(1,0);row.add(recoveryStill(a));
 }else if(id=="recovery-empty"){
  a.fillRect(4,0,1,1,0xffddaa99);a.doBoxBlur(2048,2048);
  row.add(int(a.imageModified));row.add(recoveryStill(a));row.add(int(a.getProvincePixel(4,0)==0));
  a.loadImages("panel-good.bmp");
  row.add(a.clipWidth);row.add(a.clipHeight);row.add(a.getProvincePixel(0,0));
  try{a.doBoxBlur(2048,2048);row.add("missing");}catch(e){row.add(e.message);}
 }else throw new Exception("unknown image recovery control");
 return failure+"|"+row.join(",");
}
function imageRecoveryObserve(id){
 var w=new Window(),root=new Layer(w,null),a=new Layer(w,root),b=new Layer(w,root);
 w.add(root);w.add(a);w.add(b);
 var result,failure;
 try{result=recoveryRead(id,a,b,root);}catch(e){failure=e;}
 invalidate w;
 if(failure!==void)throw failure;
 return result;
}
`

/** A wider selection strip was used before loading the smaller replacement.
 * The old click map remains live until the player opens the saved chapter. */
const recoveryMenu = String.raw`
var recoveryWindow=new Window(),mapLayer=new Layer(recoveryWindow,null),arrow=new Layer(recoveryWindow,mapLayer);
var mapSlot=System.dataPath+"island.kdt",mapState="",mapClicks=[],mapFault="";
recoveryWindow.caption="Island map";recoveryWindow.setInnerSize(216,104);
recoveryWindow.add(mapLayer);recoveryWindow.add(arrow);
mapLayer.setSize(216,104);mapLayer.type=ltOpaque;mapLayer.holdAlpha=false;
arrow.setPos(60,44,112,40);arrow.setImageSize(128,48);arrow.face=dfProvince;
arrow.fillRect(0,0,24,32,7);arrow.hitType=htProvince;arrow.type=ltOpaque;arrow.holdAlpha=false;
mapLayer.font.face="sans-serif";mapLayer.font.height=17;
function recoveryCaption(title,state){
 mapLayer.fillRect(0,0,216,104,0xff142d42);mapLayer.drawText(16,12,title,0xffedc8,255,true);
 global.mapState=state;recoveryWindow.update();Debug.message("island-"+state);
}
function recoveryChapter(reload){
 var p=new KAGParser();p.debugLevel=tkdlNone;
 if(reload)p.restore(Scripts.evalStorage(mapSlot));
 else{p.loadScenario("island.ks");p.goToLabel("*east");}
 var row=p.getNextTag(),name=row.port;
 if(!reload){
  var book=p.store();(Dictionary.saveStruct incontextof book)(mapSlot);
 }
 invalidate p;
 arrow.loadImages("port.bmp");arrow.face=dfAlpha;
 arrow.fillRect(0,0,96,32,name=="EAST"?0xff2a866c:0xffb34731);
 arrow.visible=true;
 recoveryCaption("Arrived at "+name,(reload?"loaded":"saved")+"|"+name+"|"+arrow.clipWidth+"|"+arrow.getProvincePixel(82,16));
}
function prepareIsland(){
 if(Storages.isExistentStorage(mapSlot)){recoveryChapter(true);return;}
 System.assignMessage("TVPMaskSizeMismatch","mask");
 try{arrow.loadImages("map.bmp");}catch(e){global.mapFault=e.message;}
 arrow.face=dfAlpha;
 arrow.fillRect(0,0,96,32,0xff315472);arrow.fillRect(0,0,24,32,0xffefb448);
 arrow.flipLR();
 arrow.fillRect(0,0,128,1,0xfff6e8cc);
 arrow.visible=true;
 mapLayer.onClick=function(x,y){global.mapClicks.add("water");global.recoveryCaption("Try the gold marker","miss");};
 arrow.onClick=function(x,y){
  global.mapClicks.add(global.arrow.getProvincePixel(x,y));
  global.recoveryChapter(false);
 };
 recoveryCaption("Choose a crossing",mapFault+"|"+arrow.imageWidth+"|"+arrow.clipWidth+"|"+arrow.getProvincePixel(82,16));
}
recoveryWindow.visible=true;prepareIsland();
`

export function recoveryGame(binary: boolean) {
  return {
    'startup.tjs': binary
      ? 'Scripts.compileStorage("map.tjs","savedata/map.cjs",false,true,false);Scripts.execStorage("savedata/map.cjs");'
      : 'Scripts.execStorage("map.tjs");',
    'map.tjs': recoveryMenu,
    'island.ks': '*west\n@scene port=WEST\n*east\n@scene port=EAST\n',
    'map.bmp': routeBitmap(96, 32), 'map_m.bmp': routeBitmap(128, 48), 'port.bmp': routeBitmap(96, 32),
  }
}
