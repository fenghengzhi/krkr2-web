import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { openDiscFilesystem, type DiscEntry } from '../../src/formats/disc/filesystem.ts'
import { readSingleTrack } from '../../src/formats/disc/single-track.ts'
import { readDiscVolumeLabel } from '../../src/formats/disc/volume-label.ts'
import { dataTrackDump } from '../helpers/single-track.ts'
import { descriptor, shortAd } from '../helpers/udf-fixture.ts'

// Dedicated hosted authoring step only. Normal Node runs do not require root
// mounts or authoring tools; this file never generates a fixture on a developer's machine.
const enabled = process.env.KRKR_UDF_VAT_REFERENCE === '1', blockSize = 2048,
  output = resolve('out/verification/udf-vat-reference'),
  digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex'),
  fields = (text: string) => Object.fromEntries(text.split(/\r?\n/).flatMap((line) => {
    const separator = line.indexOf('=')
    return separator < 0 ? [] : [[line.slice(0, separator), line.slice(separator + 1)]]
  }))

// A separate diagnostic for the Linux mount of the stock 1.50 image.
// Keep the original image intact and append an external VAT to a copy.
// The open-disc variant also relocates its single anchor and retags it.
function appendVat15Session(original: Buffer, partitionStart: number, capacity: number, at512: boolean) {
  const previous = original.length / blockSize - 1 - partitionStart,
    dataBlock = at512 ? 599 : original.length / blockSize, location = dataBlock + 1 - partitionStart,
    old = original.subarray(-blockSize), entry = Buffer.alloc(blockSize), data = Buffer.alloc(blockSize)
  assert(previous >= 0 && previous + 2 <= location && location < capacity)
  assert.equal(old.readUInt16LE(0), 261)
  assert.equal(old.readUInt32LE(12), previous)
  assert.equal(old[27], 0)
  assert.equal(old.readUInt16LE(34) & 7, 3)
  const attributes = old.readUInt32LE(168), allocation = 176 + attributes, length = old.readUInt32LE(172)
  assert.equal(attributes, 220)
  assert.equal(old.readUInt16LE(176), 262)
  assert.equal(old.readUInt32LE(176 + 16), 24)
  assert.equal(old.toString('ascii', 200 + 17, 200 + 37), '*UDF VAT LVExtension')
  assert.equal(old.readBigUInt64LE(56), BigInt(length))
  assert.equal(length, 44)
  old.copy(data, 0, allocation, allocation + length)
  assert.deepEqual([data.readUInt32LE(0), data.readUInt32LE(4)], [0, 1])
  assert.equal(data.toString('ascii', 9, 31), '*UDF Virtual Alloc Tbl')
  assert.equal(data.readUInt32LE(length - 4), 0xffffffff)
  data.writeUInt32LE(previous, length - 4)
  old.copy(entry, 0, 0, allocation)
  const unique = old.readBigUInt64LE(160), verificationId = 200 + 48 + 2
  assert.equal(old.readBigUInt64LE(verificationId), unique)
  entry.writeBigUInt64LE(unique + 1n, 160)
  entry.writeBigUInt64LE(unique + 1n, verificationId)
  entry.writeUInt16LE(old.readUInt16LE(34) & ~7, 34)
  entry.writeBigUInt64LE(1n, 64)
  entry.writeUInt32LE(8, 172)
  entry.set(shortAd(length, location - 1), allocation)
  descriptor(262, location, entry.subarray(176, 200))
  descriptor(261, location, entry.subarray(0, allocation + 8))
  const prefix = Buffer.alloc(dataBlock * blockSize)
  original.copy(prefix)
  if (at512) {
    assert(original.length < 512 * blockSize)
    const anchor = prefix.subarray(256 * blockSize, 256 * blockSize + 512)
    assert.equal(anchor.readUInt16LE(0), 2)
    prefix.set(descriptor(2, 512, Buffer.from(anchor)), 512 * blockSize)
    prefix.fill(0, 256 * blockSize, 257 * blockSize)
  }
  return Buffer.concat([prefix, data, entry])
}

