/** Use an installed outline face on Windows. Font edges vary by machine,
 * so observe the mask's quantization and unchanged character metrics. */
export const glyphMethodSource = String.raw`
function glyphProfile(layer,letter,height,aa){
 layer.font.face="Arial";layer.font.height=height;
 layer.fillRect(0,0,36,36,0);
 var before=layer.font.getTextWidth(letter);
 layer.drawText(3,2,letter,0xffffff,255,aa);
 var solid=false,partial=false,fine=false,invalid=false;
 for(var y=0;y<36;y++)for(var x=0;x<36;x++){
  var level=layer.getMaskPixel(x,y);
  if(level==255)solid=true;
  else if(level){
   partial=true;
   if(level%16)fine=true;
   if(level%4)invalid=true;
  }
 }
 if(!solid || invalid || before!=layer.font.getTextWidth(letter))return "invalid";
 return !partial?"mono":fine?"res8":"res4";
}
function glyphMethodReport(){
 var window=new Window(),root=new Layer(window,null),letter=new Layer(window,root);
 window.add(root);window.add(letter);root.setSize(36,36);letter.setSize(36,36);
 letter.type=ltAlpha;letter.holdAlpha=false;
 var method=System.getArgument("-aamethod"),first=glyphProfile(letter,"V",23,true);
 System.setArgument("-aamethod",method=="res4"?"res8":"res4");
 var second=glyphProfile(letter,"W",27,true),mono=glyphProfile(letter,"V",23,false);
 invalidate window;
 return [method,first,second,mono].join("|");
}
`

export const resampledTitle = String.raw`
var titleWindow=new Window();titleWindow.caption="Chapter lettering";
titleWindow.setInnerSize(400,256);titleWindow.visible=true;
var titleLayer=new Layer(titleWindow,null);titleWindow.add(titleLayer);
titleLayer.type=ltOpaque;titleLayer.setSize(400,256);titleLayer.visible=true;
var originalMethod=System.getArgument("-aamethod"),factor=originalMethod=="res8"?8:4,titleStep=0;
function paintLetter(){
 titleLayer.holdAlpha=false;titleLayer.fillRect(0,0,400,256,0xff000000);
 titleLayer.holdAlpha=true;
 var font=titleLayer.font,letter=titleStep?"A":"V";
 font.face=titleStep?"narrow.ttf":"serif";font.faceIsFileName=!!titleStep;
 font.height=23;
 var advance=font.getTextWidth(letter+" ");
 titleLayer.drawText(12,16,letter+" "+letter,0xffffff,255,true);
 titleLayer.drawText(12,64,letter,0xffffff,255,false);
 font.height=23*factor;
 titleLayer.drawText(152,20,letter,0xffffff,255,false);
 font.height=23;
 Debug.message("lettering:"+[titleStep,originalMethod,advance,font.getTextWidth(letter+" ")].join("|"));
}
titleLayer.onClick=function(x,y){
 if(global.titleStep)return;
 global.titleStep=1;
 global.System.setArgument("-aamethod",global.factor==4?"res8":"res4");
 global.System.doCompact(clMinimize);
 global.paintLetter();
};
paintLetter();
`
