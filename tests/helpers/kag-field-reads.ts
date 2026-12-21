/** Shared, hand-authored observations for the stock 2.32r2 interpreter and
 * both Web VMs. KAGParser.cpp uses one ValueVariant per parser for % reads,
 * but a new local variant for each control tag's storage and target. */
export const kagFieldFiles = {
  'fields.ks': '*entry\n[slotpass][done]\n*local\n[local]\n[return]\n*exchange\n[transfer]\n[return *]\n',
  'fields-copy.ks': '[initial token=BLUE]\n',
  'fields-depot.ks': '*depart\n[macro name=booking][choose][call storage=fields-desk.ks target=*gate][home line=%line][endmacro]\n[booking][done]\n',
  'fields-desk.ks': '*gate\n[inspect][pass line=%line display=%denied|CLOSED][flag night=%night][if exp=%denied|false][sleeper][else][local][endif][return]\n',
}
export const kagFieldExpected: Readonly<Record<string, string>> = {
  'fields-fallback': 'DAWN|GOLD|PINE|PINE|1|DUSK|DUSK|done|0',
  'fields-variants': '1|HAND|Integer|9007199254741029|Real|1|1|1|done|0',
  'fields-conditions': '17|String|true|false|done|0',
  'fields-copy': 'BLUE|GOLD|done|done|0',
  'fields-clear': 'EMPTY|HAND|done|done|0',
  'fields-skipped': 'bad-tag|ghost|1|0',
  'fields-local': 'local|*local|1|home|0|done|0',
  'fields-virtual': 'platform|*express|1|home|0|done|0',
  'fields-jump': 'platform|*express|0|0',
  'fields-return': 'arrival|*arrival|0|0',
  'fields-expression': 'no-expression|0',
  'fields-throw': 'closed-platform|choice|KEEP|1|0',
  'fields-night': 'NORTH|NORTH|1|sleeper|NORTH|0|done|1|0',
  'fields-day': 'SOUTH|SOUTH|1|local|SOUTH|0|done|1|0',
}

