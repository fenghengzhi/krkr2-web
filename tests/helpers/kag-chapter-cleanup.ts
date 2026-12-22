import { kagMacroSlotFiles, kagMacroSlotSource } from './kag-macro-slots.ts'

// The conductor reads the same two nested calls as the Windows SDK. Only
// the visible choice screens and the game's tag handlers are Web fixtures.
export const chapterFiles = {
  'slots-station.ks': kagMacroSlotFiles['slots-station.ks'],
  'slots-pier.ks': kagMacroSlotFiles['slots-pier.ks'],
  'slots-hotel.ks': kagMacroSlotFiles['slots-hotel.ks'],
  'first.ks': `*menu
[cm][hr][nowait]STATION[endnowait][travelmark phase=menu]
[r][link target=*reserve]Check in[endlink] / [link target=*resume]Load trip[endlink]
[s]
*reserve
[jump storage=slots-station.ks target=*station]
*resume
[travelresume][travelmiss]
`,
  'lobby.ks': `*lobby
[cm][hr][nowait]HOTEL [emb exp=f.traveller][endnowait][travelmark phase=lobby]
[r][link target=*checkout]Check out[endlink]
[s]
*checkout
[travelclear][travelmiss]
`,
  'counter.ks': `*counter
[cm][hr][nowait]RECEIPT [emb exp=f.connections][endnowait][travelmark phase=counter]
[r][link target=*resume]Load trip[endlink]
[s]
*resume
[travelresume][travelmiss]
`,
  'arrival.ks': `*home
[cm][hr][nowait]HOME [emb exp=f.traveller][endnowait][travelmark phase=home]
[s]
`,
}

export const chapterSource = kagMacroSlotSource + String.raw`
var travelReader=kag.conductor,travelFile=System.dataPath+"itinerary.kdt";
var travelLog=[],travelPhase="",travelText="",travelLoading=false;
function travelStamp(tag,who){
 var p=global.travelReader;
 if(p!==global.kag.conductor)throw new Exception("Conductor replaced");
 global.travelLog.add(tag+":"+who+":"+p.callStackDepth);
}
kag.tagHandlers.gate=function(elm){global.travelStamp("gate",elm.actor);return 0;};
kag.tagHandlers.board=function(elm){global.travelStamp("board",elm.actor);return 0;};
kag.tagHandlers.desk=function(elm){
 global.travelStamp("desk",elm.actor);
 if(global.travelLoading)return 0;
 f.traveller=elm.actor;
 var p=global.travelReader,d=p.store();
 (Dictionary.saveStruct incontextof d)(global.travelFile);
 p.loadScenario("lobby.ks");return 0;
};
function travelCheckTicket(p){
 if(p.macroParams.actor!="South" || p.callStackDepth!=2)throw new Exception("Ticket missing at checkout");
 global.slotPinTicket(p,"B");
}
kag.tagHandlers.travelclear=function(elm){
 var p=global.travelReader;
 global.slotClearReader=p;global.slotClearEvents=[];
 global.travelCheckTicket(p);System.doCompact(clIdle);
 if(global.slotClearEvents.count)throw new Exception("Ticket expired before checkout");
 p.clear();global.slotClearReader=void;
 if(global.slotClearEvents.count!=1 || p.macroParams!==null || p.callStackDepth!=0)
  throw new Exception("Incomplete checkout");
 f.connections=int(global.slotClearEvents[0].split(":")[1]);
 global.travelStamp("clear",f.connections);
 p.loadScenario("counter.ks");return 0;
};
kag.tagHandlers.travelresume=function(elm){
 global.travelLoading=true;global.travelLog=[];
 global.travelReader.restore(Scripts.evalStorage(global.travelFile));return 0;
};
kag.tagHandlers.ashore=function(elm){global.travelStamp("ashore",elm.actor);return 0;};
kag.tagHandlers.receipt=function(elm){global.travelStamp("receipt",elm.actor);f.traveller=elm.actor;return 0;};
kag.tagHandlers.done=function(elm){
 global.travelStamp("done",int(global.travelReader.macroParams===null));
 global.travelReader.loadScenario("arrival.ks");return 0;
};
kag.tagHandlers.travelmiss=function(elm){throw new Exception("Continued an abandoned itinerary");};
kag.tagHandlers.travelmark=function(elm){
 global.travelPhase=elm.phase;global.travelText=global.kag.historyLayer.currentLine;return 0;
};
function travelState(){
 var p=global.travelReader;
 return [global.travelPhase,global.travelText,p.curStorage,p.curLabel,p.callStackDepth,
  global.kag.current.numLinks,p.status,global.travelLog.join(",")].join("|");
}
function travelStored(){
 var d=Scripts.evalStorage(global.travelFile);
 return [d.storageName,d.curLabel,d.callStack.count,d.macroArgs.count,
  d.callStack[0].storage,d.macroArgs[0].actor,d.callStack[1].storage,d.macroArgs[1].actor].join("|");
}
Debug.message("itinerary-ready");
`
