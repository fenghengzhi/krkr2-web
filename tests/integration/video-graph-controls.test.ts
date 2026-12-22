import test from 'node:test'
import assert from 'node:assert/strict'
import { videoFixture } from '../helpers/video-lifetime.ts'
import { expectedVideoSegments, videoSegmentSource } from '../helpers/video-segment.ts'
import { closedVideoColorCases, closedVideoColorSource } from '../helpers/video-colors.ts'

const source = `
${videoSegmentSource}
${closedVideoColorSource}
makeMovie();movie.mode=vomMixer;movie.setBounds(3,4,32,24);
function controls(){return [movie.playRate,movie.audioVolume,movie.audioBalance,movie.mixingMovieAlpha,movie.enabledAudioStream,movie.enabledVideoStream].join(",");}
function preferences(){return [movie.left,movie.top,movie.width,movie.height,movie.visible,movie.loop,movie.mode,movie.segmentLoopStartFrame,movie.segmentLoopEndFrame,movie.periodEventFrame].join(",");}
function changeGraph(){movie.playRate=2;movie.audioVolume=25000;movie.audioBalance=-50000;movie.mixingMovieAlpha=.25;movie.mixingMovieBGColor=0x102030;}
function closedWrites(){movie.playRate=-200;movie.audioVolume=-999;movie.audioBalance=1234567;movie.mixingMovieAlpha=4;movie.mixingMovieBGColor=0xaabbcc;}
`
type Fixture = Awaited<ReturnType<typeof videoFixture>>
// These are native real-valued getters: TJS preserves the positive zero sign.
const closedControls = '+0.0,100000,0,+0.0,-1,-1'
async function scenario(binary: boolean, body: (f: Fixture) => Promise<void>) {
  const f = await videoFixture(binary, source), failures: unknown[] = []
  try { await body(f) } catch (error) { failures.push(error) }
  try { await f.session.stop(); f.stopped() } catch (error) { failures.push(error) }
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, 'Graph-owned video settings and cleanup failed', { cause: failures[0] })
}

