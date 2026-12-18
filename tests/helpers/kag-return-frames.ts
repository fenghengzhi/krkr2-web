/** Fresh return records are built by the running parser. The game keeps a
 * minimal script view for each caller and supplies the route as a live
 * macro argument. Both the stock engine and the Web VM run these controls. */
export const returnFiles = {
  'trip-station.ks': '*station\n@call storage=trip-hill.ks target=*hill\n@scene place=STATION\n',
  'trip-hill.ks': '*hill\n@call storage=trip-pier.ks target=*pier\n@scene place=HILL\n@return\n',
  'trip-pier.ks': '*pier\n@scene place=PIER\n@return\n*crossing\n@scene place=%destination ticket=%ticket\n@return\n',
}

export const tripResult = 'WEST|9007199254741029|2|HILL|1|STATION|0|1,0|1'
const bufferFlags = [0, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1]
export const returnExpected: Readonly<Record<string, string>> = {
  'return-frame-class': 's0,p0,s1,p1|1,1|2,0|' + tripResult,
  'return-frame-void': '1,1|' + tripResult,
  'return-frame-word': 's0,p0,s1,p1|1,1|2,0|' + tripResult,
  'return-frame-retry': 'stopped at pier|1|s0,p0,s1,p1|' + tripResult,
  'return-frame-ticket': tripResult,
  'return-frame-buffer': bufferFlags.map((flag, i) => flag + ':' + bufferFlags[bufferFlags.length - 1 - i]).join(','),
}

export const returnSource = String.raw`
var tripClosed=0;
class TripReader extends KAGParser {
 var returned=[];
 function TripReader(){super.KAGParser();ignoreCR=true;debugLevel=tkdlNone;}
 function onAfterReturn(){returned.add(callStackDepth);}
 // A game may override finalize without a call to a script base method.
 function finalize(){global.tripClosed++;}
}
class TripFrame {
 var parser,src,seen,bias,fail,offset,label,orgLineStr,lineBufferUsing,
     macroArgStackBase,macroArgStackDepth,ExcludeLevel,IfLevel,ExcludeLevelStack,IfLevelExecutedStack;
 function TripFrame(p,f,log,extra,stop){
  parser=p;src=f;seen=log;bias=extra;fail=stop;
  label=f.label;offset=f.offset+extra;orgLineStr=f.orgLineStr;lineBufferUsing=f.lineBufferUsing;
  macroArgStackBase=f.macroArgStackBase+extra;macroArgStackDepth=f.macroArgStackDepth+extra;
  ExcludeLevel=f.ExcludeLevel+extra;IfLevel=f.IfLevel+extra;
  ExcludeLevelStack=f.ExcludeLevelStack;IfLevelExecutedStack=f.IfLevelExecutedStack;
 }
 property storage {getter(){seen.add("s"+parser.callStackDepth);return src.storage;}}
 // There is deliberately no lineBuffer member on this class.
 property pos {getter(){
  seen.add("p"+parser.store().callStack.count);
  if(fail)throw new Exception("stopped at pier");
  return src.pos+bias;
 }}
 property unused {getter(){throw new Exception("Read unrelated return state");}}
}
class TripWriteOnlyFrame extends TripFrame {
 function TripWriteOnlyFrame(p,f,log,extra,stop){super.TripFrame(p,f,log,extra,stop);}
 property lineBuffer {setter(value){throw new Exception("Unexpected write to saved caller");}}
}
function tripTag(p){
 var t=p.getNextTag();
 if(t===void || t.tagname!="scene")throw new Exception("Expected trip scene");
 return t;
}
function tripStart(p){
 p.loadScenario("trip-station.ks");
 if(tripTag(p).place!="PIER" || p.callStackDepth!=2)throw new Exception("Missing callers");
 var d=p.store();d.curLabel="*crossing";
 d.macroArgs=[%[destination:"WEST",ticket:int("9007199254741029")]];
 d.macroArgStackBase=1;d.macroArgStackDepth=1;
 return d;
}
function tripRead(p){
 var t=tripTag(p),place=t.place,ticket=t.ticket;
 if(typeof ticket!="Integer")throw new Exception("Ticket type changed");
 var result=place+"|"+ticket+"|"+p.callStackDepth;
 result+="|"+tripTag(p).place+"|"+p.callStackDepth;
 result+="|"+tripTag(p).place+"|"+p.callStackDepth;
 return result+"|"+p.returned.join(",")+"|"+int(p.macroParams===null);
}
function tripRestore(p,d,seen,wide=false,stop=false){
 var n=wide?4294967296:0,f=d.callStack;
 d.callStack=[new TripFrame(p,f[0],seen,n,false),new TripWriteOnlyFrame(p,f[1],seen,n,stop)];
 if(wide){
  var frames=%[count:n+2],args=%[count:n+1];
  frames[0]=d.callStack[0];frames[1]=d.callStack[1];args[0]=d.macroArgs[0];
  d.callStack=frames;d.macroArgs=args;
 }
 d.macroArgStackBase+=n;d.macroArgStackDepth+=n;d.IfLevel+=n;d.ExcludeLevel+=n;
 p.restore(d);
}
function tripSave(p,path,binary=false){
 var seen=[];tripRestore(p,tripStart(p),seen,true);
 var saved=p.store();
 (Dictionary.saveStruct incontextof saved)(path,binary?"b":"");
 return seen.join(",");
}
function tripLoad(p,path){
 p.restore(Scripts.evalStorage(path));
 return tripRead(p);
}
function tripImport(path){
 var p=new TripReader(),result;
 try{result=tripLoad(p,path);}catch(e){invalidate p;throw e;}
 invalidate p;return result;
}
function returnFrameRun(id,p){
 var d,s,a,b,seen=[],result;
 if(id=="return-frame-ticket"){
  tripSave(p,"return-frame-ticket.tjs");p.clear();
  return tripLoad(p,"return-frame-ticket.tjs");
 }
 d=tripStart(p);
 if(id=="return-frame-buffer"){
  var values=[0,1,void,null,"0","1",-1,0.25,[],%[],4294967296];
  for(var i=0;i<values.count;i++){
   d.callStack[0].lineBufferUsing=values[i];
   d.callStack[1].lineBufferUsing=values[values.count-1-i];
   p.restore(d);s=p.store();
   seen.add(int(s.callStack[0].lineBufferUsing)+":"+int(s.callStack[1].lineBufferUsing));
  }
  return seen.join(",");
 }
 if(id=="return-frame-void"){
  delete d.callStack[0].lineBuffer;d.callStack[1].lineBuffer=void;
  p.restore(d);s=p.store();
  return int(s.callStack[0].lineBuffer==="")+","+int(s.callStack[1].lineBuffer==="")+"|"+tripRead(p);
 }
 if(id=="return-frame-retry"){
  var original=d.callStack;
  try{tripRestore(p,d,seen,false,true);return "unexpected return";}catch(e){result=e.message;}
  result+="|"+p.callStackDepth+"|"+seen.join(",");
  d.callStack=original;p.restore(d);
  return result+"|"+tripRead(p);
 }
 tripRestore(p,d,seen,id=="return-frame-word");
 s=p.store();a=s.callStack[0];b=s.callStack[1];
 result=seen.join(",")+"|"+int(a.lineBuffer=="@scene place=STATION")+","+int(b.lineBuffer=="@scene place=HILL");
 return result+"|"+a.offset+","+b.pos+"|"+tripRead(p);
}
function returnFrameObserve(id){
 var p=new TripReader(),result;
 try{result=returnFrameRun(id,p);}catch(e){invalidate p;throw e;}
 invalidate p;return result;
}
`

