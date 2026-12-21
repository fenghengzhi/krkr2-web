/** The native binding checks arity, converts the original variant, then
 * checks its Window/Layer instance. No rejected call may change the movie. */
export const videoArgumentSource = String.raw`
function movieBindingErrors(movie,win,layer,prefix){
 System.assignMessage("TJSBadParamCount",prefix+"-count");
 System.assignMessage("TJSVariantConvertErrorToObject",prefix+"-object");
 System.assignMessage("TVPSpecifyWindow",prefix+"-window");
 System.assignMessage("TVPSpecifyLayer",prefix+"-layer");
 var errors=[],fake=%[__id:1,__windowId:1];
 try{new VideoOverlay();}catch(e){errors.add(e.message);}
 try{movie.setPos(%[]);}catch(e){errors.add(e.message);}
 try{movie.setSize(64);}catch(e){errors.add(e.message);}
 try{movie.setBounds(1,2,3);}catch(e){errors.add(e.message);}
 try{movie.selectAudioStream();}catch(e){errors.add(e.message);}
 try{movie.setMixingLayer();}catch(e){errors.add(e.message);}
 try{movie.setSegmentLoop(4);}catch(e){errors.add(e.message);}
 try{movie.open();}catch(e){errors.add(e.message);}
 try{new VideoOverlay(void);}catch(e){errors.add(e.message);}
 try{new VideoOverlay(42);}catch(e){errors.add(e.message);}
 try{new VideoOverlay(null);}catch(e){errors.add(e.message);}
 try{new VideoOverlay(fake);}catch(e){errors.add(e.message);}
 try{new VideoOverlay(layer);}catch(e){errors.add(e.message);}
 try{movie.layer1="wrong";}catch(e){errors.add(e.message);}
 try{movie.layer2=void;}catch(e){errors.add(e.message);}
 try{movie.setMixingLayer(42);}catch(e){errors.add(e.message);}
 try{movie.layer1=fake;}catch(e){errors.add(e.message);}
 try{movie.layer2=win;}catch(e){errors.add(e.message);}
 try{movie.setMixingLayer(fake);}catch(e){errors.add(e.message);}
 return errors.join("|");
}
function closedMovieArguments(movie,win,layer,prefix){
 movie.mode=4294967298;
 movie.setBounds(7,9,64,48);
 movie.layer1=layer;
 movie.layer2=null;
 var errors=movieBindingErrors(movie,win,layer,prefix);
 var kind=typeof movie.status,missing=false;
 try{var direct=movie.status;}catch(e){missing=true;}
 return [errors,kind,int(missing),movie.mode,movie.left,movie.top,movie.width,movie.height,
  int(movie.layer1===layer),int(movie.layer2===null),movieReceiverCheck(movie,win,prefix)].join("|");
}
class SubtitleMovie extends VideoOverlay {
 var status="idle";
 function SubtitleMovie(win){super.VideoOverlay(win);}
 function onStatusChanged(value){status="chapter-"+value;}
}
function movieReceiverCheck(movie,win,prefix){
 System.assignMessage("TJSNativeClassCrash",prefix+"-receiver");
 var wrong=%[],methods=["open","play","stop","pause","rewind","close","prepare","setBounds",
  "setSize","setPos","setSegmentLoop","cancelSegmentLoop","setPeriodEvent","cancelPeriodEvent",
  "selectAudioStream","setMixingLayer","resetMixingLayer","onStatusChanged","onCallbackCommand","onPeriod","onFrameUpdate"];
 var rows=[];
 for(var i=0;i<methods.count;i++){
  try{(movie[methods[i]] incontextof wrong)();rows.add("miss");}catch(e){rows.add(e.message);}
 }
 var other=new SubtitleMovie(win);
 try{
  rows.add(other.status);other.onStatusChanged("pause");rows.add(other.status);
  (movie.setBounds incontextof other)(0x2000000000000b,13,80,45,0);
  (movie.setPeriodEvent incontextof other)(19);
  (movie.setPeriodEvent incontextof other)(8,3);
  rows.add([other.left,other.top,other.width,other.height,other.periodEventFrame,movie.left,movie.width].join(","));
 }catch(e){invalidate other;throw e;}
 invalidate other;
 return rows.join("|");
}
`

export const videoArgumentExpected = (prefix: string) =>
  [...Array<string>(8).fill('count'), 'object', 'object', 'window', 'window', 'window',
    'object', 'object', 'object', 'layer', 'layer', 'layer'].map(suffix => prefix + '-' + suffix).join('|')

export const videoArgumentCases = ['first', 'changed'].map(prefix => ({
  id: 'video-arguments-' + prefix, prefix,
  expected: videoArgumentExpected(prefix) + '|undefined|1|2|7|9|64|48|1|1|' +
    Array<string>(21).fill(prefix + '-receiver').join('|') + '|idle|chapter-pause|11,13,80,45,19,7,64',
}))
