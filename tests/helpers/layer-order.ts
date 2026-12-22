// Sequential sibling observations, then independent callbacks and transitions.
export const layerOrderCases = [
  { id: 'order-append', expected: '1|portrait:1000,history:2000000,notice:2000001|notice' },
  { id: 'order-tie', expected: '1|portrait:1000,notice:2000000,history:2000000|history' },
  { id: 'order-repeat-tie', expected: '1|portrait:1000,history:2000000,notice:2000000|notice' },
  { id: 'order-reparent', expected: '2000000|1|portrait:1000,history:2000000,notice:2000001|notice' },
  { id: 'order-rejected-move', expected: '1|0|portrait:0,history:1,notice:2|notice' },
  { id: 'order-signed', expected: '1|history:-1,portrait:0,notice:2|notice' },
  { id: 'order-relative', expected: '0|notice:0,history:1,portrait:2|portrait' },
  { id: 'order-sibling-hit', expected: 'portrait,history,notice,history' },
  { id: 'order-nested-hit', expected: 'portrait,history,1,portrait' },
  { id: 'order-query-args', expected: 'order-count,order-count,portrait,history' },
  { id: 'order-visit-rejoin', expected: 'story|story|choice|choice' },
  { id: 'order-visit-reorder', expected: 'choice|choice|story|story' },
  { id: 'order-visit-add', expected: 'choice|choice|extra|extra' },
  { id: 'order-visit-unwind', expected: 'choice|hit-cancelled|story|story' },
  { id: 'order-visit-disabled', expected: 'cover|story|story|1|story' },
  { id: 'order-visit-paint', expected: 'cover|story|story|1|1|0' },
  { id: 'order-visit-paint-rejoin', expected: 'cover|choice|choice|1|0|1' },
  { id: 'order-visit-copy', expected: 'choice|choice|story|story|1,1|1,1' },
  { id: 'order-visit-copy-rejoin', expected: 'story|story|choice|choice|1,1|1,1' },
  { id: 'order-dump-tree', expected: '1|Title (0,0)-(64,48) (64x48) visible index=0 ltOpaque|  Page (-2,3)-(18,13) (20x10) invisible index=-7 p ltAlpha|    <noname> (5,-1)-(15,3) (10x4) visible index=0 PsOverlay|  Help (20,8)-(31,20) (11x12) visible index=40 ltAddAlpha' },
  { id: 'order-dump-subtree', expected: '1|Page (-2,3)-(18,13) (20x10) invisible index=-7 p ltAlpha|  <noname> (5,-1)-(15,3) (10x4) visible index=0 PsOverlay' },
  { id: 'order-trans-absolute-tree', expected: 'a:10,block:20,b:30|b|0,1|a,b|1' },
  { id: 'order-trans-absolute-nodes', expected: 'a:10,block:20,b:30|b|0,1|b,a|1' },
  { id: 'order-trans-relative-tree', expected: 'b:0,block:1,a:2|block|0,1|a,b|1' },
  { id: 'order-trans-relative-nodes', expected: 'b:0,block:1,a:2|block|0,1|b,a|1' },
  { id: 'order-trans-mixed-parents', expected: 'pblock:10,b:11|qblock:0,a:1|b|0,1|1' },
  { id: 'order-trans-reverse-parents', expected: 'pblock:0,b:1|qblock:10,a:11|b|0,1|1' },
  { id: 'order-trans-absolute-parents', expected: 'pblock:10,b:40|a:20,qblock:30|b|0,1|1' },
] as const