export const kagFieldSource = String.raw`
var slotWrites=0;
property slotDenied {setter(value){global.slotWrites++;}}
property slotFailure {getter(){throw new Exception("closed-platform");}}
class SlotOwner {var mark="HAND";function read(){return mark;}}
class SlotReader extends KAGParser {
 function SlotReader(){super.KAGParser();debugLevel=tkdlNone;ignoreCR=true;}
 function onScenarioLoad(name){
  if(name=="*express")return "[wrong]\n*express\n[platform][return]\n";
  if(name=="*arrival")return "[wrong]\n*arrival\n[arrival]\n";
  return void;
 }
}
function slotSeed(p,body){
 p.macros["slotpass"]="[mark]"+body+"[macropop]";
 p.loadScenario("fields.ks");
 var held=p.getNextTag(),args=p.macroParams;
 if(held.tagname!="mark" || args===null)throw new Exception("No active field macro");
 &args.denied=&global.slotDenied;return held;
}
function slotRead(p){return p.getNextTag().tagname;}
function slotRun(id,p,q){
 var row,mp,answer,held,reason="no exception";
 if(id=="fields-fallback"){
  slotSeed(p,"[bill first=%denied|DAWN tone=GOLD second=%denied|NO gap=%missing|PINE third=%denied blank=%missing fourth=%denied|DUSK][again line=%denied]");
  row=p.getNextTag();
  answer=[row.first,row.second,row.gap,row.third,int(row.blank===void),row.fourth].join("|");
  return answer+"|"+p.getNextTag().line+"|"+slotRead(p);
 }
 if(id=="fields-variants"){
  slotSeed(p,"[ticket master=%actor][next same=%denied|NO method=%method copy=%denied serial=%serial n=%denied decimal=%decimal r=%denied bytes=%bytes data=%denied nothing=%nothing also=%denied|NO]");
  mp=p.macroParams;var owner=new SlotOwner();
  mp.actor=owner;mp.method=owner.read;mp.serial=9007199254741029;mp.decimal=-0.0;mp.bytes=<%23 ac%>;mp.nothing=null;
  if(p.getNextTag().master!==owner)throw new Exception("Wrong holder");
  mp.actor=void;row=p.getNextTag();
  answer=[int(row.same===owner),row.copy(),typeof row.n,row.n,typeof row.r,int(1/row.r<0),
    int(row.data==<%23 ac%>),int(row.also===null)].join("|");
  return answer+"|"+slotRead(p);
 }
 if(id=="fields-conditions"){
  slotSeed(p,"[price fee=&'12+5' quoted=%denied][test cond=true match=%denied][if exp=false][skip note=NO][else][text seen=%denied][endif]");
  row=p.getNextTag();answer=row.quoted+"|"+(typeof row.quoted);
  return answer+"|"+p.getNextTag().match+"|"+p.getNextTag().seen+"|"+slotRead(p);
 }
 if(id=="fields-copy"){
  slotSeed(p,"[first token=GOLD][again token=%denied|NO]");
  p.getNextTag();q.loadScenario("fields-copy.ks");q.getNextTag();q.assign(p);
  return q.getNextTag().token+"|"+p.getNextTag().token+"|"+slotRead(q)+"|"+slotRead(p);
 }
 if(id=="fields-clear"){
  slotSeed(p,"[bag item=%owner]");p.macroParams.owner=new SlotOwner();p.getNextTag();
  p.clear();slotSeed(p,"[again token=%denied|EMPTY]");q.assign(p);
  return q.getNextTag().token+"|"+p.getNextTag().token.mark+"|"+slotRead(q)+"|"+slotRead(p);
 }
 if(id=="fields-skipped"){
  System.assignMessage("TVPKAGSyntaxError","bad-tag");
  held=slotSeed(p,"[bag item=%owner][if *][ghost face=&slotFailure broken='");
  mp=p.macroParams;mp.owner=new SlotOwner();mp.exp="false";p.getNextTag();
  try{p.getNextTag();}catch(e){reason=e.message;}
  return [reason,held.tagname,int(held.face===mp.owner)].join("|");
 }
 if(id=="fields-local" || id=="fields-virtual" || id=="fields-jump" || id=="fields-return"){
  slotSeed(p,id=="fields-jump"?"[jump *]":"[call *][home]");mp=p.macroParams;
  if(id=="fields-local" || id=="fields-return"){
   &mp.storage=&global.slotDenied;mp.target=id=="fields-return"?"*exchange":"*local";
  }else{
   mp.storage="*express";&mp.target=&global.slotDenied;
  }
  answer=slotRead(p)+"|"+p.curLabel+"|"+p.callStackDepth;
  if(id=="fields-jump")return answer;
  if(id=="fields-return"){
   if(answer!="transfer|*exchange|1")throw new Exception("Expected a transfer");
   delete mp.storage;mp.storage="*arrival";&mp.target=&global.slotDenied;
   return slotRead(p)+"|"+p.curLabel+"|"+p.callStackDepth;
  }
  return answer+"|"+slotRead(p)+"|"+p.callStackDepth+"|"+slotRead(p);
 }
 if(id=="fields-expression"){
  System.assignMessage("TVPKAGSyntaxError","no-expression");
  slotSeed(p,"[if *]Y[endif]");mp=p.macroParams;&mp.exp=&global.slotDenied;
  try{p.getNextTag();}catch(e){reason=e.message;}
  System.assignMessage("TVPKAGSyntaxError","bad-tag");return reason;
 }
 if(id=="fields-throw"){
  held=slotSeed(p,"[choice initial=KEEP fail=%locked final=NO]");mp=p.macroParams;&mp.locked=&global.slotFailure;
  try{p.getNextTag();}catch(e){reason=e.message;}
  return [reason,held.tagname,held.initial,int(held["final"]===void)].join("|");
 }
 throw new Exception("Unknown field observation");
}
function slotSave(path,night){
 var p=new SlotReader();try{
  p.loadScenario("fields-depot.ks");
  if(slotRead(p)!="choose")throw new Exception("No booking desk");
  var args=p.macroParams;args.line=night?"NORTH":"SOUTH";args.night=int(night);
  if(slotRead(p)!="inspect" || p.callStackDepth!=1)throw new Exception("No ticket inspection");
  var saved=p.store();
  (Dictionary.saveStruct incontextof saved)(path);
 }catch(e){invalidate p;throw e;}
 invalidate p;
}
function slotLoad(path){
 var p=new SlotReader(),result;global.slotWrites=0;
 try{
  p.restore(Scripts.evalStorage(path));
  if(slotRead(p)!="inspect")throw new Exception("Wrong saved label");
  // Only the original route data is serialized. The live write-only
  // property is installed by the conductor after reopening the chapter.
  var args=p.macroParams;&args.denied=&global.slotDenied;
  var ticket=p.getNextTag(),line=ticket.line,display=ticket.display,depth=p.callStackDepth;
  if(slotRead(p)!="flag")throw new Exception("Missing service time");
  var route=slotRead(p),home=p.getNextTag().line,after=p.callStackDepth,last=slotRead(p);
  result=[line,display,depth,route,home,after,last,int(p.macroParams===null),global.slotWrites].join("|");
 }catch(e){invalidate p;throw e;}
 invalidate p;return result;
}
function kagFieldObserve(id){
 if(id=="fields-night" || id=="fields-day"){
  slotSave(id+".tjs",id=="fields-night");return slotLoad(id+".tjs");
 }
 var p=new SlotReader(),q=new SlotReader(),answer;global.slotWrites=0;
 try{answer=slotRun(id,p,q)+"|"+global.slotWrites;}
 catch(e){invalidate q;invalidate p;throw e;}
 invalidate q;invalidate p;return answer;
}
`

