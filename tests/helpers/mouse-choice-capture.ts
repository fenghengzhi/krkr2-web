/** Original LayerManager.cpp PrimaryClick, PrimaryMouseUp and BlurTree.
 * Each choice alters its *parent* between Click and MouseUp. The third
 * explicitly releases capture. The fourth press hits the exposed story. */
export const captureChoices = [
  { x: 56, choice: 'hide', up: 'hide', color: [32, 112, 64, 255] },
  { x: 160, choice: 'disable', up: 'disable', color: [48, 80, 144, 255] },
  { x: 264, choice: 'release', up: 'story', color: [144, 80, 32, 255] },
  { x: 56, choice: 'story', up: 'story', color: [144, 80, 32, 255] },
] as const

export function captureChoiceEvents({ x, choice, up }: typeof captureChoices[number]): string[] {
  const point = (role: string) => role === 'story' ? `${x}|26` : '44|17'
  return [
    `window|down|${x}|136|0|8`, `${choice}|down|${point(choice)}|0|8`,
    `window|click|${x}|136|-1|0`, `${choice}|click|${point(choice)}|-1|0`,
    `window|up|${x}|136|0|0`, `${up}|up|${point(up)}|0|0`,
  ]
}

// Both the stock SDK and the browser run these same controls, using their
// own mouseRecord function. No synthetic event calls are made from TJS.
export const captureChoiceSource = String.raw`
class StoryChoice extends Layer {
 function StoryChoice(w,p,title,x,y,sx,sy,color){
  super.Layer(w,p);name=title;setPos(x,y,sx,sy);type=ltOpaque;holdAlpha=false;
  fillRect(0,0,sx,sy,color);visible=true;
 }
 function onMouseDown(x,y,button,shift){global.mouseRecord(name,"down",x,y,button,shift);}
 function onClick(x,y){
  global.mouseRecord(name,"click",x,y);
  if(name=="story")return;
  if(name=="release")releaseCapture();
  if(name=="disable")parent.enabled=false;else parent.visible=false;
 }
 function onMouseUp(x,y,button,shift){global.mouseRecord(name,"up",x,y,button,shift);}
}
function installStoryChoices(w,rootLayer){
 var under=new StoryChoice(w,rootLayer,"story",0,110,320,70,0xff302018);w.add(under);
 var names=["hide","disable","release"];
 for(var i=0;i<3;i++){
  var panel=new Layer(w,rootLayer);w.add(panel);
  panel.setPos(8+104*i,114,96,44);panel.visible=true;
  var button=new StoryChoice(w,panel,names[i],4,5,88,34,0xff406080);w.add(button);
 }
}
`

export const captureChoiceGame = String.raw`
var choiceWindow=new Window();choiceWindow.caption="Choice release";choiceWindow.setInnerSize(320,180);
var choiceRoot=new Layer(choiceWindow,null);choiceWindow.add(choiceRoot);choiceRoot.setSize(320,180);
choiceRoot.holdAlpha=false;choiceRoot.fillRect(0,0,320,180,0xff101820);
var choiceLog=[],choiceReceipts=0;
function mouseRecord(role,kind,x,y,button=-1,shift=0){
 if(role=="window" && kind=="down")global.choiceLog.clear();
 global.choiceLog.add([role,kind,x,y,button,shift].join("|"));
 if(role!="window" && kind=="up"){
  var color=role=="hide"?0xff207040:role=="disable"?0xff305090:0xff905020;
  global.choiceRoot.fillRect(global.choiceReceipts*80,0,80,80,color);
  global.choiceReceipts++;global.choiceWindow.update();
  global.Debug.message("choice-released:"+global.choiceReceipts+":"+global.choiceLog.join(","));
 }
}
${captureChoiceSource}
installStoryChoices(choiceWindow,choiceRoot);
choiceWindow.onMouseDown=function(x,y,button,shift){global.mouseRecord("window","down",x,y,button,shift);};
choiceWindow.onClick=function(x,y){global.mouseRecord("window","click",x,y);};
choiceWindow.onMouseUp=function(x,y,button,shift){global.mouseRecord("window","up",x,y,button,shift);};
choiceWindow.visible=true;choiceWindow.update();
`
