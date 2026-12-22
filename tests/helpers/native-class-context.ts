// Compare the closure itself. Comparing a method result alone can miss
// a bound ObjThis on a class with static methods.
export const classContextCases = ['System', 'Storages', 'Clipboard', 'Debug', 'VideoOverlay'].map(name => ({
  id: 'class-context-' + name.toLowerCase(), name, expected: '1|0|1|0|1|1',
}))

export const classContextSource = String.raw`
function classContextObserve(value){
 var container=%[item:value],detached=value incontextof null;
 var explicitSelf=value incontextof value,borrowed=value incontextof container;
 return [int(value===detached),int(value===explicitSelf),int(container.item===value),
  int(value===borrowed),int((borrowed incontextof null)===value),
  int((detached incontextof value)===explicitSelf)].join("|");
}
`