export const kagFieldGame = kagFieldSource + String.raw`
var deskWindow=new Window(),deskState="ready";
deskWindow.caption="Hill railway";deskWindow.setInnerSize(352,144);
var deskBoard=new Layer(deskWindow,null);deskWindow.add(deskBoard);
deskBoard.setSize(352,144);deskBoard.type=ltOpaque;deskBoard.holdAlpha=false;deskBoard.visible=true;
function deskPaint(){
 var b=global.deskBoard,ready=global.deskState=="ready",night=global.deskState.indexOf("|sleeper|")>=0;
 b.font.face="sans-serif";b.font.height=16;b.fillRect(0,0,352,144,0xff142533);
 b.fillRect(0,0,352,46,ready?0xff142533:night?0xff473b77:0xff165e56);
 b.drawText(20,12,ready?"HILL RAILWAY":night?"NORTH    /    Sleeper":"SOUTH    /    Local",0xffedce,255,true);
 for(var i=0;i<2;i++){
  var x=176*i,title=i?"Night":"Day";
  b.fillRect(x+6,52,164,38,i?0xff473b77:0xff165e56);b.fillRect(x+6,96,164,38,0xff2c4256);
  b.drawText(x+26,62,"Book "+title,0xffffff,255,true);b.drawText(x+26,106,"Load "+title,0xffffff,255,true);
 }
 global.deskWindow.update();
}
deskBoard.onClick=function(x,y){
 if(y<52)return;
 var night=x>=176,path=System.dataPath+(night?"night.kdt":"day.kdt");
 if(y<94)global.slotSave(path,night);
 if(!Storages.isExistentStorage(path))throw new Exception("Missing booking");
 global.deskState=global.slotLoad(path);global.deskPaint();
 Debug.message((y<94?"booked-":"loaded-")+global.deskState);
};
deskWindow.visible=true;deskPaint();Debug.message("desk-ready");
`
