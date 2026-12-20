import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, truncate, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { openDiscFilesystem } from '../../src/formats/disc/filesystem.ts'
import { sessionVolume } from '../../src/formats/disc/session-volume.ts'
import { readDiscVolumeLabel } from '../../src/formats/disc/volume-label.ts'
import { sessionTracks } from '../helpers/disc-sessions.ts'
import { sessionLayout } from '../helpers/session-sources.ts'
import { discStoryFiles } from '../helpers/udf-revisions.ts'

// Only mkudffs and Linux write the UDF content. The test wraps those
// unchanged sectors in a CD Extra TOC *after* the kernel mount is gone.
test('independent UDF 2.01 at a nonzero session start agrees with Linux, udfinfo and both Web disc readers',
  { skip: process.env.KRKR_UDF_VAT_REFERENCE !== '1', timeout: 150000 }, async () => {
    assert.equal(process.env.GITHUB_ACTIONS, 'true')
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
    assert.equal(process.platform, 'linux')
    assert(process.env.RUNNER_TEMP)
    const block = 2048, start = 11700, blocks = start + 16384, label = 'KRKR_SESSION',
      output = resolve('out/verification/udf-vat-reference/session-201'),
      scratch = await mkdtemp(join(process.env.RUNNER_TEMP, 'udf-session-')),
      mount = join(scratch, 'mount'), source = join(scratch, 'Release'), image = join(scratch, 'session.udf'),
      files = discStoryFiles(true), paths = Object.keys(files).sort(), commands: unknown[] = [], failures: unknown[] = [],
      sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex'),
      expected = Object.fromEntries(paths.map(path => [path, sha(files[path]!)])),
      observation: Record<string, unknown> = { commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID,
        attempt: process.env.GITHUB_RUN_ATTEMPT, CCDComplete: false, ETN2Complete: false,
        block, start, blocks, label, expected, commands, linuxComplete: false, udfinfoComplete: false,
        scope: 'mkudffs and Linux author a single shifted UDF volume. Test-authored audio, CCD and NRG packaging. Cross-session file references tested separately.' }
    let mounted = false
    await mkdir(output, { recursive: true })
    const run = (program: string, ...args: string[]) => {
      const result = spawnSync(program, args, { encoding: 'utf8', timeout: 30000, env: { ...process.env, LC_ALL: 'C.UTF-8' } })
      commands.push({ program, args, status: result.status, signal: result.signal, error: result.error?.message,
        stdout: result.stdout, stderr: result.stderr })
      assert.equal(result.status, 0, program + ' failed: ' + (result.error?.message ?? result.stderr))
      return result.stdout
    }
    const attach = (options: string) => {
      mounted = true
      run('sudo', '-n', 'mount', '-t', 'udf', '-o', 'loop,bs=2048,session=' + start + ',utf8,nosuid,nodev,noexec,' + options, image, mount)
    }
    const detach = () => { run('sudo', '-n', 'umount', mount); mounted = false }
    try {
      await mkdir(mount); await mkdir(source)
      for (const path of paths) await writeFile(join(scratch, path), files[path]!)
      // With an existing, blank full-size device mkudffs retains the
      // prefix. A newly authored file would omit the preceding sectors.
      await writeFile(image, '', { flag: 'wx' }); await truncate(image, blocks * block)
      run('dpkg-query', '--show', 'udftools')
      run('uname', '-r')
      run('mkudffs', '--utf8', '--media-type=hd', '--udfrev=0x0201', '--blocksize=2048', '--label=' + label,
        '--strategy=4', '--ad=inicb', '--startblock=' + start, image, String(blocks))
      attach('rw,adinicb,shortad')
      run('sudo', '-n', 'cp', '-a', source, mount + '/')
      detach()
      const before = await readFile(image), session = before.subarray(start * block)
      await writeFile(join(output, 'session.udf'), before)
      observation.imageSha256 = sha(before)
      observation.sessionSha256 = sha(session)
      assert.equal(before.length, blocks * block)
      assert.equal(session.toString('ascii', 16 * block + 1, 16 * block + 6), 'BEA01')
      assert.equal(session.readUInt16LE(256 * block), 2)
      assert.equal(session.readUInt32LE(256 * block + 12), start + 256)
      assert(session.readUInt32LE(256 * block + 20) >= start)
      try {
        const info = run('udfinfo', '--utf8', '--blocksize=2048', '--startblock=' + start, image)
        assert(info.split(/\r?\n/).includes('label=' + label))
        observation.udfinfoComplete = true
      } catch (error) { failures.push(error) }
      try {
        attach('ro')
        assert.deepEqual(await readdir(mount), ['Release'])
        const linux: Record<string, string> = {}
        for (const name of await readdir(join(mount, 'Release'))) {
          const path = 'Release/' + name
          linux[path] = sha(await readFile(join(mount, path)))
        }
        observation.linux = linux
        detach()
        assert.deepEqual(linux, expected)
        assert.equal(sha(await readFile(image)), observation.imageSha256)
        observation.linuxComplete = true
      } catch (error) { failures.push(error) }
      for (const format of ['CCD', 'ETN2'] as const) try {
        const disc = sessionTracks(Buffer.alloc(0), session, format), { sheet, open } = await sessionLayout(disc.tracks),
          volume = await sessionVolume(sheet, open), web: Record<string, string> = {}
        assert.equal(volume.track.session?.lba, start)
        assert.equal(await readDiscVolumeLabel(volume.source, volume.track), label)
        const fs = await openDiscFilesystem(volume.source, volume.track)
        assert(fs)
        assert.deepEqual((await fs.list())?.map(entry => entry.name), ['Release'])
        const entries = await fs.list('Release')
        assert(entries)
        for (const entry of entries) {
          const path = 'Release/' + entry.name, file = await fs.file(path)
          assert(file)
          web[path] = sha(await file.read(0, file.size))
        }
        observation[format] = web
        assert.deepEqual(web, expected)
        observation[format + 'Complete'] = true
      } catch (error) { failures.push(error) }
    } catch (error) { failures.push(error) }
    finally {
      if (mounted) {
        if (spawnSync('mountpoint', ['-q', mount], { timeout: 10000 }).status === 32) mounted = false
        else try { detach() } catch (error) { failures.push(error) }
      }
      if (!mounted) try { await rm(scratch, { recursive: true }) } catch (error) { failures.push(error) }
      await writeFile(join(output, 'comparison.json'), JSON.stringify({ ...observation,
        complete: failures.length === 0, errors: failures.map(String) }, null, 2) + '\n')
    }
    if (failures.length) throw new AggregateError(failures, 'UDF session comparison failed')
  })
