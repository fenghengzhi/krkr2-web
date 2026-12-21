import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { overtureFiles, overtureSource } from '../helpers/wave-buffers.ts'
import { crossingRoute, waveSmoothFiles, waveSmoothSource } from '../helpers/wave-smooth.ts'

assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(process.env.RUNNER_OS, 'Linux')
const commit = process.env.GITHUB_SHA, out = resolve('out/verification/original-sound-wine/wave-buffers')
assert(commit)
const score = overtureFiles(), scenarios = [
  { l1: 250, l2: 250, units: 2, labels: 'dusk,moon' },
  { l1: 375, l2: 250, units: 3, labels: 'dawn,moon' },
  { l1: 1000, l2: 1000, units: 4, labels: 'dawn,sun' },
]
const projects = [false, true].flatMap(late => scenarios.map(row => ({
  ...row, late, folder: (late ? 'hold-' : '') + row.l1,
})))
const crossing = 'crossing-1000'
projects.push({ folder: crossing, l1: 1000, l2: 1000, units: 4, late: true, labels: crossingRoute })
type Project = (typeof projects)[number]
function files({ l1, l2, late, folder }: Project): Record<string, Uint8Array> {
  if (folder === crossing) {
    const assets = waveSmoothFiles(), script = waveSmoothSource + String.raw`
var reports=[],song,watchSong,began,holding=true;
function reportSong(line){reports.add(line);reports.save("overture.txt");}
function describeSong(){
 return [song.status,int(song.paused),song.samplePosition,song.route.length,song.flags[1],song.flags[0]].join("|");
}
function observeSong(){
 if(holding){
  if(System.getTickCount()-began<1500)return;
  reportSong("held|"+describeSong());holding=false;
  crossingResume(song);
  return;
 }
 if(song.route.length<13 && System.getTickCount()-began<8000)return;
 watchSong.enabled=false;invalidate watchSong;
 reportSong("heard|"+song.route);
 invalidate song;reportSong("done");System.exit();
}
System.exceptionHandler=function(e){reportSong("error|"+e.message);System.exit();return true;};
System.setArgument("-wsl1len","${l1}");System.setArgument("-wsl2len","${l2}");
reportSong("config|"+System.getArgument("-wsl1len")+"|"+System.getArgument("-wsl2len"));
song=crossingPrime();reportSong("queued|"+describeSong());began=System.getTickCount();
watchSong=new Timer(global,"observeSong");watchSong.interval=20;watchSong.enabled=true;
`
    return { 'crossing.wav': assets['crossing.wav']!, 'crossing.wav.sli': assets['crossing.wav.sli']!,
      'startup.tjs': Buffer.from('\ufeff' + script, 'utf16le') }
  }
  const script = overtureSource + String.raw`
var observations=[],watchOverture,ticks=0,holding=${late},pauseBegan;
function writeObservation(row){observations.add(row);observations.save("overture.txt");}
function finishOverture(row){
 if(watchOverture!==void && isvalid watchOverture){watchOverture.enabled=false;invalidate watchOverture;}
 writeObservation(row);overtureClose();writeObservation("done");System.exit();
}
function listenOverture(){
 if(holding){
  if(System.getTickCount()-pauseBegan<1500)return;
  writeObservation("held|"+overtureRead());
  holding=false;overture.flags[0]=1;overture.paused=false;
  return;
 }
 if(overture.heard.count>=2){finishOverture("heard|"+overture.heard[0]+","+overture.heard[1]);return;}
 if(++ticks>300)finishOverture("timeout|"+overture.heard.join(","));
}
System.exceptionHandler=function(e){writeObservation("error|"+e.message);System.exit();return true;};
System.setArgument("-wsl1len","${l1}");System.setArgument("-wsl2len","${l2}");
writeObservation("config|"+System.getArgument("-wsl1len")+"|"+System.getArgument("-wsl2len"));
writeObservation("queued|"+overturePrepare(holding));
if(holding)pauseBegan=System.getTickCount();else overture.paused=false;
watchOverture=new Timer(global,"listenOverture");watchOverture.interval=20;watchOverture.enabled=true;
`
  return { ...score, 'startup.tjs': Buffer.from('\ufeff' + script, 'utf16le') }
}
const save = (name: string, data: unknown) => writeFileSync(resolve(out, name), JSON.stringify(data, null, 2) + '\n')
const inputs = projects.map(project => ({ ...project, files: Object.entries(files(project)).map(([name, bytes]) =>
  ({ name, sha256: createHash('sha256').update(bytes).digest('hex') })) }))

