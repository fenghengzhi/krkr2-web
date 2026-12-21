/** One authored game script shared by stock Windows and the Web runtimes.
 * No expected value depends on reading the application's argument map. */
export const startupScriptModesSource = String.raw`
var startupRouteName="global",startupRouteHit=0;
var startupModeTrace=void;
function traceStartupMode(phase){
 if(global.startupModeTrace!==void)global.startupModeTrace(phase);
}
class StartupOperatorChoice {
 var startupRouteName="instance",startupRouteHit=0;
 property option { getter(){return 7;} }
 function observe(){
  global.startupRouteHit=0;this.startupRouteHit=0;
  var scope="this.startupRouteName"!;
  "this.startupRouteHit=1"!;
  var amp=false,star=false;
  try{amp=(&this.option) instanceof "Property";}catch(e){}
  try{star=(*this.option) instanceof "Property";}catch(e){}
  return scope+":"+this.startupRouteHit+":"+global.startupRouteHit+"|"+
    (amp && !star?"amp":star && !amp?"star":"unexpected");
 }
}
function startupScriptModes(){
 traceStartupMode("operators");
 var choice=new StartupOperatorChoice(),result=choice.observe(),failed=false,primary;
 traceStartupMode("window");
 var w=new Window(),l;
 try{
  traceStartupMode("layer");
  l=new Layer(w,null);w.add(l);
  traceStartupMode("paint");
  l.face=dfOpaque;l.setMaskPixel(0,0,73);l.fillRect(0,0,1,1,0xff445566);
  result+="|"+int(l.holdAlpha)+"|"+l.getMaskPixel(0,0);
 }catch(e){failed=true;primary=e;}
 traceStartupMode("close");
 try{invalidate w;}catch(cleanup){if(!failed)throw cleanup;}
 if(failed)throw primary;
 if(isvalid l)throw new Exception("Mode layer survived its window");
 traceStartupMode("closed");
 return result;
}
`
