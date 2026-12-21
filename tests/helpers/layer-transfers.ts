// Same TJS control source in the 2.32r2 player and both Web script modes.
// The cases only use documented drawing methods and script-visible results.
const transferMethods = [
  'moveBefore', 'moveBehind', 'assignImages',
  'copyRect', 'piledCopy', 'operateRect', 'pileRect', 'blendRect',
  'stretchCopy', 'operateStretch', 'stretchPile', 'stretchBlend',
  'affineCopy', 'operateAffine', 'affinePile', 'affineBlend',
] as const
export const oldAlphaPositions = [
  'pileRect:9', 'blendRect:9', 'operateRect:10', 'stretchPile:12', 'stretchBlend:12',
  'affinePile:15', 'affineBlend:15', 'operateAffine:16',
]
// In 2.32stable assignImages leaves its source pointer uninitialized for
// null. Exercise that input separately on Web, outside the original player.
const nullMethods = transferMethods.filter(method => method !== 'assignImages')
const rejection = (message: string, methods: readonly string[] = transferMethods) => methods.map(() => message).join(',') + '|0'
// Generate direct calls. Expanding an Array of arguments here could itself
// evaluate the property before Layer receives the original variant.
function rawTransferCalls(source: boolean) {
  const trap = '&global.transferOperand'
  return transferMethods.map((method, index) => {
    if (!source && index < 3) return ''
    const input = source ? trap : 'src'
    const args = index < 3 ? input
      : index < 8 ? `${trap},0,${input},0,0,1,1`
      : index < 12 ? `0,0,1,1,${input},0,0,${trap},1`
      : `${input},0,0,1,1,true,1,0,0,1,0,${trap}`
    return `try{dst.${method}(${args});rows.add("accepted");}catch(e){rows.add(e.message);}`
  }).join('\n')
}
const transferArgumentCases = [
  { id: 'transfer-raw-source', expected: rejection('layer') + '|0|0/73' },
  { id: 'transfer-raw-number', expected: rejection('convert', transferMethods.slice(3)) + '|0|0/73' },
  { id: 'transfer-raw-bound', expected: '1,1,1,1|17/255,34/255,51/255,68/255|0|17' },
] as const
export const layerTransferCases = [
  { id: 'transfer-context', expected: rejection('context') },
  { id: 'transfer-count', expected: rejection('count') },
  { id: 'transfer-null', expected: rejection('layer', nullMethods) },
  { id: 'transfer-number', expected: rejection('object') },
  { id: 'transfer-decoy', expected: rejection('layer') },
  { id: 'transfer-clip', expected: 'ok,ok,source,face:pileRect,face:blendRect,face:operateRect,face:affineCopy,face:affinePile,face:affineBlend,face:operateAffine,source,source' },
  { id: 'transfer-deprecated', expected: oldAlphaPositions.join(',') },
  { id: 'transfer-auto', expected: Array(3).fill('52/255,52/255,52/255').join('|') },
  { id: 'transfer-wide', expected: '52/255,52/255,52/255,52/255' },
  { id: 'transfer-piled-crop', expected: '17/17,17/17,34/51,17/17,90/255,90/255,17/17,39,1' },
  ...transferArgumentCases,
] as const