if (process.argv[2] === 'prepare') {
  for (const project of projects) {
    const directory = resolve(out, project.folder)
    mkdirSync(directory, { recursive: true })
    assert(!existsSync(resolve(directory, 'overture.txt')))
    for (const [name, bytes] of Object.entries(files(project))) writeFileSync(resolve(directory, name), bytes)
  }
  save('inputs.json', { commit, inputs })
} else {
  assert.equal(process.argv[2], 'compare')
  assert.deepEqual(JSON.parse(readFileSync(resolve(out, 'inputs.json'), 'utf8')), { commit, inputs })
  const results = projects.map(project => {
    const { l1, l2, units, labels, late, folder } = project
    const directory = resolve(out, folder), path = resolve(directory, 'overture.txt'),
      processPath = resolve(directory, 'process.json'),
      run = existsSync(processPath) ? JSON.parse(readFileSync(processPath, 'utf8')) : undefined
    for (const [name, bytes] of Object.entries(files(project)))
      assert.deepEqual(readFileSync(resolve(directory, name)), Buffer.from(bytes))
    const raw = existsSync(path) ? readFileSync(path) : Buffer.alloc(0),
      lines = raw.length ? raw.toString(raw[0] === 255 && raw[1] === 254 ? 'utf16le' : 'utf8')
        .replace(/^\ufeff/, '').trimEnd().split(/\r?\n/) : [],
      finished = run?.commit === commit && run?.exitCode === 0 && run?.l1 === l1 && run?.folder === folder &&
        lines.length === (late ? 5 : 4) && lines[0] === `config|${l1}|${l2}` && lines.at(-1) === 'done'
    if (folder === crossing) {
      const observed = finished && /^queued\|play\|1\|\d+\|0\|\d+\|1$/.test(lines[1]!) &&
        /^held\|play\|1\|\d+\|0\|\d+\|1$/.test(lines[2]!) && /^heard\|[RH]{13}$/.test(lines[3]!)
      return { l1, l2, late, run, lines, observed, webExpectation: { units, heldUnits: 12, labels, position: 125 },
        queueMatched: observed && lines[1] === 'queued|play|1|125|0|4|1',
        heldMatched: observed && lines[2] === 'held|play|1|125|0|12|1',
        routeMatched: observed && lines[3] === 'heard|' + labels }
    }
    const observed = finished && /^queued\|play\|1\|0\|0\|\d+$/.test(lines[1]!) &&
        (!late || /^held\|play\|1\|0\|0\|\d+$/.test(lines[2]!)) &&
        /^heard\|(dawn|dusk),(sun|moon)$/.test(lines.at(-2)!),
      heldUnits = units + l2 / 125, route = late ? 'dawn,sun' : labels
    return { l1, l2, late, run, lines, observed, webExpectation: { units, labels: route, ...(late && { heldUnits }) },
      queueMatched: observed && lines[1] === `queued|play|1|0|0|${units}`,
      heldMatched: !late || (observed && lines[2] === `held|play|1|0|0|${heldUnits}`),
      routeMatched: observed && lines.at(-2) === 'heard|' + route }
  })
  save('comparison.json', { commit, results, scope: 'Separate stock processes under Wine. Compare paused counters, cursor and audible label order. Crossing uses thirteen phrases after a paused seek. No physical audio capture is implied.' })
  assert(results.every(row => row.observed), 'Missing or incomplete original Wave buffer observations')
  assert(results.every(row => row.queueMatched && row.heldMatched && row.routeMatched),
    'Original Wave initial decode, held queue or route differs from the Web expectation')
}