/** Only the child menu holds the reader. Each return requires a fresh input
 * after an event boundary, with the previous frame visible to the player. */
export const tripGame = returnSource + String.raw`
var tripWindow=new Window();tripWindow.caption="The westbound ticket";tripWindow.setInnerSize(372,136);
var tripBoard=new Layer(tripWindow,null);tripWindow.add(tripBoard);
tripBoard.setSize(372,136);tripBoard.type=ltOpaque;tripBoard.holdAlpha=false;tripBoard.visible=true;
var tripPath=Storages.isExistentStorage("stock-ticket.tjs")?"stock-ticket.tjs":System.dataPath+"journey.kdt";
var tripExists=Storages.isExistentStorage(tripPath);
var tripGroup=new MenuItem(null,"Journey"),tripState="ready";
function tripPaint(stage,title,subtitle){
 var b=tripBoard,names=["Pier","Hill","Station"];
 b.fillRect(0,0,372,136,0xff102636);
 b.font.height=19;b.drawText(20,10,title,0xfff0c8,255,true);
 b.font.height=14;b.drawText(20,39,subtitle,0xc7d9d4,255,true);
 b.fillRect(43,84,253,2,0xff62857f);
 for(var i=0;i<3;i++){
  var x=40+i*124;
  b.fillRect(x-4,77,16,16,i==stage?0xffffbe59:0xff49736e);
  b.drawText(x-12,103,names[i],i==stage?0xffbe59:0xc7d9d4,255,true);
 }
 tripWindow.update();Debug.message("journey-"+tripState);
}
class TicketAction extends TripReader {
 var step=0;
 function TicketAction(){super.TripReader();}
 function action(ev){
  var item=ev.target;
  if(!global.tripExists){
   var seen=tripSave(this,global.tripPath,false);
   global.tripState="saved|"+seen+"|"+callStackDepth;
   item.enabled=false;
   global.tripPaint(0,"Ticket saved","Reopen the game to leave the pier");
   return;
  }
  if(!step)restore(Scripts.evalStorage(global.tripPath));
  var tag=tripTag(this),place=tag.place;
  if(!step){
   if(typeof tag.ticket!="Integer")throw new Exception("Missing ticket");
   global.tripState=place+"|"+tag.ticket+"|"+callStackDepth;
   item.caption="Return to hill";
   global.tripPaint(0,"Westbound from the pier","Ticket  "+tag.ticket);
  }else if(step==1){
   global.tripState+="|"+place+"|"+callStackDepth;
   item.caption="Return to station";
   global.tripPaint(1,"On the hill","One chapter left");
  }else{
   global.tripState+="|"+place+"|"+callStackDepth+"|"+returned.join(",")+"|"+int(macroParams===null);
   item.enabled=false;
   global.tripPaint(2,"Home station","Journey complete");
  }
  step++;
 }
}
tripWindow.menu.add(tripGroup);
tripGroup.add(new MenuItem(new TicketAction(),tripExists?"Continue":"Save ticket"));
var closeTrip=new MenuItem(tripWindow,"Close chapter");tripWindow.menu.add(closeTrip);
closeTrip.onClick=function(){
 global.tripWindow.menu.remove(global.tripGroup);
 invalidate global.tripGroup;
 global.closeTrip.enabled=false;Debug.message("journey-closed");
};
tripWindow.visible=true;
tripPaint(-1,"The westbound ticket",tripExists?"Continue your journey":"Save your ticket at the pier");
`
