// Keep the failing instruction inside the game's compiled or interpreted
// file, so its own line and registers can be distinguished from the bridge.
export const disconnectedOpen = String.raw`
function reopenAfterWindowClosed(){
  try{global.movie.open("movie.mp4");}catch(e){global.caught=e.message;}
}
`

export function checkDisconnectedOpen(logs: readonly string[], binary: boolean, source: string) {
  const header = /^==== An exception occured at (.+)\((\d+)\)\[\(function\) reopenAfterWindowClosed\], VM ip = (\d+) ====$/.exec(logs[0] ?? '')
  const dump = logs.indexOf('-- Register dump --')
  const line = binary ? 1 : source.split('\n').findIndex(text => text.includes('global.movie.open("movie.mp4")')) + 1
  const file = binary ? 'video-lifetime.cjs' : 'video-lifetime.tjs'
  if (!header || header[1] !== file || !line || Number(header[2]) !== line ||
      logs.filter(text => text.startsWith('==== An exception occured')).length !== 1 ||
      logs[1] !== '-- Disassembled VM code --' || dump < 3 ||
      !logs[dump - 1]!.startsWith(header[3]!.padStart(8, '0') + ' calld ') ||
      !logs[dump - 1]!.endsWith(' = (string)"open"'))
    throw new Error('Expected one disconnected open diagnostic at ' + file + '(' + line + '), got ' + JSON.stringify(logs))
  return { file, line, ip: Number(header[3]) }
}
