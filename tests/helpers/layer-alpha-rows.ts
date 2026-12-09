// R and stored mask, in scanline order. 2.32's short full-opacity tail copies
// opaque pixels exactly. A mixed pair interpolates every byte by alpha / 256.
const mixed = '191/255,0/255,192/255,192/255,192/255'
const odd = '192/255,0/255,192/255,192/255,192/255'
const partial = '62/223,62/223,62/223,62/223,62/223,62/223,63/223,63/223'
// Independent literal RGBA from fixed Win32 addalphablend.nas. These ordinary
// Blt rows are separate from the retained portable scalar blend reference.
export const additiveInput = [0,0,0,0, 32,16,8,128, 40,50,60,255, 70,80,90,255,
  80,8,0,0, 32,16,8,128, 40,50,60,255, 70,80,90,255]
const addEven = [16,32,64,73, 40,32,40,165, 40,50,60,255, 70,80,90,255,
  96,40,64,73, 40,32,40,165, 41,51,61,255, 71,81,91,255]
const addOdd = [16,32,64,73, 40,32,40,165, 41,51,61,255, 71,81,91,255,
  96,40,64,73, 40,32,40,165, 41,51,61,255, 71,81,91,255]
export const additiveRows = [
  { id: 'add-row-even', x: 0, face: 1, hold: false, opacity: 255, rgba: addEven },
  { id: 'add-row-odd', x: 1, face: 1, hold: false, opacity: 255, rgba: addOdd },
  { id: 'add-row-held', x: 0, face: 1, hold: true, opacity: 255,
    rgba: [16,32,64,73, 40,32,40,73, 41,51,61,73, 71,81,91,73, 96,40,64,73, 40,32,40,73, 41,51,61,73, 71,81,91,73] },
  { id: 'add-row-opacity', x: 0, face: 1, hold: false, opacity: 128,
    rgba: [16,32,64,73, 28,32,52,119, 28,41,62,165, 43,56,77,165, 56,36,64,73, 28,32,52,119, 28,41,62,165, 43,56,77,165] },
  { id: 'add-row-additive', x: 0, face: 4, hold: true, opacity: 255, rgba: addEven },
  // These two partial-opacity variants have no stock IA32 replacement.
  { id: 'add-row-held-opacity', x: 0, face: 1, hold: true, opacity: 128,
    rgba: [15,31,63,73, 27,31,51,73, 28,41,62,73, 43,56,77,73, 55,35,63,73, 27,31,51,73, 28,41,62,73, 43,56,77,73] },
  { id: 'add-row-additive-opacity', x: 0, face: 4, hold: false, opacity: 128,
    rgba: [15,31,63,73, 27,31,51,119, 28,41,62,164, 43,56,77,164, 55,35,63,73, 27,31,51,119, 28,41,62,164, 43,56,77,164] },
  { id: 'add-row-scene', x: 0, face: 1, hold: false, opacity: 255, rgba: addEven },
  { id: 'add-row-scene-cached', x: 1, face: 1, hold: false, opacity: 255, rgba: addOdd },
  { id: 'add-row-unit-stretch', x: 0, face: 1, hold: false, opacity: 255, rgba: addEven },
] as const
export const layerAlphaRows = [
  { id: 'alpha-row-opaque', expected: '192/255' },
  { id: 'alpha-row-binder', expected: '31/231' },
  { id: 'alpha-row-paired', expected: mixed },
  { id: 'alpha-row-offset', expected: odd },
  { id: 'alpha-row-crop-after-full', expected: '191/255|192/255|191/255' },
  { id: 'alpha-row-opacity', expected: partial },
  { id: 'alpha-row-opacity-offset', expected: '63/223,62/223,62/223,62/223,62/223,62/223,62/223,63/223' },
  { id: 'alpha-row-cached-crop', expected: '63/223,62/223,62/223,62/223,62/223,62/223,62/223,63/223' },
  { id: 'alpha-row-pile', expected: mixed },
  { id: 'alpha-row-operate', expected: partial },
  { id: 'alpha-row-unit-stretch', expected: mixed },
  // A half-opacity alpha subtree is blended into an opaque screenshot with
  // the native /256 kernel, then its exact RGB and mask survive BMP storage.
  { id: 'alpha-row-scene-bitmap', expected: '126/255,8257536/255|126/255,8257536/255|73' },
  { id: 'alpha-row-transparent-group', expected: '1056816/255,1056816/73' },
  { id: 'alpha-row-exposed-group', expected: '4194304,32768,32768|4194304,32768,16384|4194304,16384,16384' },
  ...additiveRows.map((row) => ({ id: row.id, expected: row.rgba.join(',') })),
] as const

