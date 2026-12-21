import { integerStartup } from './integer-saves.ts'

/** Run a saved chapter again with a different fare. The second quote calls
 * through the cached expression while the nested reader changes the cache. */
const source = String.raw`
var quoteRate=0,quoteDaily=0,quoteRound=0,quoteChecks=0,quoteOpen=true;
var quoteSlot=System.dataPath+"fare.kdt",quoteScripts=Scripts,quoteAmount,quoteGate;
function quoteRefresh(){
 global.quoteRound++;
 var daily=new KAGParser(),total=0;
 daily.debugLevel=tkdlNone;
 try{
  daily.loadScenario("daily.ks");
  var price=int(daily.getNextTag().value);
  if(global.quoteRound==2){
   // More distinct expressions than the VM's 64 cached blocks.
   for(var i=0;i<80;i++)total+=global.quoteScripts.eval("global.quoteDaily+"+i);
  }
  total+=price;
 }catch(e){invalidate daily;throw e;}
 invalidate daily;return total;
}
class FareReader extends KAGParser {
 function FareReader(){super.KAGParser();debugLevel=tkdlNone;Scripts.setCallMissing(this);}
 function missing(setting,name,slot){
  if(!setting && name=="onJump"){*slot=checkGate;return true;}
  return false;
 }
 function checkGate(tag){global.quoteChecks++;return global.quoteOpen;}
}
function quoteStep(){
 var p=new FareReader(),scripts=global.Scripts,reading=global.quoteRound>0,answer;
 try{
  if(reading)p.restore(scripts.evalStorage(global.quoteSlot));
  else p.loadScenario("terminal.ks");
  global.quoteDaily=global.quoteRound;
  global.quoteOpen=global.quoteRound!=1;
  // The game uses its own script facade. Its public eval is for menu
  // commands. Only an explicit call in the scenario should reach it.
  global.Scripts=%[eval:function(x){return -1;},evalStorage:scripts.evalStorage incontextof scripts];
  global.quoteAmount=p.getNextTag().value;
  if(!reading){
   var entry=p.store();
   (Dictionary.saveStruct incontextof entry)(global.quoteSlot);
  }
  global.quoteGate=p.getNextTag().gate;
  var destination=p.getNextTag().destination;
  answer=[quoteAmount,quoteGate,destination,p.callStackDepth,global.quoteChecks,global.quoteRate].join("|");
 }catch(e){global.Scripts=scripts;invalidate p;throw e;}
 global.Scripts=scripts;invalidate p;return answer;
}
`

const display = String.raw`
var fareWindow=new Window(),fareState="";
fareWindow.caption="Island ticket office";fareWindow.setInnerSize(320,128);
var fareBoard=new Layer(fareWindow,null);
fareWindow.add(fareBoard);fareBoard.setSize(320,128);fareBoard.type=ltOpaque;
fareBoard.holdAlpha=false;fareBoard.visible=true;fareBoard.font.face="sans-serif";
function showFare(){
 global.fareState=quoteStep();
 var b=global.fareBoard,gate=global.quoteGate;
 b.fillRect(0,0,320,128,gate=="BOAT"?0xff19564f:0xff723c32);
 b.font.height=15;b.drawText(18,12,"ISLAND TICKETS",0xffecc1,255,true);
 b.font.height=22;b.drawText(18,40,gate+"  /  "+global.quoteAmount,0xffffff,255,true);
 b.font.height=14;b.drawText(18,92,global.quoteRound<3?"Check saved fare again":"Last sailing",0xffecc1,255,true);
 global.fareWindow.update();Debug.message("fare-"+fareState);
}
fareBoard.onClick=function(x,y){if(global.quoteRound<3)global.showFare();};
fareWindow.visible=true;showFare();
`

export const quoteSteps = ['13|BOAT|HOME|0|1|1', '3263|BUS|HOME|0|2|2', '33|BOAT|HOME|0|3|3']
export function quoteFiles(binary: boolean, draw = false) {
  return {
    'startup.tjs': integerStartup(binary),
    'route.tjs': source + (draw ? display : ''),
    'terminal.ks': '*terminal\n@call storage=counter.ks target=*price\n@trip destination=HOME\n',
    'counter.ks': '*price\n@offer value=&"quoteRefresh()+3"\n@jump target=*ferry\n@trip gate=BUS\n@return\n*ferry\n@trip gate=BOAT\n@return\n',
    'daily.ks': `@offer value=&"Scripts.evalStorage('fare.tjs')"\n`,
    'fare.tjs': '(global.quoteRate+=1)*10',
  }
}
