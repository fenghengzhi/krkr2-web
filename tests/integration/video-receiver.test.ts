import assert from 'node:assert/strict'
import test from 'node:test'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { LifetimeVideoBackend } from '../helpers/video-lifetime-backend.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown movie runtime')
const create = await loadHeadlessRuntime(variant)
const legacy = await loadHeadlessRuntime(variant, module => {
  assert(Reflect.deleteProperty(module, '_krkr_video_overlay_version'))
})
const gameHelper = String.raw`
var intercepted=0;
function __videoRun(){global.intercepted++;throw new Exception("game helper entered");}
`
const script = String.raw`
System.exitOnWindowClose=false;System.exitOnNoWindowStartup=false;
var rows=[],captions=%[subtitle:"next"],scriptFiles=["movie.ks"],movieArrays=Array,movieRecords=Dictionary;
class Screen extends Window {
 function Screen(name){super.Window();caption=name;}
 function action(e){
  var value;
  switch(e.type){
   case "onStatusChanged":value=e.status;break;
   case "onPeriod":value=e.reason;break;
   case "onCallbackCommand":value=e.command+"="+e.arg;break;
   case "onFrameUpdate":value=e.frame;break;
   default:return;
  }
  global.rows.add(caption+":"+e.target.title+":"+e.type+":"+value);
  return e;
 }
}
var a=new Screen("Story"),b=new Screen("Extra"),book=new Layer(a,null),gallery=new Layer(b,null);
var left=new Layer(a,book),right=new Layer(b,gallery);
left.setSize(1,1);right.setSize(1,1);
left.fillRect(0,0,1,1,0xff0000ff);right.fillRect(0,0,1,1,0xff00ff00);
var story=new VideoOverlay(a),extra=new VideoOverlay(b);
var storyId=story.__videoId,extraId=extra.__videoId;
story.title="First";extra.title="Second";
function startFilms(){
 global.Array=scriptFiles;global.Dictionary=captions;
 story.__videoId=extra.__videoId;
 story.__videoWindow=b;
 story.__host=story.__videoRun=function(){throw new Exception("game field used to route a movie");};
 story.status="page-7";extra.status="gallery";
 story.mode=vomLayer;story.layer1=left;
 extra.mode=vomLayer;extra.layer1=right;
 story.open("story.mp4");story.play();
 (story.open incontextof extra)("extra.mp4");(story.play incontextof extra)();
 story.setPos(9,12);(story.setPos incontextof extra)(13,18);
 return int(story.layer1===left)+","+int(extra.layer1===right)+","+left.left+","+left.top+","+right.left+","+right.top;
}
function transport(){
 story.pause();
 var label=(story.onCallbackCommand incontextof extra)("subtitle",captions.subtitle);
 var period=story.onPeriod(1);
 if(label.target!==extra || period.target!==story || label===period)throw new Exception("Wrong video event target");
 if(global.Array!==scriptFiles || global.Dictionary!==captions)throw new Exception("Replaced the game containers");
 global.Array=movieArrays;global.Dictionary=movieRecords;
 return [story.status,extra.status,story.__videoStatus,extra.__videoStatus].join(",");
}
function closeStory(){invalidate story;return [int(isvalid extra),extra.status,extra.__videoStatus].join(",");}
`

for (const binary of [false, true]) for (const path of ['ordinary', 'direct', 'legacy'])
  test(`${variant}/${binary ? 'bytecode' : 'source'}/${path}: two simultaneous movies retain their own layers, action targets, decoder and game status`, { timeout: 60000 }, async () => {
    const direct = path === 'direct', native = path !== 'legacy'
    let immediate = 0, ordinary = 0
    const transport: string[] = []
    const video = new LifetimeVideoBackend(), { session } = await headless({
      'story.mp4': new Uint8Array([1]), 'extra.mp4': new Uint8Array([2]), 'scene.tjs': (native ? gameHelper : '') + script,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("scene.tjs","savedata/scene.cjs",false,true,false);Scripts.execStorage("savedata/scene.cjs");'
        : 'Scripts.execStorage("scene.tjs");',
    }, {
      video,
      async createRuntime(handler, control, options) {
        const observed: HostHandler = (operation, args, context) => {
          if (operation === 'Video.identity') ordinary++
          if (operation === 'Video.call') {
            if (args.length !== 4 || args.slice(2).some(value => typeof value === 'object'))
              throw new Error('Expected scalar video arguments')
            transport.push(String(args[1]))
          }
          return handler(operation, args, context)
        }
        if (direct) observed.immediateState = (operation, id) => {
          const value = handler.immediateState!(operation, id)
          if (value && operation === 'Video.identity') immediate++
          return value
        }
        const runtime = await (native ? create : legacy)(observed, control, options)
        assert.equal(runtime.nativeVideoOverlay, native)
        return runtime
      },
    })
    try {
      await session.start()
      const story = Number(await session.evaluate('storyId')), extra = Number(await session.evaluate('extraId'))
      assert.notEqual(story, extra)
      assert.equal(await session.evaluate('startFilms()'), '1,1,9,12,13,18')
      assert.deepEqual([...video.movies.keys()], [story, extra])
      if (direct) assert(immediate > 0)
      else assert(ordinary > 0)
      await video.emit(story, 'frame')
      assert.equal(await session.evaluate('left.getMainPixel(0,0)+","+right.getMainPixel(0,0)'), '16711680,65280')
      assert.equal(await session.evaluate('transport()'), 'page-7,gallery,pause,play')
      for (const method of ['set', 'get', 'open', 'close', 'play', 'pause']) assert(transport.includes(method), method)
      assert.deepEqual(video.commands.filter(c => c.op === 'pause').map(c => c.id), [story])
      assert.equal(await session.evaluate('rows.join("|")'), [
        'Story:First:onStatusChanged:stop', 'Story:First:onStatusChanged:play',
        'Extra:Second:onStatusChanged:stop', 'Extra:Second:onStatusChanged:play',
        'Story:First:onFrameUpdate:2', 'Story:First:onStatusChanged:pause',
        'Extra:Second:onCallbackCommand:subtitle=next', 'Story:First:onPeriod:1',
      ].join('|'))
      assert.equal(await session.evaluate('closeStory()'), '1,gallery,play')
      await session.idle()
      assert.deepEqual(video.closedIds, [story])
      assert.equal(session.inspectOwnership().videoSources, 1)
      await video.emit(extra, 'ended')
      await session.idle()
      assert.equal(await session.evaluate('rows[rows.count-1]'), 'Extra:Second:onStatusChanged:stop')
      await session.evaluate('invalidate extra')
      await session.idle()
      assert.deepEqual(video.closedIds, [story, extra])
      if (native) assert.equal(await session.evaluate('intercepted'), '0')
      assert.equal(session.inspectOwnership().videoSources, 0)
    } finally {
      await session.stop()
      assert.equal(video.movies.size, 0)
      assert.equal(video.listeners.size, 0)
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    }
  })
