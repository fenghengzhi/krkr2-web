// These observations run in both the stock 2.32r2 SDK and the Web VM.
// No device or process address is needed for the visualization controls.
export const soundReceiverExpected: Readonly<Record<string, string>> = {
  'sound-construction': 'count|object|count|object|count|object',
  'sound-receivers': 'receiver|receiver|receiver|receiver|receiver|receiver|receiver|receiver',
  'sound-actions': 'east/onStatusChanged/b/play|west/onFadeCompleted/a|west/onLabel/a/stage|west/onStatusChanged/m/stop|east/onFadeCompleted/c|count|count|1|1|1|raised',
  'wave-visualization': '0|0|1|count|0|0|0',
  'wave-flag-values': '0|1|11|0|7|9999|3|flag-value|11',
}

export const soundReceiverSource = String.raw`
class SoundDesk {
 var side;
 function SoundDesk(s){side=s;}
 function action(event){
  if(event.type=="onLabel" && event.name=="fail")throw new Exception("raised");
  var text=side+"/"+event.type+"/"+event.target.track;
  if(event.type=="onLabel")return text+"/"+event.name;
  if(event.type=="onStatusChanged")return text+"/"+event.status;
  return text;
 }
}
function soundReceiverRows(id,live){
 System.assignMessage("TJSBadParamCount","count");
 System.assignMessage("TJSVariantConvertErrorToObject","object");
 System.assignMessage("TJSNativeClassCrash","receiver");
 var rows=[];
 if(id=="sound-construction"){
  try{live.add(new WaveSoundBuffer());rows.add("miss");}catch(e){rows.add(e.message);}
  try{live.add(new WaveSoundBuffer(7));rows.add("miss");}catch(e){rows.add(e.message);}
  try{live.add(new MIDISoundBuffer());rows.add("miss");}catch(e){rows.add(e.message);}
  try{live.add(new MIDISoundBuffer(7));rows.add("miss");}catch(e){rows.add(e.message);}
  try{live.add(new CDDASoundBuffer());rows.add("miss");}catch(e){rows.add(e.message);}
  try{live.add(new CDDASoundBuffer(7));rows.add("miss");}catch(e){rows.add(e.message);}
  return rows.join("|");
 }
 var west=new SoundDesk("west"),east=new SoundDesk("east");
 var a=new WaveSoundBuffer(west);live.add(a);
 if(id=="wave-flag-values"){
  System.assignMessage("TJSVariantConvertError","flag-value");
  a.track="flags";var f=a.flags;
  f[0]=<%00%>;rows.add(f[0]);
  a.open("open-keep.wav");rows.add(int(f===a.flags));
  f[0]=0x2000000000000b;f[1]=0xffffffff;f[2]="7.9";f[3]=10001;f[4]=3.9;
  for(var j=0;j<5;j++)rows.add(f[j]);
  try{f[0]=<%00%>;rows.add("miss");}catch(e){rows.add(e.message);}
  rows.add(f[0]);return rows.join("|");
 }
 if(id=="wave-visualization"){
  rows.add(int(a.useVisBuffer));
  a.useVisBuffer=0.5;rows.add(int(a.useVisBuffer));
  a.useVisBuffer=1.5;rows.add(int(a.useVisBuffer));
  try{a.getVisBuffer(0,1);rows.add("miss");}catch(e){rows.add(e.message);}
  rows.add(a.getVisBuffer(0,8,1));rows.add(a.getVisBuffer(0,8,2,7));
  a.useVisBuffer=0x100000000;rows.add(int(a.useVisBuffer));
  return rows.join("|");
 }
 var b=new WaveSoundBuffer(east);live.add(b);
 var m=new MIDISoundBuffer(west);live.add(m);
 var c=new CDDASoundBuffer(east);live.add(c);
 if(id=="sound-receivers"){
  var fake=%[__soundId:1,__soundOwner:west];
  try{(a.open incontextof m)();rows.add("miss");}catch(e){rows.add(e.message);}
  try{(m.fade incontextof c)();rows.add("miss");}catch(e){rows.add(e.message);}
  try{(c.stop incontextof a)();rows.add("miss");}catch(e){rows.add(e.message);}
  try{(c.onStatusChanged incontextof fake)();rows.add("miss");}catch(e){rows.add(e.message);}
  try{(a.onLabel incontextof m)();rows.add("miss");}catch(e){rows.add(e.message);}
  try{(a.setPos incontextof fake)();rows.add("miss");}catch(e){rows.add(e.message);}
  try{(a.getVisBuffer incontextof fake)();rows.add("miss");}catch(e){rows.add(e.message);}
  try{(m.onFadeCompleted incontextof a)();rows.add("miss");}catch(e){rows.add(e.message);}
 }else if(id=="sound-actions"){
  var quiet=new WaveSoundBuffer(null);live.add(quiet);
  var absent=new MIDISoundBuffer(%[]);live.add(absent);
  a.track="a";b.track="b";m.track="m";c.track="c";
  for(var i=0;i<live.count;i++){
   live[i].__soundOwner=null;live[i].__soundId=1;
   live[i].totalTime=<%00%>;
  }
  rows.add((a.onStatusChanged incontextof b)("play","unused"));
  rows.add(a.onFadeCompleted(17));rows.add(a.onLabel("stage"));
  rows.add(m.onStatusChanged("stop"));rows.add(c.onFadeCompleted());
  try{a.onLabel();rows.add("miss");}catch(e){rows.add(e.message);}
  try{m.onStatusChanged();rows.add("miss");}catch(e){rows.add(e.message);}
  rows.add(int(quiet.onLabel()===void));rows.add(int(quiet.onStatusChanged()===void));
  rows.add(int(absent.onFadeCompleted()===void));
  try{a.onLabel("fail");rows.add("miss");}catch(e){rows.add(e.message);}
 }else throw new Exception("unknown sound case");
 return rows.join("|");
}
function soundReceiverObserve(id){
 var live=[],result,primary,failed=false,cleanup=[];
 try{result=soundReceiverRows(id,live);}catch(e){primary=e;failed=true;}
 for(var i=0;i<live.count;i++){try{invalidate live[i];}catch(e){cleanup.add(e.message);}}
 if(failed){if(cleanup.count)Debug.message("sound-receiver-cleanup:"+cleanup.join("|"));throw primary;}
 if(cleanup.count)throw new Exception(cleanup.join("|"));return result;
}
`
