// Native event properties convert TJS variants before reaching the scheduler.
// In particular, string "0.5" is false while the Real 0.5 is true.
const timerProperties = {
  interval: 'real(value)',
  enabled: '!!value',
  capacity: 'int(value)',
  mode: 'int(value)',
}
const triggerProperties = { cached: '!!value', mode: 'int(value)' }

export const eventClasses = String.raw`
class Timer {
  var __eventId, __action, __actionName;
  function Timer(action, actionName="action") {
    __action = action; __actionName = actionName;
    __eventId = __host("Events.create", "timer", this);
  }
  function onTimer() {
    if(__action===null)return;
    var event=%[type:"onTimer",target:this];
    if(__actionName == "") return __action(event); return __action[__actionName](event);
  }
  function finalize() {} // Native invalidation closes the registered event source.
  ${Object.entries(timerProperties)
    .map(
      ([property, conversion]) => `property ${property} {
    getter() { return __host("Events.get", __eventId, "${property}"); }
    setter(value) { __host("Events.set", __eventId, "${property}", ${conversion}); }
  }`,
    )
    .join('\n')}
}
class AsyncTrigger {
  var __eventId, __action, __actionName;
  function AsyncTrigger(action, actionName="action") {
    __action = action; __actionName = actionName;
    __eventId = __host("Events.create", "trigger", this);
  }
  function onFire() {
    if(__action===null)return;
    var event=%[type:"onFire",target:this];
    if(__actionName == "") return __action(event); return __action[__actionName](event);
  }
  function trigger() { __host("Events.trigger", __eventId); }
  function cancel() { __host("Events.cancel", __eventId); }
  function finalize() {} // A direct finalize() call does not invalidate the instance.
  ${Object.entries(triggerProperties)
    .map(
      ([property, conversion]) => `property ${property} {
    getter() { return __host("Events.get", __eventId, "${property}"); }
    setter(value) { __host("Events.set", __eventId, "${property}", ${conversion}); }
  }`,
    )
    .join('\n')}
}
`
