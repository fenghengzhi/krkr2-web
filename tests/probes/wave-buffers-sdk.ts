import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { overtureFiles, overtureSource } from '../helpers/wave-buffers.ts'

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
function files(l1: number, l2: number) {
  const script = overtureSource + String.raw`
var observations=[],watchOverture,ticks=0;
function writeObservation(row){observations.add(row);observations.save("overture.txt");}
function finishOverture(row){
 if(watchOverture!==void && isvalid watchOverture){watchOverture.enabled=false;invalidate watchOverture;}
 writeObservation(row);overtureClose();writeObservation("done");System.exit();
}
function listenOverture(){
 if(overture.heard.count>=2){finishOverture("heard|"+overture.heard[0]+","+overture.heard[1]);return;}
 if(++ticks>300)finishOverture("timeout|"+overture.heard.join(","));
}
System.exceptionHandler=function(e){writeObservation("error|"+e.message);System.exit();return true;};
System.setArgument("-wsl1len","${l1}");System.setArgument("-wsl2len","${l2}");
writeObservation("config|"+System.getArgument("-wsl1len")+"|"+System.getArgument("-wsl2len"));
writeObservation("queued|"+overturePrepare());
overture.paused=false;
watchOverture=new Timer(global,"listenOverture");watchOverture.interval=20;watchOverture.enabled=true;
`
  return { ...score, 'startup.tjs': Buffer.from('\ufeff' + script, 'utf16le') }
}
const save = (name: string, data: unknown) => writeFileSync(resolve(out, name), JSON.stringify(data, null, 2) + '\n')
const inputs = scenarios.map(({ l1, l2 }) => ({ l1, l2, files: Object.entries(files(l1, l2)).map(([name, bytes]) =>
  ({ name, sha256: createHash('sha256').update(bytes).digest('hex') })) }))

if (process.argv[2] === 'prepare') {
  for (const { l1, l2 } of scenarios) {
    const directory = resolve(out, String(l1))
    mkdirSync(directory, { recursive: true })
    assert(!existsSync(resolve(directory, 'overture.txt')))
    for (const [name, bytes] of Object.entries(files(l1, l2))) writeFileSync(resolve(directory, name), bytes)
  }
  save('inputs.json', { commit, inputs })
} else {
  assert.equal(process.argv[2], 'compare')
  assert.deepEqual(JSON.parse(readFileSync(resolve(out, 'inputs.json'), 'utf8')), { commit, inputs })
  const results = scenarios.map(({ l1, l2, units, labels }) => {
    const directory = resolve(out, String(l1)), path = resolve(directory, 'overture.txt'),
      processPath = resolve(directory, 'process.json'),
      run = existsSync(processPath) ? JSON.parse(readFileSync(processPath, 'utf8')) : undefined
    for (const [name, bytes] of Object.entries(files(l1, l2)))
      assert.deepEqual(readFileSync(resolve(directory, name)), Buffer.from(bytes))
    const raw = existsSync(path) ? readFileSync(path) : Buffer.alloc(0),
      lines = raw.length ? raw.toString(raw[0] === 255 && raw[1] === 254 ? 'utf16le' : 'utf8')
        .replace(/^\ufeff/, '').trimEnd().split(/\r?\n/) : [],
      observed = run?.commit === commit && run?.exitCode === 0 && run?.l1 === l1 && lines.length === 4 &&
        lines[0] === `config|${l1}|${l2}` && /^queued\|play\|1\|0\|0\|\d+$/.test(lines[1]!) &&
        /^heard\|(dawn|dusk),(sun|moon)$/.test(lines[2]!) && lines[3] === 'done'
    return { l1, l2, run, lines, observed, webExpectation: { units, labels },
      queueMatched: observed && lines[1] === `queued|play|1|0|0|${units}`,
      routeMatched: observed && lines[2] === 'heard|' + labels }
  })
  save('comparison.json', { commit, results, scope: 'Separate stock processes under Wine. Flags can also reflect asynchronous L2 decoding. Compare the paused counter and the first two audible labels independently.' })
  assert(results.every(row => row.observed), 'Missing or incomplete original Wave buffer observations')
  assert(results.every(row => row.queueMatched && row.routeMatched), 'Original Wave decode or route differs from the Web expectation')
}
