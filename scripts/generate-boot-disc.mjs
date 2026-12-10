import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { discBootDirectory, discBootProjectFiles, discBootVolume, nestedBootEntry, nestedBootProjectFiles } from '../tests/helpers/disc-boot.ts'

assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert(process.argv.length === 2 || process.argv.length === 3 && process.argv[2] === '--nested')
const nested = process.argv[2] === '--nested'
const output = resolve('out/verification/disc-volumes'), hash = (bytes) => createHash('sha256').update(bytes).digest('hex'),
  manifest = { schema: 1, complete: false, commit: process.env.GITHUB_SHA, images: [], commands: [], error: null,
    ...(nested ? { entry: nestedBootEntry, emptyDirectory: discBootDirectory + '/Empty/' } : {}) },
  save = () => writeFileSync(join(output, nested ? 'boot-nested-manifest.json' : 'boot-manifest.json'), JSON.stringify(manifest, null, 2) + '\n'),
  run = (program, args) => {
    manifest.commands.push({ program, args })
    return execFileSync(program, args, { maxBuffer: 64 * 1024 * 1024, timeout: 120000 })
  }
mkdirSync(output, { recursive: true })
try {
  manifest.genisoimageVersion = run('genisoimage', ['--version']).toString()
  // The optional pressing has a separate invocation/manifest. Its failure
  // cannot rewrite completed evidence or gate the three existing images.
  for (const mode of nested ? ['nested'] : ['source', 'bytecode', 'named']) {
    const name = `boot-${mode}.iso`,
      input = join(output, `boot-${mode}-files`), project = join(input, discBootDirectory)
    rmSync(input, { recursive: true, force: true })
    cpSync(join(output, 'story-files'), input, { recursive: true })
    mkdirSync(project, { recursive: true })
    const projectFiles = (nested ? nestedBootProjectFiles() : discBootProjectFiles(mode === 'bytecode')).map(file =>
      mode === 'named' && file.name === 'data.xp3' ? { ...file, name: 'Novel.xp3' } : file)
    for (const file of projectFiles) {
      const path = join(project, file.name)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, file.buffer)
    }
    if (nested) {
      mkdirSync(join(input, manifest.emptyDirectory), { recursive: true })
      assert.deepEqual(readdirSync(join(project, 'data')), ['scenario'])
    }
    run('genisoimage', ['-quiet', '-input-charset', 'utf-8', '-J', '-V', discBootVolume, '-o', join(output, name), input])
    const listing = run('isoinfo', ['-i', join(output, name), '-J', '-f'])
    writeFileSync(join(output, `boot-${mode}-listing.txt`), listing)
    const paths = new Map(listing.toString('utf8').trim().split(/\r?\n/).map((path) => [path.split(';', 1)[0], path])),
      independentlyExtracted = []
    if (nested) assert(paths.has('/' + manifest.emptyDirectory.slice(0, -1)), 'Independent ISO listing must include the empty directory')
    for (const file of projectFiles) {
      const path = `/${discBootDirectory}/${file.name}`, stored = paths.get(path)
      assert(stored, `No original project input on ISO: ${path}`)
      const actual = run('isoinfo', ['-i', join(output, name), '-J', '-x', stored])
      assert.deepEqual(actual, file.buffer, `Independent ISO extraction differs: ${path}`)
      independentlyExtracted.push(path)
    }
    const files = [], collect = (directory, prefix = '') => {
      for (const item of readdirSync(directory, { withFileTypes: true })) {
        const relative = prefix + item.name, path = join(directory, item.name)
        if (item.isDirectory()) collect(path, relative + '/')
        else { const bytes = readFileSync(path); files.push({ name: relative, bytes: bytes.length, sha256: hash(bytes) }) }
      }
    }
    collect(input); files.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    const bytes = readFileSync(join(output, name))
    const row = { name, mode, bytes: bytes.length, sha256: hash(bytes), files, independentlyExtracted }
    if (nested) manifest.image = row
    else if (mode === 'named') manifest.namedProject = row
    else manifest.images.push(row)
    save()
  }
  manifest.complete = true
} catch (error) { manifest.error = String(error); throw error }
finally { save() }