for (const binary of [false, true]) {
  const label = binary ? 'bytecode' : 'source'
  test(`${label}: a pending movie notification cannot roll back chapter controls in a subsequent setter`, { timeout: 60000 },
    () => scenario(binary, async f => {
      await f.execute('movie.open("movie.mp4");movie.play();')
      const id = f.video.onlyId(), initial = { ...f.video.movies.get(id)! }
      await f.execute(`movie.setBounds(11,12,33,44);movie.visible=true;movie.loop=true;
        movie.setSegmentLoop(1,7);changeGraph();movie.brightness=23;`)
      const expected = { ...f.video.movies.get(id)! }
      assert.equal(expected.epoch, initial.epoch)
      assert.equal(expected.color?.brightness, 23)
      for (const type of ['frame', 'period', 'ended'] as const) {
        const clock = { position: 67, frame: 2, status: type === 'ended' ? 'stop' as const : initial.status }
        Object.assign(f.video.movies.get(id)!, clock)
        const snapshot = { ...initial, ...clock }
        for (const receive of f.video.listeners)
          await receive({ type, id, epoch: initial.epoch, snapshot, reason: 3 })
        // No property inspection first. The next write carries the service's
        // full settings back to the port, including the frozen loop and gain.
        await f.execute('movie.mixingMovieBGColor=0x010203;')
        assert.deepEqual(f.video.movies.get(id), { ...expected, ...clock, mixingMovieBGColor: 0x010203 }, type)
      }
      await f.execute('movie.close();movie.open("movie.mp4");')
      assert.equal(await f.session.evaluate('preferences()'), '11,12,33,44,1,1,2,1,7,-1')
      assert.equal(f.video.movies.get(id)!.audioVolume, 100000)
    }))

  test(`${label}: active mixer exposes four graph-local picture controls and their read-only ranges`, { timeout: 60000 },
    () => scenario(binary, async (f) => {
      for (const row of closedVideoColorCases)
        assert.equal(await f.session.evaluate(`observeClosedVideoControl(movie,"${row.name}")`), row.expected)
      await f.execute(`function colors(){
        return [int(movie.brightness),int(100*movie.contrast),int(movie.hue),int(100*movie.saturation)].join("|");
      }`)
      assert.equal(await f.session.evaluate('colors()'), '-1|-100|-1|-100')
      await f.execute('movie.brightness=60;movie.hue=90;movie.open("movie.mp4");')
      assert.equal(await f.session.evaluate('colors()'), '0|100|0|100')
      assert.equal(await f.session.evaluate('[int(movie.hueRangeMin),int(movie.hueRangeMax),int(movie.contrastDefaultValue),int(movie.brightnessStepSize)].join("|")'), '-180|180|1|1')
      const oldFrame = { ...f.video.movies.get(f.video.onlyId())! }
      await f.execute('movie.brightness=21;movie.contrast=1.5;movie.hue=-25;movie.saturation=.5;movie.loop=true;')
      for (const receive of f.video.listeners)
        await receive({ type: 'frame', id: oldFrame.id, epoch: oldFrame.epoch, snapshot: oldFrame })
      assert.equal(await f.session.evaluate('colors()'), '21|150|-25|50')
      for (const statement of ['movie.hue=181', 'movie.contrast=%[]', 'movie.saturationRangeMax=0'])
        assert.equal(await f.session.evaluate(`(function(){try{${statement};}catch(e){return 1;}return 0;})()`), '1')
      assert.equal(await f.session.evaluate('colors()'), '21|150|-25|50')
      await f.execute('movie.close();movie.mode=vomLayer;movie.open("movie.mp4");movie.hue=1000;')
      assert.equal(await f.session.evaluate('colors()'), '-1|-100|-1|-100')
      await f.execute('movie.close();movie.mode=vomMixer;movie.open("movie.mp4");')
      assert.equal(await f.session.evaluate('colors()'), '0|100|0|100')
    }))
  test(`${label}: segment bounds use native integer and arity rules before and after open`, { timeout: 60000 },
    () => scenario(binary, async (f) => {
      assert.equal(await f.session.evaluate('segmentChecks(movie)'), expectedVideoSegments)
      assert.equal(f.video.commands.length, 0)
      await f.execute('movie.setSegmentLoop(-12,400);movie.open("movie.mp4");')
      assert.equal(await f.session.evaluate('segmentRange(movie)'), '-12,400')
      await f.execute('movie.cancelSegmentLoop();')
      assert.equal(await f.session.evaluate('segmentChecks(movie)'), expectedVideoSegments)
      await f.execute('movie.setSegmentLoop(12,0);movie.close();movie.open("movie.mp4");')
      assert.equal(await f.session.evaluate('segmentRange(movie)'), '12,0')
    }))
  test(`${label}: unopened graph controls are no-ops while VideoOverlay retains its object preferences`, { timeout: 60000 },
    () => scenario(binary, async (f) => {
      assert.equal(await f.session.evaluate('controls()'), closedControls)
      await f.execute('closedWrites();movie.visible=.5;movie.loop=.5;movie.setSegmentLoop(1,2);movie.setPeriodEvent(2);')
      assert.equal(await f.session.evaluate('controls()'), closedControls)
      assert.equal(await f.session.evaluate('preferences()'), '3,4,32,24,1,1,2,1,2,2')
      assert.equal(f.video.commands.length, 0)
      await f.execute('movie.open("movie.mp4");')
      const graph = f.video.movies.get(f.video.onlyId())!
      assert.deepEqual([graph.playRate, graph.audioVolume, graph.audioBalance, graph.mixingMovieAlpha, graph.mixingMovieBGColor], [1, 100000, 0, 1, 0])
      assert.equal(await f.session.evaluate('preferences()'), '3,4,32,24,1,1,2,1,2,2')
    }))
  test(`${label}: close and reopen reset graph-owned controls without erasing the independent object rectangle and loop`, { timeout: 60000 },
    () => scenario(binary, async (f) => {
      await f.execute('movie.loop=true;movie.open("movie.mp4");changeGraph();')
      let graph = f.video.movies.get(f.video.onlyId())!
      assert.deepEqual([graph.playRate, graph.audioVolume, graph.audioBalance, graph.mixingMovieAlpha, graph.mixingMovieBGColor], [2, 25000, -50000, .25, 0x102030])
      await f.execute('movie.close();')
      assert.equal(await f.session.evaluate('controls()'), closedControls)
      assert.equal(f.video.movies.size, 0)
      await f.execute('closedWrites();movie.open("movie.mp4");')
      graph = f.video.movies.get(f.video.onlyId())!
      assert.deepEqual([graph.playRate, graph.audioVolume, graph.audioBalance, graph.mixingMovieAlpha, graph.mixingMovieBGColor], [1, 100000, 0, 1, 0])
      assert.equal(await f.session.evaluate('preferences()'), '3,4,32,24,0,1,2,-1,-1,-1')
    }))
  test(`${label}: zero and negative active play rates are native no-ops and still preserve binding conversion errors`, { timeout: 60000 },
    () => scenario(binary, async (f) => {
      await f.execute('movie.open("movie.mp4");movie.playRate=2;')
      const changes = f.video.commands.filter((entry) => entry.op === 'set').length
      await f.execute('movie.playRate=0;movie.playRate=-1;')
      assert.equal(await f.session.evaluate('movie.playRate'), '2')
      assert.equal(f.video.commands.filter((entry) => entry.op === 'set').length, changes)
      assert.equal(await f.session.evaluate('(function(){try{movie.playRate=%[];}catch(e){return 1;}return 0;})()'), '1')
      await f.execute('movie.close();')
      assert.equal(await f.session.evaluate('(function(){try{movie.playRate=%[];}catch(e){return 1;}return 0;})()'), '1', 'the TJS conversion precedes the no-graph early return')
    }))
  test(`${label}: a failed new graph cannot retain controls from the old graph or closed writes before retry`, { timeout: 60000 },
    () => scenario(binary, async (f) => {
      await f.execute('movie.open("movie.mp4");changeGraph();')
      f.video.failOpen = new Error('new-graph-open-failure')
      assert.match(
        await f.session.evaluate('(function(){try{movie.open("movie.mp4");}catch(e){return e.message;}return "unexpected success";})()'),
        /new-graph-open-failure/,
      )
      assert.equal(await f.session.evaluate('controls()'), closedControls)
      await f.execute('closedWrites();movie.open("movie.mp4");')
      const graph = f.video.movies.get(f.video.onlyId())!
      assert.deepEqual([graph.playRate, graph.audioVolume, graph.audioBalance, graph.mixingMovieAlpha], [1, 100000, 0, 1])
      assert.equal(f.video.movies.size, 1)
    }))
  test(`${label}: Window disconnect exposes closed graph defaults and boolean loop conversion remains independent`, { timeout: 60000 },
    () => scenario(binary, async (f) => {
      await f.execute('movie.loop=%[];movie.open("movie.mp4");changeGraph();System.exitOnWindowClose=false;invalidate win;')
      assert.equal(await f.session.evaluate('movie.loop+"|"+controls()'), '1|' + closedControls)
      await f.execute('closedWrites();movie.loop=null;')
      assert.equal(await f.session.evaluate('movie.loop+"|"+controls()'), '0|' + closedControls)
      assert.equal(f.video.movies.size, 0)
      await assert.rejects(f.execute('movie.open("movie.mp4");'), /disconnected/)
    }))
}
