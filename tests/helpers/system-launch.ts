// Ordered options, alternate spellings and mutex ownership are observed
// in the original Windows player and in both Web kernels.
export const systemLaunchCases = [
  { id: 'system-launch-options', expected: 'pier=blue=late|blue=late|late|yes|1|hill=dusk|blue=late|hill=dusk|sunrise|harbor|1|sunrise' },
  { id: 'system-launch-exit', expected: '0,0|0,0|0,0|1,1|1,1' },
  { id: 'system-launch-lock', expected: '1|0|1|0|1' },
  { id: 'system-launch-arity', expected: '1|1|1|1|1|1|1|1' },
] as const

export const systemLaunchSource = String.raw`
function systemLaunchObserve(id){
 var rows=[],receiver=%[__host:function(){throw "Receiver took control";}];
 if(id=="system-launch-options"){
  var key="-test-itinerary",get=System.getArgument incontextof receiver,set=System.setArgument incontextof receiver;
  set(key,"pier=blue=late");
  rows.add(get(key));rows.add(get(key+"=pier"));rows.add(get(key+"=pier=blue"));
  rows.add(get(key+"=pier=blue=late"));rows.add(int(get(key+"=pie")===void));
  set(key+"=hill","dusk");
  rows.add(get(key));rows.add(get(key+"=pier"));
  set(key+"=pier","sunrise");
  rows.add(get(key));rows.add(get(key+"=pier"));
  set(key,"harbor");
  rows.add(get(key));rows.add(int(get(key+"=hill")===void));rows.add(get(key+"=pier"));
 }else if(id=="system-launch-exit"){
  var oldClose=System.exitOnWindowClose,oldStart=System.exitOnNoWindowStartup;
  var values=[0.5,"0.5",4294967296,-1,0x20000000000001];
  for(var i=0;i<values.count;i++){
   System.exitOnWindowClose=values[i];System.exitOnNoWindowStartup=values[i];
   rows.add([System.exitOnWindowClose,System.exitOnNoWindowStartup].join(","));
  }
  System.exitOnWindowClose=oldClose;System.exitOnNoWindowStartup=oldStart;
 }else if(id=="system-launch-lock"){
  var unique="krkr2-web-"+System.createUUID(),lock=System.createAppLock incontextof receiver;
  lock(unique);
  rows.add(lock(unique));rows.add(lock(unique));
  rows.add(lock(unique+"-other"));rows.add(lock(unique+"-other"));
  rows.add(int(System.system instanceof "Function"));
 }else{
  var standard="";
  try{Storages.getFullPath();}catch(e){standard=e.message;}
  var names=["getArgument","setArgument","getKeyState","createAppLock","inputString","inform","toActualColor"];
  for(var j=0;j<names.count;j++){
   try{System[names[j]]();rows.add(0);}catch(e){rows.add(int(standard!="" && e.message==standard));}
  }
  rows.add(int(System.setArgument("-empty-launch-option",void)===void && System.getArgument("-empty-launch-option")===""));
 }
 return rows.join("|");
}
`