for (const [revision, media, vat, external, at512] of [
  ['1.50', 'cdr', true, false, false], ['1.50', 'cdr', true, true, false], ['2.01', 'dvdr', true, false, false],
  ['1.50', 'cdr', true, true, true],
  ['1.02', 'worm', false, false, false], ['2.01', 'dvd', false, false, false],
] as const)
  test(`${at512 ? 'mkudffs with relocated anchor 512 and external' : external ? 'mkudffs with appended external' : 'independent mkudffs'} ${vat ? 'VAT' : 'strategy 4096 ' + media} ${revision} volume and root agree with Linux and the Web reader`,
    { skip: !enabled, timeout: 120000 }, async () => {
      assert.equal(process.env.GITHUB_ACTIONS, 'true')
      assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
      assert.equal(process.platform, 'linux')
      assert(process.env.RUNNER_TEMP)
      const name = vat ? `vat-${revision.replace('.', '')}${at512 ? '-512' : external ? '-external' : ''}` : 'strategy-4096-' + media,
        label = vat ? `KRKR_VAT_${revision.replace('.', '')}` : 'KRKR_ICB_' + media.toUpperCase(),
        directory = join(output, name), temporary = await mkdtemp(join(process.env.RUNNER_TEMP, 'udf-vat-')),
        mount = join(temporary, 'mount'), image = join(directory, name + '.udf'),
        baseImage = external ? join(directory, name + '-base.udf') : image,
        commands: unknown[] = [], failures: unknown[] = [], observation: Record<string, unknown> = {
          revision, media, label, commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID,
          attempt: process.env.GITHUB_RUN_ATTEMPT,
          udfinfoComplete: false, linuxComplete: false, webComplete: false, sheetlessComplete: false,
          scope: at512 ? 'Derived CD-R with the anchor moved to sector 512 and a new external VAT ending at sector 600. Both the unmodified base and compared image are preserved.' : external
            ? 'Derived diagnostic. Two sectors appended to preserved mkudffs CD-R. udfinfo, Linux and Web all read the derived image. Original inline VAT mount tested separately.'
            : 'Unmodified independent mkudffs output. udfinfo reads volume metadata. Linux mounts the actual empty root read-only. Web compares the same original. Payload and rewritten-file coverage is separate.',
          sources: ['https://github.com/pali/udftools/blob/2.3/mkudffs/defaults.c',
            'https://github.com/pali/udftools/blob/2.3/mkudffs/mkudffs.c',
            'https://github.com/pali/udftools/blob/2.3/udfinfo/readdisc.c'],
        }
      let mounted = false, comparedHash: string | undefined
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
        // WORM reserves 255 blocks per descriptor sequence. mkudffs 2.3
        // starts the reserve search too close to the end at >= 3072 blocks.
        // The image capacity and the root's ICB strategy are independent.
        const blocks = media === 'worm' ? 2048 : 4096
        const authored = fields(await run('mkudffs', ['--utf8', '--blocksize=2048',
          '--media-type=' + media, '--udfrev=' + revision,
          ...(vat ? ['--vat', ...(revision === '2.01' ? ['--closed'] : [])] : ['--strategy=4096']),
          '--label=' + label, baseImage, String(blocks)])),
          original = await readFile(baseImage)
        observation.original = { bytes: original.length, sha256: digest(original), authored }
        assert.equal(authored.label, label); assert.equal(Number(authored.blocksize), blockSize)
        assert.equal(Number(authored.blocks), blocks)
        assert.equal(original.length % blockSize, 0)
        const anchor = original.subarray(256 * blockSize, 257 * blockSize)
        assert.equal(anchor.readUInt16LE(0), 2)
        const vdsStart = anchor.readUInt32LE(20), vdsLength = anchor.readUInt32LE(16),
          reserveStart = anchor.readUInt32LE(28), reserveLength = anchor.readUInt32LE(24)
        observation.sequences = { vdsStart, vdsLength, reserveStart, reserveLength }
        for (const [start, length] of [[vdsStart, vdsLength], [reserveStart, reserveLength]] as const) {
          if (media === 'worm') assert.equal(length, 255 * blockSize)
          else assert(length > 0 && length <= 64 * blockSize)
          assert(start * blockSize + length <= original.length)
        }
        const descriptors = Array.from({ length: Math.ceil(vdsLength / blockSize) }, (_, index) =>
          original.subarray((vdsStart + index) * blockSize, (vdsStart + index + 1) * blockSize)),
          partition = descriptors.find((entry) => entry.readUInt16LE(0) === 5),
          logical = descriptors.find((entry) => entry.readUInt16LE(0) === 6)
        assert(partition && logical)
        const partitionStart = partition.readUInt32LE(188), partitionBlocks = partition.readUInt32LE(192)
        const bytes = external ? appendVat15Session(original, partitionStart, partitionBlocks, at512) : original
        if (external) {
          await writeFile(image, bytes)
          const prefix = bytes.subarray(0, original.length)
          observation.derived = { bytes: bytes.length, sha256: digest(bytes), prefixSha256: digest(prefix),
            anchor: at512 ? 512 : 256, dataBlock: bytes.length / blockSize - 2,
            previousIcb: bytes.readUInt32LE(bytes.length - 2 * blockSize + 40) }
          if (at512) {
            assert(prefix.subarray(0, 256 * blockSize).equals(original.subarray(0, 256 * blockSize)))
            assert(prefix.subarray(257 * blockSize).equals(original.subarray(257 * blockSize)))
            assert.equal(prefix.readUInt16LE(256 * blockSize), 0)
            assert.equal(bytes.readUInt32LE(512 * blockSize + 12), 512)
          } else assert(prefix.equals(original))
        }
        const layout = { actualBlocks: bytes.length / blockSize, partitionStart, partitionBlocks,
          declaredEnd: partitionStart + partitionBlocks }
        observation.layout = layout
        const originalBlock = Number(authored.vatblock), vatBlock = at512 ? 600 : originalBlock + (external ? 2 : 0)
        if (vat) {
          assert(Number.isSafeInteger(originalBlock) && originalBlock >= 256)
          assert.equal(original.length / blockSize - 1, originalBlock, 'Original image ends at the independently authored VAT ICB')
          assert.equal(bytes.length / blockSize - 1, vatBlock)
          Object.assign(layout, { vatBlock, vatDescriptor: bytes.readUInt16LE(vatBlock * blockSize),
            vatFileType: bytes[vatBlock * blockSize + 27] })
          assert.equal(bytes[vatBlock * blockSize + 27], revision === '1.50' ? 0 : 248)
          assert(partitionStart + partitionBlocks > bytes.length / blockSize,
            'Normal mkudffs VAT retains nominal partition capacity beyond the recorded session')
          assert(logical.includes(Buffer.from('*UDF Virtual Partition', 'ascii')))
          const base = revision === '1.50' ? 176 : 216, entry = vatBlock * blockSize,
            attributes = bytes.readUInt32LE(entry + base - 8), allocation = bytes.readUInt32LE(entry + base - 4)
          const mode = bytes.readUInt16LE(entry + 34) & 7, start = entry + base + attributes
          observation.vat = { attributes, allocation, mode,
            beforeAttributes: bytes.readUInt32LE(entry + base), afterAttributes: bytes.readUInt32LE(start) }
          if (revision === '1.50') {
            const table = external ? (partitionStart + bytes.readUInt32LE(start + 4)) * blockSize : start
            assert.equal(mode, external ? 0 : 3)
            if (external) {
              assert.equal(table, at512 ? 599 * blockSize : original.length)
              assert.equal(bytes.readUInt32LE(start), 44)
              assert.equal(bytes.readUInt32LE(table + 40), originalBlock - partitionStart)
            }
            const mappings = [bytes.readUInt32LE(table), bytes.readUInt32LE(table + 4)]
            observation.mappings = mappings
            assert.deepEqual(mappings, [0, 1])
          }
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
        // Each reader checks the authored label or directory independently.
        // A failed metadata comparison still leaves the other two observable.
        comparedHash = digest(bytes)
        try {
          const independent = fields(await run('udfinfo', ['--utf8', '--blocksize=2048', image]))
          observation.udfinfo = independent
          assert.equal(independent.label, label)
          assert.equal(independent.numfiles, '0'); assert.equal(independent.numdirs, '1')
          if (vat) {
            assert.equal(independent.accesstype, 'writeonce')
            assert.equal(Number(independent.vatblock), vatBlock)
          }
          observation.udfinfoComplete = true
        } catch (error) { failures.push(error) }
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
          assert.equal(actualLabel, label)
          assert.deepEqual(actualRoot, [])
          assert.equal(await filesystem.file('startup.tjs'), undefined)
          observation.webComplete = true
        } catch (error) { observation.webComplete = false; failures.push(error) }
        // Keep the logical image and its Linux comparison untouched. Repack
        // those exact blocks in two different raw data layouts for the Web.
        const sheetless: unknown[] = []
        observation.sheetless = sheetless
        for (const [mode, suffix, stride, first] of [['mode1', '.bin', 2352, 0], ['xa2336', '.img', 2336, 150]] as const) try {
          const raw = dataTrackDump(bytes, mode, !!first)
          const source = { size: raw.length, async read(at: number, length: number) {
            assert(at >= 0 && length > 0 && length <= 65536 && at + length <= raw.length)
            return raw.subarray(at, at + length)
          } }
          const track = await readSingleTrack(source, name + suffix)
          assert(track)
          assert.equal(track.first, first)
          assert.equal(track.layout.bytes, stride)
          const actualLabel = await readDiscVolumeLabel(source, track), filesystem = await openDiscFilesystem(source, track)
          assert(filesystem)
          const root = await filesystem.list()
          assert.equal(actualLabel, label)
          assert.deepEqual(root, [])
          assert.equal(await filesystem.file('startup.tjs'), undefined)
          sheetless.push({ mode, stride, first, bytes: raw.length, sha256: digest(raw), label: actualLabel, root })
        } catch (error) { failures.push(error) }
        observation.sheetlessComplete = sheetless.length === 2
        // Keep this Web-only transformation separate from the exact bytes
        // passed to Linux and udfinfo. Model a zero-padded capacity dump.
        if (vat) try {
          const padded = Buffer.alloc(blocks * blockSize)
          bytes.copy(padded)
          const source = { size: padded.length, async read(at: number, length: number) {
            assert(at >= 0 && length > 0 && length <= 65536 && at + length <= padded.length)
            return padded.subarray(at, at + length)
          } }, track = { file: name + '-capacity.udf', first: 0, layout: { bytes: blockSize, payload: 0 } }
          const actualLabel = await readDiscVolumeLabel(source, track), filesystem = await openDiscFilesystem(source, track)
          assert(filesystem)
          const root = await filesystem.list()
          observation.padded = { sha256: digest(padded), bytes: padded.length, padBytes: padded.length - bytes.length,
            label: actualLabel, root }
          assert.equal(actualLabel, label)
          assert.deepEqual(root, [])
          assert.equal(await filesystem.file('startup.tjs'), undefined)
          observation.paddedComplete = true
        } catch (error) { observation.paddedComplete = false; failures.push(error) }
        observation.kernel = (await run('uname', ['-r'])).trim()
        // Treat an interrupted mount as possibly attached until the kernel
        // confirms otherwise. A rejected mount is still a failed comparison.
        mounted = true
        await run('sudo', ['-n', 'mount', '-t', 'udf', '-o', 'loop,ro,bs=2048,nosuid,nodev,noexec', image, mount])
        const roots = (await readdir(mount)).sort()
        observation.linuxRoot = roots
        assert.deepEqual(roots, [])
        await run('sudo', ['-n', 'umount', mount]); mounted = false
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
        if (comparedHash) try {
          observation.afterSha256 = digest(await readFile(image))
          assert.equal(observation.afterSha256, comparedHash, 'Read-only comparison preserves the image even on a rejected mount')
        } catch (error) { failures.push(error) }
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
