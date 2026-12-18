/** The ship can leave only after the signal script runs. Each jump saves
 * before the first command at the target. A second reader resumes the call. */
export const lanternStates = [
  'PIER|*board|0|0|0|0',
  'BOARD|*signal|1|1|0|0',
  'LIGHT|*board|0|1|1|0',
  'BOARD|*signal|1|2|1|0',
  'LIGHT|*board|0|2|2|0',
]
const program = String.raw`
var lanternReader,lanternSlot=System.dataPath+"lantern.kdt",lanternPlace="",lanternSignal=false,
 lanternOnTime=false,lanternVisits=0,lanternReturns=0,lanternNested=0,lanternResume=false;
class LanternReader extends KAGParser {
 function LanternReader(){super.KAGParser();ignoreCR=true;}
 function onAfterReturn(){
  if(callStackDepth!=0 || !global.lanternOnTime)throw new Exception("Missed the tide");
  global.lanternReturns++;
 }
}
function lanternLog(line){
 var msg=line.substr(9),p=global.lanternReader;
 if(msg.indexOf("lamp:")==0)global.lanternNested++;
 if(msg=="light.ks : jumped to : *signal"){
  Scripts.execStorage("lamp.tjs");
  if(!global.lanternResume){
   var mark=p.store();
   (Dictionary.saveStruct incontextof mark)(global.lanternSlot);
  }
 }
 if(msg=="tide.ks : returned to : *board line offset 3"){
  global.lanternOnTime=p.callStackDepth==1 && p.curLine==3 && p.curLineStr=="@if exp=lanternOnTime";
  global.lanternSignal=false;
 }
}
function lanternState(){
 var p=global.lanternReader;
 return [lanternPlace,p.curLabel,p.callStackDepth,lanternVisits,lanternReturns,lanternNested].join("|");
}
function lanternStep(resume=false){
 if(resume || global.lanternReader===void){
  if(global.lanternReader!==void)invalidate global.lanternReader;
  global.lanternSignal=false;global.lanternOnTime=false;global.lanternResume=resume;
  global.lanternReader=new LanternReader();
  if(resume)global.lanternReader.restore(Scripts.evalStorage(global.lanternSlot));
  else global.lanternReader.loadScenario("tide.ks");
 }
 var t=global.lanternReader.getNextTag();
 if(t===void || t.tagname!="scene")throw new Exception("Missing story page");
 global.lanternPlace=t.place;
 return lanternState();
}
function lanternSaved(){
 var d=Scripts.evalStorage(global.lanternSlot),f=d.callStack[0];
 return [d.storageName,d.curLabel,d.curLine,d.curPos,d.callStack.count,f.storage,f.label,f.offset].join("|");
}
Debug.addLoggingHandler(lanternLog);
`
const screen = String.raw`
var lanternWindow=new Window();lanternWindow.caption="Last ferry";lanternWindow.setInnerSize(320,112);
var pier=new Layer(lanternWindow,null),lanternPage=0;
lanternWindow.add(pier);pier.setSize(320,112);pier.type=ltOpaque;pier.holdAlpha=false;pier.visible=true;
pier.font.face="sans-serif";pier.font.height=19;
function lanternDraw(){
 var page=global.lanternPage,b=global.pier,state=lanternStep(page==3);
 var color=lanternPlace=="PIER"?0xff193659:lanternPlace=="BOARD"?0xff215c49:0xff865325;
 b.fillRect(0,0,320,112,color);
 b.drawText(16,15,"LAST FERRY  /  "+global.lanternPlace,0xfff4dd,255,true);
 b.drawText(16,64,page==2?"Restore ticket":page==4?"Arrived":"Continue",0xffffff,255,true);
 global.lanternWindow.update();global.lanternPage++;
 Debug.message("ferry-"+page+"-"+state);
}
pier.onClick=function(x,y){if(global.lanternPage<5)global.lanternDraw();};
lanternWindow.visible=true;lanternDraw();
`
export const lanternTicket = 'light.ks|*signal|0|0|1|tide.ks|*board|3'

export function lanternFiles(binary: boolean, draw = false) {
  return {
    'startup.tjs': binary
      ? 'Scripts.compileStorage("ferry.tjs","savedata/ferry.cjs",false,true,false);Scripts.execStorage("savedata/ferry.cjs");'
      : 'Scripts.execStorage("ferry.tjs");',
    'ferry.tjs': program + (draw ? screen : ''),
    'lamp.tjs': 'global.lanternSignal=true;global.lanternVisits++;Debug.message("lamp:"+global.lanternVisits);',
    'tide.ks': '*board\n@scene place=PIER\n@call storage=light.ks target=*signal\n@if exp=lanternOnTime\n' +
      '@scene place=LIGHT\n@else\n@scene place=MISSED\n@endif\n',
    'light.ks': '*signal\n@if exp=lanternSignal\n@scene place=BOARD\n@else\n@scene place=WAIT\n@endif\n@return\n',
  }
}
