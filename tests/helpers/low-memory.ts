// Each insertion after the first is placed at the head of the collision
// chain. Original Array.assign enumerates that chain before its base slot.
// No dictionary reads may move the inserted keys before enumeration.
export const lowMemoryOrder = 'west,44,east,33,south,22,north,11'
// Read the third then fourth links, two deeper names and the base slot.
// Remove one promoted name, append a new one and refill the base slot.
export const lowMemoryChoices = [117, 94, 92, 95, 93,
  ...Array.from({ length: 91 }, (_, i) => 91 - i).filter(i => i !== 17), 200].join(',')
export const lowMemorySource = String.raw`
function memoryOrder(){
 var d=%[],a=[];
 d.north=11;d.south=22;d.east=33;d.west=44;
 a.assign(d);return a.join(",");
}
function memoryChoices(){
 var d=%[],entries=[],values=[];
 for(var i=0;i<96;i++)d["choice"+i]=i;
 if(d.choice93!=93)throw new Exception("third");
 if(d.choice92!=92)throw new Exception("fourth");
 if(d.choice17!=17)throw new Exception("deep");
 if(d.choice94!=94)throw new Exception("promoted");
 if(d.choice0!=0 || d.absent!==void)throw new Exception("base");
 delete d.choice17;
 if(d.choice17!==void)throw new Exception("deleted");
 d.choice117=117;
 delete d.choice0;d.choice200=200;
 entries.assign(d);
 for(var i=0;i<entries.count;i+=2){
  if(entries[i]!="choice"+entries[i+1])throw new Exception("pair");
  values.add(entries[i+1]);
 }
 return values.join(",");
}
function memoryReport(){
 var original=System.getArgument("-memusage"),before=memoryOrder();
 System.setArgument("-memusage","normal");
 System.graphicCacheLimit=gcsAuto;
 return [original,before,System.getArgument("-memusage"),memoryOrder(),System.graphicCacheLimit].join("|");
}
`
export const lowMemoryReport = (bytes: number) => ['low', lowMemoryOrder, 'normal', lowMemoryOrder, bytes].join('|')
