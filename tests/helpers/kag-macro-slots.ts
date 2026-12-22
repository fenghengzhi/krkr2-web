/** Authored controls shared by the original 2.32r2 SDK and actual Web TJS.
 * KAGParser.cpp: Push/Pop/ClearMacroArgs 1200–1244, assign 404–432,
 * Store 510–525 and Restore 730–779. Expectations are independent literals. */
export const kagMacroSlotFiles = {
  'slots-station.ks': '*station\n[macro name=journey][gate actor=%actor][call storage=slots-pier.ks target=*pier][receipt actor=%actor][endmacro][journey actor=North][done]\n',
  'slots-pier.ks': '*pier\n[macro name=ferry][board actor=%actor][call storage=slots-hotel.ks target=*hotel][ashore actor=%actor][endmacro][ferry actor=South][return]\n',
  'slots-hotel.ks': '*hotel\n[desk actor=%actor][return]\n',
  'slots-morning.ks': '*morning\n[if exp=true][wake][breakfast][endif][done]\n',
  'slots-flat.ks': '*entry\n[macro name=slot][emit actor=%actor][endmacro]\\\n[slot actor=A][slot actor=B][done]\\\n',
  'slots-b.ks': '[slot actor=B][done]\\\n',
  'slots-nested.ks': '*entry\n[macro name=inner][emit actor=%actor][endmacro]\\\n[macro name=outer][enter actor=%actor][inner actor=one][inner actor=two][leave actor=%actor][endmacro]\\\n[outer actor=A][outer actor=B][done]\\\n',
  'slots-call.ks': '*entry\n[macro name=scene][call storage=slots-chapter.ks target=*chapter][endmacro]\\\n[scene actor=A][scene actor=B][done]\\\n',
  'slots-chapter.ks': '*chapter\n[emit actor=%actor][return]\\\n',
  'slots-caller.ks': '*entry\n[macro name=visit][call storage=slots-chapter.ks target=*chapter][resumed actor=%actor][endmacro]\\\n[visit actor=A][done]\\\n',
}

export const kagMacroSlotExpected: Readonly<Record<string, string>> = {
  'slots-clear-outer': 'A:2::*hotel,B:2::*hotel|0|1|1|0',
  'slots-clear-popped': 'A:2::*hotel:South|0|1|1|0',
  'slots-clear-drop': 'A:2::*hotel,B:0::*hotel|0|1|1|0',
  'slots-clear-cache': 'A:0::*hotel:none,B:0::*hotel|0|1|1|0',
  'slots-clear-retained': 'B:2::*hotel|North|B:2::*hotel,A:0::*hotel:none|0|1|1|0',
  'slots-clear-reopen': 'A:2::*hotel,B:2:slots-morning.ks:*morning|0|1|1|breakfast|done|0',
  'slots-clear-copy': 'A:2:slots-hotel.ks:*hotel:South|0|A|B',
  'slots-clear-restore': 'A:2:slots-hotel.ks:*hotel:none,B:2:slots-hotel.ks:*hotel|0|1|wake',
  'slots-clear-bookmark': 'South|B:2::*hotel|0|1|South|South|North|done|0|1',
  'slots-reuse': 'A|B|1|1|1|B',
  'slots-nested': 'A|one|two|1|1|A|B|1|one|1|1',
  'slots-reset': '1|B|1|1|A|1|A|retained|1',
  'slots-store-active': '1|1|A|0|0|1|A',
  'slots-assign': '1|1|A|copy|2|1|1|1|A|B|1|1',
  'slots-bookmark': 'A|B|A|1|A|1|1|B|1|1',
  'slots-self-assign': '1|0|0|1|A',
  'slots-resume-caller': 'A|1|1|B|1|0|1|A|1|1|C|1|0|1',
}

