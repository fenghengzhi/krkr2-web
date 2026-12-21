import { videoColorRanges } from '../media/video-color.ts'

// Read the native slot before converting any arguments. A bound method can
// be called on a different movie, or on a receiver with no native instance.
const receiver = 'global.__host("Video.identity",this)'
const command = `global.__videoRun(this,${receiver}`
const eventArguments = {
  onStatusChanged: ['status'], onPeriod: ['reason'], onFrameUpdate: ['frame'], onCallbackCommand: ['command', 'arg'],
}

export const videoClass = String.raw`
// All commands carry at most two converted scalars. An inline array would
// invoke the game's current Array constructor before every operation.
function __videoRun(movie,id,method,first,second){
  var result=global.__host("Video.call",id,method,first,second);
  if(result.callbacks.count)global.__host("Video.dispatchCallbacks",movie,result.callbacks,true);
  if(result.picture)global.__host("Video.present",id,result.picture);
  return result.value;
}
class VideoOverlay {
  var __videoId;
  function VideoOverlay(args*){
    if(args.count<1)global.__host("Video.missingArguments");
    __videoId=global.__host("Video.create",this,args[0]);
  }
  function finalize(){}
  function open(args*){
    var id=global.__host(args.count?"Video.identity":"Video.missingArguments",this);
    // Native converts ttstr before Open enters its Close. A conversion
    // failure must leave the playing graph and its events live.
    var name=string(args[0]);
    global.__videoRun(this,id,"close");global.__videoRun(this,id,"open",name);
  }
  ${['play', 'stop', 'pause', 'rewind', 'close'].map((name) => `function ${name}(){${command},"${name}");}`).join('\n')}
  function prepare(){
    var id=${receiver};
    if(!global.__videoRun(this,id,"canPrepare"))return;
    global.__videoRun(this,id,"pause");global.__videoRun(this,id,"prepareRewind");
    global.__videoRun(this,id,"prepareArm");global.__videoRun(this,id,"play");
  }
  ${['setPos', 'setSize', 'setBounds'].map(name => {
    const count = name === 'setBounds' ? 4 : 2
    return `function ${name}(args*){
      var id=global.__host(args.count<${count}?"Video.missingArguments":"Video.identity",this);
      global.__host("Video.geometry",id,"${name}",${Array.from({ length: count }, (_, i) => `int(args[${i}])`).join(',')});
    }`
  }).join('\n')}
  function setSegmentLoop(args*){
    var id=global.__host(args.count<2?"Video.missingArguments":"Video.identity",this);
    global.__videoRun(this,id,"segment",int(args[0]),int(args[1]));
  }
  function cancelSegmentLoop(){${command},"segment",-1,-1);}
  function setPeriodEvent(args*){
    var id=${receiver};
    if(args.count<2)global.__videoRun(this,id,"set","periodEventFrame",args.count?int(args[0]):-1);
  }
  function cancelPeriodEvent(){${command},"set","periodEventFrame",-1);}
  function selectAudioStream(args*){
    var id=global.__host(args.count?"Video.identity":"Video.missingArguments",this);
    global.__videoRun(this,id,"audioStream",int(args[0]));
  }
  property enabledAudioStream{getter(){return ${command},"get","enabledAudioStream");}setter(value){${command},"audioStream",int(value));}}
  property enabledVideoStream{getter(){return ${command},"get","enabledVideoStream");}setter(value){${command},"videoStream",int(value));}}
  function setMixingLayer(args*){
    var id=global.__host(args.count?"Video.identity":"Video.missingArguments",this);
    global.__host("Video.mixingLayer",id,args[0]);
  }
  function resetMixingLayer(){global.__host("Video.mixingLayer",${receiver},null);}
  ${Object.entries(videoColorRanges).map(([name, range]) => `
    property ${name}{getter(){return ${command},"colorGet","${name}","");}setter(value){${command},"colorSet","${name}",real(value));}}
    ${Object.keys(range).map((field) => `property ${name}${field}{getter(){return ${command},"colorGet","${name}","${field}");}}`).join('\n')}
  `).join('\n')}
  ${Object.entries(eventArguments).map(([name, fields]) => `function ${name}(args*){
    var owner=global.__host("Video.window",this);
    if(owner===null)return;
    if(args.count<${fields.length})global.__host("Video.missingArguments");
    return global.__host("Window.action",owner,global.__host("TVP.record","type","${name}","target",this,${
      fields.map((field, index) => JSON.stringify(field) + ',args[' + index + ']').join(',')}));
  }`).join('\n')}
  ${[1, 2].map((channel) => `property layer${channel}{getter(){return global.__host("Video.layerGet",${receiver},${channel - 1});}setter(layer){global.__host("Video.layer",${receiver},${channel - 1},layer);}}`).join('\n')}
  ${['left', 'top', 'width', 'height', 'visible'].map((name) => `property ${name}{getter(){return ${command},"get","${name}");}setter(value){global.__host("Video.geometry",${receiver},"${name}",int(${name === 'visible' ? '!!value' : 'value'}));}}`).join('\n')}
  ${['loop', 'mode', 'position', 'frame', 'playRate', 'audioVolume', 'audioBalance', 'periodEventFrame', 'mixingMovieAlpha', 'mixingMovieBGColor'].map((name) => `property ${name}{getter(){return ${command},"get","${name}");}setter(value){${command},"set","${name}",${name === 'playRate' || name === 'mixingMovieAlpha' ? 'real' : 'int'}(${name === 'loop' ? '!!value' : 'value'}));}}`).join('\n')}
  // 2.32 delivers status via onStatusChanged. Keep the decoder observation
  // separate so games can define and update their own status member.
  property __videoStatus{getter(){return ${command},"get","status");}}
  ${['originalWidth', 'originalHeight', 'fps', 'numberOfFrame', 'totalTime', 'numberOfAudioStream', 'numberOfVideoStream', 'segmentLoopStartFrame', 'segmentLoopEndFrame'].map((name) => `property ${name}{getter(){return ${command},"get","${name}");}}`).join('\n')}
}
function __krkrVideoCallbacks(report){
 return function(movie,events,immediate){
  for(var i=0;i<events.count;i++){
   var event=events[i];
   if(!immediate || !global.System.eventDisabled){
    try{movie[event[0]](event[1]*);}catch(error){this.report(error);}
   }
  }
 } incontextof global.__host("TVP.record","report",report);
}
function __krkrVideoFrame(report){
 var body=function(movie,id,frame,layer,deferredPeriod){
  // A renderer may report -1 at clock frame zero. Only void denotes a
  // picture without a usable timeline. Such pictures still complete prepare.
  if(frame!==void && !global.System.eventDisabled){
   try{movie.onFrameUpdate(frame);}catch(error){this.report(error);}
  }
  if(!(isvalid movie))return;
  // The native WndProc rechecks the object latch AFTER onFrameUpdate. Its
  // callbacks can reopen, close or prepare the same object recursively.
  if(layer && global.__host("Video.preparePending",id)){
   if(!global.System.eventDisabled){
    try{movie.onPeriod(2);}catch(error){this.report(error);}
   }
   if(!(isvalid movie))return;
   global.__videoRun(movie,id,"pause");global.__videoRun(movie,id,"prepareRewind");
   global.__videoRun(movie,id,"prepareClear");
  }else if(deferredPeriod && frame!==void && frame>=0){
   // The original WndProc reads the cue AFTER the callback. Cancellation,
   // rearming, seeking and reopening in onFrameUpdate affect this same check.
   global.__videoRun(movie,id,"periodTake",frame);
  }
 } incontextof global.__host("TVP.record","report",report);
 return function(movie,frame,layer=true,deferredPeriod=false,epoch=0,token=0){
  var id=global.__host("Video.identity",movie);
  try{this.body(movie,id,frame,layer,deferredPeriod);}
  catch(error){
   if(deferredPeriod){try{global.__host("Video.frameDone",id,epoch,token);}catch(cleanup){global.Debug.message("Video callback cleanup: "+cleanup.message);}}
   throw error;
  }
  if(deferredPeriod)global.__host("Video.frameDone",id,epoch,token);
 } incontextof global.__host("TVP.record","body",body);
}
global.__host("Video.bindCallbacks",__krkrVideoCallbacks(global.__krkrImmediateError),__krkrVideoFrame(global.__krkrImmediateError));
delete global.__krkrVideoCallbacks;delete global.__krkrVideoFrame;delete global.__krkrImmediateError;
`
