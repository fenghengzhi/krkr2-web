/** Two macros remain live while the game saves at a different storage.
 * The original parser has no macroArgNames field. Its route must be
 * unaffected by game data that happens to use the Web extension's name. */
export const orderFiles = {
  'order-route.ks': '*start\n[macro name=tour][seat coach=first gate=A coach=night][home *][endmacro]\n' +
    '[macro name=seat][call storage=order-stop.ks target=*dock][ticket *][endmacro]\n' +
    '[tour origin=old team=2 origin=Kyoto][done]\n',
  'order-stop.ks': '*dock\n[dock *][return]\n*end\n[done]\n',
}
export const orderRoute = 'night|A|9007199254741029|1|night|A|0|Kyoto|2|done|1|0'
export const orderExpected: Readonly<Record<string, string>> = {
  'order-property': orderRoute,
  'order-private': orderRoute,
  'order-nested': orderRoute,
  'order-legacy': orderRoute,
  'order-native': orderRoute,
  'order-empty': 'done|0|0',
}
export const orderOuter = 'tagname,origin,team,origin'
export const orderInner = 'tagname,coach,gate,coach'
export const orderSequence = [orderOuter, orderInner, orderInner + ',serial', orderInner + ',serial', orderOuter].join('|')

export const orderSource = String.raw`
var orderReads=0;
property orderSecret {getter(){
 global.orderReads++;throw new Exception("Read game-owned order data");
}}
class OrderParser extends KAGParser {
 function OrderParser(){super.KAGParser();debugLevel=tkdlNone;ignoreCR=true;}
}
function orderSeed(p){
 p.loadScenario("order-route.ks");
 if(p.getNextTag().tagname!="dock" || p.callStackDepth!=1)throw new Exception("Missing departure");
 p.macroParams.serial=9007199254741029;
 var d=p.store();
 if(d.macroArgStackDepth!=2 || d.macroArgs.count!=2)throw new Exception("Missing seat");
 return d;
}
function orderRead(p,d,web=false){
 p.restore(d);
 var order=[];
 if(web){
  // Neither the incoming rows nor rows returned by store may be the
  // parser's own live ordering lists.
  d.macroArgNames[0].clear();d.macroArgNames[1].clear();
  var snapshot=p.store();snapshot.macroArgNames[0].clear();snapshot.macroArgNames[1].clear();
  var fresh=p.store();
  order.add(fresh.macroArgNames[0].join(","));order.add(fresh.macroArgNames[1].join(","));
 }
 var row=p.getNextTag();
 if(row.tagname!="dock")throw new Exception("Lost dock");
 var result=[row.coach,row.gate,row.serial,p.callStackDepth];
 if(web)order.add(row.taglist.join(","));
 row=p.getNextTag();if(row.tagname!="ticket")throw new Exception("Lost seat");
 result.add(row.coach);result.add(row.gate);result.add(p.callStackDepth);
 if(web)order.add(row.taglist.join(","));
 row=p.getNextTag();if(row.tagname!="home")throw new Exception("Lost home");
 result.add(row.origin);result.add(row.team);
 if(web)order.add(row.taglist.join(","));
 result.add(p.getNextTag().tagname);result.add(int(p.macroParams===null));result.add(global.orderReads);
 return result.join("|")+(web?"|"+order.join("|"):"");
}
function orderRun(id,p,q,path){
 global.orderReads=0;
 if(id=="order-read")return orderRead(q,Scripts.evalStorage(path),true);
 if(id=="order-import")return orderRead(q,Scripts.evalStorage(path));
 if(id=="order-empty"){
  p.loadScenario("order-stop.ks");p.goToLabel("*end");
  var empty=p.store();&empty.macroArgNames=&global.orderSecret;
  q.restore(empty);return [q.getNextTag().tagname,q.callStackDepth,global.orderReads].join("|");
 }
 var d=orderSeed(p);
 if(id=="order-property"){&d.macroArgNames=&global.orderSecret;}
 else if(id=="order-private")d.macroArgNames=%[current:q];
 else if(id=="order-nested"){
  var row=[];row.add(d);&row[1]=&global.orderSecret;
  d.macroArgNames=[["tagname","origin","team","origin"],row];
  var result,failed=false,problem;
  try{result=orderRead(q,d);}catch(e){failed=true;problem=e;}
  row.clear();if(failed)throw problem;return result;
 }else if(id=="order-legacy"){
  d.macroArgs[1]=["tagname","seat","coach","night","gate","A","serial",9007199254741029];
  d.macroArgNames="private route index";
 }else if(id=="order-native"){
  // The Windows player writes a private route index next to the two
  // dictionaries. The Web import must ignore it just as the writer does.
  d.macroArgNames=%[index:19,chapter:"dock"];
  (Dictionary.saveStruct incontextof d)("order-native.tjs");
  return orderRead(q,Scripts.evalStorage("order-native.tjs"));
 }else if(id=="order-write" || id=="order-binary"){
  (Dictionary.saveStruct incontextof d)(path,id=="order-binary"?"b":"");
  return d.macroArgs[1].coach+"|"+d.macroArgs[0].origin;
 }else if(id=="order-copy")return orderRead(q,d,true);
 else if(id=="order-mixed"){
  var broken=[];broken.add("partial");&broken[1]=&global.orderSecret;
  d.macroArgNames[1]=broken;
  q.restore(d);
  var saved=q.store(),inner=saved.macroArgNames[1],outer=saved.macroArgNames[0];
  return [outer.join(","),inner.count,int(inner.find("coach")>=0 && inner.find("gate")>=0 &&
   inner.find("serial")>=0 && inner.find("tagname")>=0),global.orderReads].join("|");
 }else if(id=="order-depth"){
  System.assignMessage("TVPKAGMalformedSaveData","order-mismatch");
  var error="accepted";d.macroArgStackDepth=1;&d.macroArgNames=&global.orderSecret;
  try{q.restore(d);}catch(e){error=e.message;}
  d.macroArgStackDepth=2;return error+"|"+orderRead(q,d);
 }
 else throw new Exception("Unknown order control");
 return orderRead(q,d);
}
function orderObserve(id,path=void){
 var p=void,q=void,failed=false,problem,result;
 try{p=new OrderParser();q=new OrderParser();result=orderRun(id,p,q,path);}
 catch(e){failed=true;problem=e;}
 try{if(q!==void && isvalid q)invalidate q;}catch(e){if(!failed){failed=true;problem=e;}}
 try{if(p!==void && isvalid p)invalidate p;}catch(e){if(!failed){failed=true;problem=e;}}
 if(failed)throw problem;return result;
}
function orderImport(path){return orderObserve("order-import",path);}
function orderReadSlot(saved){
 var p=new OrderParser(),result;
 global.orderReads=0;
 try{result=orderRead(p,saved.seat);}catch(e){invalidate p;throw e;}
 invalidate p;return result;
}
`
