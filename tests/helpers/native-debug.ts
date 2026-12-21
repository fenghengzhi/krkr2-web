// Shared by the unmodified Windows player, both kernels and the browser.
// Construct the first instance before the game configures its log directory.
// An ordinary property write clears TJS_STATICMEMBER on the class slot.
export const nativeDebugCases = [
  { id: 'debug-native-class', expected: '1|1|1|0|1|undefined|undefined|undefined|undefined' },
  { id: 'debug-native-after-location', expected: '1|1|1|0|1|undefined|undefined|undefined|String' },
  { id: 'debug-native-static', expected: '4|5|1|1|1|1|1|1' },
  { id: 'debug-native-errors', expected: '1|1|1|1|1|1' },
  { id: 'debug-native-after-readonly', expected: '1|1|1|1|undefined' },
]

export const nativeDebugSource = String.raw`
var debugInitialInstance=new Debug();
function debugNativeObserve(id){
 if(id=="debug-native-class" || id=="debug-native-after-location"){
  var d=id=="debug-native-class"?global.debugInitialInstance:new Debug();
  var fields=[Debug instanceof "Class",Debug instanceof "Debug",d instanceof "Debug",d instanceof "Class",
   d.finalize instanceof "Function",typeof d.message,typeof d.notice,typeof d.console,typeof d.logLocation];
  invalidate d;
  return fields.join("|");
 }
 if(id=="debug-native-after-readonly"){
  var fresh=new Debug();
  var copied=[fresh.console===Debug.console,fresh.controller===Debug.controller,
   fresh.logLocation===Debug.logLocation,(&fresh.logLocation) instanceof "Property",typeof fresh.notice];
  invalidate fresh;return copied.join("|");
 }
 if(id=="debug-native-static"){
  var methods=["message","notice","startLogToFile","logAsError"];
  var props=["console","controller","logLocation","logToFileOnError","clearLogFileOnError"];
  var m=0,p=0;
  for(var i=0;i<methods.count;i++)if(Debug[methods[i]] instanceof "Function")m++;
  for(var j=0;j<props.count;j++)if((&Debug[props[j]]) instanceof "Property")p++;
  var c=Debug.console,k=Debug.controller;
  return [m,p,c===Debug.console,k===Debug.controller,c===(c incontextof c),k===(k incontextof k),
   c instanceof "Console",k instanceof "Controller"].join("|");
 }
 var standard="",a="",b="",r="",s="";
 try{Storages.getFullPath();}catch(e){standard=e.message;}
 try{Debug.message();}catch(e){a=e.message;}
 try{Debug.notice();}catch(e){b=e.message;}
 var oldConsole=Debug.console,oldController=Debug.controller;
 try{Debug.console=null;}catch(e){r=e.message;}
 try{Debug.controller=null;}catch(e){s=e.message;}
 return [standard!="",a==standard,b==standard,r!="",r==s,
  Debug.console===oldConsole && Debug.controller===oldController].join("|");
}
`

// Reassign the same directory used by this game, mirroring the SDK
// player's setup without changing where the Web tests export logs.
export const webNativeDebugSource = nativeDebugSource + '\nDebug.logLocation=Debug.logLocation;\n'
