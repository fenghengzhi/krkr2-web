import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { openDiscFilesystem, type DiscEntry } from '../../src/formats/disc/filesystem.ts'
import { readDiscVolumeLabel } from '../../src/formats/disc/volume-label.ts'

// Dedicated hosted authoring step only. Normal Node runs do not require root
// mounts or authoring tools; this file never generates a fixture on a developer's machine.
const enabled = process.env.KRKR_UDF_VAT_REFERENCE === '1', blockSize = 2048,
  output = resolve('out/verification/udf-vat-reference'),
  digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex'),
  fields = (text: string) => Object.fromEntries(text.split(/\r?\n/).flatMap((line) => {
    const separator = line.indexOf('=')
    return separator < 0 ? [] : [[line.slice(0, separator), line.slice(separator + 1)]]
  }))

for (const [revision, media, vat] of [
  ['1.50', 'cdr', true], ['2.01', 'dvdr', true],
  ['1.02', 'worm', false], ['2.01', 'dvd', false],
] as const)
  test(`independent mkudffs ${vat ? 'VAT' : 'strategy 4096 ' + media} ${revision} volume and root agree with Linux and the Web reader`,
    { skip: !enabled, timeout: 120000 }, async () => {
      assert.equal(process.env.GITHUB_ACTIONS, 'true')
      assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
      assert.equal(process.platform, 'linux')
      assert(process.env.RUNNER_TEMP)
      const name = vat ? `vat-${revision.replace('.', '')}` : 'strategy-4096-' + media,
        label = vat ? `KRKR_VAT_${revision.replace('.', '')}` : 'KRKR_ICB_' + media.toUpperCase(),
        directory = join(output, name), temporary = await mkdtemp(join(process.env.RUNNER_TEMP, 'udf-vat-')),
        mount = join(temporary, 'mount'), image = join(directory, name + '.udf'),
        commands: unknown[] = [], failures: unknown[] = [], observation: Record<string, unknown> = {
          revision, media, label, commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID,
          linuxComplete: false, webComplete: false,
          scope: 'Unmodified independent mkudffs output. udfinfo reads volume metadata. Linux mounts the actual empty root read-only. Web compares the same original. Payload and rewritten-file coverage is separate.',
          sources: ['https://github.com/pali/udftools/blob/master/mkudffs/main.c',
            'https://github.com/pali/udftools/blob/master/mkudffs/mkudffs.c'],
        }
      let mounted = false
      await mkdir(directory, { recursive: true }); await mkdir(mount)
      const run = async (program: string, args: string[]) => {
        const result = spawnSync(program, args, { encoding: 'utf8', timeout: 30000, maxBuffer: 2 * 1024 ** 2,
          env: { ...process.env, LC_ALL: 'C.UTF-8' } }), index = commands.length,
          stdout = result.stdout ?? '', stderr = result.stderr ?? ''
        commands.push({ program, args, status: result.status, signal: result.signal, error: result.error?.message })
        await writeFile(join(directory, `${index}-${program.replace(/[^a-z0-9]/gi, '_')}.stdout.txt`), stdout)
        await writeFile(join(directory, `${index}-${program.replace(/[^a-z0-9]/gi, '_')}.stderr.txt`), stderr)
        assert.equal(result.status, 0, `${program} failed: ${result.error?.message ?? stderr}`)
        return stdout
      }
      try {
        await run('dpkg-query', ['--show', '--showformat=${binary:Package} ${Version}\n', 'udftools'])
        // Do not pre-size or truncate the image. On sequential media mkudffs
        // writes the VAT ICB at its real last sector while PD still describes
        // the larger declared writable capacity (4096 logical blocks here).
        const authored = fields(await run('mkudffs', ['--utf8', '--blocksize=2048',
          '--media-type=' + media, '--udfrev=' + revision,
          ...(vat ? ['--vat', ...(revision === '2.01' ? ['--closed'] : [])] : ['--strategy=4096']),
          '--label=' + label, image, '4096'])),
          bytes = await readFile(image)
        observation.original = { bytes: bytes.length, sha256: digest(bytes), authored }
        assert.equal(authored.label, label); assert.equal(Number(authored.blocksize), blockSize)
        assert.equal(Number(authored.blocks), 4096)
        assert.equal(bytes.length % blockSize, 0)
        const anchor = bytes.subarray(256 * blockSize, 257 * blockSize)
        assert.equal(anchor.readUInt16LE(0), 2)
        const vdsStart = anchor.readUInt32LE(20), vdsLength = anchor.readUInt32LE(16)
        assert(vdsLength > 0 && vdsLength <= 64 * blockSize)
        const descriptors = Array.from({ length: Math.ceil(vdsLength / blockSize) }, (_, index) =>
          bytes.subarray((vdsStart + index) * blockSize, (vdsStart + index + 1) * blockSize)),
          partition = descriptors.find((entry) => entry.readUInt16LE(0) === 5),
          logical = descriptors.find((entry) => entry.readUInt16LE(0) === 6)
        assert(partition && logical)
        const partitionStart = partition.readUInt32LE(188), partitionBlocks = partition.readUInt32LE(192)
        const layout = { actualBlocks: bytes.length / blockSize, partitionStart, partitionBlocks,
          declaredEnd: partitionStart + partitionBlocks }
        observation.layout = layout
        const independent = fields(await run('udfinfo', ['--utf8', '--blocksize=2048', image]))
        observation.udfinfo = independent
        assert.equal(independent.label, label)
        if (vat) {
          const vatBlock = Number(authored.vatblock)
          assert(Number.isSafeInteger(vatBlock) && vatBlock >= 256)
          assert.equal(bytes.length / blockSize - 1, vatBlock, 'Original image ends at the independently authored VAT ICB')
          Object.assign(layout, { vatBlock, vatDescriptor: bytes.readUInt16LE(vatBlock * blockSize),
            vatFileType: bytes[vatBlock * blockSize + 27] })
          assert.equal(bytes[vatBlock * blockSize + 27], revision === '1.50' ? 0 : 248)
          assert(partitionStart + partitionBlocks > bytes.length / blockSize,
            'Normal mkudffs VAT retains nominal partition capacity beyond the recorded session')
          assert(logical.includes(Buffer.from('*UDF Virtual Partition', 'ascii')))
          assert.equal(independent.accesstype, 'writeonce')
          assert.equal(Number(independent.vatblock), vatBlock)
          const base = revision === '1.50' ? 176 : 216, entry = vatBlock * blockSize,
            attributes = bytes.readUInt32LE(entry + base - 8), allocation = bytes.readUInt32LE(entry + base - 4)
          observation.vat = { attributes, allocation, mode: bytes.readUInt16LE(entry + 34) & 7,
            beforeAttributes: bytes.readUInt32LE(entry + base), afterAttributes: bytes.readUInt32LE(entry + base + attributes) }
        } else {
          // Establish the actual authoring layout directly from the original
          // image before exercising the Web filesystem or the Linux mount.
          const fsd = (partitionStart + logical.readUInt32LE(252)) * blockSize
          assert.equal(bytes.readUInt16LE(fsd), 256)
          const root = bytes.readUInt32LE(fsd + 404), at = (partitionStart + root) * blockSize,
            tail = bytes.subarray(at + blockSize, at + 2 * blockSize)
          observation.rootIcb = { root, length: bytes.readUInt32LE(fsd + 400), tag: bytes.readUInt16LE(at),
            strategy: bytes.readUInt16LE(at + 20), slot: tail.readUInt16LE(0), slotSha256: digest(tail) }
          assert.equal(bytes.readUInt32LE(fsd + 400), 2 * blockSize)
          assert.equal(bytes.readUInt16LE(at + 20), 4096)
          assert.equal(bytes[at + 27], 4)
          assert.equal(tail.length, blockSize)
          if (media === 'worm') assert(tail.every(byte => byte === 0))
          else assert.equal(tail.readUInt16LE(0), 260)
        }
        // Keep both readers observable if either one rejects this original
        // disc. In particular Linux can reject the inline VAT before the Web
        // reader has had a chance to inspect its extended attributes.
        let actualRoot: readonly DiscEntry[] | undefined
        try {
          const source = { size: bytes.length, async read(offset: number, length: number) {
            assert(offset >= 0 && length > 0 && length <= 65536 && offset + length <= bytes.length)
            return bytes.subarray(offset, offset + length)
          } }, track = { file: name + '.udf', first: 0, layout: { bytes: blockSize, payload: 0 } },
            actualLabel = await readDiscVolumeLabel(source, track), filesystem = await openDiscFilesystem(source, track)
          assert(filesystem)
          actualRoot = await filesystem.list()
          observation.web = { label: actualLabel, root: actualRoot }
          assert.equal(actualLabel, independent.label)
          assert.equal(independent.numfiles, '0'); assert.equal(independent.numdirs, '1')
          assert.deepEqual(actualRoot, [])
          assert.equal(await filesystem.file('startup.tjs'), undefined)
          observation.webComplete = true
        } catch (error) { observation.webComplete = false; failures.push(error) }
        observation.kernel = (await run('uname', ['-r'])).trim()
        // Treat an interrupted mount as possibly attached until the kernel
        // confirms otherwise. A rejected mount is still a failed comparison.
        mounted = true
        await run('sudo', ['-n', 'mount', '-t', 'udf', '-o', 'loop,ro,bs=2048,nosuid,nodev,noexec', image, mount])
        const roots = (await readdir(mount)).sort()
        observation.linuxRoot = roots
        assert.deepEqual(roots, [])
        await run('sudo', ['-n', 'umount', mount]); mounted = false
        assert.equal(digest(await readFile(image)), digest(bytes), 'Independent read-only mount preserves the original')
        observation.linuxComplete = true
        assert.deepEqual(actualRoot, roots)
      } catch (error) { failures.push(error) }
      finally {
        if (mounted) {
          const status = spawnSync('mountpoint', ['-q', mount], { timeout: 10000 }).status
          observation.cleanupMountpointStatus = status
          if (status === 32) mounted = false
          else try { await run('sudo', ['-n', 'umount', mount]); mounted = false } catch (error) { failures.push(error) }
        }
        // Never recursively delete a mount which failed to detach.
        if (!mounted) try { await rm(temporary, { recursive: true, force: true }) } catch (error) { failures.push(error) }
        try {
          await writeFile(join(directory, 'comparison.json'), JSON.stringify({ ...observation, commands,
            complete: failures.length === 0, errors: failures.map(String) }, null, 2) + '\n')
        } catch (error) { failures.push(error) }
      }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'Independent VAT authoring or comparison failed')
    })
