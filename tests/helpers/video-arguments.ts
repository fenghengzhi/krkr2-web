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

// Separate from the invalid-constructor probes. No external codec is
// needed for a stock VideoOverlay to forward these four kinds of events.
export const videoActionCases = [
  { id: 'movie-action-arity', expected: 'cue-count|cue-count|cue-count|cue-count|cue-count|0|0' },
  { id: 'movie-action-receiver', expected: '1|1|1|1|1|1|1|1|1|3|2' },
  { id: 'movie-action-context', expected: 'credits|chapter|1|1|gallery|1|1|1|1' },
  // SetBounds in vomLayer leaves the original overlay rectangle untouched.
  { id: 'movie-action-globals', expected: '1|0|0|320|240|19|1|1|1|1|1|2' },
  { id: 'movie-collapsed-rectangle', expected: '8,12,0,48,1|8,12,64,-2,1|8,12,64,-2,1|14,21,72,54,1' },
] as const

export const videoActionSource = String.raw`
class MovieCueWindow extends Window {
 var reads=0,armed=false;
 function MovieCueWindow(){super.Window();}
 function deliver(event){
  if(event.type=="onCallbackCommand" && event.command=="throw")throw new global.Exception("cue-failed");
  return event;
 }
 property action { getter(){
  if(armed)reads++;
  return deliver incontextof this;
 } }
}
function movieRectangle(movie){
 return [movie.left,movie.top,movie.width,movie.height,movie.visible].join(",");
}
function movieActionObserve(id){
 var a=new MovieCueWindow(),b=new MovieCueWindow(),movie=new VideoOverlay(a),other=new VideoOverlay(b);
 var savedArray=global.Array,savedDictionary=global.Dictionary,words=%[page:1],pages=["intro"],rows=[];
 var failed=false,problem;
 try{
  a.armed=b.armed=true;
  if(id=="movie-action-arity"){
   global.System.assignMessage("TJSBadParamCount","cue-count");
   try{movie.onStatusChanged();rows.add("miss");}catch(e){rows.add(e.message);}
   try{movie.onFrameUpdate();rows.add("miss");}catch(e){rows.add(e.message);}
   try{movie.onPeriod();rows.add("miss");}catch(e){rows.add(e.message);}
   try{movie.onCallbackCommand();rows.add("miss");}catch(e){rows.add(e.message);}
   try{movie.onCallbackCommand("subtitle");rows.add("miss");}catch(e){rows.add(e.message);}
   rows.add(a.reads);rows.add(b.reads);
  }else if(id=="movie-action-receiver"){
   var status=movie.onStatusChanged("play"),frame=(movie.onFrameUpdate incontextof other)(0x20000000000001);
   var cue=movie.onPeriod(1),subtitle=(movie.onCallbackCommand incontextof other)("subtitle",words,38);
   rows.add(int(status instanceof "Dictionary" && status.type=="onStatusChanged" && status.status=="play"));
   rows.add(int(frame.type=="onFrameUpdate" && frame.frame===0x20000000000001));
   rows.add(int(cue.type=="onPeriod" && cue.reason===1));
   rows.add(int(subtitle.type=="onCallbackCommand" && subtitle.command=="subtitle" && subtitle.arg===words));
   rows.add(int(cue!==status && subtitle!==frame));rows.add(int(status.target===movie && cue.target===movie));
   rows.add(int(frame.target===other && subtitle.target===other));
   try{movie.onCallbackCommand("throw",void);rows.add(0);}catch(e){rows.add(int(e.message=="cue-failed"));}
   rows.add(int(isvalid movie));rows.add(a.reads);rows.add(b.reads);
  }else if(id=="movie-action-context"){
   var screen=new Window(),page=%[title:"credits"];
   screen.title="screen";
   screen.action=function(e){
    if(e.type=="onCallbackCommand"){e.title=this.title;return e;}
   } incontextof null;
   var bound=new VideoOverlay(screen incontextof page);
   var first=(movie.onCallbackCommand incontextof bound)("chapter",words);
   rows.add(first.title);rows.add(first.command);rows.add(int(first.arg===words));rows.add(int(first.target===bound));
   page.title="gallery";page=void;
   var next=bound.onCallbackCommand("resume",pages);
   rows.add(next.title);rows.add(int(next.arg===pages));rows.add(int(next.target===bound));
   var primary=new Layer(screen,null),text=new Layer(screen,primary);
   bound.layer1=primary incontextof text;bound.layer2=text incontextof primary;
   rows.add(int(bound.layer1===primary));rows.add(int(bound.layer2===text));
   bound.layer1=null;bound.layer2=null;invalidate text;invalidate primary;
   invalidate bound;invalidate screen;
  }else if(id=="movie-collapsed-rectangle"){
   movie.visible=true;movie.setBounds(8,12,0,48);rows.add(movieRectangle(movie));
   movie.setSize(64,-2);rows.add(movieRectangle(movie));
   movie.mode=vomLayer;movie.setBounds(1,3,10,20);rows.add(movieRectangle(movie));
   movie.mode=vomMixer;movie.height=54;movie.width=72;movie.setPos(14,21);rows.add(movieRectangle(movie));
  }else if(id=="movie-action-globals"){
   global.Array=pages;global.Dictionary=words;
   movie.mode=vomLayer;movie.setBounds(9,13,80,45);movie.setPeriodEvent(19);
   movie.setSegmentLoop(3,15);movie.cancelSegmentLoop();movie.prepare();
   rows.add(movie.mode);rows.add(movie.left);rows.add(movie.top);rows.add(movie.width);rows.add(movie.height);
   rows.add(movie.periodEventFrame);
   var label=movie.onCallbackCommand("text",pages),hold=movie.onStatusChanged(void);
   rows.add(int(label.arg===pages));rows.add(int(hold.status===void));
   rows.add(int(label.target===movie && hold.target===movie));
   rows.add(int(global.Array===pages));rows.add(int(global.Dictionary===words));rows.add(a.reads);
  }
 }catch(e){failed=true;problem=e;}
 global.Array=savedArray;global.Dictionary=savedDictionary;
 a.armed=b.armed=false;invalidate movie;invalidate other;invalidate a;invalidate b;
 if(failed)throw problem;
 return rows.join("|");
}
`
