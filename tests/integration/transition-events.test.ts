import assert from 'node:assert/strict'
import test from 'node:test'
import { headless } from '../helpers/headless.ts'
import { AudioClock } from '../helpers/audio.ts'
import { transitionEventCases, transitionEventsSource } from '../helpers/transition-events.ts'

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: public event suppression exchanges completed transition layers without replaying the notification`, async () => {
    const clock = new AudioClock(), failures: unknown[] = [], { session, events } = await headless({
      'transition-events.tjs': transitionEventsSource,
      'startup.tjs': 'System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;' + (binary
        ? 'Scripts.compileStorage("transition-events.tjs","savedata/transition-events.cjs",false,true,false);Scripts.execStorage("savedata/transition-events.cjs");'
        : 'Scripts.execStorage("transition-events.tjs");'),
    }, { now: () => clock.now, schedule: clock.schedule })
    try {
      await session.start()
      for (const row of transitionEventCases) {
        assert.equal(await session.evaluate(`transitionEventObserve(${JSON.stringify(row.id)})`), row.expected, row.id)
        assert.equal(session.snapshot().eventDisabled, false)
      }
      // Ordinary system-time transitions also finish without a notification.
      // They need no script callback; advance only the injected host clock.
      await session.evaluate('Scripts.exec(' + JSON.stringify(String.raw`
var plainTransitionWindow=new Window(),plainTransitionDone=0;
plainTransitionWindow.setInnerSize(2,1);
var plainTransitionRoot=new Layer(plainTransitionWindow,null),plainTransitionFore=new Layer(plainTransitionWindow,plainTransitionRoot),
 plainTransitionBack=new Layer(plainTransitionWindow,plainTransitionRoot),plainTransitionShot=new Layer(plainTransitionWindow,plainTransitionRoot);
plainTransitionWindow.add(plainTransitionRoot);plainTransitionWindow.add(plainTransitionFore);
plainTransitionWindow.add(plainTransitionBack);plainTransitionWindow.add(plainTransitionShot);
plainTransitionRoot.setSize(2,1);plainTransitionRoot.type=ltOpaque;
plainTransitionFore.setSize(2,1);plainTransitionFore.type=ltOpaque;plainTransitionFore.holdAlpha=false;
plainTransitionFore.fillRect(0,0,2,1,0xffa04020);plainTransitionFore.visible=true;
plainTransitionBack.setSize(2,1);plainTransitionBack.type=ltOpaque;plainTransitionBack.holdAlpha=false;
plainTransitionBack.fillRect(0,0,2,1,0xff2070b0);plainTransitionBack.visible=false;
plainTransitionShot.setSize(2,1);plainTransitionShot.type=ltOpaque;
plainTransitionFore.onTransitionCompleted=function(){global.plainTransitionDone++;};
plainTransitionWindow.visible=true;
plainTransitionFore.beginTransition("crossfade",true,plainTransitionBack,%[time:100,selfupdate:true]);
plainTransitionWindow.update();System.eventDisabled=true;
`) + ')')
      clock.advance(100)
      assert.equal(await session.evaluate('(function(){plainTransitionWindow.update();' +
        'plainTransitionShot.piledCopy(0,0,plainTransitionRoot,0,0,2,1);' +
        'return [plainTransitionDone,int(plainTransitionFore.visible),int(plainTransitionBack.visible),' +
        'int(plainTransitionShot.getMainPixel(0,0)==0x2070b0)].join("|");})()'), '0|0|1|1')
      assert.equal(await session.evaluate('(function(){System.eventDisabled=false;plainTransitionWindow.update();' +
        'var result=[plainTransitionDone,int(plainTransitionFore.visible),int(plainTransitionBack.visible)].join("|");' +
        'invalidate plainTransitionWindow;return result;})()'), '0|0|1')
      assert.equal(events.filter(event => event.type === 'log' && event.level === 'error').length, 0)
    } catch (error) { failures.push(error) }
    try {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Transition event delivery or cleanup failed', { cause: failures[0] })
  })
