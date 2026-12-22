/** Original VideoOvlImpl EC_UPDATE assigns MainImage, retaining the bound
 * Layer's same-size province and clip. Two video panels have distinct regions. */
export const videoHotspotSource = String.raw`
var hpWindow=new Window();hpWindow.caption="Movie choices";hpWindow.setInnerSize(160,80);
var hpRoot=new Layer(hpWindow,null);hpWindow.add(hpRoot);hpRoot.setSize(160,80);
hpRoot.holdAlpha=false;hpRoot.fillRect(0,0,160,80,0xff102030);
var hpLeft=new Layer(hpWindow,hpRoot),hpRight=new Layer(hpWindow,hpRoot);
hpWindow.add(hpLeft);hpWindow.add(hpRight);hpLeft.setSize(64,48);hpRight.setPos(80,0,64,48);
hpLeft.visible=hpRight.visible=true;hpLeft.hitType=hpRight.hitType=htProvince;hpLeft.hitThreshold=hpRight.hitThreshold=0;
var hpLeftClicks=0,hpRightClicks=0,hpMisses=0,hpPhase=0,hpActive=false,hpFrames=0,hpLoops=0,hpLastFrame=-1;
var hpSelectionFrames=[];
function hpChoices(){return [hpLeftClicks,hpRightClicks,hpMisses].join("|");}
function hpPlanes(){return [hpLeft.getProvincePixel(8,8),hpLeft.getProvincePixel(32,24),
 hpRight.getProvincePixel(40,8),hpRight.getProvincePixel(8,8),
 hpLeft.clipLeft,hpLeft.clipTop,hpLeft.clipWidth,hpLeft.clipHeight,
 hpRight.clipLeft,hpRight.clipTop,hpRight.clipWidth,hpRight.clipHeight].join("|");}
hpLeft.onClick=function(){global.hpLeftClicks++;global.Debug.message("movie-choice:"+global.hpChoices());};
hpRight.onClick=function(){global.hpRightClicks++;global.Debug.message("movie-choice:"+global.hpChoices());};
hpRoot.onClick=function(){global.hpMisses++;global.Debug.message("movie-choice:"+global.hpChoices());};
function hpDone(){hpActive=false;hpMovie.pause();hpWindow.update();Debug.message("movie-choice-done:"+hpPhase);}
class ChoiceMovie extends VideoOverlay {
 function ChoiceMovie(w){super.VideoOverlay(w);}
 function onFrameUpdate(f){
  if(global.hpPhase==2)global.hpSelectionFrames.push(f);
  if(!global.hpActive)return;
  if(f!=global.hpLastFrame){global.hpFrames++;global.hpLastFrame=f;}
  if(global.hpPhase==1 && global.hpFrames>=3)global.hpDone();
  else if(global.hpPhase==3 && global.hpLoops>=1 && f>=2)global.hpDone();
 }
 function onPeriod(reason){if(global.hpActive && reason==0)global.hpLoops++;}
}
var hpMovie=new ChoiceMovie(hpWindow);hpMovie.mode=vomLayer;hpMovie.layer1=hpLeft;hpMovie.layer2=hpRight;
hpMovie.open("colors.mp4");hpMovie.pause();hpMovie.frame=0;
hpLeft.face=dfProvince;hpLeft.fillRect(8,8,16,16,7);hpLeft.face=dfAuto;
hpRight.face=dfProvince;hpRight.fillRect(40,8,16,16,9);hpRight.face=dfAuto;
hpLeft.setClip(1,2,3,4);hpRight.setClip(4,3,2,5);
function hpNext(){
 if(hpActive || hpPhase>=3)return;
 hpPhase++;hpFrames=0;hpLoops=0;hpLastFrame=-1;
 if(hpPhase==2){hpMovie.frame=12;hpDone();return;}
 if(hpPhase==3){hpMovie.rewind();hpMovie.loop=true;}
 hpActive=true;hpMovie.play();Debug.message("movie-choice-start:"+hpPhase);
}
var hpNextButton=new Layer(hpWindow,hpRoot);hpWindow.add(hpNextButton);hpNextButton.setPos(0,56,160,24);
hpNextButton.holdAlpha=false;hpNextButton.fillRect(0,0,160,24,0xff408060);hpNextButton.visible=true;
hpNextButton.onClick=function(){global.hpNext();};
hpWindow.visible=true;Debug.message("movie-choice-ready");
`

export const videoHotspotPlanes = '7|0|9|0|1|2|3|4|4|3|2|5'
