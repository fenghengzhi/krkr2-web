export function videoCdGameSource(file: string, checkRejected = false) { return String.raw`
System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;
var vcdWindow=new Window();vcdWindow.caption="Video CD chapter";vcdWindow.setInnerSize(352,352);
var vcdRoot=new Layer(vcdWindow,null);vcdWindow.add(vcdRoot);vcdRoot.setSize(352,352);
vcdRoot.holdAlpha=false;vcdRoot.fillRect(0,0,352,352,0xff102030);
var vcdPicture=new Layer(vcdWindow,vcdRoot);vcdWindow.add(vcdPicture);vcdPicture.setSize(352,288);vcdPicture.visible=true;
var vcdMovie=new VideoOverlay(vcdWindow);vcdMovie.mode=vomLayer;vcdMovie.layer1=vcdPicture;
var vcdChapter=0;
for(var i=0;i<3;i++){
 var button=new Layer(vcdWindow,vcdRoot);vcdWindow.add(button);button.setPos(i*112,300,108,40);
 button.holdAlpha=false;button.fillRect(0,0,108,40,[0xff804020,0xff208040,0xff404080][i]);
 button.holdAlpha=true;
 button.font.height=14;button.drawText(8,10,["Chapter scene","Play film","Continue"][i],0xffffff);button.visible=true;
 if(i==0)button.onClick=function(){global.vcdMovie.pause();global.vcdMovie.position=2000;global.Debug.message("vcd-seek:"+global.vcdMovie.position+":"+global.vcdMovie.frame+":"+global.vcdMovie.__videoStatus);};
 else if(i==1)button.onClick=function(){
  global.vcdMovie.position=0;
  global.Debug.message("vcd-return:"+global.vcdMovie.position+":"+global.vcdMovie.frame+":"+global.vcdMovie.__videoStatus);
  global.vcdMovie.play();global.Debug.message("vcd-play:"+global.vcdMovie.__videoStatus);
 };
 else button.onClick=function(){global.vcdMovie.stop();global.vcdPicture.visible=false;global.vcdRoot.fillRect(0,0,352,288,0xff208040);global.vcdChapter=1;global.Debug.message("vcd-chapter:"+global.vcdChapter+":"+global.vcdMovie.__videoStatus);};
}
vcdWindow.visible=true;
${checkRejected ? `
try{vcdMovie.open("non-video.dat");}catch(e){Debug.message("vcd-rejected:"+vcdMovie.__videoStatus+":"+e.message);}
` : ''}
vcdMovie.open(${JSON.stringify(file)});
Debug.message("vcd-open:"+[vcdMovie.originalWidth,vcdMovie.originalHeight,int(vcdMovie.fps),vcdMovie.numberOfAudioStream,vcdMovie.numberOfVideoStream].join(":"));
vcdMovie.pause();vcdMovie.frame=0;
Debug.message("vcd-ready:"+vcdMovie.position+":"+vcdMovie.__videoStatus);
` }