export const layerTransferSource = String.raw`
System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;
var transferWindow=new Window(),transferRoot=new Layer(transferWindow,null);
transferWindow.setInnerSize(96,64);transferRoot.setSize(96,64);
transferWindow.add(transferRoot);
class TransferImage extends Layer {
 function TransferImage(w,parentLayer){
  super.Layer(w,parentLayer);
  setImageSize(8,4);setSize(8,4);
 }
}
var transferInput=new TransferImage(transferWindow,transferRoot);
var transferOutput=new TransferImage(transferWindow,transferRoot);
transferWindow.add(transferInput);transferWindow.add(transferOutput);
var transferReads=0,transferWarnings=[];
property transferOperand {getter(){global.transferReads++;throw new Exception("unexpected property read");}}
class TransferDecoy {
 property __id {getter(){global.transferReads++;throw new Exception("read user field");}}
}
function transferBadCalls(which){
 var names=${JSON.stringify(transferMethods)};
 var obj=which=="transfer-null"?null:which=="transfer-number"?7:new TransferDecoy();
 var rows=[],dst=global.transferOutput;
 global.transferReads=0;
 for(var i=0;i<names.count;i++){
  if(which=="transfer-null" && names[i]=="assignImages")continue;
  var values=i<3?[obj]:i<8?[0,0,obj,0,0,1,1]:
   i<12?[0,0,1,1,obj,0,0,1,1]:[obj,0,0,1,1,true,1,0,0,1,0,0];
  if(which=="transfer-count")values.erase(values.count-1);
  try{
   if(which=="transfer-context")(dst[names[i]] incontextof obj)();
   else dst[names[i]](values*);
   rows.add("accepted");
  }catch(e){rows.add(e.message);}
 }
 return rows.join(",")+"|"+global.transferReads;
}
function transferPixel(x){
 var dst=global.transferOutput;
 return (dst.getMainPixel(x,0)&255)+"/"+dst.getMaskPixel(x,0);
}
function transferCatch(run){try{run();return "ok";}catch(e){return e.message;}}
function transferClip(){
 var rows=[];
 transferInput.hasImage=false;
 transferOutput.face=dfMask;transferOutput.setClip(0,0,0,0);
 rows.add(transferCatch(function(){global.transferOutput.operateRect(0,0,global.transferInput,0,0,1,1,999);}));
 rows.add(transferCatch(function(){global.transferOutput.copyRect(0,0,global.transferInput,0,0,1,1);}));
 rows.add(transferCatch(function(){global.transferOutput.piledCopy(0,0,global.transferInput,0,0,1,1);}));
 rows.add(transferCatch(function(){global.transferOutput.pileRect(0,0,global.transferInput,0,0,1,1);}));
 rows.add(transferCatch(function(){global.transferOutput.blendRect(0,0,global.transferInput,0,0,1,1);}));
 transferOutput.setClip();
 rows.add(transferCatch(function(){global.transferOutput.operateRect(0,0,global.transferInput,0,0,1,1,omOpaque);}));
 rows.add(transferCatch(function(){global.transferOutput.affineCopy(global.transferInput,0,0,1,1,true,1,0,0,1,0,0);}));
 rows.add(transferCatch(function(){global.transferOutput.affinePile(global.transferInput,0,0,1,1,true,1,0,0,1,0,0);}));
 rows.add(transferCatch(function(){global.transferOutput.affineBlend(global.transferInput,0,0,1,1,true,1,0,0,1,0,0);}));
 rows.add(transferCatch(function(){global.transferOutput.operateAffine(global.transferInput,0,0,1,1,true,1,0,0,1,0,0,omOpaque);}));
 transferOutput.face=dfAlpha;
 rows.add(transferCatch(function(){global.transferOutput.operateRect(0,0,global.transferInput,0,0,1,1);}));
 rows.add(transferCatch(function(){global.transferOutput.affineCopy(global.transferInput,0,0,1,1,true,1,0,0,1,0,0);}));
 return rows.join(",");
}
function transferNotice(line){
 var at=line.indexOf("old:Layer.");
 if(at>=0)global.transferWarnings.add(line.substr(at+10));
}
function transferDeprecated(fileLog=false){
 var dst=global.transferOutput,src=global.transferInput;
 global.transferWarnings=[];
 if(!fileLog)Debug.addLoggingHandler(transferNotice);
 try{
  dst.pileRect(0,0,src,0,0,1,1,255,void);
  dst.blendRect(0,0,src,0,0,1,1,255);
  dst.pileRect(0,0,src,0,0,1,1,255,false);
  dst.blendRect(0,0,src,0,0,1,1,255,true);
  dst.operateRect(0,0,src,0,0,1,1,omOpaque,255,0);
  dst.stretchPile(0,0,1,1,src,0,0,1,1,255,0,0);
  dst.stretchBlend(0,0,1,1,src,0,0,1,1,255,0,0);
  dst.affinePile(src,0,0,1,1,true,1,0,0,1,0,0,255,0,0);
  dst.affineBlend(src,0,0,1,1,true,1,0,0,1,0,0,255,0,0);
  dst.operateAffine(src,0,0,1,1,true,1,0,0,1,0,0,omOpaque,255,0,0);
 }catch(e){if(!fileLog)Debug.removeLoggingHandler(transferNotice);throw e;}
 if(fileLog)return "done";
 Debug.removeLoggingHandler(transferNotice);
 return global.transferWarnings.join(",");
}
function transferAuto(){
 var src=global.transferInput,dst=global.transferOutput,rows=[];
 var folder=new Layer(global.transferWindow,global.transferRoot),types=[ltBinder,ltEffect,ltFilter];
 for(var i=0;i<3;i++){
  folder.type=types[i];folder.assignImages(src);
  dst.fillRect(0,0,8,4,0x49000000);
  dst.operateRect(0,0,folder,0,0,1,1);
  dst.operateStretch(1,0,1,1,folder,0,0,1,1);
  dst.operateAffine(folder,0,0,1,1,true,1,0,0,1,2,0);
  rows.add([transferPixel(0),transferPixel(1),transferPixel(2)].join(","));
 }
 invalidate folder;
 return rows.join("|");
}
function transferWide(){
 var src=global.transferInput,dst=global.transferOutput,n=0x20000000000000;
 dst.operateRect(n,0,src,0,0,n+1,1,n+1,n+255);
 dst.operateStretch(n+1,0,1,1,src,0,0,1,1,n+1,n+255,n);
 dst.operateAffine(src,n,0,1,1,true,1,0,0,1,2,0,n+1,n+255,n);
 dst.piledCopy(n+3,0,src,0,0,1,1);
 return [transferPixel(0),transferPixel(1),transferPixel(2),transferPixel(3)].join(",");
}
function transferPiledCrop(){
 var src=new TransferImage(global.transferWindow,global.transferRoot),dst=global.transferOutput;
 var stamp=new Layer(global.transferWindow,src),rows=[];
 src.visible=false;src.face=dfAlpha;src.holdAlpha=false;src.setClip();
 src.fillRect(0,0,8,4,0x11000011);
 stamp.visible=false;
 dst.face=dfProvince;dst.holdAlpha=true;dst.setProvincePixel(4,2,39);
 // No visible children. A whole copy keeps even low-alpha RGB and must
 // survive a later edit of the original.
 dst.piledCopy(0,0,src,0,0,8,4);
 src.setMainPixel(0,0,34);src.setMaskPixel(0,0,51);
 rows.add(transferPixel(0));
 stamp.type=ltOpaque;stamp.holdAlpha=false;stamp.setPos(2,1,3,2);stamp.setImageSize(3,2);
 stamp.setClip();stamp.fillRect(0,0,3,2,0xff00005a);stamp.visible=true;
 dst.setClip(1,0,6,3);dst.imageModified=false;
 (src.piledCopy incontextof dst)(0,0,src,-2,-1,8,3);
 var xs=[1,2,3,4,6,7];
 for(var i=0;i<xs.count;i++){
  var x=xs[i],y=i<2?1:2;
  rows.add((dst.getMainPixel(x,y)&255)+"/"+dst.getMaskPixel(x,y));
 }
 rows.add(dst.getProvincePixel(4,2));rows.add(int(dst.imageModified));
 dst.setClip();dst.face=dfAlpha;dst.holdAlpha=false;
 invalidate stamp;invalidate src;
 return rows.join(",");
}
function transferRaw(which){
 var dst=global.transferOutput,src=global.transferInput,rows=[];
 global.transferReads=0;dst.imageModified=false;
 if(which=="transfer-raw-source"){
  ${rawTransferCalls(true)}
 }else if(which=="transfer-raw-number"){
  ${rawTransferCalls(false)}
 }else{
  for(var i=0;i<4;i++)src.setMainPixel(i,0,17*(i+1));
  var copy=src.copyRect incontextof dst,scale=src.stretchCopy incontextof dst;
  var matrix=src.affineCopy incontextof dst,blend=src.operateAffine incontextof dst;
  var image=src incontextof dst;
  rows.add(int(copy(0,0,image,0,0,1,1,&global.transferOperand)===void));
  rows.add(int(scale(1,0,1,1,image,1,0,1,1,void,&global.transferOperand)===void));
  rows.add(int(matrix(image,2,0,1,1,&global.transferOperand,1,0,0,1,2,0)===void));
  rows.add(int(blend(image,3,0,1,1,&global.transferOperand,1,0,0,1,3,0,omOpaque)===void));
  return rows.join(",")+"|"+[transferPixel(0),transferPixel(1),transferPixel(2),transferPixel(3)].join(",")+
   "|"+global.transferReads+"|"+(src.getMainPixel(0,0)&255);
 }
 return rows.join(",")+"|"+global.transferReads+"|"+int(dst.imageModified)+"|"+transferPixel(0);
}
function layerTransferRun(which,fileLog=false){
 System.assignMessage("TJSNativeClassCrash","context");
 System.assignMessage("TJSBadParamCount","count");
 System.assignMessage("TJSVariantConvertErrorToObject","object");
 System.assignMessage("TJSVariantConvertError","convert");
 System.assignMessage("TVPSpecifyLayer","layer");
 System.assignMessage("TVPNotDrawableFaceType","face:%1");
 System.assignMessage("TVPSourceLayerHasNoImage","source");
 System.assignMessage("TVPHoldDestinationAlphaParameterIsNowDeprecated","old:%1:%2");
 transferInput.hasImage=true;transferInput.face=dfAlpha;transferInput.setClip();
 transferInput.fillRect(0,0,8,4,0xff123434);
 transferOutput.face=dfAlpha;transferOutput.holdAlpha=false;transferOutput.setClip();
 transferOutput.fillRect(0,0,8,4,0x49000000);
 if(which=="transfer-clip")return transferClip();
 if(which=="transfer-deprecated")return transferDeprecated(fileLog);
 if(which=="transfer-auto")return transferAuto();
 if(which=="transfer-wide")return transferWide();
 if(which=="transfer-piled-crop")return transferPiledCrop();
 if(which.indexOf("transfer-raw-")==0)return transferRaw(which);
 return transferBadCalls(which);
}
function layerTransferClose(){invalidate transferWindow;}
`
