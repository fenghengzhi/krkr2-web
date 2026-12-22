import assert from 'node:assert/strict'
import test from 'node:test'
import type { ByteSource, Resource } from '../../src/engine/ports/storage.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { createHeadlessRuntime, headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { vatImage } from '../helpers/udf-fixture.ts'
import { openRecording } from '../helpers/udf-open-recording.ts'
import { dataTrackDump } from '../helpers/single-track.ts'

async function recordedTrack(logical: ByteSource, revision: 0x150 | 0x201): Promise<ByteSource> {
  const bytes = new Uint8Array(logical.size)
  for (let at = 0; at < bytes.length; at += 65536)
    bytes.set(await logical.read(at, Math.min(65536, bytes.length - at)), at)
  const raw = dataTrackDump(bytes, revision === 0x150 ? 'mode2' : 'xa2336', true)
  return { size: raw.length, async read(at, length) {
    assert(at >= 0 && length <= 65536 && at + length <= raw.length)
    return raw.subarray(at, at + length)
  } }
}

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected UDF test runtime')
const createRuntime = variant === 'jspi' ? await loadHeadlessRuntime(variant) : createHeadlessRuntime
for (const revision of [0x150, 0x201] as const) for (const open of [false, true]) for (const raw of [false, true])
  test(`UDF ${revision.toString(16)}${open ? '/open 512 and padded' : ''}${raw ? '/sheetless track' : ''}: the latest VAT game boots and reopens its bookmark from the same recorded image`, { timeout: 60000 }, async () => {
    const reader = createSessionArchiveReader(), failures: unknown[] = []
    try {
      for (const binary of [false, true]) {
        const recording = open ? openRecording(revision, { binary, padding: 321 }) : undefined,
          latest = recording ? { ...recording.latest, source: recording.source } : vatImage(revision, binary).versions[1]!,
          track = raw ? await recordedTrack(latest.source, revision) : latest.source,
          name = !raw ? 'Chapter.iso' : revision === 0x150 ? 'Chapter.BIN' : 'Chapter.IMG',
          source: Resource = { name, size: track.size, source: track,
            read: async () => { throw new Error('The game must read its CD in ranges') } },
          drive = { drive: 'G', cue: source.name }, saves = new MemorySaveStore(),
          initial = await prepareProject([source], { mode: 'collection' }, reader, async () => {}, 'startup.tjs', [drive])
        assert.deepEqual(initial.project, { directory: 'file://./g/data/', executableDirectory: 'file://./g/', bootDisc: source.name })
        let saved: Uint8Array | undefined
        for (const reopen of [false, true]) {
          const prepared: typeof initial = reopen ? await prepareProject([source], { mode: 'root', ...initial.project! },
            reader, async () => {}, 'startup.tjs', [drive]) : initial
          const { session } = await headless({}, { project: prepared.project, saveStore: saves, cddaDiscs: [drive], createRuntime })
          try {
            assert.deepEqual(prepared.project, initial.project, 'The disc root remains the program directory across library reopen')
            session.mount(prepared.resources); await session.start()
            assert.equal(await session.evaluate('[vatChapter,vatPhysical,Storages.getFullPath("chapter.tjs"),System.exePath].join("|")'),
              'chapter-two|physical-two|file://./g/data/chapter.tjs|file://./g/')
            assert.equal(await session.evaluate(`Storages.searchCD(${JSON.stringify(latest.label)})`), 'G')
            const before = session.exportSaves().find((file) => file.path === 'savedata/vat-slot.tjs')
            if (reopen) {
              assert(before, 'The fresh session receives the original bookmark before loading it')
              assert.deepEqual(before.bytes, saved, 'Booting the recorded disc does not recreate the bookmark')
            } else assert.equal(before, undefined, 'The disc contains no prewritten save')
            // Stock KAG binds the static Dictionary.saveStruct to its data
            // object. The authored script uses that same native save path.
            if (!reopen) await session.evaluate('vatSave()')
            assert.equal(await session.evaluate('vatLoad()'), 'chapter-two|7')
            const slot = session.exportSaves().find((file) => file.path === 'savedata/vat-slot.tjs'); assert(slot)
            if (reopen) assert.deepEqual(slot.bytes, saved, 'Reopening the disc keeps the complete bookmark bytes')
            else saved = slot.bytes.slice()
            if (binary) {
              const compiled = session.exportSaves().find((file) => file.path === 'savedata/vat.cjs'); assert(compiled)
              assert.equal(Buffer.from(compiled.bytes.subarray(0, 4)).toString(), 'TJS2')
            }
          } catch (error) { failures.push(error) }
          try { await session.stop() } catch (error) { failures.push(error) }
          if (failures.length) break
        }
        if (failures.length) break
      }
    } catch (error) { failures.push(error) }
    try { reader.dispose() } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'VAT game or bookmark cleanup failed', { cause: failures[0] })
  })
