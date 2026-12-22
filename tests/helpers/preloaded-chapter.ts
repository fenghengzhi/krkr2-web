import { routeBitmap } from './system-graphics.ts'
import { xp3Fixture } from './xp3-fixtures.ts'

// A chapter list is built by a TJS property which suspends for an XP3 read.
// Its last item is a cache hit. The log callback displays the first image,
// then the player chooses the appended item, writes a slot and starts again.
export function departureArchive() {
  const morning = routeBitmap(192, 96), night = Buffer.from(morning)
  for (let offset = 54; offset < night.length; offset += 4) night[offset] = 192
  return xp3Fixture({
    'day.bmp': morning, 'night.bmp': night,
    'next.tjs': '"departures.xp3>night.bmp"',
  }, { compressed: true, continuation: true }).bytes
}

export const departureScript = String.raw`
var station=new Window();station.caption="Departures";station.borderStyle=bsNone;
station.innerSunken=false;station.setInnerSize(192,96);
var board=new Layer(station,null);station.add(board);
board.setSize(192,96);board.type=ltOpaque;
var firstTrain="departures.xp3>day.bmp",trains=[],trainEvents=[];
var trainFile=System.dataPath+"train.kdt",onNightTrain=Storages.isExistentStorage(trainFile);
property scheduledTrain {
 getter(){
  global.trainEvents.add("next");
  global.trains.add(global.Scripts.evalStorage("departures.xp3>next.tjs"));
  global.trains.add(global.firstTrain);
  return global.firstTrain;
 }
}
function displayTrain(line){
 if(line.indexOf("(info) Touching departures.xp3>day.bmp, departures.xp3>night.bmp, departures.xp3>day.bmp (elapsed ")<0)return;
 global.Debug.removeLoggingHandler(global.displayTrain);
 global.trainEvents.add("display");
 global.board.loadImages(global.firstTrain);
}
function switchTrain(){
 var route=global.trains[1];
 global.board.setMainPixel(0,0,0x112233);
 global.board.loadImages(global.firstTrain);
 if(global.board.getMainPixel(0,0)!=0x102040)throw new Exception("Changed cached departure");
 global.board.loadImages(route);
 var ticket=%[name:route,price:0x20000000000025,color:global.board.getMainPixel(0,0)];
 (global.Dictionary.saveStruct incontextof ticket)(global.trainFile,"b");
 global.onNightTrain=true;global.trainEvents.add("saved");
 global.station.update();
 global.Debug.message("night-train-saved");
}
System.graphicCacheLimit=1048576;
if(onNightTrain){
 var restoredTrain=Scripts.evalStorage(trainFile);
 board.loadImages(restoredTrain.name);
 if(restoredTrain.color!==board.getMainPixel(0,0) || restoredTrain.price!==0x20000000000025)
  throw new Exception("Wrong train");
 trainEvents.add("reopened");
}else{
 trains[0]=&scheduledTrain;
 Debug.addLoggingHandler(global.displayTrain);
 System.touchImages(trains);
 trainEvents.add("ready");
}
board.onClick=function(x,y){if(!global.onNightTrain)global.switchTrain();};
board.visible=true;station.visible=true;station.update();
`

export function departurePixels(night: boolean): Buffer {
  const bytes = Buffer.alloc(192 * 96 * 4)
  for (let y = 0; y < 96; y++)
    for (let x = 0; x < 192; x++)
      bytes.writeUInt32BE((16 + y) * 0x1000000 + (32 + x % 160) * 65536 + (night ? 192 : 64) * 256 + 255,
        4 * (y * 192 + x))
  return bytes
}
