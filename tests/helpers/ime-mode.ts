// WindowIntf.cpp converts the write, WindowImpl leaves the form default
// alone. The focused Layer independently supplies the active setting.
export const imeExpected = {
  'ime-window': '0|0|0|0|1|0',
  'ime-modes': '0,1,2,3,4,5,6,7,8,9,10,11|0|0',
  'ime-focus': '1|6|0|1|9|0|6|0',
  'ime-integer': '6|12|1|12|0',
}
export const imeSource = String.raw`
function imeReadback(id,w,root,child){
 var rows=[],rejected=false;
 if(id=="ime-window"){
  rows.add(w.imeMode);
  w.imeMode=imClose;rows.add(w.imeMode);
  w.imeMode=imOpen;rows.add(w.imeMode);
  w.imeMode="6";rows.add(w.imeMode);
  try{w.imeMode=%[];}catch(e){rejected=true;}
  rows.add(int(rejected));rows.add(w.imeMode);
 }else if(id=="ime-modes"){
  var seen=[],modes=[imDisable,imClose,imOpen,imDontCare,imSAlpha,imAlpha,
   imHira,imSKata,imKata,imChinese,imSHanguel,imHanguel];
  for(var i=0;i<modes.count;i++){
   child.imeMode=modes[i];seen.add(child.imeMode);
  }
  rows.add(seen.join(","));rows.add(root.imeMode);rows.add(w.imeMode);
 }else if(id=="ime-focus"){
  root.focusable=child.focusable=true;
  root.imeMode=imHira;child.imeMode=imChinese;
  root.focus();w.imeMode=imAlpha;
  rows.add(int(w.focusedLayer===root));rows.add(root.imeMode);rows.add(w.imeMode);
  child.focus();w.imeMode=imClose;
  rows.add(int(w.focusedLayer===child));rows.add(child.imeMode);rows.add(w.imeMode);
  rows.add(root.imeMode);rows.add(w.imeMode);
 }else if(id=="ime-integer"){
  child.imeMode=4294967302;rows.add(child.imeMode);
  child.imeMode=12;rows.add(child.imeMode);
  try{child.imeMode=%[];}catch(e){rejected=true;}
  rows.add(int(rejected));rows.add(child.imeMode);rows.add(w.imeMode);
 }else throw new Exception("Unknown IME case");
 return rows.join("|");
}
`
