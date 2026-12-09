/** Fixed 2.32stable MIDIIntf/CDDAIntf call SetLooping(*param), whose sole
 * overload is bool (MIDIImpl.h:98, CDDAImpl.h:72). tjsVariant.h:894–907
 * directly tests a Real, but sends String through AsInteger. These scalar
 * expectations are source-derived; the ordinary SDK run supplies observations. */
export const soundLoopingExpected = {
  'midi-loop-boolean': '0,1,1,0,1,0|1|1|1|0',
  'cdda-loop-boolean': '0,1,1,0,1,0|1|1|1|0',
} as const

export const soundLoopingSource = String.raw`
var soundLoopReads=0;
function soundLoopOnce(){soundLoopReads++;return -0.5;}
function soundLoopObserve(kind){
 var sound=kind=="midi"?new MIDISoundBuffer(null):new CDDASoundBuffer(null),result,failed=false,primary;
 try{
  var values=[0,0.5,-0.5,"0.5","1",0],seen=[];
  for(var i=0;i<values.count;i++){sound.looping=values[i];seen.add(sound.looping);}
  soundLoopReads=0;sound.looping=soundLoopOnce();
  result=seen.join(",")+"|"+sound.looping+"|"+soundLoopReads;
  sound.stop();result+="|"+sound.looping;
  sound.volume=0.5;result+="|"+sound.volume;
 }catch(e){failed=true;primary=e;}
 try{invalidate sound;}catch(e){if(!failed)throw e;Debug.message("sound-loop-cleanup:"+e.message);}
 if(failed)throw primary;
 return result;
}
`
