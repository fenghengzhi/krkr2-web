// Each insertion after the first is placed at the head of the collision
// chain. Original Array.assign enumerates that chain before its base slot.
// No dictionary reads may move the inserted keys before enumeration.
export const lowMemoryOrder = 'west,44,east,33,south,22,north,11'
export const lowMemorySource = String.raw`
function memoryOrder(){
 var d=%[],a=[];
 d.north=11;d.south=22;d.east=33;d.west=44;
 a.assign(d);return a.join(",");
}
function memoryReport(){
 var original=System.getArgument("-memusage"),before=memoryOrder();
 System.setArgument("-memusage","normal");
 System.graphicCacheLimit=gcsAuto;
 return [original,before,System.getArgument("-memusage"),memoryOrder(),System.graphicCacheLimit].join("|");
}
`
export const lowMemoryReport = (bytes: number) => ['low', lowMemoryOrder, 'normal', lowMemoryOrder, bytes].join('|')
