/** The same controls are executed under the original Windows engine. The
 * public ch dictionary is shared. Its text is one UTF-16 unit per call. */
export const textUnitFiles = {
  'units-plain.ks': 'A声🚃B[[C\tD[done]\n',
  'units-stop.ks': 'ABCDE[done]\n',
  'units-entry.ks': '*entry\n[call storage=units-part.ks target=*part]HOME[done]\n',
  'units-part.ks': '*part\nPATH[return]\n',
  'units-buffer.ks': '[macro name=say]HERE[endmacro]\\\n[if exp=false]BAD[else][say][endif][emb exp="\'GO\'"]NEXT[done]\n',
}
export const textUnitExpected: Readonly<Record<string, string>> = {
  'units-plain': '1|1,2,3,4,5,7,8,10|1|1',
  'units-interrupt': '0:1|interrupt|1|1|BCDE',
  'units-redirect': '0:1|D|4|E|DE',
  'units-assign': 'PA|1|THHOME|THHOME|PATHHOME|0',
  'units-buffer': 'HEREGONEXT',
}
export const textUnitSource = String.raw`
class UnitParser extends KAGParser {
 function UnitParser(){super.KAGParser();debugLevel=tkdlNone;ignoreCR=true;}
}
var unitOwner=void,unitReplacement=void,unitDroppedAt="";
class UnitDrop {
 function finalize(){
  var p=global.unitOwner;
  if(p===void)return;
  global.unitDroppedAt=p.curLine+":"+p.curPos;
  if(global.unitReplacement===void)p.interrupt();
  else p.assign(global.unitReplacement);
 }
}
function unitAttach(row){row.payload=new UnitDrop();}
function unitDrain(p){
 var text="";
 for(var i=0;i<100;i++){
  var row=p.getNextTag();
  if(row===void)throw new Exception("Missing text terminator");
  if(row.tagname=="done")return text;
  if(row.tagname!="ch" || row.text.length!=1)throw new Exception("Unexpected text unit");
  text+=row.text;
 }
 throw new Exception("Text control exceeded its input");
}
function textUnitRun(id,p,q,r){
 var row,held,result="";
 switch(id){
  case "units-plain":
   p.loadScenario("units-plain.ks");
   var positions=[],shared=true,cleared=true;
   for(var i=0;i<8;i++){
    row=p.getNextTag();
    if(i==0)held=row;
    shared=shared && row===held;
    cleared=cleared && row.user===void;
    if(row.tagname!="ch" || row.text.length!=1)throw new Exception("Wrong text unit");
    row.user="scratch";result+=row.text;positions.add(p.curPos);
   }
   if(p.getNextTag().tagname!="done")throw new Exception("Unexpected extra text");
   return int(result=="A声🚃B[CD")+"|"+positions.join(",")+"|"+int(shared)+"|"+int(cleared);
  case "units-interrupt":
   p.loadScenario("units-stop.ks");held=p.getNextTag();
   global.unitOwner=p;global.unitDroppedAt="";unitAttach(held);
   System.doCompact(clIdle);
   if(global.unitDroppedAt!="")throw new Exception("The previous tag cannot be released before clear");
   row=p.getNextTag();
   result=global.unitDroppedAt+"|"+row.tagname+"|"+p.curPos+"|"+int(held===row);
   return result+"|"+unitDrain(p);
  case "units-redirect":
   p.loadScenario("units-plain.ks");held=p.getNextTag();
   q.loadScenario("units-stop.ks");
   if(q.getNextTag().text+q.getNextTag().text+q.getNextTag().text!="ABC")
    throw new Exception("Missing redirect prefix");
   global.unitOwner=p;global.unitReplacement=q;global.unitDroppedAt="";unitAttach(held);
   System.doCompact(clIdle);
   if(global.unitDroppedAt!="")throw new Exception("Redirect before clear");
   row=p.getNextTag();
   result=global.unitDroppedAt+"|"+row.text+"|"+p.curPos;
   return result+"|"+unitDrain(p)+"|"+unitDrain(q);
  case "units-assign":
   p.loadScenario("units-entry.ks");
   result=p.getNextTag().text;result+=p.getNextTag().text;
   var saved=p.store();q.assign(p);
   result+="|"+p.callStackDepth+"|"+unitDrain(q)+"|"+unitDrain(p);
   r.restore(saved);
   return result+"|"+unitDrain(r)+"|"+r.callStackDepth;
  case "units-buffer":
   p.ignoreCR=false;p.loadScenario("units-buffer.ks");return unitDrain(p);
 }
 throw new Exception("Unknown text control");
}
function textUnitObserve(id){
 var p=new UnitParser(),q=new UnitParser(),r=new UnitParser(),answer,failed=false,primary;
 try{answer=textUnitRun(id,p,q,r);}catch(error){failed=true;primary=error;}
 global.unitReplacement=void;global.unitOwner=void;invalidate r;invalidate q;invalidate p;
 if(failed)throw primary;return answer;
}
`
