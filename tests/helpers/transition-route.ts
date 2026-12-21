// The author passes a bound TJS clock and an integer through macro
// parameters. Reading the tick back as text keeps it exact in the UI log.
export const chapterClock = String.raw`
var chapterVisits=0,chapterOwner=%[value:0,read:function(){return this.value;}];
function chapterPrepare(){
 var mp=global.kag.conductor.macroParams,owner=global.chapterOwner;
 owner.value=0;
 mp.duration=int("22517998136852480");
 mp.clock=owner.read incontextof owner;
}
function chapterSeek(value){
 global.chapterOwner.value=int(value);
 global.kag.fore.base.update();
 global.kag.update();
 return string(global.chapterOwner.value);
}
function chapterState(){
 var k=global.kag;
 return [k.currentLabel,k.conductor.status,k.conductor.lastTagName,int(k.transCount),
  int(k.fore.base.inTransition),global.chapterVisits].join("|");
}
Debug.message("chapter-clock-ready");
`

export const chapterStory = String.raw`[macro name=chapterroll][eval exp="chapterPrepare()"][trans method=scroll from=left stay=nostay time=%duration children=false selfupdate=1 callback=%clock][endmacro]
[image layer=base page=fore storage=transition-red]
[position layer=message0 page=fore left=16 top=64 width=608 height=384 visible=true]
*menu|The crossing
[cm][hr][nowait]AT THE DOCK[endnowait][r]
[link target=*pass]Take the ferry[endlink]
[s]
*pass
[backlay]
[image layer=base page=back storage=transition-blue]
[chapterroll]
[wt canskip=false]
*arrived|The far shore
[eval exp="global.chapterVisits++"]
[cm][hr][nowait]THE FAR SHORE[endnowait][r]
[link target=*finish]Leave the ferry[endlink]
[s]
*finish
[cm][hr][nowait]CROSSING COMPLETE[endnowait]
[s]
`
