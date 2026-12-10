/** WindowFormUnit.cpp 1779–1798/1824–1860 and LayerManager.cpp 337–355:
 * Click/DblClick get LastMouseDownX/Y; MouseUp gets the release coordinates.
 * The owned SDK control confirms DblClick precedes the second MouseDown and
 * keeps the first press for both equal and adjacent samples. */
export const mouseClickOriginSource = String.raw`
var clickWindow=new Window();clickWindow.caption="Drag choice";
clickWindow.setInnerSize(320,180);clickWindow.visible=true;
var clickRoot=new Layer(clickWindow,null);clickRoot.setSize(320,180);clickRoot.type=ltOpaque;
clickRoot.holdAlpha=false;clickRoot.fillRect(0,0,320,180,0xff101820);
var clickTrace=[],clickChoice="none",clickRound=0,clickTraceClosed=true,clickDownShift=0,clickLayerDownShift=0;
function clickRecord(name,x,y){clickTrace.add(name+":"+x+","+y);}
function clickBegin(){if(global.clickTraceClosed){global.clickTrace.clear();global.clickTraceClosed=false;}}
class DragChoice extends Layer {
 var label;
 function DragChoice(w,parent,name,x,color){
  super.Layer(w,parent);label=name;holdAlpha=false;type=ltOpaque;
  setPos(x,0,160,140);fillRect(0,0,160,140,color);visible=true;
 }
 function onMouseDown(x,y,button,shift){global.clickRecord(label+"-down",x,y);global.clickLayerDownShift=shift;
  global.Debug.message("drag-down:"+global.clickRound+":"+global.clickDownShift+"|"+shift);}
 function onClick(x,y){
  global.clickRecord(label+"-click",x,y);global.clickChoice=label;
  global.clickRoot.fillRect(0,140,320,40,label=="left"?0xff207040:0xff704020);
 }
 function onDoubleClick(x,y){
  global.clickRecord(label+"-double",x,y);global.clickChoice=label;
  global.clickRoot.fillRect(0,140,320,40,label=="left"?0xff207040:0xff704020);
  global.Debug.message("drag-double:"+global.clickRound+":"+label+":"+x+","+y);
 }
 function onMouseUp(x,y,button,shift){
  global.clickRecord(label+"-up",x,y);global.clickRound++;
  global.clickWindow.update();
  global.Debug.message("drag-choice:"+global.clickRound+":"+global.clickChoice+":"+global.clickTrace.join("|"));
  global.clickTraceClosed=true;
 }
}
var clickLeft=new DragChoice(clickWindow,clickRoot,"left",0,0xff204060),
    clickRight=new DragChoice(clickWindow,clickRoot,"right",160,0xff604020);
clickWindow.onMouseDown=function(x,y,button,shift){global.clickBegin();global.clickRecord("window-down",x,y);global.clickDownShift=shift;};
clickWindow.onClick=function(x,y){global.clickRecord("window-click",x,y);};
clickWindow.onDoubleClick=function(x,y){global.clickBegin();global.clickRecord("window-double",x,y);};
clickWindow.onMouseUp=function(x,y,button,shift){global.clickRecord("window-up",x,y);};
clickWindow.update();Debug.message("drag-choice-ready");
`

export const mouseClickOriginExpected = [
  'window-down:40,30|left-down:40,30|window-click:40,30|left-click:40,30|window-up:240,90|left-up:240,90',
  'window-down:240,30|right-down:80,30|window-click:240,30|right-click:80,30|window-up:40,90|right-up:-120,90',
] as const

export const mouseDoubleOriginExpected = [
  'window-down:40,30|left-down:40,30|window-double:40,30|left-double:40,30|window-up:240,90|left-up:240,90',
  'window-down:240,30|right-down:80,30|window-double:240,30|right-double:80,30|window-up:40,90|right-up:-120,90',
] as const

export const mouseAdjacentDoubleOriginExpected = [
  'window-double:40,30|left-double:40,30|window-down:41,31|left-down:41,31|window-up:240,90|left-up:240,90',
  'window-double:240,30|right-double:80,30|window-down:241,31|right-down:81,31|window-up:40,90|right-up:-120,90',
] as const

export const mouseNativeDoubleOriginExpected = [
  'window-double:40,30|left-double:40,30|window-down:40,30|left-down:40,30|window-up:240,90|left-up:240,90',
  'window-double:240,30|right-double:80,30|window-down:240,30|right-down:80,30|window-up:40,90|right-up:-120,90',
] as const
