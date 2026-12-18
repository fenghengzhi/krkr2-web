// With ignoreCR enabled a trailing backslash is a story character.
export const routeFlagFiles = {
  'flag-entry.ks': '*entry\n[macro name=journey][choose][call storage=flag-crossing.ks target=*bridge][home flags=%flags][endmacro]\n[journey][done]\n',
  'flag-crossing.ks': '*bridge\n[branch flags=%flags turns=%turns bonus=%bonus][return]\n',
}

// Two neighboring branches. Both would lose their low bits in a JS double.
export function flagExpected(path: number) {
  const flags = -(1n << 63n) + (1n << 53n) + BigInt(path)
  return [path === 37 ? 'east' : 'west', flags, -(1n << 63n), -1, 1, 0, 1].join('|')
}
export const flagSource = String.raw`
class FlagParser extends KAGParser {
 function FlagParser(){super.KAGParser();debugLevel=tkdlNone;ignoreCR=true;}
}
function flagNext(p,name){
 var tag=p.getNextTag();
 if(tag===void || tag.tagname!=name)throw new Exception("Expected flag tag "+name+", got "+(tag===void?"EOF":tag.tagname));
 return tag;
}
function flagRead(p){
 var tag=flagNext(p,"branch"),flags=tag.flags,turns=tag.turns,bonus=tag.bonus,depth=p.callStackDepth;
 if(typeof flags!="Integer" || typeof turns!="Integer" || typeof bonus!="Integer")
  throw new Exception("Route flag type was lost");
 var route=(flags & 255)==37?"east":(flags & 255)==38?"west":"lost";
 if((flags >>> 63)!=1 || ((flags >>> 53)&1)!=1)route="lost";
 // Check the original compound forms on the restored high bit as well.
 var unlocked=flags,mask=%[bonus:flags];
 unlocked>>=63;mask.bonus>>>=63;
 if(unlocked!==1 || mask.bonus!==bonus)throw new Exception("Restored flag shift changed the route");
 if(flagNext(p,"home").flags!==flags)throw new Exception("Route changed on return");
 flagNext(p,"done");
 return [route,flags,turns,bonus,depth,p.callStackDepth,int(p.macroParams===null)].join("|");
}
function flagSave(path,choice,binary=false){
 var p=new FlagParser(),result,failed=false,primary;
 try{
  p.loadScenario("flag-entry.ks");flagNext(p,"choose");
  var fields=p.macroParams;
  fields.flags=1;fields.flags<<=63;fields.flags|=(1<<53);fields.flags|=choice;
  fields.turns=int("9223372036854775807");fields.turns++;
  fields.bonus=int("0xffffffffffffffff");
  var tag=flagNext(p,"branch"),stored=p.store();
  if(tag.flags!==fields.flags || p.callStackDepth!=1)throw new Exception("Missing crossing");
  (Dictionary.saveStruct incontextof stored)(path,binary?"b":"");
  result=string(tag.flags);
 }catch(e){failed=true;primary=e;}
 try{invalidate p;}catch(e){if(!failed)throw e;}
 if(failed)throw primary;return result;
}
function flagLoad(path){
 var p=new FlagParser(),result,failed=false,primary;
 try{p.restore(Scripts.evalStorage(path));result=flagRead(p);}
 catch(e){failed=true;primary=e;}
 try{invalidate p;}catch(e){if(!failed)throw e;}
 if(failed)throw primary;return result;
}
function flagObserve(id){
 var path=id+".tjs";flagSave(path,id=="flags-east"?37:38);return flagLoad(path);
}
`

export const flagGame = flagSource + String.raw`
var flagWindow=new Window();flagWindow.caption="River crossing";flagWindow.setInnerSize(360,132);
var flagBoard=new Layer(flagWindow,null);flagWindow.add(flagBoard);flagBoard.setSize(360,132);
flagBoard.type=ltOpaque;flagBoard.holdAlpha=false;flagBoard.visible=true;
var flagState="ready",flagText=System.dataPath+"east.kdt",flagBinary=System.dataPath+"west.kdt";
function flagPaint(){
 var b=flagBoard;
 b.fillRect(0,0,360,132,0xff142a38);
 b.font.height=16;
 for(var i=0;i<2;i++){
  var x=i*180,caption=i?"West":"East";
  b.fillRect(x+4,48,172,36,i?0xff994928:0xff246252);
  b.fillRect(x+4,90,172,36,0xff32465b);
  b.drawText(x+28,56,"Take "+caption,0xffffff,255,true);
  b.drawText(x+28,98,"Load "+caption,0xffffff,255,true);
 }
 var name=flagState.split("|")[0];
 var title=name=="ready"?"Choose a river path":name=="east"?"East path":name=="west"?"West path":"Missing route";
 if(name!="ready")b.fillRect(0,0,360,42,name=="east"?0xff246252:0xff994928);
 b.drawText(32,12,title,0xffffff,255,true);flagWindow.update();
}
function flagClick(x,y){
 if(y<48)return;
 var west=x>=180,path=west?flagBinary:flagText;
 if(y<87)flagSave(path,west?38:37,west);
 if(!Storages.isExistentStorage(path))return;
 flagState=flagLoad(path);flagPaint();
 Debug.message((y<87?"saved-":"loaded-")+flagState);
}
flagBoard.onClick=function(x,y){global.flagClick(x,y);};
flagWindow.visible=true;flagPaint();Debug.message("river-ready");
`
