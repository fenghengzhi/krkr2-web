import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
  throw new Error('Independent BZIP2 authoring requires a GitHub-hosted runner')

const { customEntryDistribution } = await import('../tests/helpers/custom-entry-distribution.ts'),
  { nativeSdkSaveFiles, nativeSdkSaveReference } = await import('../tests/helpers/native-saves.ts'),
  { bzip2LargeSize, bzip2PatternBytes, bzip2PatternBlock } = await import('../tests/helpers/bzip2-game.ts'),
  directory = resolve('out/verification/bzip2-games'), hash = bytes => createHash('sha256').update(bytes).digest('hex'),
  seed = bzip2PatternBlock(), manifest = { version: 1, status: 'generating', commit: process.env.GITHUB_SHA,
    python: '', records: [], commands: [], nativeReference: nativeSdkSaveReference,
    large: { size: bzip2LargeSize, blockBytes: bzip2PatternBytes, seedSha256: hash(seed) },
    scope: 'System Python zipfile.ZIP_BZIP2 author and independent readback. Original KAG bytes and fixed SDK parser bookmark are unchanged. The large member is streamed, never retained as a whole plain file.' }
mkdirSync(directory, { recursive: true })
const save = () => writeFileSync(join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
let temporary
save()
try {
  temporary = mkdtempSync(join(process.env.RUNNER_TEMP, 'krkr-bzip2-'))
  const games = [], reference = []
  for (const binary of [false, true]) {
    const id = binary ? 'bytecode' : 'source', fixture = await customEntryDistribution(binary), file = join(temporary, id + '-base.zip')
    writeFileSync(file, fixture.bytes)
    games.push({ id, file, inputs: fixture.evidence.files, originalSha256: fixture.evidence.originalSha256 })
  }
  for (const [name, bytes] of nativeSdkSaveFiles()) {
    const file = join(temporary, name); writeFileSync(file, bytes)
    reference.push({ name, file, size: bytes.length, sha256: hash(bytes) })
  }
  const seedFile = join(temporary, 'pattern.bin'), input = join(temporary, 'inputs.json')
  writeFileSync(seedFile, seed)
  writeFileSync(input, JSON.stringify({ games, reference, seedFile, largeSize: bzip2LargeSize }))
  const python = String.raw`
import sys,json,zipfile,hashlib,zlib,struct,bz2,platform
from pathlib import Path
job=json.loads(Path(sys.argv[1]).read_text());out=Path(sys.argv[2]);records=[]
result={'python':platform.python_version()+' / zipfile.ZIP_BZIP2 / stdlib bz2','records':records}
def save(): (out/'readback.json').write_text(json.dumps(result,indent=2)+'\n')
def digest_file(path):
 h=hashlib.sha256()
 with open(path,'rb') as f:
  while block:=f.read(65536):h.update(block)
 return h.hexdigest()
def block_markers(data):
 # Scan all bit alignments for the standard 48-bit BZIP2 block marker.
 # The independent decoder and ZIP CRC below validate the actual stream.
 magic=0x314159265359;found=[]
 for shift in range(8):
  pattern=(magic<<(8-shift)).to_bytes(7,'big') if shift else magic.to_bytes(6,'big')
  needle=pattern[1:6] if shift else pattern;at=0
  while True:
   at=data.find(needle,at)
   if at<0:break
   start=at-1 if shift else at
   if not shift or start>=0 and start+7<=len(data) and (data[start]&(255>>shift))==pattern[0] and (data[start+6]&((255<<(8-shift))&255))==pattern[6]:found.append(start*8+shift)
   at+=1
 return sorted(found)
def verify(id,expected):
 path=out/(id+'.zip');entries=[]
 with zipfile.ZipFile(path) as archive,open(path,'rb') as raw:
  if set(archive.namelist())!=set(expected) or len(archive.infolist())!=len(expected):raise ValueError('Unexpected ZIP inventory')
  for info in archive.infolist():
   if info.compress_type!=zipfile.ZIP_BZIP2:raise ValueError('Member did not use method12')
   h=hashlib.sha256();crc=0;size=0
   with archive.open(info) as stream:
    while block:=stream.read(65536):h.update(block);crc=zlib.crc32(block,crc);size+=len(block)
   wanted=expected[info.filename]
   if size!=wanted['size'] or h.hexdigest()!=wanted['sha256'] or crc!=info.CRC:raise ValueError('Independent BZIP2 readback differs: '+info.filename)
   raw.seek(info.header_offset);header=raw.read(30);raw.seek(struct.unpack_from('<H',header,26)[0]+struct.unpack_from('<H',header,28)[0],1)
   packed=raw.read(info.compress_size)
   if packed[:4]!=b'BZh9':raise ValueError('Unexpected author BZIP2 block size')
   markers=block_markers(packed)
   entries.append({'name':info.filename,'size':size,'packed':info.compress_size,'crc32':crc,'sha256':h.hexdigest(),'method':info.compress_type,'blockMarkers':markers})
 record={'id':id,'file':path.name,'bytes':path.stat().st_size,'sha256':digest_file(path),'complete':True,'entries':entries}
 records.append(record);save();return record
save()
reference={row['name']:Path(row['file']).read_bytes() for row in job['reference']}
for row in job['reference']:
 plain=reference[row['name']]
 if len(plain)!=row['size'] or hashlib.sha256(plain).hexdigest()!=row['sha256']:raise ValueError('Fixed SDK bookmark input changed')
for game in job['games']:
 expected={row['name']:{'size':row['bytes'],'sha256':row['sha256']}for row in game['inputs']}
 with zipfile.ZipFile(game['file']) as base,zipfile.ZipFile(out/(game['id']+'.zip'),'w',compression=zipfile.ZIP_BZIP2,compresslevel=9) as archive:
  for info in base.infolist():
   plain=base.read(info);wanted=expected[info.filename]
   if len(plain)!=wanted['size'] or hashlib.sha256(plain).hexdigest()!=wanted['sha256']:raise ValueError('Base KAG input changed')
   archive.writestr(info.filename,plain)
  for name,plain in reference.items():
   path='Release/Reference/'+name;archive.writestr(path,plain)
   expected[path]={'size':len(plain),'sha256':hashlib.sha256(plain).hexdigest()}
 verify(game['id'],expected)
with zipfile.ZipFile(out/'native-saves.zip','w',compression=zipfile.ZIP_BZIP2,compresslevel=9) as archive:
 for name,plain in reference.items():archive.writestr(name,plain)
verify('native-saves',{name:{'size':len(plain),'sha256':hashlib.sha256(plain).hexdigest()}for name,plain in reference.items()})
seed=Path(job['seedFile']).read_bytes();written=0;h=hashlib.sha256();crc=0
with zipfile.ZipFile(out/'large.zip','w',compression=zipfile.ZIP_BZIP2,compresslevel=9) as archive:
 with archive.open('assets/chapter.bin','w') as member:
  while written<job['largeSize']:
   block=bytearray(seed);number=written//len(seed);struct.pack_into('<II',block,0,number,number^0xa5a5a5a5)
   block=block[:min(len(block),job['largeSize']-written)]
   member.write(block);h.update(block);crc=zlib.crc32(block,crc);written+=len(block)
large=verify('large',{'assets/chapter.bin':{'size':written,'sha256':h.hexdigest()}})
if len(large['entries'][0]['blockMarkers'])<2:raise ValueError('Large input did not create multiple BZIP2 blocks')
parts=[b'chapter-one\n'*31,b'',bytes(range(256))*3];plain=b''.join(parts);packed=b''.join(bz2.compress(part,compresslevel=9)for part in parts)
if bz2.decompress(packed)!=plain:raise ValueError('Independent concatenated BZIP2 readback failed')
(out/'concatenated.bz2').write_bytes(packed);(out/'concatenated.bin').write_bytes(plain)
result['concatenated']={'file':'concatenated.bz2','bytes':len(packed),'sha256':hashlib.sha256(packed).hexdigest(),'plainFile':'concatenated.bin','plainBytes':len(plain),'plainSha256':hashlib.sha256(plain).hexdigest(),'streams':[len(part)for part in parts]};save()
`
  writeFileSync(join(directory, 'author.py'), python)
  const args = [join(directory, 'author.py'), input, directory],
    result = spawnSync('python3', args, { encoding: 'utf8', timeout: 180000, maxBuffer: 2 * 1024 * 1024 })
  writeFileSync(join(directory, 'author.stdout.log'), result.stdout ?? '')
  writeFileSync(join(directory, 'author.stderr.log'), result.stderr ?? '')
  manifest.commands.push({ program: 'python3', args, status: result.status, signal: result.signal, error: result.error?.message })
  if (existsSync(join(directory, 'readback.json')))
    Object.assign(manifest, JSON.parse(readFileSync(join(directory, 'readback.json'), 'utf8')))
  if (result.error || result.status !== 0) throw new Error('Hosted Python BZIP2 author/readback failed', { cause: result.error })
  if (manifest.records.length !== 4 || !manifest.concatenated) throw new Error('Incomplete BZIP2 author inventory')
  manifest.status = 'complete'
} catch (error) {
  manifest.status = 'failed'; manifest.error = String(error); throw error
} finally {
  save()
  if (temporary) rmSync(temporary, { recursive: true, force: true })
}
