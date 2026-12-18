// Use the same helpers in a plain Web VM, a game session and the stock player.
// The arguments span the slot range of a returned constructor and its locals.
// Calling the next function with no arguments writes void into all 16 slots.
export const reuseFrameSource = `
function reuseReturnedFrame(a,b,c,d,e,f,g,h,i,j,k,l,m,n,o,p){return 1;}
`

export const returnedMenuSource = String.raw`
class OwnedMenu extends MenuItem {
  function OwnedMenu(owner=null,caption="item"){super.MenuItem(owner,caption);}
  function finalize(){menuItemDeaths++;}
}
function menuDropParent(){var parent=new MenuItem(null),child=new OwnedMenu();parent.add(child);return child;}
`

export const resurrectionSource = String.raw`
var resurrected;
class ResurrectFinal {
 function finalize(){
  lifetimeLog+="R";
  if(lifetimeLog==="R"){resurrected=this;throw new Exception("resurrect-first");}
 }
}
function makeResurrect(){var object=new ResurrectFinal();}
function observeResurrection(){
 var message="",atReturn="unreached";
 try{makeResurrect();atReturn=lifetimeLog;reuseReturnedFrame();}
 catch(e){message=e.message;}
 var valid=int(isvalid resurrected),caught=int(message.indexOf("resurrect-first")>=0),after=lifetimeLog;
 if(valid)invalidate resurrected;
 delete global.resurrected;
 return [atReturn,caught,valid,after,lifetimeLog].join("|");
}
`

export const returnedCases = [
  { id: 'local-reuse', expression: 'observeReturnedLocal(false)', expected: '0|1|1' },
  { id: 'local-compact', expression: 'observeReturnedLocal(true)', expected: '0|1|1' },
  { id: 'menu-reuse', expression: 'observeReturnedMenu(false)', expected: '1|0|0|1' },
  { id: 'menu-compact', expression: 'observeReturnedMenu(true)', expected: '1|0|0|1' },
  { id: 'resurrection', expression: 'observeResurrection()', expected: '|1|1|R|RR' },
] as const

export const returnedObjectSource = reuseFrameSource + returnedMenuSource + resurrectionSource + String.raw`
System.exitOnNoWindowStartup=false;
var menuItemDeaths=0,returnedDeaths=0,lifetimeLog="";
class ReturnedLocal {
 function finalize(){returnedDeaths++;}
}
function makeReturnedLocal(){var item=new ReturnedLocal();}
function observeReturnedLocal(compactFirst){
 System.doCompact(clIdle);returnedDeaths=0;
 makeReturnedLocal();
 var before=returnedDeaths;
 if(compactFirst)System.doCompact(clIdle);else reuseReturnedFrame();
 var after=returnedDeaths;
 System.doCompact(clIdle);
 return [before,after,returnedDeaths].join("|");
}
function observeReturnedMenu(compactFirst){
 System.doCompact(clIdle);menuItemDeaths=0;
 var child=menuDropParent(),before=int(isvalid child);
 if(compactFirst)System.doCompact(clIdle);else reuseReturnedFrame();
 var after=int(isvalid child);
 System.doCompact(clIdle);
 return [before,after,int(isvalid child),menuItemDeaths].join("|");
}
`
