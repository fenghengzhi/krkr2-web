import assert from 'node:assert/strict'
import test from 'node:test'
import type { VideoCommand } from '../../src/engine/ports/video.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { LifetimeVideoBackend } from '../helpers/video-lifetime-backend.ts'
import { videoActionCases, videoActionSource, videoArgumentCases, videoArgumentExpected, videoArgumentSource } from '../helpers/video-arguments.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected video argument VM')
const createRuntime = await loadHeadlessRuntime(variant)

class VideoTrace extends LifetimeVideoBackend {
  readonly windows: (number | undefined)[] = []
  readonly requests: (number | undefined)[] = []
  override async command(command: VideoCommand) {
    if (command.op === 'open') this.windows.push(command.windowId)
    if (command.op === 'seek') this.requests.push(command.frame ?? command.position)
    return super.command(command)
  }
}
for (const binary of [false, true])
  test(`${variant}/${binary ? 'bytecode' : 'source'}: video arguments use the real Window and preserve the graph on error`,
    { timeout: 60000 }, async () => {
      const video = new VideoTrace(), { session } = await headless({
        'startup.tjs': binary
          ? 'Scripts.compileStorage("intro.tjs","savedata/intro.cjs",false,true,false);Scripts.execStorage("savedata/intro.cjs");'
          : 'Scripts.execStorage("intro.tjs");',
        'movie.mp4': new Uint8Array([1, 2, 3]),
        'intro.tjs': videoActionSource + videoArgumentSource + String.raw`
var win=new Window(),second=new Window(),root=new Layer(win,null),textLayer=new Layer(win,root);
var original=win.__windowId;
win.__windowId=second.__windowId;
var movie=new VideoOverlay(win);
win.__windowId=original;
var bindingRows=[],closedStates=[];
${videoArgumentCases.map(({ prefix }) => `bindingRows.add(closedMovieArguments(movie,win,root,"${prefix}"));closedStates.add(movie.__videoStatus);`).join('\n')}
movie.layer2=textLayer;
movie.open("movie.mp4");
movie.play();
function movieState(){
 return [movie.__videoStatus,movie.mode,movie.left,movie.top,movie.width,movie.height,
  int(movie.layer1===root),int(movie.layer2===textLayer)].join("|");
}
`,
      }, { video, createRuntime })
      try {
        await session.start()
        for (const row of videoActionCases)
          assert.equal(await session.evaluate(`movieActionObserve("${row.id}")`), row.expected, row.id)
        for (const [index, row] of videoArgumentCases.entries())
          assert.equal(await session.evaluate(`bindingRows[${index}]`), row.expected, row.id)
        assert.equal(await session.evaluate('closedStates.join("|")'), 'unload|unload')
        assert.deepEqual(video.windows, [Number(await session.evaluate('original'))])
        assert.notEqual(await session.evaluate('original'), await session.evaluate('second.__windowId'))
        for (const state of ['play', 'pause']) {
          if (state === 'pause') await session.evaluate('movie.pause()')
          const commands = video.commands.length, ownership = session.inspectOwnership()
          assert.equal(await session.evaluate(`movieBindingErrors(movie,win,root,"${state}")`), videoArgumentExpected(state))
          assert.equal(video.commands.length, commands)
          assert.deepEqual(session.inspectOwnership(), ownership)
          assert.equal(await session.evaluate('movieState()'), state + '|2|7|9|64|48|1|1')
        }
        await session.evaluate('(movie.frame=4294967298,movie.frame=-4294967295,movie.position=4294967298,0)')
        assert.deepEqual(video.requests, [2, 1, 4294967298])
        await session.evaluate('(movie.mixingMovieBGColor=9007199254740993,movie.layer1=null,movie.layer2=null,0)')
        assert.equal(video.movies.get(video.onlyId())!.mixingMovieBGColor, 1)
        assert.equal(await session.evaluate('movie.layer1===null && movie.layer2===null'), '1')
        await session.evaluate('(movie.close(),invalidate movie,0)')
        assert.equal(video.movies.size, 0)
        assert.equal(session.inspectOwnership().videoSources, 0)
      } finally { await session.stop() }
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
      assert.equal(video.listeners.size, 0)
    })
