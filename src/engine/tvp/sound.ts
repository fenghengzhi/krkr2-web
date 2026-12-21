// The native classes own the action closure, flags, label cache and filter
// array. Only their transport commands and event queue cross into the host.
export const soundClasses = String.raw`
var WaveSoundBuffer = __host("Sound.class","WaveSoundBuffer");
var MIDISoundBuffer = __host("Sound.class","MIDISoundBuffer");
var CDDASoundBuffer = __host("Sound.class","CDDASoundBuffer");
`
