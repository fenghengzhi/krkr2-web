/** Source-derived stock 2.32stable GraphicsLoaderIntf.cpp:1961–2013.
 * These ordinary loadImages rows await their first hosted SDK observations. */
const a = 0x305070, b = 0x80a040, c = 0xd06090
export const imageAdaptiveCases = [
  { id: 'adaptive-distinct-black', top: [0x304050, 0x102030, 0x506070], bottom: [0, 0x304050, 0],
    key: 0, masks: [255, 255, 255, 0, 255, 0] },
  { id: 'adaptive-carried-tail', top: [c, a, b, a, c, b, a, b, a, c], bottom: [a, b, c, 0, a, c, b, a, c, 0],
    key: c, masks: [0, 255, 255, 255, 0, 255, 255, 255, 255, 0, 255, 255, 0, 255, 255, 0, 255, 255, 0, 255] },
  { id: 'adaptive-sorted-tie', top: [b, a, b, a], bottom: [a, b, 0, c],
    key: a, masks: [255, 0, 255, 0, 0, 255, 255, 255] },
  { id: 'adaptive-final-run', top: [a, b, c, b, c, a, c], bottom: [c, a, b, 0, a, b, c],
    key: c, masks: [255, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 0] },
] as const
export const imageAdaptiveExpected = (row: typeof imageAdaptiveCases[number]) => row.masks.join(',') + '|1|1|1'

