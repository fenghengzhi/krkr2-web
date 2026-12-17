// The SDK's native KAG parser and the Web binding use different numbers of
// TJS frames. Remove the parser entirely and observe the same assignment at
// the same call depth, without reading the field into another temporary.
export const releaseCases = ['temporary', 'local', 'clear-local', 'compact-before'] as const
// The same four observations were recorded on Windows by runs
// 50138995335, 50143035606 and 50147138661 (kag/dictionary-release.txt).
export const releaseExpected = {
  temporary: '0|0|1|1',
  local: '0|0|1|1',
  'clear-local': '0|0|1|1',
  'compact-before': '0|1|1|1',
} as const
export const releaseSource = String.raw`
var tagReleaseCounts=%[];
class TagReleaseWitness {
 var counts,key;
 function TagReleaseWitness(id){counts=global.tagReleaseCounts;key=id;}
 function finalize(){counts[key]++;}
}
function tagPutTemporary(box,id){box.payload=new TagReleaseWitness(id);}
function tagPutLocal(box,id){var item=new TagReleaseWitness(id);box.payload=item;}
function tagPutCleared(box,id){var item=new TagReleaseWitness(id);box.payload=item;item=void;}
function tagReleaseSample(id){
 var box=%[],again=%[],put=tagPutTemporary,other=id+"-other";
 if(id=="local")put=tagPutLocal;
 if(id=="clear-local")put=tagPutCleared;
 global.tagReleaseCounts[id]=0;global.tagReleaseCounts[other]=0;
 put(box,id);
 if(id=="compact-before")System.doCompact(clIdle);
 var before=global.tagReleaseCounts[id];
 (Dictionary.clear incontextof box)();
 var dropped=global.tagReleaseCounts[id];
 put(again,other);
 var reused=global.tagReleaseCounts[id];
 System.doCompact(clIdle);
 var compacted=global.tagReleaseCounts[id];
 return [before,dropped,reused,compacted].join("|");
}
`
