import { xp3Fixture } from './xp3-fixtures.ts'
import { imageFixture } from './image-fixtures.ts'
import { launcherFiles, launcherMessageMap, launcherTraceSource } from './launcher-map.ts'

// Both directories supply "intro.ks". The first is deliberately loaded
// before the project switch, under the same short name as the game intro.
const map = launcherMessageMap + String.raw`
var mapParser=new KAGParser();
mapParser.loadScenario("intro.ks");
var mapIntro=mapParser.getNextTag().value;
invalidate mapParser;
`
const chapter = String.raw`*east
@iscript
// The parser reports the physical chapter basename to the game.
@endscript
[scene value=east]\
*west
@iscript
// Another label in the same storage.
@endscript
[scene value=west]\
`
const program = launcherTraceSource + String.raw`
class RouteParser extends KAGParser {
 var filename="";
 function RouteParser(){super.KAGParser();debugLevel=tkdlNone;}
 function onScript(source,name,line){filename=name;}
}
var routeWindow=new Window();routeWindow.setInnerSize(320,80);
var buttons=new Layer(routeWindow,null);routeWindow.add(buttons);
buttons.setSize(320,80);buttons.holdAlpha=false;
for(var i=0;i<4;i++)buttons.fillRect(i*80,0,80,80,[0xff305090,0xff307045,0xffb06030,0xff5b4680][i]);
var sprite=new Layer(routeWindow,buttons);
sprite.loadImages(System.exePath+"routes.xp3#hero");
var routeParser=new RouteParser(),routeName="menu";
routeParser.loadScenario("intro.ks");
var gameIntro=routeParser.getNextTag().value,slot=System.dataPath+"route.kdt";
function launchState(){
 return [mapIntro,gameIntro,launcherMessage(),Scripts.evalStorage("notice.tjs"),Storages.getFullPath("intro.ks"),
   Storages.getPlacedPath("startup.tjs"),sprite.getMainPixel(0,0),sprite.getMaskPixel(1,0),sprite.getProvincePixel(1,0)].join("|");
}
function readScene(){
 var row=routeParser.getNextTag();
 if(row===void || row.tagname!="scene")throw new Exception("Expected a scene");
 routeName=row.value;
}
function routeState(){
 var saved=routeParser.store();
 return [routeName,routeParser.curLabel,saved.storageName,saved.storageShortName,routeParser.filename].join("|");
}
function routeAction(action){
 if(action==0 || action==2){
   routeParser.loadScenario(System.exePath+"routes.xp3#route.ks");
   routeParser.goToLabel(action==0?"*east":"*west");
   readScene();
 }else if(action==1){
   var saved=routeParser.store();
   (Dictionary.saveStruct incontextof saved)(slot);
 }else if(action==3){
   routeParser.restore(Scripts.evalStorage(slot));
   readScene();
 }
 Debug.message("launcher-route:"+action+":"+routeName);
 return routeState();
}
buttons.onClick=function(x,y){global.routeAction(int(x/80));};
routeWindow.visible=true;routeWindow.update();Debug.message("launcher-ready:"+routeName);
`

export const launchExpected = [
  'launcher', 'game', 'localized missing', 'welcome', 'game://./Release/data.xp3#intro.ks',
  'game://./Release/data.xp3#startup.tjs', String(0xc86432), '128', '1',
].join('|')
export const sceneExpected = (route: string) =>
  [route, '*' + route, 'game://./Release/routes.xp3#route.ks', 'route.ks', 'route.ks'].join('|')

export function launcherStory(binary: boolean, routeFiles: Record<string, Uint8Array> = {}): Record<string, Buffer> {
  const files = launcherFiles()
  return {
    'Release/Novel.exe': Buffer.from('Only the name of the launcher is needed.'),
    'Release/Novel.cf': Buffer.from('arcdelim=#more\r\n'),
    'Release/MsGmAp.TJS': Buffer.from(map),
    'Release/locale.tjs': files['locale.tjs'],
    'Release/messages.xp3': files['messages.xp3'],
    'Release/intro.ks': Buffer.from('[intro value=launcher]\\\n'),
    'Release/data.xp3': xp3Fixture({
      'startup.tjs': binary
        ? 'Scripts.compileStorage("play.tjs",System.dataPath+"play.cjs",false,true,false);Scripts.execStorage(System.dataPath+"play.cjs");'
        : 'Scripts.execStorage("play.tjs");',
      'play.tjs': program, 'intro.ks': '[intro value=game]\\\n', 'msgmap.tjs': files['game/msgmap.tjs'],
    }, { compressed: true }).bytes,
    'Release/routes.xp3': xp3Fixture({
      ...routeFiles,
      'route.ks': chapter, 'hero.png': imageFixture('main.png'), 'hero_m.png': imageFixture('mask.png'),
      'hero_p.png': imageFixture('palette-2x1.png'),
    }, { compressed: true }).bytes,
  }
}