export const imageAdaptiveSource = String.raw`
function adaptiveMasks(layer){
 var values=[];for(var y=0;y<layer.imageHeight;y++)for(var x=0;x<layer.imageWidth;x++)values.add(layer.getMaskPixel(x,y));
 return values.join(",");
}
function imageAdaptiveObserve(id){
 var w=void,failed=false,primary,result;
 try{
  var top,bottom;
  ${imageAdaptiveCases.map((row, index) => `${index ? 'else ' : ''}if(id==${JSON.stringify(row.id)}){top=${JSON.stringify(row.top)};bottom=${JSON.stringify(row.bottom)};}`).join('\n')}
  else throw new Exception("Unknown adaptive image case");
  w=new Window();var root=new Layer(w,null);w.add(root);
  var source=new Layer(w,root),loaded=new Layer(w,root),copy=new Layer(w,root);
  w.add(source);w.add(loaded);w.add(copy);source.setImageSize(top.count,2);
  for(var y=0;y<2;y++)for(var x=0;x<top.count;x++){
   source.setMainPixel(x,y,y?bottom[x]:top[x]);source.setMaskPixel(x,y,(x*37+y*91)&255);
  }
  var name=System.dataPath+id+".bmp",saved=System.dataPath+id+"-saved.bmp";
  source.saveLayerImage(name);loaded.loadImages(name,clAdapt);
  var masks=adaptiveMasks(loaded),rgb=true;
  for(var y=0;y<2;y++)for(var x=0;x<top.count;x++)if(loaded.getMainPixel(x,y)!=(y?bottom[x]:top[x]))rgb=false;
  loaded.setMaskPixel(0,0,123);loaded.loadImages(name,clAdapt);
  var cached=adaptiveMasks(loaded)==masks;
  loaded.saveLayerImage(saved);copy.loadImages(saved,clNone);
  result=masks+"|"+int(rgb)+"|"+int(cached)+"|"+int(adaptiveMasks(copy)==masks);
 }catch(error){failed=true;primary=error;}
 try{if(w!==void && isvalid w)invalidate w;}catch(error){if(failed)Debug.message("adaptive-cleanup:"+error.message);else throw error;}
 if(failed)throw primary;return result;
}
var adaptiveWindow,adaptiveRoot,adaptivePortrait,adaptiveReference,adaptiveButton,adaptivePhase=0;
function adaptiveGameDraw(){
 var colors=[0xd06090,0x305070,0x80a040,0x305070,0xd06090,0x80a040,0x305070,0x80a040,0x305070,0xd06090];
 var background=adaptivePhase==2?0x203040:0x102030;
 adaptiveRoot.fillRect(0,0,220,100,0xff000000+background);
 if(adaptivePhase==0)adaptivePortrait.loadImages(System.dataPath+"adaptive-portrait.bmp",clAdapt);
 else if(adaptivePhase==1){
  adaptivePortrait.loadImages(System.dataPath+"adaptive-masked.bmp",clAdapt);
  adaptivePortrait.saveLayerImage(System.dataPath+"adaptive-reloaded.bmp");
 }else adaptivePortrait.loadImages(System.dataPath+"adaptive-reloaded.bmp",clNone);
 adaptivePortrait.setSize(100,60);
 for(var x=0;x<10;x++){
  var transparent=adaptivePhase==0?colors[x]==0xd06090:x>=5;
  adaptiveReference.fillRect(x*10,0,10,60,0xff000000+(transparent?background:colors[x]));
 }
 adaptiveButton.fillRect(0,0,220,30,0xff406080+adaptivePhase*0x101010);
 adaptiveWindow.update();Debug.message("adaptive-game:"+adaptivePhase+":"+adaptivePortrait.getMaskPixel(5,20)+":"+adaptivePortrait.getMaskPixel(95,20));
}
function adaptiveGameOpen(){
 adaptiveWindow=new Window();adaptiveWindow.caption="Adaptive portrait";adaptiveWindow.setInnerSize(220,100);
 adaptiveRoot=new Layer(adaptiveWindow,null);adaptiveWindow.add(adaptiveRoot);adaptiveRoot.setSize(220,100);
 adaptiveRoot.type=ltOpaque;adaptiveRoot.holdAlpha=false;
 var source=new Layer(adaptiveWindow,adaptiveRoot);adaptiveWindow.add(source);source.setImageSize(100,60);source.setSize(100,60);source.holdAlpha=false;
 var colors=[0xd06090,0x305070,0x80a040,0x305070,0xd06090,0x80a040,0x305070,0x80a040,0x305070,0xd06090];
 for(var x=0;x<10;x++)source.fillRect(x*10,0,10,60,0xff000000+colors[x]);
 source.saveLayerImage(System.dataPath+"adaptive-portrait.bmp");source.saveLayerImage(System.dataPath+"adaptive-masked.bmp");
 source.fillRect(0,0,50,60,0xffffffff);source.fillRect(50,0,50,60,0xff000000);
 source.saveLayerImage(System.dataPath+"adaptive-masked_m.bmp");
 adaptivePortrait=new Layer(adaptiveWindow,adaptiveRoot);adaptiveWindow.add(adaptivePortrait);adaptivePortrait.setSize(100,60);adaptivePortrait.visible=true;
 adaptiveReference=new Layer(adaptiveWindow,adaptiveRoot);adaptiveWindow.add(adaptiveReference);adaptiveReference.type=ltOpaque;
 adaptiveReference.holdAlpha=false;adaptiveReference.setPos(120,0,100,60);adaptiveReference.visible=true;
 adaptiveButton=new Layer(adaptiveWindow,adaptiveRoot);adaptiveWindow.add(adaptiveButton);adaptiveButton.holdAlpha=false;
 adaptiveButton.setPos(0,70,220,30);adaptiveButton.visible=true;
 adaptiveButton.onClick=function(){if(global.adaptivePhase<2){global.adaptivePhase++;global.adaptiveGameDraw();}};
 adaptiveWindow.visible=true;adaptiveGameDraw();
}
`

/** Independent literal portrait/companion-mask expectations, not key selection. */
export function imageAdaptiveFrame(phase: number): Uint8Array {
  const output = new Uint8Array(220 * 100 * 4), background = phase === 2 ? 0x203040 : 0x102030,
    columns = [c, a, b, a, c, b, a, b, a, c]
  for (let y = 0; y < 100; y++) for (let x = 0; x < 220; x++) {
    let color = y >= 70 ? 0x406080 + phase * 0x101010 : background
    const local = x < 100 ? x : x >= 120 ? x - 120 : undefined
    if (y < 60 && local !== undefined) {
      const col = Math.floor(local / 10), transparent = phase === 0 ? columns[col] === c : col >= 5
      color = transparent ? background : columns[col]!
    }
    output.set([(color >>> 16) & 255, (color >>> 8) & 255, color & 255, 255], (y * 220 + x) * 4)
  }
  return output
}
