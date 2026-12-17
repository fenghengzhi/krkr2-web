/** Fixed 2.32stable LayerIntf ColorRect (3725–3764) delegates dfOpaque to
 * LayerBitmapIntf FillColor (462–503): negative opacity clamps to zero after
 * the original zero early return. The dfOpaque, erase and rejected negative
 * results were recorded on stock 2.32r2 in run 45892325627. */
const originalPixels = `${0x204060},17,${0x6080a0},128,${0xa06020},240`
export const layerColorOpacityCases = [
  { id: 'color-opaque-negative', expected: Array(6).fill(`${0x204060},17,${0x5f7f9f},128,${0xa06020},240|1`).join(';') },
  { id: 'color-opaque-ramp', expected: [originalPixels,
    `${0x204060},17,${0x2f3f4f},128,${0xa06020},240`,
    `${0x204060},17,0,128,${0xa06020},240`,
    `${0x204060},17,0,128,${0xa06020},240`].join(';') },
  { id: 'color-alpha-erase', expected: `${0x204060},17,${0x6080a0},63,${0xa06020},240|1` },
  { id: 'color-mask-modified', expected: [0, 1, 1, 1, 128]
    .map((mask) => `${0x204060},17,${0x6080a0},${mask},${0xa06020},240|1`).join(';') },
  { id: 'color-addalpha-negative', expected: `1|${originalPixels}|0` },
  // Positive rows are derived from pinned 2.32 IA32/colorfill.nas: _d uses
  // TVPNegativeMulTable (/255), _a adjusts opa += opa>>7 before its products.
  // These positive rows await their first SDK observation.
  { id: 'color-alpha-positive', expected: `${0xff0000},128,${0xff5555},192,${0xff7f7f},255|1` },
  { id: 'color-alpha-repeat', expected: `${0x204060},100,${0x204060},164,${0x204060},228|1` },
  { id: 'color-addalpha-positive', expected: `${0x800000},129,${0x902030},193,${0xff7f7f},255;${0x800000},229,${0x902030},255,${0xff7f7f},255|1` },
  // 2.32stable LayerBitmapImpl.cpp:2053-2100,2461-2470,2496-2542.
  // A clip in the gap intersects neither ink box nor its shadow.
  { id: 'color-opaque-spaced-label', expected: '0|255|1|255|0' },
] as const
const fadeTrace = `96:${0x3b4f63},${0x633b13};32:${0x536f8b},${0x8b531b};-32:${0x5f7f9f},${0x9f5f1f}`
export const layerColorOpacityStates = [
  '0|CHAPTER ONE|',
  '1|CHAPTER RESTORED|' + fadeTrace,
  '2|CHAPTER TWO|' + fadeTrace,
] as const
export const layerColorOpacitySource = String.raw`
function colorOpacityPixels(layer){
 var values=[];for(var x=0;x<3;x++){values.add(layer.getMainPixel(x,0));values.add(layer.getMaskPixel(x,0));}
 return values.join(",");
}
function colorOpacityReset(layer){
 layer.setClip();layer.face=dfAlpha;
 var colors=[0x204060,0x6080a0,0xa06020],masks=[17,128,240];
 for(var x=0;x<3;x++){layer.setMainPixel(x,0,colors[x]);layer.setMaskPixel(x,0,masks[x]);}
 layer.setClip(1,0,1,1);layer.imageModified=false;
}
function colorOpacitySpacedLabel(layer){
 layer.type=ltOpaque;layer.face=dfOpaque;layer.holdAlpha=false;layer.setClip();
 layer.fillRect(0,0,320,60,0xff000000);
 layer.font.face="Arial";layer.font.height=32;
 var x=8+layer.font.getTextWidth("A  ");
 layer.setClip(x-1,23,3,3);layer.imageModified=false;
 layer.drawText(8,8,"A    V",0xffffff,128,true,255,0x404040,1,1,1);
 var clipped=int(layer.imageModified),mask=layer.getMaskPixel(x,24);
 layer.setClip();layer.imageModified=false;
 layer.drawText(8,8,"A    V",0xffffff,128,true,255,0x404040,1,1,1);
 return [x,[clipped,mask,int(layer.imageModified),layer.getMaskPixel(x,24),layer.getMainPixel(x,24)].join("|")];
}
function layerColorOpacityObserve(id){
 var w=void,failed=false,primary,result;
 try{
  w=new Window();var root=new Layer(w,null);w.add(root);
  var layer=new Layer(w,root);w.add(layer);layer.setImageSize(3,1);layer.setSize(3,1);
  var rows=[];
  if(id=="color-opaque-spaced-label"){
   layer.setImageSize(320,60);layer.setSize(320,60);
   result=colorOpacitySpacedLabel(layer)[1];
  }else if(id=="color-opaque-negative"){
   var opacities=[-1,-255,-300];
   for(var hold=0;hold<2;hold++)for(var i=0;i<opacities.count;i++){
    colorOpacityReset(layer);layer.type=ltOpaque;layer.face=dfAuto;layer.holdAlpha=hold;
    // Setting type can reset the clip; establish the actual drawing area last.
    layer.setClip(1,0,1,1);layer.imageModified=false;
    layer.colorRect(0,0,3,1,0,opacities[i]);
    rows.add(colorOpacityPixels(layer)+"|"+int(layer.imageModified));
   }
   result=rows.join(";");
  }else if(id=="color-opaque-ramp"){
   var opacities=[0,128,255,300];
   for(var i=0;i<opacities.count;i++){
    colorOpacityReset(layer);layer.face=dfOpaque;
    layer.colorRect(0,0,3,1,0,opacities[i]);rows.add(colorOpacityPixels(layer));
   }
   result=rows.join(";");
  }else if(id=="color-alpha-erase"){
   colorOpacityReset(layer);layer.face=dfAlpha;layer.colorRect(0,0,3,1,0,-128);
   result=colorOpacityPixels(layer)+"|"+int(layer.imageModified);
  }else if(id=="color-mask-modified"){
   colorOpacityReset(layer);layer.face=dfMask;
   // A zero low byte writes 0 to a clean layer, then 1 once modified.
   layer.colorRect(0,0,3,1,0x120000,255);rows.add(colorOpacityPixels(layer)+"|"+int(layer.imageModified));
   layer.colorRect(0,0,3,1,0,-128);rows.add(colorOpacityPixels(layer)+"|"+int(layer.imageModified));
   layer.imageModified=false;
   layer.colorRect(0,0,3,1,128,0);rows.add(colorOpacityPixels(layer)+"|"+int(layer.imageModified));
   layer.colorRect(0,0,3,1,255,255);rows.add(colorOpacityPixels(layer)+"|"+int(layer.imageModified));
   layer.fillRect(0,0,3,1,128);rows.add(colorOpacityPixels(layer)+"|"+int(layer.imageModified));
   result=rows.join(";");
  }else if(id=="color-addalpha-negative"){
   colorOpacityReset(layer);layer.face=dfAddAlpha;var rejected=false;
   try{layer.colorRect(0,0,3,1,0,-1);}catch(error){rejected=true;}
   result=int(rejected)+"|"+colorOpacityPixels(layer)+"|"+int(layer.imageModified);
  }else if(id=="color-alpha-positive" || id=="color-alpha-repeat"){
   layer.setClip();layer.face=dfAlpha;
   var repeat=id=="color-alpha-repeat",masks=repeat?[0,64,128]:[0,128,255];
   for(var x=0;x<3;x++){layer.setMainPixel(x,0,repeat?0x204060:0xffffff);layer.setMaskPixel(x,0,masks[x]);}
   layer.imageModified=false;
   for(var i=0;i<(repeat?100:1);i++)layer.colorRect(0,0,3,1,repeat?0x204060:0xff0000,repeat?1:128);
   result=colorOpacityPixels(layer)+"|"+int(layer.imageModified);
  }else if(id=="color-addalpha-positive"){
   layer.setClip();layer.face=dfAddAlpha;
   var colors=[0,0x204060,0xffffff],masks=[0,128,255];
   for(var x=0;x<3;x++){layer.setMainPixel(x,0,colors[x]);layer.setMaskPixel(x,0,masks[x]);}
   layer.imageModified=false;layer.colorRect(0,0,3,1,0xff0000,128);rows.add(colorOpacityPixels(layer));
   for(var i=0;i<100;i++)layer.colorRect(0,0,3,1,0,1);
   rows.add(colorOpacityPixels(layer)+"|"+int(layer.imageModified));result=rows.join(";");
  }else throw new Exception("Unknown color opacity case");
 }catch(error){failed=true;primary=error;}
 try{if(w!==void && isvalid w)invalidate w;}catch(error){if(failed)Debug.message("color-opacity-cleanup:"+error.message);else throw error;}
 if(failed)throw primary;return result;
}
var colorOpacityWindow,colorOpacityRoot,colorOpacityScene,colorOpacityButton,colorOpacityVeil;
var colorOpacityPhase=0,colorOpacityStory="",colorOpacityTrace=[];
function colorOpacityState(){return global.colorOpacityPhase+"|"+global.colorOpacityStory+"|"+global.colorOpacityTrace.join(";");}
function colorOpacityPicture(){
 var colors=global.colorOpacityPhase==2?[0xff287848,0xff784828]:[0xff6080a0,0xffa06020];
 global.colorOpacityScene.fillRect(0,0,160,100,colors[0]);
 global.colorOpacityScene.fillRect(160,0,160,100,colors[1]);
}
function colorOpacityButtonDraw(){
 var layer=global.colorOpacityButton,phase=global.colorOpacityPhase;
 layer.holdAlpha=false;
 layer.fillRect(0,0,320,60,phase==2?0xff206040:0xff204060);
 // The filled button is a fully clickable rectangle. Keep its mask while
 // drawing the label; transparent/antialiased glyph pixels are not hit holes.
 layer.holdAlpha=true;
 layer.drawText(12,16,phase==0?"Restore chapter":phase==1?"Continue":"Chapter two",0xffffff);
 layer.holdAlpha=false;
}
function colorOpacityNext(){
 if(global.colorOpacityPhase==0){
  var opacities=[96,32,-32];
  for(var i=0;i<opacities.count;i++){
   global.colorOpacityPicture();global.colorOpacityScene.colorRect(0,0,320,100,0,opacities[i]);
   global.colorOpacityTrace.add(opacities[i]+":"+global.colorOpacityScene.getMainPixel(40,30)+","+global.colorOpacityScene.getMainPixel(200,30));
  }
  global.colorOpacityPhase=1;global.colorOpacityStory="CHAPTER RESTORED";
 }else if(global.colorOpacityPhase==1){
  global.colorOpacityPhase=2;global.colorOpacityStory="CHAPTER TWO";global.colorOpacityPicture();
 }else throw new Exception("Chapter route already complete");
 global.colorOpacityButtonDraw();global.colorOpacityWindow.update();
 var result=global.colorOpacityState();Debug.message("color-opacity:"+result);return result;
}
function colorOpacityMenu(){
 global.colorOpacityPhase=0;global.colorOpacityStory="CHAPTER ONE";global.colorOpacityTrace=[];
 global.colorOpacityWindow=new Window();colorOpacityWindow.caption="Chapter fade";colorOpacityWindow.setInnerSize(320,160);
 global.colorOpacityRoot=new Layer(colorOpacityWindow,null);colorOpacityWindow.add(colorOpacityRoot);
 colorOpacityRoot.type=ltOpaque;colorOpacityRoot.holdAlpha=false;colorOpacityRoot.setSize(320,160);colorOpacityRoot.fillRect(0,0,320,160,0xff102030);
 global.colorOpacityScene=new Layer(colorOpacityWindow,colorOpacityRoot);colorOpacityWindow.add(colorOpacityScene);
 colorOpacityScene.type=ltOpaque;colorOpacityScene.holdAlpha=false;colorOpacityScene.setSize(320,100);colorOpacityScene.visible=true;
 global.colorOpacityButton=new Layer(colorOpacityWindow,colorOpacityRoot);colorOpacityWindow.add(colorOpacityButton);
 colorOpacityButton.type=ltOpaque;colorOpacityButton.holdAlpha=false;colorOpacityButton.setPos(0,100,320,60);colorOpacityButton.visible=true;
 colorOpacityButton.font.height=20;colorOpacityButton.onClick=function(x,y){global.colorOpacityNext();};
 // A decorative layer above Continue uses colorRect on its mask. The stock
 // result is 1, below a child layer's default hit threshold of 16.
 global.colorOpacityVeil=new Layer(colorOpacityWindow,colorOpacityRoot);colorOpacityWindow.add(colorOpacityVeil);
 colorOpacityVeil.setImageSize(320,60);colorOpacityVeil.setPos(0,100,320,60);colorOpacityVeil.face=dfMask;
 colorOpacityVeil.colorRect(0,0,320,60,255,255);colorOpacityVeil.visible=true;
 colorOpacityPicture();colorOpacityScene.colorRect(0,0,320,100,0,128);colorOpacityButtonDraw();
 colorOpacityWindow.visible=true;colorOpacityWindow.update();
 var result=colorOpacityState();Debug.message("color-opacity-ready:"+result);return result;
}
// Leave the mask writable. Pick a black pixel between two strokes of a
// single O so the click is inside the actual glyph box on each host font.
function colorOpacityLetterButton(){
 var layer=global.colorOpacityButton;
 layer.holdAlpha=false;layer.fillRect(0,0,320,60,0xff000000);
 layer.font.height=32;layer.drawText(8,4,"O",0xffffff,255,false);
 global.colorOpacityWindow.update();
 layer.onClick=function(x,y){global.colorOpacityStory="LETTER SELECTED";Debug.message("chapter-letter-click:"+x+","+y);};
 for(var y=4;y<56;y++){
  var stroke=false,hole=-1;
  for(var x=8;x<56;x++){
   var rgb=layer.getMainPixel(x,y);
   if(rgb==0xffffff){
    if(hole>=0){
     Debug.message("chapter-letter-hole:"+hole+","+y+","+x);
     return [layer.getMaskPixel(hole,y),layer.getMaskPixel(x,y),
      int(global.colorOpacityRoot.getLayerAt(hole,100+y)===layer)].join("|");
    }
    stroke=true;
   }else if(stroke && rgb==0 && hole<0)hole=x;
  }
 }
 throw new Exception("Could not locate an interior pixel of the O button");
}
function colorOpacitySpaceButton(){
 var layer=global.colorOpacityButton,row=colorOpacitySpacedLabel(layer),x=row[0];
 layer.onClick=function(x,y){global.colorOpacityStory="SPACED LABEL SELECTED";Debug.message("chapter-space-click:"+x+","+y);};
 global.colorOpacityWindow.update();
 Debug.message("chapter-space-target:"+x);
 return row[1]+"|"+int(global.colorOpacityRoot.getLayerAt(x,124)===layer);
}
`

/** Every pixel of the scene, independent of the platform's button font. */
export function layerColorOpacityFrame(phase: number): Uint8Array {
  const colors = phase === 0 ? [0x2f3f4f, 0x4f2f0f] : phase === 1 ? [0x5f7f9f, 0x9f5f1f] : [0x287848, 0x784828],
    data = new Uint8Array(320 * 100 * 4)
  for (let y = 0; y < 100; y++) for (let x = 0; x < 320; x++) {
    const color = colors[x < 160 ? 0 : 1]!
    data.set([color >>> 16, color >>> 8 & 255, color & 255, 255], (y * 320 + x) * 4)
  }
  return data
}
