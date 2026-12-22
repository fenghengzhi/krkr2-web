import assert from 'node:assert/strict'
import test from 'node:test'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { integerStartup } from '../helpers/integer-saves.ts'
import { lanternRoute, tagDataExpected, tagDataFiles, tagDataSource } from '../helpers/kag-tag-data.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected VM')
const createRuntime = await loadHeadlessRuntime(variant)
const source = tagDataSource + String.raw`
function lanternSaveTags(prefix,mode){
 var p=new LanternReader(),row,order,parts=[],copy=%[];
 try{
  p.loadScenario("lantern-fields.ks");
  row=p.getNextTag();order=row.taglist;
  parts.add(order.join(","));parts.add(lanternNames(row));
  (Dictionary.assignStruct incontextof copy)(row);parts.add(lanternNames(copy));
  (Dictionary.saveStruct incontextof row)(prefix+"-ticket.kdt",mode);
  row=p.getNextTag();parts.add(int(row.taglist===order));parts.add(order.join(","));
  (Dictionary.saveStruct incontextof row)(prefix+"-text.kdt",mode);
  row=p.getNextTag();parts.add(row.taglist);parts.add(order.join(","));
  (Dictionary.saveStruct incontextof row)(prefix+"-gold.kdt",mode);
  var slot=lanternSeed(p);parts.add(slot.macroArgNames[0].join(","));
  (Dictionary.saveStruct incontextof slot)(prefix+"-route.kdt",mode);
 }catch(e){invalidate p;throw e;}
 invalidate p;return parts.join("|");
}
function lanternLoadTags(prefix){
 var ticket=Scripts.evalStorage(prefix+"-ticket.kdt"),letter=Scripts.evalStorage(prefix+"-text.kdt"),
  gold=Scripts.evalStorage(prefix+"-gold.kdt");
 return [lanternNames(ticket),ticket.gate,int(ticket.taglist===void),lanternNames(letter),letter.text,
  lanternNames(gold),gold.taglist,tagDataImport(prefix+"-route.kdt")].join("|");
}
`

for (const binary of [false, true]) {
  const files = { ...tagDataFiles, 'route.tjs': source, 'startup.tjs': integerStartup(binary) }
  const name = variant + '/' + (binary ? 'bytecode' : 'source')
  test(name + ': ordinary KAG order is hidden and authored taglist fields survive callbacks and macro forwarding',
    { timeout: 60000 }, async () => {
      const { session } = await headless(files, { createRuntime })
      try {
        await session.start()
        for (const [id, expected] of Object.entries(tagDataExpected))
          assert.equal(await session.evaluate(`tagDataObserve("${id}")`), expected, id)
        await session.idle()
        assert.equal(session.inspectOwnership().kagOperations, 0)
        assert.equal(session.inspectOwnership().kagParsers, 0)
      } finally { await session.stop() }
      assert.equal(session.snapshot().handles, 0)
    })
  test(name + ': text and binary saveStruct omit order metadata and reopen both tag data and an active macro',
    { timeout: 60000 }, async () => {
      const saveStore = new MemorySaveStore(), saved = new Map<string, Uint8Array>()
      for (const reopen of [false, true]) {
        const { session } = await headless(files, { createRuntime, saveStore })
        try {
          await session.start()
          for (const mode of ['', 'b']) {
            const base = 'savedata/lantern-' + (mode || 'text')
            if (!reopen) assert.equal(await session.evaluate(`lanternSaveTags("${base}","${mode}")`),
              'tagname,gate,gate,name|gate,name,tagname|gate,name,tagname|1|tagname,text|GOLD|tagname,name,taglist|tagname,taglist,gate,taglist')
            assert.equal(await session.evaluate(`lanternLoadTags("${base}")`),
              'gate,name,tagname|7|1|tagname,text|A|name,taglist,tagname|GOLD|' + lanternRoute)
            for (const suffix of ['ticket', 'text', 'gold', 'route']) {
              const path = base + '-' + suffix + '.kdt'
              const file = session.exportSaves().find(entry => entry.path === path)
              assert(file && file.bytes.length, path)
              if (reopen) assert.deepEqual(file.bytes, saved.get(path))
              else saved.set(path, file.bytes.slice())
            }
          }
          assert.equal(saved.size, 8)
        } finally { await session.stop() }
        assert(Object.values(session.inspectOwnership()).every(count => count === 0))
      }
    })
}
