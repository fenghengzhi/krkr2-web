/** The original player and both Web kernels see exactly the same two
 * choices. Only the initial move and the timer driving each step differ. */
export const stationarySource = String.raw`
System.exitOnWindowClose=false;
var parkedWindow=new Window();parkedWindow.caption="Stationary menu";parkedWindow.setPos(42,56);
parkedWindow.setInnerSize(320,180);
var parkedRoot=new Layer(parkedWindow,null);parkedWindow.add(parkedRoot);
parkedRoot.type=ltOpaque;parkedRoot.setSize(320,180);parkedRoot.holdAlpha=false;
parkedRoot.fillRect(0,0,320,180,0xff102030);
var parkedCurrent="",parkedApproach=false,parkedRecording=false,parkedReject=false;
var parkedRows=[],parkedTicks=[];
function parkedRecord(value){
 global.parkedRows.add(value);
 global.parkedTicks.add(System.getTickCount());
}
class ParkedChoice extends Layer {
 function ParkedChoice(title,x,y,color){
  super.Layer(global.parkedWindow,global.parkedRoot);name=title;
  type=ltOpaque;holdAlpha=false;setPos(x,y,80,40);fillRect(0,0,80,40,color);visible=true;
 }
 function onHitTest(x,y,hit){super.onHitTest(x,y,hit && !(name=="card" && global.parkedReject));}
 function onMouseEnter(){
  global.parkedCurrent=name;
  if(global.parkedRecording)global.parkedRecord(name+"-enter");
 }
 function onMouseLeave(){
  global.parkedCurrent="";
  if(global.parkedRecording)global.parkedRecord(name+"-leave");
 }
 function onMouseMove(x,y,shift){
  if(global.parkedRecording)global.parkedRecord(name+"-move");
  else global.parkedApproach=name=="base" && x==20 && y==10;
 }
}
var parkedBase=new ParkedChoice("base",20,20,0xff204080),parkedCard=new ParkedChoice("card",180,80,0xffc06030);
parkedWindow.add(parkedBase);parkedWindow.add(parkedCard);
parkedWindow.onMouseMove=function(x,y,shift){if(global.parkedRecording)global.parkedRecord("window-move");};
parkedWindow.visible=true;
function parkedCover(){
 global.parkedRecording=true;
 global.parkedRecord("layout");
 global.parkedCard.left=20;global.parkedCard.top=20;global.parkedCard.width=76;global.parkedCard.height=36;
 global.parkedRecord("returned");
}
function parkedUncover(){
 global.parkedRecord("reject");
 global.parkedReject=true;
 global.parkedRecord("returned");
}
`

export const stationaryEvents = [
  'layout', 'returned', 'base-leave', 'card-enter',
  'reject', 'returned', 'card-leave', 'base-enter',
] as const