export const kagMacroSlotSource = String.raw`
class MacroSlotParser extends KAGParser {
  function MacroSlotParser(){super.KAGParser();debugLevel=tkdlNone;}
}
function kagSlotNext(p,name){
  var t=p.getNextTag();
  if(t===void || t.tagname!=name)throw new Exception("Expected macro-slot tag "+name);
  return t;
}
function kagSlotFinish(p){
  for(var i=0;i<40;i++){
    var t=p.getNextTag();
    if(t===void)throw new Exception("Missing macro-slot end tag");
    if(t.tagname=="done")return;
  }
  throw new Exception("Macro-slot control exceeded tag budget");
}
function kagSlotReturnToCaller(p,newActor){
  var first=p.macroParams,result=p.callStackDepth;
  p.popMacroArgs();result+="|"+int(p.macroParams===null);
  first.actor=newActor;result+="|"+kagSlotNext(p,"resumed").actor+"|"+int(p.macroParams===first)+"|"+p.callStackDepth;
  kagSlotFinish(p);return result+"|"+int(p.macroParams===null);
}
var slotClearReader=void,slotClearEvents=[];
class SlotTicket {
  var role,action;
  function SlotTicket(key,operation){role=key;action=operation;}
  function finalize(){
    var p=global.slotClearReader;
    if(p===void || !(isvalid p))return;
    var row=[role,p.callStackDepth,p.curStorage,p.curLabel];
    if(action=="peek")row.add(p.macroParams===null?"none":p.macroParams.actor);
    global.slotClearEvents.add(row.join(":"));
    if(action=="drop")p.clearCallStack();
    if(action=="reopen"){
      p.loadScenario("slots-morning.ks");
      global.kagSlotNext(p,"wake");
    }
  }
}
function slotPinTicket(p,key,action=""){
  p.macroParams.ticket=new SlotTicket(key,action);
}
function slotCheckIn(p,id=""){
  var kept=void,action="";
  // Reading a live inner slot can leave a temporary reference in the
  // observer. Measure its release independently from those reads.
  var readInner=id=="slots-clear-popped" || id=="slots-clear-copy";
  if(readInner || id=="slots-clear-cache" || id=="slots-clear-restore" || id=="slots-clear-retained")action="peek";
  if(id=="slots-clear-drop")action="drop";
  if(id=="slots-clear-reopen")action="reopen";
  p.loadScenario("slots-station.ks");kagSlotNext(p,"gate");
  if(id!="")slotPinTicket(p,"A",action);
  if(id=="slots-clear-retained")kept=p.macroParams;
  kagSlotNext(p,"board");
  if(id!="" && !readInner)slotPinTicket(p,"B");
  if(kagSlotNext(p,"desk").actor!="South" || p.callStackDepth!=2)throw new Exception("Wrong check-in");
  return kept;
}
function slotClearRead(p,data){
  global.slotClearReader=p;global.slotClearEvents=[];
  p.restore(data);var rows=[kagSlotNext(p,"desk").actor];
  slotPinTicket(p,"B");System.doCompact(clIdle);
  if(slotClearEvents.count)throw new Exception("Ticket released before checkout");
  p.clear();rows.add(slotClearEvents.join(","));rows.add(p.callStackDepth);rows.add(int(p.macroParams===null));
  p.restore(data);
  rows.add(kagSlotNext(p,"desk").actor);rows.add(kagSlotNext(p,"ashore").actor);
  rows.add(kagSlotNext(p,"receipt").actor);rows.add(p.getNextTag().tagname);
  rows.add(p.callStackDepth);rows.add(int(p.macroParams===null));
  global.slotClearReader=void;return rows.join("|");
}
function slotClearImport(path){
  var p=new MacroSlotParser(),result;
  try{result=slotClearRead(p,Scripts.evalStorage(path));}
  catch(e){global.slotClearReader=void;invalidate p;throw e;}
  invalidate p;return result;
}
function slotClearRun(id,p,q){
  if(id=="slots-clear-bookmark"){
    slotCheckIn(p);var data=p.store();
    (Dictionary.saveStruct incontextof data)("slots-clear-bookmark.tjs");
    return slotClearRead(q,Scripts.evalStorage("slots-clear-bookmark.tjs"));
  }
  global.slotClearReader=p;global.slotClearEvents=[];
  var kept=slotCheckIn(p,id);
  if(id=="slots-clear-popped"){p.popMacroArgs();p.popMacroArgs();}
  if(id=="slots-clear-cache")p.clearCallStack();
  System.doCompact(clIdle);
  if(slotClearEvents.count)throw new Exception("A hidden parameter slot lost its ticket");
  if(id=="slots-clear-copy"){
    q.loadScenario("slots-flat.ks");kagSlotNext(q,"emit");p.assign(q);
    return [slotClearEvents.join(","),p.callStackDepth,p.macroParams.actor,kagSlotNext(p,"emit").actor].join("|");
  }
  if(id=="slots-clear-restore"){
    p.restore(%[macroArgs:[],macroArgStackDepth:0,callStack:[],storageName:"slots-morning.ks",curLabel:"*morning"]);
    return [slotClearEvents.join(","),p.callStackDepth,int(p.macroParams===null),p.getNextTag().tagname].join("|");
  }
  p.clear();
  var prefix="";
  if(kept!==void){
    prefix=slotClearEvents.join(",")+"|"+kept.actor+"|";
    delete kept.ticket;System.doCompact(clIdle);
  }
  var rows=[slotClearEvents.join(","),p.callStackDepth,int(p.macroParams===null)];
  if(id=="slots-clear-reopen"){
    rows.add(p.store().IfLevel);rows.add(p.getNextTag().tagname);rows.add(p.getNextTag().tagname);
  }else rows.add(int(p.getNextTag()===void));
  rows.add(p.store().IfLevel);return prefix+rows.join("|");
}
function kagMacroSlotRun(id,p,q){
  if(id.indexOf("slots-clear-")==0)return slotClearRun(id,p,q);
  var first,second,outer,inner,d,s,result;
  switch(id){
    case "slots-reuse":
      p.loadScenario("slots-flat.ks");result=kagSlotNext(p,"emit").actor;
      first=p.macroParams;first.extra="temporary";
      result+="|"+kagSlotNext(p,"emit").actor+"|"+int(first===p.macroParams)+"|"+int(first.extra===void);
      kagSlotFinish(p);return result+"|"+int(p.macroParams===null)+"|"+first.actor;
    case "slots-nested":
      p.loadScenario("slots-nested.ks");result=kagSlotNext(p,"enter").actor;outer=p.macroParams;
      result+="|"+kagSlotNext(p,"emit").actor;inner=p.macroParams;
      result+="|"+kagSlotNext(p,"emit").actor+"|"+int(inner===p.macroParams)+"|"+int(inner!==outer);
      result+="|"+kagSlotNext(p,"leave").actor;
      if(p.macroParams!==outer)throw new Exception("Nested macro did not return to its outer slot");
      result+="|"+kagSlotNext(p,"enter").actor+"|"+int(outer===p.macroParams);
      result+="|"+kagSlotNext(p,"emit").actor+"|"+int(inner===p.macroParams);
      kagSlotFinish(p);return result+"|"+int(p.macroParams===null);
    case "slots-reset":
      p.loadScenario("slots-flat.ks");kagSlotNext(p,"emit");first=p.macroParams;
      p.popMacroArgs();result=int(p.macroParams===null);
      p.loadScenario("slots-b.ks");result+="|"+kagSlotNext(p,"emit").actor+"|"+int(first===p.macroParams);
      p.clearCallStack();result+="|"+int(p.macroParams===null);
      p.loadScenario("slots-flat.ks");result+="|"+kagSlotNext(p,"emit").actor+"|"+int(first===p.macroParams);
      first.actor="retained";p.clear();p.loadScenario("slots-flat.ks");
      result+="|"+kagSlotNext(p,"emit").actor+"|"+first.actor+"|"+int(first!==p.macroParams);
      return result;
    case "slots-store-active":
      p.loadScenario("slots-nested.ks");kagSlotNext(p,"enter");
      kagSlotNext(p,"emit");kagSlotNext(p,"emit");kagSlotNext(p,"leave");
      d=p.store();result=d.macroArgs.count+"|"+d.macroArgStackDepth+"|"+d.macroArgs[0].actor;
      kagSlotFinish(p);s=p.store();result+="|"+s.macroArgs.count+"|"+s.macroArgStackDepth;
      q.assign(p);return result+"|"+int(q.macroParams===null)+"|"+d.macroArgs[0].actor;
    case "slots-assign":
      // Both parsers have a live slot before assignment. Only the destination
      // slot is replaced; contained objects retain native shallow identity.
      p.loadScenario("slots-flat.ks");kagSlotNext(p,"emit");first=p.macroParams;first.shared=%[value:1];
      q.loadScenario("slots-flat.ks");kagSlotNext(q,"emit");second=q.macroParams;second.actor="old-copy";
      q.assign(p);result=int(q.macroParams!==first)+"|"+int(q.macroParams.shared===first.shared);
      q.macroParams.actor="copy";q.macroParams.shared.value=2;
      result+="|"+first.actor+"|"+q.macroParams.actor+"|"+first.shared.value+"|"+int(second.actor=="old-copy");
      q.clear();result+="|"+int(q.macroParams===null)+"|"+int(first===p.macroParams)+"|"+first.actor;
      result+="|"+kagSlotNext(p,"emit").actor+"|"+int(first===p.macroParams)+"|"+int(first.shared===void);
      return result;
    case "slots-bookmark":
      p.loadScenario("slots-call.ks");result=kagSlotNext(p,"emit").actor;first=p.macroParams;
      d=p.store();(Dictionary.saveStruct incontextof d)("slot-bookmark.tjs");
      result+="|"+kagSlotNext(p,"emit").actor+"|"+d.macroArgs[0].actor+"|"+int(first===p.macroParams);
      p.restore(Scripts.evalStorage("slot-bookmark.tjs"));
      result+="|"+kagSlotNext(p,"emit").actor+"|"+int(first!==p.macroParams)+"|"+p.callStackDepth;
      result+="|"+kagSlotNext(p,"emit").actor+"|"+int(first!==p.macroParams);
      kagSlotFinish(p);return result+"|"+int(p.macroParams===null);
    case "slots-resume-caller":
      p.loadScenario("slots-caller.ks");result=kagSlotNext(p,"emit").actor;d=p.store();
      (Dictionary.saveStruct incontextof d)("slot-caller.tjs");result+="|"+kagSlotReturnToCaller(p,"B");
      q.restore(Scripts.evalStorage("slot-caller.tjs"));
      return result+"|"+kagSlotNext(q,"emit").actor+"|"+kagSlotReturnToCaller(q,"C");
    case "slots-self-assign":
      // Native operator= clears MacroArgs before reading ref's depth. Do not
      // continue the now-unbalanced expansion; clear safely after observing.
      p.loadScenario("slots-flat.ks");kagSlotNext(p,"emit");first=p.macroParams;p.assign(p);d=p.store();
      result=int(p.macroParams===null)+"|"+d.macroArgStackDepth+"|"+d.macroArgs.count+"|"+int(isvalid first)+"|"+first.actor;
      p.clear();return result;
  }
  throw new Exception("Unknown macro-slot control");
}
function kagMacroSlotRetire(p,q){
  global.slotClearReader=void;
  var errors=[];
  try{if(p!==void && isvalid p)invalidate p;}catch(e){errors.add(e.message);}
  try{if(q!==void && isvalid q)invalidate q;}catch(e){errors.add(e.message);}
  return errors;
}
function kagMacroSlotObserve(id){
  var p=void,q=void,result,cleanup;
  try{p=new MacroSlotParser();q=new MacroSlotParser();result=kagMacroSlotRun(id,p,q);}
  catch(error){
    cleanup=kagMacroSlotRetire(p,q);
    if(cleanup.count)throw new Exception(error.message+" | KAG macro-slot cleanup: "+cleanup.join(" | "));
    throw error;
  }
  cleanup=kagMacroSlotRetire(p,q);
  if(cleanup.count)throw new Exception("KAG macro-slot cleanup: "+cleanup.join(" | "));
  return result;
}
`
