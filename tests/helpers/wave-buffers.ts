import { wave } from './audio.ts'

// Two alternate orchestral phrases share their first 275 ms. The score
// lets the player leave the first phrase at 275 ms or at 400 ms. Each
// 500 ms phrase then returns to the beginning.
export function overtureFiles() {
  const samples: number[] = []
  for (let frame = 0; frame < 16000; frame++) {
    const tone = frame < 2200 ? 400 : frame < 4000 ? 800 : frame >= 6200 && frame < 8000 ? 1200 : 200
    const point = Math.round(Math.sin(frame * 2 * Math.PI * tone / 8000) * 4096) / 16384
    samples.push(point, -point / 2)
  }
  return {
    'overture.wav': wave(samples, 8000, 2),
    'overture.wav.sli': new TextEncoder().encode(`#2.00
Link {From=2200;To=6200;Condition=eq;CondVar=0;RefValue=1;}
Link {From=3200;To=7200;Condition=eq;CondVar=0;RefValue=1;}
Link {From=4000;To=0;}
Link {From=8000;To=0;}
Label {Position=50;Name=':[1]++';}
Label {Position=1050;Name=':[1]++';}
Label {Position=2050;Name=':[1]++';}
Label {Position=2450;Name='dawn';}
Label {Position=3050;Name=':[1]++';}
Label {Position=3450;Name='sun';}
Label {Position=6450;Name='dusk';}
Label {Position=7450;Name='moon';}
`),
  }
}

export const overtureSource = String.raw`
System.exitOnNoWindowStartup=false;
var overture,overtureWindow,overtureScreen,overtureLate=false;
class OvertureMusic extends WaveSoundBuffer {
 var heard=[];
 function OvertureMusic(){super.WaveSoundBuffer(null);}
 function onLabel(name){
  if(name!="dawn" && name!="sun" && name!="dusk" && name!="moon")return;
  heard.add(name);
  if(heard.count<=2 && global.overtureScreen!==void){
   var color=name=="dawn" || name=="sun"?0xffe09c2c:0xff204898;
   global.overtureScreen.fillRect((heard.count-1)*100,0,100,60,color);
   global.Debug.message("overture-route:"+heard.join(","));
  }
 }
}
function overtureClose(){
 if(overture!==void && isvalid overture)invalidate overture;
 overture=void;
}
function overturePrepare(late=false){
 overtureClose();
 overture=new OvertureMusic();
 overture.open("overture.wav");
 overture.flags[0]=0;overture.paused=true;overture.play();
 if(!late)overture.flags[0]=1;
 return [overture.status,int(overture.paused),overture.samplePosition,overture.heard.count,overture.flags[1]].join("|");
}
function overtureRead(){
 return [overture.status,int(overture.paused),overture.samplePosition,overture.heard.count,overture.flags[1]].join("|");
}
function overtureSeek(){
 overture.flags[0]=0;overture.flags[1]=0;overture.heard.clear();
 overture.samplePosition=0;overture.flags[0]=1;
 return [overture.samplePosition,overture.heard.count,overture.flags[1]].join("|");
}
function overtureMenu(late=false){
 global.overtureLate=late;
 var state=overturePrepare(late);
 overtureWindow=new Window();overtureWindow.caption="Overture";
 overtureWindow.setInnerSize(200,60);overtureWindow.visible=true;
 overtureScreen=new Layer(overtureWindow,null);overtureWindow.add(overtureScreen);
 overtureScreen.setSize(200,60);overtureScreen.type=ltOpaque;overtureScreen.holdAlpha=false;
 overtureScreen.fillRect(0,0,200,60,0xff304050);
 overtureScreen.onClick=function(x,y){
  if(global.overtureLate)global.overture.flags[0]=1;
  global.overture.paused=false;
  global.Debug.message("overture-playing");
 };
 Debug.message("overture-ready:"+state);
}
`
