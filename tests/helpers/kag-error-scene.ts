import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { kagJournalExpected, kagNoticeFiles } from './kag-notifications.ts'
import { compareKagJournal } from './kag-journal.ts'
import { classContextCases, classContextSource } from './native-class-context.ts'

// The journal has source line numbers and bytecode positions from a55206de.
// Later additions to the live SDK matrix must not move those call sites.
const recordedControls = readFileSync('tests/fixtures/native-reference/kag-controls-232r2.tjs')
const controls = recordedControls.toString('utf16le').replace(/^\ufeff/, '')
const ids = ['trace-label-cache', 'trace-arguments']
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const encode = (text: string) => Buffer.from('\ufeff' + text, 'utf16le')

export function kagErrorScene(binary: boolean) {
  const code = Buffer.from(recordedControls)
  assert.equal(code.length, 256722)
  assert.equal(digest(code), '14554736d164e016744493fc51b1a0b6904f7b781a9a3713ab08e8be377a716e',
    'Use the control script recorded with the original Windows journal')
  const files = { 'kag-controls.tjs': code, 'trace-start.ks': encode(kagNoticeFiles['trace-start.ks']),
    'trace-bad.ks': encode(kagNoticeFiles['trace-bad.ks']) }
  const load = binary
    ? 'Scripts.compileStorage("kag-controls.tjs","savedata/kag-controls.cjs",false,true,false);Scripts.execStorage("savedata/kag-controls.cjs");'
    : 'Scripts.execStorage("kag-controls.tjs");'
  const source = load + classContextSource + String.raw`
var episodeWindow=new Window();episodeWindow.caption="Journal";episodeWindow.setInnerSize(240,128);
var episodeLayer=new Layer(episodeWindow,null);episodeWindow.add(episodeLayer);
episodeLayer.type=ltOpaque;episodeLayer.setSize(240,128);episodeLayer.holdAlpha=false;
var chapter=0,report="";
function playNextEpisode(){
 if(chapter==2)return;
 if(chapter==1)System.doCompact(clMinimize);
 var id=chapter==0?"trace-label-cache":"trace-arguments";
 var result=kagNoticeJournal(id);
 report=result+";"+[${classContextCases.map(({ name }) => `classContextObserve(${name})`).join(',')}].join(";");
 chapter++;
 episodeLayer.fillRect(0,0,240,128,chapter==1?0xff405080:0xff306050);
 episodeLayer.update();
 Debug.message("chapter-result:"+chapter+":"+report);
}
episodeLayer.onClick=function(){global.playNextEpisode();};
episodeLayer.fillRect(0,0,240,128,0xff202030);episodeWindow.visible=true;
Debug.startLogToFile(true);
`
  return { source, files }
}

export const chapterResults = ids.map(id => [kagJournalExpected[id], ...classContextCases.map(row => row.expected)].join(';'))

export function compareChapterLog(bytes: Uint8Array, binary: boolean) {
  const fixture = readFileSync('tests/fixtures/native-reference/kag-errors-232r2.json')
  assert.equal(digest(fixture), '9b8a523be61ec6202f846a372aa44964c81b28a61c8155cb5b29735f5164f8e9')
  const { traces } = JSON.parse(fixture.toString('utf8')) as {
    traces: { id: string; complete: boolean; messages: string[] }[]
  }
  const lines = new TextDecoder('utf-16le').decode(bytes).split(/\r?\n/).map(line => line.replace(/^\d\d:\d\d:\d\d /, ''))
  assert.deepEqual(traces.map(row => row.id), ids)
  assert.equal(lines.filter(line => line.startsWith('==== An exception')).length, 11)
  let previous = -1
  for (const { id, messages, complete } of traces) {
    const first = 'kag-start:' + id, last = 'kag-end:' + id, start = lines.indexOf(first), end = lines.indexOf(last)
    assert(complete && start > previous && end > start)
    assert.equal(lines.lastIndexOf(first), start)
    assert.equal(lines.lastIndexOf(last), end)
    const result = compareKagJournal(id, messages, lines.slice(start + 1, end), controls, binary)
    assert.equal(result.expected?.length, id === ids[0] ? 2 : 9)
    assert.deepEqual(result.observed, result.expected, id)
    assert(result.matched)
    previous = end
  }
}
