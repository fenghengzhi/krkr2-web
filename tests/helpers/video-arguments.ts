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
 return [errors,movie.status,movie.mode,movie.left,movie.top,movie.width,movie.height,
  int(movie.layer1===layer),int(movie.layer2===null)].join("|");
}
`

export const videoArgumentExpected = (prefix: string) =>
  [...Array<string>(8).fill('count'), 'object', 'object', 'window', 'window', 'window',
    'object', 'object', 'object', 'layer', 'layer', 'layer'].map(suffix => prefix + '-' + suffix).join('|')

export const videoArgumentCases = ['first', 'changed'].map(prefix => ({
  id: 'video-arguments-' + prefix, prefix,
  expected: videoArgumentExpected(prefix) + '|unload|2|7|9|64|48|1|1',
}))
