import assert from 'node:assert/strict'
import test from 'node:test'
import { videoFixture } from '../helpers/video-lifetime.ts'
import { videoOpenSource } from '../helpers/video-open.ts'

type Fixture = Awaited<ReturnType<typeof videoFixture>>
async function scenario(binary: boolean, body: (fixture: Fixture) => Promise<void>) {
  const fixture = await videoFixture(binary, videoOpenSource + '\nglobal.movie=new OpenMovie(win);'), failures: unknown[] = []
  try { await body(fixture) } catch (error) { failures.push(error) }
  try { await fixture.session.stop(); fixture.stopped() } catch (error) { failures.push(error) }
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, 'Video open ordering or cleanup failed', { cause: failures[0] })
}

for (const binary of [false, true]) {
  const label = binary ? 'bytecode' : 'source'
  test(`${label}: MF status belongs to the confirmed graph and paused writes leave its clock alone`, { timeout: 60000 },
    () => scenario(binary, async (f) => {
      await f.execute('movie.mode=vomMFEVR;movie.open("movie.mp4");')
      const list = () => f.session.evaluate('movie.states.join(",")')
      assert.equal(await list(), 'stop')
      const id = f.video.onlyId()
      const confirm = async (status: 'ready' | 'play' | 'pause' | 'stop') => {
        const current = f.video.movies.get(id)!
        current.status = status
        for (const receive of f.video.listeners)
          await receive({ type: 'status', id, epoch: current.epoch, snapshot: { ...current } })
      }
      await confirm('ready')
      assert.equal(await list(), 'stop,ready')
      const count = f.video.commands.length
      await f.execute('movie.mode=vomMixer;movie.frame=2;movie.position=50;movie.rewind();movie.prepare();')
      assert.equal(f.video.commands.length, count)
      await f.execute('movie.play();')
      assert.equal(await list(), 'stop,ready')
      await confirm('play')
      const retired = { ...f.video.movies.get(id)! }
      await f.execute('movie.frame=1;movie.pause();')
      assert.equal(f.video.movies.get(id)!.frame, 1)
      assert.equal(await list(), 'stop,ready,play')
      await confirm('pause')
      await f.execute('movie.frame=2;movie.position=20;movie.rewind();movie.audioVolume=50999;movie.audioBalance=-50999;')
      assert.equal(await f.session.evaluate('[movie.mode,movie.frame,movie.audioVolume,movie.audioBalance].join(",")'), '3,1,50000,-50000')
      await f.execute('movie.stop();')
      await confirm('stop')
      await f.execute('movie.close();movie.mode=vomOverlay;movie.open("movie.mp4");movie.play();')
      for (const receive of f.video.listeners)
        await receive({ type: 'status', id, epoch: retired.epoch, snapshot: retired })
      assert.equal(await list(), 'stop,ready,play,pause,stop,unload,stop,play')
      assert.equal(await f.session.evaluate('movie.audioVolume'), '100000')
    }))

  test(`${label}: disabled events retain confirmed MF state across seeks but not close or a newer status`, { timeout: 60000 },
    () => scenario(binary, async (f) => {
      await f.execute('movie.mode=vomMFEVR;movie.open("movie.mp4");movie.play();System.eventDisabled=true;')
      const id = f.video.onlyId()
      const post = () => {
        const snapshot = { ...f.video.movies.get(id)! }
        return Promise.all([...f.video.listeners].map(receive =>
          receive({ type: 'status', id, epoch: snapshot.epoch, snapshot })))
      }
      const playing = post()
      await f.execute('movie.frame=1;movie.rewind();System.eventDisabled=false;')
      await playing
      assert.equal(await f.session.evaluate('movie.states.join(",")'), 'stop,play')
      await f.execute('System.eventDisabled=true;movie.pause();')
      const paused = post()
      await f.execute('movie.stop();')
      const stopped = post()
      await f.execute('System.eventDisabled=false;')
      await Promise.all([paused, stopped])
      assert.equal(await f.session.evaluate('movie.states.join(",")'), 'stop,play,stop')
      await f.execute('System.eventDisabled=true;movie.play();')
      const late = post()
      await f.execute('movie.close();System.eventDisabled=false;')
      await late
      // The immediate unload handler was disabled. The queued play was
      // revoked by Close and must not run when events are enabled again.
      assert.equal(await f.session.evaluate('movie.__videoStatus+"|"+movie.states.join(",")'), 'unload|stop,play,stop')
    }))

  test(`${label}: invalid VideoOverlay open arguments preserve a paused or playing graph and its dynamic native error messages`, { timeout: 60000 },
    () => scenario(binary, async (f) => {
      await f.execute('movie.open("movie.mp4");movie.loop=true;movie.audioVolume=25000;movie.audioBalance=25000;')
      for (const state of ['pause', 'play'] as const) {
        await f.execute(`movie.${state}();movie.states.clear();videoOpenHolders("${state}");`)
        const id = f.video.onlyId(), graph = f.video.movies.get(id)!, before = { ...graph },
          commands = f.video.commands.length, closed = f.video.closedIds.length, owned = f.session.inspectOwnership()
        assert.equal(await f.session.evaluate('videoOpenErrors(movie)'), `${state}-count|${state}-string`)
        assert.equal(f.video.commands.length, commands, 'Argument failures must not send close, inspect or replacement-open commands')
        assert.equal(f.video.closedIds.length, closed)
        assert.equal(f.video.movies.get(id), graph, 'The actual owned media record survives both failures')
        assert.deepEqual(graph, before)
        assert.deepEqual(f.session.inspectOwnership(), owned)
        assert.equal(await f.session.evaluate('movie.states.join(",")'), '')
        assert.equal(await f.session.evaluate('movie.__videoStatus'), state)
        assert.equal(await f.session.evaluate('movie.status'), state)
      }
      await f.execute('movie.close();')
      const commands = f.video.commands.length
      assert.equal(await f.session.evaluate('videoOpenErrors(movie)'), 'play-count|play-string')
      assert.equal(f.video.commands.length, commands)
      assert.equal(await f.session.evaluate('movie.__videoStatus'), 'unload')
    }))
  test(`${label}: converted missing names still retire the old movie, and extra arguments do not prevent a valid replacement`, { timeout: 60000 },
    () => scenario(binary, async (f) => {
      await f.execute('movie.open("movie.mp4");movie.play();movie.states.clear();')
      const old = f.video.onlyId(), closes = f.video.closedIds.length
      const missing = await f.session.evaluate('videoOpenMissing(movie,"absent.mp4")')
      assert.notEqual(missing, 'unexpected-success'); assert(missing.length > 0)
      assert.equal(f.video.closedIds.length, closes + 1); assert.equal(f.video.closedIds.at(-1), old)
      assert.equal(f.video.movies.size, 0)
      assert.equal(await f.session.evaluate('movie.__videoStatus+"|"+movie.states.join(",")'), 'unload|unload')
      await f.execute('movie.open("movie.mp4",<%00%>,%[]);movie.play();movie.states.clear();')
      assert.equal(f.video.movies.size, 1)
      assert.equal(await f.session.evaluate('movie.__videoStatus'), 'play')
      // Explicit void is a supplied parameter. Its normal string conversion
      // enters Open and therefore retires the graph before lookup fails.
      const empty = await f.session.evaluate('videoOpenMissing(movie,void)')
      assert.notEqual(empty, 'unexpected-success'); assert(empty.length > 0)
      assert.equal(f.video.movies.size, 0)
      assert.equal(await f.session.evaluate('movie.__videoStatus+"|"+movie.states.join(",")'), 'unload|unload')
      await f.execute('movie.open("movie.mp4");movie.pause();')
      assert.equal(await f.session.evaluate('movie.__videoStatus'), 'pause')
    }))
}