export const layerAlphaSource = String.raw`
System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;
var rowWin=new Window(),rowRoot=new Layer(rowWin,null);
rowWin.add(rowRoot);rowRoot.setSize(16,1);rowRoot.setImageSize(16,1);
var rowDest=new Layer(rowWin,rowRoot);rowWin.add(rowDest);rowDest.setImageSize(16,1);
function layerAdditiveRun(id){
 var w=new Window(),result,failed=false,primary;
 try{
  var root=new Layer(w,null),source=new Layer(w,root),dest=new Layer(w,root);w.add(root);w.add(source);w.add(dest);
  root.setImageSize(16,1);root.setSize(16,1);root.holdAlpha=false;root.fillRect(0,0,16,1,0x49102040);
  source.type=ltAddAlpha;source.setImageSize(8,1);source.setSize(8,1);
  var input=[${additiveInput.join(',')}];
  for(var i=0;i<8;i++){var a=i*4;source.setMainPixel(i,0,(input[a]<<16)|(input[a+1]<<8)|input[a+2]);source.setMaskPixel(i,0,input[a+3]);}
  dest.setImageSize(16,1);dest.setSize(16,1);dest.face=dfAlpha;dest.fillRect(0,0,16,1,0x49102040);
  var x=id=="add-row-odd" || id=="add-row-scene-cached"?1:0,opa=id=="add-row-opacity" || id=="add-row-held-opacity" || id=="add-row-additive-opacity"?128:255;
  dest.face=id=="add-row-additive" || id=="add-row-additive-opacity"?dfAddAlpha:dfOpaque;
  dest.holdAlpha=id=="add-row-held" || id=="add-row-held-opacity" || id=="add-row-additive";
  if(id.substr(0,13)=="add-row-scene"){
   root.cached=id=="add-row-scene-cached";source.left=x;source.visible=true;dest.face=dfAlpha;dest.piledCopy(x,0,root,x,0,8,1);
  }else if(id=="add-row-unit-stretch")dest.operateStretch(0,0,8,1,source,0,0,8,1,omAddAlpha,255,stCubic);
  else dest.operateRect(x,0,source,0,0,8,1,omAddAlpha,opa);
  var values=[];for(var i=x;i<x+8;i++){
   var c=dest.getMainPixel(i,0);values.add((c>>16)&255);values.add((c>>8)&255);values.add(c&255);values.add(dest.getMaskPixel(i,0));
  }result=values.join(",");
 }catch(e){failed=true;primary=e;}
 try{invalidate w;}catch(e){if(!failed)throw e;Debug.message("additive-row-cleanup:"+e.message);}
 if(failed)throw primary;return result;
}
function firstRowPixel(){return ((rowDest.getMainPixel(0,0)>>16)&255)+"/"+rowDest.getMaskPixel(0,0);}
function groupColors(){
 rowDest.piledCopy(0,0,rowRoot,0,0,3,1);
 return rowDest.getMainPixel(0,0)+","+rowDest.getMainPixel(1,0)+","+rowDest.getMainPixel(2,0);
}
function layerAlphaGroup(id){
 var group=new Layer(rowWin,rowRoot),tile=new Layer(rowWin,group),other=new Layer(rowWin,group);
 var result,failure;
 try{
  rowRoot.face=dfAlpha;group.setSize(3,1);group.opacity=128;group.visible=true;
  tile.setSize(2,1);tile.visible=true;
  if(id=="alpha-row-transparent-group"){
   rowRoot.fillRect(0,0,3,1,0xff102030);rowRoot.setMaskPixel(1,0,73);
   group.hasImage=false;group.neutralColor=0xff00ff00;
   tile.type=ltPsNormal;tile.fillRect(0,0,2,1,0);
   groupColors();
   result=rowDest.getMainPixel(0,0)+"/"+rowDest.getMaskPixel(0,0)+","+rowDest.getMainPixel(1,0)+"/"+rowDest.getMaskPixel(1,0);
  }else{
   rowRoot.fillRect(0,0,3,1,0xff000000);
   group.type=ltOpaque;group.hasImage=false;group.neutralColor=0x00800000;
   tile.type=ltOpaque;tile.left=1;tile.fillRect(0,0,2,1,0xff008000);
   result=groupColors();
   other.type=ltOpaque;other.setSize(1,1);other.left=2;other.fillRect(0,0,1,1,0xff008000);other.visible=true;
   result+="|"+groupColors();group.cached=true;group.update();result+="|"+groupColors();
  }
 }catch(e){failure=e;}
 invalidate other;invalidate tile;invalidate group;
 if(failure!==void)throw failure;return result;
}
function layerAlphaSceneBitmap(){
 var win=new Window(),root=new Layer(win,null),fore=new Layer(win,root),child=new Layer(win,fore);
 var saved=new Layer(win,root),result,failure;
 win.add(root);win.add(fore);win.add(child);win.add(saved);
 try{
  root.setSize(8,4);root.fillRect(0,0,8,4,0xff000000);
  fore.setSize(8,4);fore.visible=true;fore.opacity=128;fore.fillRect(0,0,8,4,0xffff0000);
  child.setSize(4,4);child.visible=true;child.fillRect(0,0,4,4,0xff0000ff);
  saved.setImageSize(8,4);saved.piledCopy(0,0,root,0,0,8,4);
  result=saved.getMainPixel(2,2)+"/"+saved.getMaskPixel(2,2)+","+saved.getMainPixel(6,2)+"/"+saved.getMaskPixel(6,2);
  saved.saveLayerImage("savedata/alpha-scene.bmp","bmp24");saved.loadImages("savedata/alpha-scene.bmp");
  result+="|"+saved.getMainPixel(2,2)+"/"+saved.getMaskPixel(2,2)+","+saved.getMainPixel(6,2)+"/"+saved.getMaskPixel(6,2);
  saved.setMaskPixel(0,0,73);saved.saveLayerImage("savedata/alpha-scene-mask.bmp");saved.loadImages("savedata/alpha-scene-mask.bmp");
  result+="|"+saved.getMaskPixel(0,0);
 }catch(e){failure=e;}
 invalidate win;if(failure!==void)throw failure;return result;
}
function layerAlphaRun(id){
 if(id.substr(0,8)=="add-row-")return layerAdditiveRun(id);
 if(id=="alpha-row-scene-bitmap")return layerAlphaSceneBitmap();
 if(id=="alpha-row-transparent-group" || id=="alpha-row-exposed-group")return layerAlphaGroup(id);
 var binder=id=="alpha-row-binder",single=binder || id=="alpha-row-opaque";
 var cached=id=="alpha-row-cached-crop";
 var faded=cached || id=="alpha-row-opacity" || id=="alpha-row-opacity-offset" || id=="alpha-row-operate";
 var width=single?1:faded?8:5,x=cached || id=="alpha-row-offset" || id=="alpha-row-opacity-offset"?1:0;
 var holder=binder || cached?new Layer(rowWin,rowRoot):rowRoot;
 if(binder){holder.type=ltBinder;holder.setSize(16,1);holder.visible=true;holder.opacity=128;}
 if(cached){
  holder.type=ltOpaque;holder.setSize(16,1);holder.face=dfAlpha;
  holder.fillRect(0,0,16,1,0xff000000);holder.cached=true;holder.visible=true;
 }
 var tile=new Layer(rowWin,holder),result,failure;
 try{
  tile.setSize(width,1);tile.setImageSize(width,1);tile.left=x;tile.type=ltAlpha;tile.face=dfAlpha;
  var value=binder?0x40ff0000:faded?0x7fff0000:0xffc00000;
  tile.fillRect(0,0,width,1,value);
  if(!single && !faded)tile.setMaskPixel(1,0,0);
  tile.opacity=binder?128:faded?129:255;
  rowRoot.face=dfAlpha;rowRoot.fillRect(0,0,16,1,0xff000000);
  rowDest.face=dfAlpha;rowDest.fillRect(0,0,16,1,0xff000000);
  var direct=id=="alpha-row-pile" || id=="alpha-row-operate" || id=="alpha-row-unit-stretch";
  if(direct){
   rowDest.face=dfOpaque;rowDest.holdAlpha=false;
   if(id=="alpha-row-pile")rowDest.pileRect(x,0,tile,0,0,width,1,255);
   else if(id=="alpha-row-operate")rowDest.operateRect(x,0,tile,0,0,width,1,omAlpha,129);
   else rowDest.operateStretch(x,0,width,1,tile,0,0,width,1,omAlpha,255,stCubic);
  }else{
   tile.visible=true;
   if(cached)rowDest.piledCopy(x,0,rowRoot,x,0,width,1);
   else rowDest.piledCopy(0,0,rowRoot,0,0,16,1);
  }
  var values=[];for(var i=x;i<x+width;i++)values.add(((rowDest.getMainPixel(i,0)>>16)&255)+"/"+rowDest.getMaskPixel(i,0));
  result=values.join(",");
  if(id=="alpha-row-crop-after-full"){
   result=firstRowPixel();rowDest.piledCopy(0,0,rowRoot,0,0,1,1);
   result+="|"+firstRowPixel();rowDest.piledCopy(0,0,rowRoot,0,0,5,1);
   result+="|"+firstRowPixel();
  }
 }catch(e){failure=e;}
 invalidate tile;if(binder || cached)invalidate holder;
 if(failure!==void)throw failure;return result;
}
function layerAlphaClose(){invalidate rowWin;}
var addGameWindow,addGameActual,addGameReference,addGameSource,addGameNext,addGamePhase=0;
var addGameColumns=[
 [0x204060,0x204060,0x204060,0x204060,0x204060,0x204060,0x204060,0x204060],
 [0x204060,0x4040a0,0x802111,0x204060,0x4040a0,0x802111,0x204060,0x802111],
 [0x204060,0x204080,0x802313,0x204060,0x204080,0x802313,0x204060,0x802313],
 [0x204060,0x214062,0x503038,0x204060,0x214062,0x503038,0x204060,0x503038]
];
function layerAdditiveDraw(){
 addGameActual.fillRect(0,0,160,80,0xff204060);
 if(addGamePhase==1 || addGamePhase==2)for(var i=0;i<32;i++)addGameActual.operateRect(0,0,addGameSource,0,0,160,80,omAddAlpha,addGamePhase==1?255:128);
 if(addGamePhase==3){addGameSource.parent=addGameActual;addGameSource.visible=true;}
 for(var i=0;i<8;i++)addGameReference.fillRect(i*20,0,20,80,0xff000000|addGameColumns[addGamePhase][i]);
 addGameNext.fillRect(0,0,320,32,[0xff305070,0xff407040,0xff805030,0xff704080][addGamePhase]);
 addGameActual.update();addGameReference.update();addGameNext.update();
 Debug.message("additive-game:"+addGamePhase+":"+addGameActual.getMainPixel(0,0)+":"+addGameActual.getMaskPixel(0,0));
}
function layerAdditiveMenu(){
 global.addGamePhase=0;global.addGameWindow=new Window();addGameWindow.caption="Transparent glow stamps";addGameWindow.setInnerSize(320,112);
 var root=new Layer(addGameWindow,null);addGameWindow.add(root);root.setSize(320,112);root.holdAlpha=false;root.fillRect(0,0,320,112,0xff204060);
 global.addGameActual=new Layer(addGameWindow,root);addGameWindow.add(addGameActual);addGameActual.type=ltOpaque;addGameActual.holdAlpha=false;addGameActual.setSize(160,80);addGameActual.visible=true;
 global.addGameReference=new Layer(addGameWindow,root);addGameWindow.add(addGameReference);addGameReference.type=ltOpaque;addGameReference.holdAlpha=false;addGameReference.setPos(160,0,160,80);addGameReference.visible=true;
 global.addGameSource=new Layer(addGameWindow,root);addGameWindow.add(addGameSource);addGameSource.type=ltAddAlpha;addGameSource.setImageSize(160,80);addGameSource.setSize(160,80);
 var colors=[0,0x00010002,0x80401008,0,0x00010002,0x80401008,0,0x80401008];
 for(var i=0;i<8;i++)addGameSource.fillRect(i*20,0,20,80,colors[i]);
 global.addGameNext=new Layer(addGameWindow,root);addGameWindow.add(addGameNext);addGameNext.holdAlpha=false;addGameNext.setPos(0,80,320,32);addGameNext.visible=true;
 addGameNext.onClick=function(){if(global.addGamePhase<3){global.addGamePhase++;global.layerAdditiveDraw();}};
 global.layerAdditiveDraw();addGameWindow.visible=true;
}
`

export function additiveFrameMismatch(data: Uint8Array, width: number, height: number, phase: number): string | null {
  if (width !== 320 || height !== 112 || data.length !== width * height * 4) return 'Wrong glow frame dimensions'
  const columns = [
    [0x204060,0x204060,0x204060,0x204060,0x204060,0x204060,0x204060,0x204060],
    [0x204060,0x4040a0,0x802111,0x204060,0x4040a0,0x802111,0x204060,0x802111],
    [0x204060,0x204080,0x802313,0x204060,0x204080,0x802313,0x204060,0x802313],
    [0x204060,0x214062,0x503038,0x204060,0x214062,0x503038,0x204060,0x503038],
  ][phase], button = [0x305070,0x407040,0x805030,0x704080][phase]
  if (!columns || button === undefined) return 'Unknown glow frame phase'
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const color = y < 80 ? columns[Math.floor((x % 160) / 20)]! : button,
      expected = [color >>> 16, (color >>> 8) & 255, color & 255, 255], at = (y * width + x) * 4
    for (let c = 0; c < 4; c++) if (data[at + c] !== expected[c]) return `Glow pixel differs at ${x},${y},${c}: ${data[at + c]} != ${expected[c]}`
  }
  return null
}