export const layerOrderSource = String.raw`
System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;
var orderWindow=new Window(),orderRoot=new Layer(orderWindow,null);
orderWindow.setInnerSize(32,32);orderWindow.add(orderRoot);orderRoot.setSize(32,32);
function orderPanel(title,color){
 var layer=new Layer(orderWindow,orderRoot);orderWindow.add(layer);
 layer.name=title;layer.type=ltOpaque;layer.setSize(32,32);
 layer.fillRect(0,0,32,32,color);layer.visible=true;
 return layer;
}
var orderPortrait=orderPanel("portrait",0xffa03020),orderHistory=orderPanel("history",0xff20a030),orderNotice;
orderPortrait.absolute=1000;orderHistory.absolute=2000000;
orderWindow.visible=true;
function transitionOrderPanel(win,parent,title,color){
  var layer=new Layer(win,parent);win.add(layer);layer.name=title;layer.type=ltOpaque;layer.holdAlpha=false;
  layer.setSize(32,32);layer.fillRect(0,0,32,32,color);layer.visible=true;return layer;
}
function transitionOrderRow(parent){var list=parent.children,values=[];
 for(var i=0;i<list.count;i++)values.add(list[i].name+":"+list[i].absolute);return values.join(",");}
function orderVisitChange(s){
 if(s.kind.indexOf("rejoin")>=0)s.choice.parent=s.root;
 else if(s.kind=="order-visit-add")global.transitionOrderPanel(s.win,s.root,"extra",0xff606060);
 else s.story.bringToFront();
 var live=s.root.children;s.latest=live[live.count-1].name;
}
function orderVisitRun(id,win){
 var root=new Layer(win,null);win.add(root);root.setSize(32,32);win.setInnerSize(32,32);
 var saved=new Layer(win,root);win.add(saved);saved.visible=false;saved.setImageSize(32,32);
 var story=global.transitionOrderPanel(win,root,"story",0xffc83c14);
 var choice=global.transitionOrderPanel(win,root,"choice",0xff208040);
 var cover=global.transitionOrderPanel(win,root,"cover",0xff2060d0);
 var s=%[win:win,root:root,story:story,choice:choice,cover:cover,kind:id,done:false,paints:0,
  saved:saved,capture:id.indexOf("order-visit-copy")==0];
 if(id=="order-visit-disabled"){
  story.onNodeDisabled=function(){
   global.orderVisitChange(this);this.nested=this.root.getLayerAt(8,8,false,true).name;
  } incontextof s;
  root.enabled=false;
  var rows=[s.nested,s.latest,root.getLayerAt(8,8,false,true).name,int(root.getLayerAt(8,8)===null)];
  root.enabled=true;rows.add(root.getLayerAt(8,8).name);return rows.join("|");
 }
 if(id.indexOf("order-visit-paint")==0){
  story.onPaint=function(){
   global.orderVisitChange(this);this.nested=this.root.getLayerAt(8,8).name;
  } incontextof s;
  choice.onPaint=function(){this.paints++;} incontextof s;
  story.callOnPaint=true;choice.callOnPaint=true;
  saved.piledCopy(0,0,root,0,0,32,32);
  var color=id=="order-visit-paint"?0xc83c14:0x208040;
  return [s.nested,s.latest,root.getLayerAt(8,8).name,int(saved.getMainPixel(8,8)==color),
   s.paints,int(choice.callOnPaint)].join("|");
 }
 if(s.capture)cover.setSize(16,32);
 cover.onHitTest=function(x,y,hit){
  if(!this.done){
   this.done=true;global.orderVisitChange(this);
   this.nested=this.cover.getLayerAt(x,y,true).name;
   if(this.kind=="order-visit-unwind")throw new global.Exception("hit-cancelled");
   if(this.capture){
    this.saved.piledCopy(0,0,this.root,0,0,32,32);
    var right=this.kind=="order-visit-copy"?0x208040:0xc83c14;
    this.during=[int(this.saved.getMainPixel(8,8)==0x2060d0),int(this.saved.getMainPixel(24,8)==right)].join(",");
   }
  }
  (global.Layer.onHitTest incontextof this.cover)(x,y,false);
 } incontextof s;
 var outer;
 try{outer=root.getLayerAt(8,8).name;}catch(e){outer=e.message;}
 var result=[s.nested,outer,s.latest,root.getLayerAt(8,8).name];
 if(s.capture){
  root.update();saved.piledCopy(0,0,root,0,0,32,32);
  var front=id=="order-visit-copy"?0xc83c14:0x208040;
  result.add(s.during);result.add([int(saved.getMainPixel(8,8)==front),int(saved.getMainPixel(24,8)==front)].join(","));
 }
 return result.join("|");
}
function orderVisitObserve(id){
 var win=new Window(),result;
 try{result=global.orderVisitRun(id,win);}catch(e){invalidate win;throw e;}
 invalidate win;return result;
}
function transitionOrderRun(id){
 var win=new Window(),root=new Layer(win,null);win.add(root);root.setSize(96,32);win.setInnerSize(96,32);win.visible=true;
 var separate=id.indexOf("parents")>=0,p=root,q=root;
 if(separate){p=transitionOrderPanel(win,root,"p",0xff101010);q=transitionOrderPanel(win,root,"q",0xff101010);q.left=48;}
 var a,block,b,pblock,qblock;
 if(separate){
  pblock=transitionOrderPanel(win,p,"pblock",0xff208040);a=transitionOrderPanel(win,p,"a",0xffc83c14);
  qblock=transitionOrderPanel(win,q,"qblock",0xff208040);b=transitionOrderPanel(win,q,"b",0xff2060d0);
  if(id!="order-trans-reverse-parents"){pblock.absolute=10;a.absolute=20;}
  if(id!="order-trans-mixed-parents"){qblock.absolute=id=="order-trans-absolute-parents"?30:10;b.absolute=id=="order-trans-absolute-parents"?40:20;}
 }else{
  a=transitionOrderPanel(win,root,"a",0xffc83c14);block=transitionOrderPanel(win,root,"block",0xff208040);b=transitionOrderPanel(win,root,"b",0xff2060d0);
  if(id.indexOf("absolute")>=0){a.absolute=10;block.absolute=20;b.absolute=30;}
 }
 b.visible=false;
 var ca=new Layer(win,a),cb=new Layer(win,b),completion=%[a:a,b:b,count:0];win.add(ca);win.add(cb);
 a.onTransitionCompleted=function(dest,src){if(dest!==this.a || src!==this.b)throw new Exception("Transition identity");this.count++;} incontextof completion;
 a.beginTransition("crossfade",id.indexOf("nodes")<0,b,%[time:1000,selfupdate:true]);a.stopTransition();
 var result=separate ? [transitionOrderRow(p),transitionOrderRow(q),root.getLayerAt(8,8).name,int(a.visible)+","+int(b.visible),completion.count].join("|") :
  [transitionOrderRow(root),root.getLayerAt(8,8).name,int(a.visible)+","+int(b.visible),ca.parent.name+","+cb.parent.name,completion.count].join("|");
 invalidate win;return result;
}
var layerDumpRows=[];
function layerDumpObserver(line){
 var objectBegin=line.indexOf(" (object 0x"),nativeBegin=line.indexOf(" (native 0x");
 if(objectBegin<9 || nativeBegin<=objectBegin)return;
 var tail=line.substr(nativeBegin),end=tail.indexOf(") ");
 if(end<0)return;
 // Strip only the clock and the two process-specific addresses.
 global.layerDumpRows.add(line.substr(9,objectBegin-9)+tail.substr(end+1));
}
function layerDumpOrder(subtree,fileLog=false){
 var win=new Window(),root=new Layer(win,null),help=new Layer(win,root),
  page=new Layer(win,root),note=new Layer(win,page);
 win.add(root);win.add(help);win.add(page);win.add(note);
 root.setSize(64,48);root.name="Title";
 help.name="Help";help.setPos(20,8,11,12);help.visible=true;help.type=ltAddAlpha;
 page.name="Page";page.setPos(-2,3,20,10);page.visible=false;page.setProvincePixel(0,0,9);
 note.name="";note.setPos(5,-1,10,4);note.visible=true;note.opacity=0;note.type=ltPsOverlay;
 help.absolute=40;page.absolute=-7;
 global.layerDumpRows=[];
 if(!fileLog)Debug.addLoggingHandler(layerDumpObserver);
 var receiver=subtree?page:root,ok;
 try{ok=int(receiver.dump(17)===void);}
 catch(e){if(!fileLog)Debug.removeLoggingHandler(layerDumpObserver);invalidate win;throw e;}
 if(!fileLog)Debug.removeLoggingHandler(layerDumpObserver);
 var row=fileLog?string(ok):ok+"|"+global.layerDumpRows.join("|");
 invalidate win;return row;
}
function layerOrderRun(id,fileLog=false){
 if(id.indexOf("order-visit-")==0)return orderVisitObserve(id);
 if(id=="order-dump-tree" || id=="order-dump-subtree")return layerDumpOrder(id=="order-dump-subtree",fileLog);
 if(id.indexOf("order-trans-")==0)return transitionOrderRun(id);
 var prefix="";
 if(id=="order-append")orderNotice=orderPanel("notice",0xff3020a0);
 if(id=="order-tie")orderNotice.absolute=orderHistory.absolute;
 if(id=="order-repeat-tie")orderHistory.absolute=orderHistory.absolute;
 if(id=="order-reparent"){
  orderHistory.absoluteOrderMode=true;orderNotice.parent=orderHistory;
  prefix=orderNotice.absolute+"|";orderNotice.parent=orderRoot;
 }
 if(id=="order-rejected-move"){
  var rejected=0;try{orderHistory.moveBefore(orderHistory);}catch(e){rejected=1;}
  prefix=rejected+"|";
 }
 if(id=="order-signed")orderHistory.absolute=4294967295;
 if(id=="order-relative")orderNotice.order=4294967295;
 if(id=="order-sibling-hit"){
  orderPortrait.setPos(10,7,12,10);orderHistory.setPos(2,3,20,16);
  return [orderHistory.getLayerAt(10,6).name,orderPortrait.getLayerAt(2,2,true).name,
   orderHistory.getLayerAt(-1,-1).name,orderPortrait.getLayerAt(0x4000000000000002,2,true).name].join(",");
 }
 if(id=="order-nested-hit"){
  var holder=new Layer(orderWindow,orderHistory),caller=new Layer(orderWindow,holder);
  orderWindow.add(caller);caller.setPos(3,2);
  var nested=caller.getLayerAt(8,3).name;invalidate holder;
  if(caller.parent!==null)throw new Exception("Retired parent still attached");
  var detached=caller.getLayerAt(8,3,true).name;
  orderPortrait.enabled=false;
  return [nested,detached,int(orderHistory.getLayerAt(10,6)===null),orderHistory.getLayerAt(10,6,false,true).name].join(",");
 }
 if(id=="order-query-args"){
  System.assignMessage("TJSBadParamCount","order-count");var errors=[];
  try{orderHistory.getLayerAt();}catch(e){errors.add(e.message);}
  try{orderHistory.getLayerAt(1);}catch(e){errors.add(e.message);}
  errors.add(orderHistory.getLayerAt(10,6,false,0.5).name);
  errors.add(orderPortrait.getLayerAt(2,2,%[],true).name);return errors.join(",");
 }
 var children=orderRoot.children,rows=[];
 for(var i=0;i<children.count;i++)rows.add(children[i].name+":"+children[i].absolute);
 return prefix+int(orderRoot.absoluteOrderMode)+"|"+rows.join(",")+"|"+orderRoot.getLayerAt(8,8).name;
}
function layerOrderClose(){invalidate orderWindow;}
`
