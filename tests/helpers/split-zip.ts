import { centralRecords } from './zip-fixtures.ts'

/** Convert a classic test ZIP to PKZIP disk-relative addresses. Cuts can be
 * inside file data or between directory records. No product reader is used. */
export function splitZipFixture(archive: Buffer, cuts: number[]): Buffer[] {
  const bytes = Buffer.from(archive), starts = [0, ...cuts]
  const { end, central, records } = centralRecords(bytes)
  const diskAt = (position: number) => starts.filter((start) => start <= position).length - 1
  for (const [index, cut] of cuts.entries()) {
    if (cut <= starts[index]! || cut > end) throw new Error('Invalid fixture volume boundary')
    for (const row of records) {
      const stop = row.at + 46 + bytes.readUInt16LE(row.at + 28) +
        bytes.readUInt16LE(row.at + 30) + bytes.readUInt16LE(row.at + 32)
      if ((row.local < cut && cut < row.data) || (row.at < cut && cut < stop))
        throw new Error('Fixture cut crosses a ZIP header')
    }
  }
  for (const row of records) {
    const disk = diskAt(row.local)
    bytes.writeUInt16LE(disk, row.at + 34)
    bytes.writeUInt32LE(row.local - starts[disk]!, row.at + 42)
  }
  const last = diskAt(end), directoryDisk = diskAt(central)
  bytes.writeUInt16LE(last, end + 4)
  bytes.writeUInt16LE(directoryDisk, end + 6)
  bytes.writeUInt16LE(records.filter((row) => diskAt(row.at) === last).length, end + 8)
  bytes.writeUInt32LE(central - starts[directoryDisk]!, end + 16)
  return starts.map((at, i) => bytes.subarray(at, starts[i + 1] ?? bytes.length))
}

/** Three disks in chooser order. Split a real slot's compressed bytes and
 * put the second central record on a different disk from the first. */
export function saveBackupParts(archive: Buffer, format: 'zip' | 'zipx' | 'bytes') {
  const { records } = centralRecords(archive)
  const first = records[0]!, cut = first.data + 1
  if (archive.readUInt32LE(first.at + 20) < 2 || records.length < 2) throw new Error('Expected a slot and a sidecar')
  const parts = format === 'bytes'
    ? [archive.subarray(0, 9), archive.subarray(9, cut), archive.subarray(cut)]
    : splitZipFixture(archive, [cut, records[1]!.at])
  const extensions = format === 'zip' ? ['Z01', 'z02', 'zip'] : format === 'zipx'
    ? ['zx01', 'ZX02', 'zipx'] : ['ZIP.001', 'zip.002', 'zip.003']
  return [2, 0, 1].map(i => ({ path: `${i === 1 ? '旧版backup' : '旧版Backup'}.${extensions[i]}`, bytes: parts[i]! }))
}
