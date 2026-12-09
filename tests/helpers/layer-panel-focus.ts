/** An ordinary options panel returns keyboard navigation to Continue when it
 * is hidden or disabled. The focused child deliberately has a different Tab
 * destination, so querying the child cannot accidentally pass this scenario. */
export const layerPanelFocusGame = String.raw`
System.exitOnWindowClose=false;
var panelMode=0,panelChapter=0,panelWrong=0,panelSearches=[];
var panelWindow,panelRoot,panelContinue,panelOpen,panelOptions,panelBody,panelField;
var panelOtherWindow,panelOtherRoot,panelOtherField;
function panelFocusState(){return [global.panelMode,global.panelChapter,
 global.panelWindow.focusedLayer===null?"none":global.panelWindow.focusedLayer.name,
 int(global.panelOptions.visible),int(global.panelOptions.enabled),int(global.panelOtherField.focused),
 global.panelSearches.join(","),global.panelWrong].join("|");}
class PanelGameButton extends Layer {
 var label;
 function PanelGameButton(w,p,n,text,x,y,width,height){super.Layer(w,p);name=n;label=text;
  setPos(x,y,width,height);type=ltOpaque;holdAlpha=false;focusable=true;visible=true;paintButton();}
 function paintButton(){fillRect(0,0,width,height,focused?0xff207040:0xff405060);drawText(8,10,label,0xffffff);}
 function onFocus(previous,direction){paintButton();}
 function onBlur(next){paintButton();}
 function onClick(x,y){focus();global.panelActivate(name);}
 function onKeyDown(key,shift,process=true){
  if(key==13 && !(shift&7)){global.panelActivate(name);return;}
  if(key==27 && name=="field"){global.panelClose();return;}
  super.onKeyDown(key,shift,process);
 }
 function onSearchNextFocusable(layer){
  if(name=="field"){global.panelSearches.add("field");super.onSearchNextFocusable(global.panelOpen);}
  else super.onSearchNextFocusable(layer);
 }
}
class PanelGameOptions extends Layer {
 function PanelGameOptions(w,p){super.Layer(w,p);name="options";setPos(0,64,320,96);type=ltOpaque;holdAlpha=false;
  fillRect(0,0,320,96,0xff203860);visible=false;}
 function onSearchNextFocusable(layer){global.panelSearches.add("panel");super.onSearchNextFocusable(global.panelContinue);}
}
function panelClose(){
 if(global.panelMode==0)global.panelOptions.visible=false;else global.panelOptions.enabled=false;
 Debug.message("panel-closed:"+global.panelFocusState());
}
function panelActivate(name){
 if(name=="open"){
  global.panelOptions.enabled=true;global.panelOptions.visible=true;global.panelField.focus();
  Debug.message("panel-open:"+global.panelFocusState());
 }else if(name=="continue"){
  global.panelChapter++;global.panelMode=1;
  global.panelContinue.label="Chapter "+global.panelChapter;global.panelContinue.paintButton();
  Debug.message("panel-chapter:"+global.panelFocusState());
 }else if(name=="field")global.panelClose();
 else{global.panelWrong++;Debug.message("panel-wrong:"+name);}
}
panelWindow=new Window();panelWindow.caption="Options return";panelWindow.setInnerSize(320,160);panelWindow.visible=true;
panelRoot=new Layer(panelWindow,null);panelWindow.add(panelRoot);panelRoot.type=ltOpaque;panelRoot.holdAlpha=false;panelRoot.setSize(320,160);panelRoot.fillRect(0,0,320,160,0xff182838);
panelContinue=new PanelGameButton(panelWindow,panelRoot,"continue","Continue",0,0,144,48);
panelOpen=new PanelGameButton(panelWindow,panelRoot,"open","Options",160,0,144,48);
panelOptions=new PanelGameOptions(panelWindow,panelRoot);panelBody=new Layer(panelWindow,panelOptions);
panelBody.setPos(8,8,304,80);panelBody.visible=true;
panelField=new PanelGameButton(panelWindow,panelBody,"field","Escape / close",8,8,224,48);
panelWindow.add(panelContinue);panelWindow.add(panelOpen);panelWindow.add(panelOptions);panelWindow.add(panelBody);panelWindow.add(panelField);
panelOtherWindow=new Window();panelOtherWindow.caption="Focus companion";panelOtherWindow.setPos(420,0);panelOtherWindow.setInnerSize(160,64);
panelOtherRoot=new Layer(panelOtherWindow,null);panelOtherWindow.add(panelOtherRoot);panelOtherRoot.type=ltOpaque;panelOtherRoot.setSize(160,64);
panelOtherField=new PanelGameButton(panelOtherWindow,panelOtherRoot,"other","Companion",0,0,160,64);
panelOtherWindow.add(panelOtherField);panelOtherWindow.visible=true;panelOtherField.focus();panelContinue.focus();
`
