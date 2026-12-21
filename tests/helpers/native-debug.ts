// Shared by the unmodified Windows player, both kernels and the browser.
// No panel is opened and no filesystem setting is changed by these checks.
export const nativeDebugCases = [
  { id: 'debug-native-class', expected: '1|1|1|0|1|undefined|undefined|undefined|undefined' },
  { id: 'debug-native-static', expected: '4|5|1|1|1|1|1|1' },
  { id: 'debug-native-errors', expected: '1|1|1|1|1|1' },
]

export const nativeDebugSource = String.raw`
function debugNativeObserve(id){
 if(id=="debug-native-class"){
  var d=new Debug();
  var fields=[Debug instanceof "Class",Debug instanceof "Debug",d instanceof "Debug",d instanceof "Class",
   d.finalize instanceof "Function",typeof d.message,typeof d.notice,typeof d.console,typeof d.logLocation];
  invalidate d;
  return fields.join("|");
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
