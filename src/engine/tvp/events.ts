// The native classes retain their action closures. An event delivery still
// goes through the script receiver so game overrides of onTimer/onFire run.
export const eventClasses = String.raw`
var Timer = __host("Events.timerClass");
var AsyncTrigger = __host("Events.triggerClass");
`
