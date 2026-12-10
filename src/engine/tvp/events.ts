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
  ${['interval', 'enabled', 'capacity', 'mode']
    .map(
      (property) => `property ${property} {
    getter() { return __host("Events.get", __eventId, "${property}"); }
    setter(value) { __host("Events.set", __eventId, "${property}", value); }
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
  ${['cached', 'mode']
    .map(
      (property) => `property ${property} {
    getter() { return __host("Events.get", __eventId, "${property}"); }
    setter(value) { __host("Events.set", __eventId, "${property}", value); }
  }`,
    )
    .join('\n')}
}
`
