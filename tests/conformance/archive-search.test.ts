import test from 'node:test'
import assert from 'node:assert/strict'
import { StorageResolver } from '../../src/engine/storage/resolver.ts'
import { importResources } from '../../src/backends/files/import-resources.ts'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { archivePatchFiles } from '../helpers/archive-patch.ts'

const resource = (name: string, value: string, aliasOf?: string): Resource => ({
  name, size: value.length, aliasOf, read: async () => new TextEncoder().encode(value),
})

for (const reverse of [false, true])
  test(`archive search ${reverse ? 'reverse' : 'forward'} imports preserve canonical identity and registered patch precedence`, { timeout: 60000 }, async () => {
    const resolver = new StorageResolver(), files = archivePatchFiles()
    if (reverse) files.reverse()
    resolver.mount(await importResources(files.map(({ path, bytes }) => ({ path, blob: new Blob([Uint8Array.from(bytes).buffer]) })), async () => {}))
    resolver.addAutoPath('system/'); resolver.addAutoPath('patch.xp3>'); resolver.addAutoPath('patch2.xp3>')
    assert.equal(resolver.resolve('patch-value.tjs').name, 'patch2.xp3>patch-value.tjs')
    assert.equal(resolver.resolve('patch-value.tjs'), resolver.find('patch2.xp3>patch-value.tjs'))
    const token = resolver.resolve('patch-value.tjs').cacheToken
    resolver.addAutoPath('patch.xp3>') // Duplicate registration must not move its priority.
    assert.equal(resolver.resolve('missing/patch-value.tjs').cacheToken, token)
    resolver.removeAutoPath('patch2.xp3>')
    assert.equal(resolver.resolve('patch-value.tjs').name, 'patch.xp3>patch-value.tjs')
    assert.notEqual(resolver.resolve('patch-value.tjs').cacheToken, token)
    resolver.removeAutoPath('patch.xp3>')
    assert.equal(resolver.resolve('patch-value.tjs').name, 'data.xp3>system/patch-value.tjs')
    assert.equal(resolver.resolve('system/patch-value.tjs'), resolver.find('data.xp3>system/patch-value.tjs'))
    assert.equal(resolver.find('system/patch-value.tjs'), undefined, 'An import alias is not a writable loose file')
    assert.equal(resolver.list().some((entry) => entry.name === 'system/patch-value.tjs'), false)
    assert.equal(resolver.list().some((entry) => entry.name === 'data.xp3>system/patch-value.tjs'), true)
  })

test('loose files and save observations precede archive aliases without depending on import order', () => {
  const resolver = new StorageResolver(), first = resource('scene.tjs', 'loose'),
    qualified = resource('data.xp3>scene.tjs', 'base'), alias = resource('scene.tjs', 'base', qualified.name)
  resolver.mount([first, alias, qualified, resource('patch.xp3>scene.tjs', 'patch')])
  resolver.addAutoPath('patch.xp3>')
  assert.equal(resolver.resolve('scene.tjs').name, 'scene.tjs')
  assert.notEqual(resolver.resolve('scene.tjs').cacheToken, resolver.resolve(qualified.name).cacheToken)
  const saved = resource('scene.tjs', 'saved')
  assert.equal(resolver.lookup('SCENE.TJS', (name) => name === 'SCENE.TJS' ? saved : undefined), saved)
  resolver.mount([alias, qualified])
  assert.equal(resolver.resolve('scene.tjs').name, 'scene.tjs', 'Later package aliases cannot overwrite loose files')
})

test('invalid alias batches are atomic and alias case collisions retain the ordinary ambiguity rules', () => {
  const resolver = new StorageResolver()
  resolver.mount([resource('kept.tjs', 'old')])
  const kept = resolver.find('kept.tjs')
  for (const aliasOf of ['missing.xp3>one.tjs', 'new.tjs', 'pack.xp3>other.tjs'])
    assert.throws(() => resolver.mount([resource('kept.tjs', 'new'), resource('one.tjs', 'x', aliasOf)]), /Invalid archive compatibility alias/)
  assert.equal(resolver.count, 1)
  assert.equal(resolver.find('kept.tjs'), kept)
  resolver.mount([resource('pack.xp3>one.tjs', 'a'), resource('pack.xp3>One.tjs', 'b'),
    resource('one.tjs', 'a', 'pack.xp3>one.tjs'), resource('One.tjs', 'b', 'pack.xp3>One.tjs')])
  assert.equal(resolver.resolve('one.tjs').name, 'pack.xp3>one.tjs')
  assert.throws(() => resolver.resolve('ONE.TJS'), /Ambiguous archive compatibility alias/)
  resolver.clear()
  assert.equal(resolver.count, 0); assert.equal(resolver.exists('one.tjs'), false)
})

const aliased = (pack: string, name: string) => {
  const canonical = resource(pack + '>' + name, 'chapter')
  return [canonical, resource(name, 'chapter', canonical.name)]
}

test('collection spelling preserves exact names, Unicode expansions, collisions and later copies', async () => {
  const resolver = new StorageResolver()
  try {
    resolver.mount(['Story.ks', 'story.ks', 'TITLE.bmp', 'Title.bmp', 'İmage.png', 'Route.TJS'].flatMap(name => aliased('game.xp3', name)))
    for (const name of ['Story.ks', 'story.ks', 'TITLE.bmp', 'Title.bmp'])
      assert.equal((await resolver.resolveAsync(name)).name, 'game.xp3>' + name)
    for (const name of ['STORY.KS', 'title.bmp', 'titLE.bmp'])
      await assert.rejects(resolver.resolveAsync(name), /Ambiguous resource name/)
    assert.equal((await resolver.resolveAsync('i\u0307MaGe.PNG')).name, 'game.xp3>İmage.png')
    assert.equal((await resolver.resolveAsync('route.tjs')).name, 'game.xp3>Route.TJS')
    assert.equal(await resolver.lookupAsync('extra.tjs'), undefined)
    resolver.mount([...aliased('patch.xp3', 'Route.TJS'), ...aliased('patch.xp3', 'extra.TJS')])
    assert.equal((await resolver.resolveAsync('route.tjs')).name, 'patch.xp3>Route.TJS')
    assert.equal((await resolver.resolveAsync('EXTRA.tjs')).name, 'patch.xp3>extra.TJS')
    resolver.clear()
    assert.equal(await resolver.lookupAsync('route.tjs'), undefined)
    assert.equal(await resolver.lookupAsync('title.bmp'), undefined)
  } finally { resolver.dispose() }
})

test('AutoPath reranks exact non-ASCII groups before using a unique folded fallback', async () => {
  const resolver = new StorageResolver('', false)
  try {
    resolver.mount(['base/ÉÉ.tjs', 'patch/éé.TJS', 'update/ÉÉ.TJS'].map(name => resource(name, 'chapter')))
    resolver.addAutoPath('base/')
    assert.equal((await resolver.resolveAsync('éÉ.tjs')).name, 'base/ÉÉ.tjs')
    resolver.addAutoPath('patch/')
    resolver.addAutoPath('update/')
    assert.equal((await resolver.resolveAsync('ÉÉ.tjs')).name, 'update/ÉÉ.TJS')
    assert.equal((await resolver.resolveAsync('éé.tjs')).name, 'patch/éé.TJS')
    await assert.rejects(resolver.resolveAsync('éÉ.TJS'), /Ambiguous resource name/)
    resolver.removeAutoPath('patch/')
    assert.equal((await resolver.resolveAsync('éÉ.TJS')).name, 'update/ÉÉ.TJS')
    resolver.removeAutoPath('update/')
    assert.equal((await resolver.resolveAsync('éÉ.TJS')).name, 'base/ÉÉ.tjs')
  } finally { resolver.dispose() }
})

test('large tables allow cancellation and never publish a partially built or retired revision', async () => {
  for (const collection of [true, false]) {
    let checks = 0, cancel = true, patch = true
    const resolver = new StorageResolver('', collection, undefined, async () => {
      checks++
      if (cancel) throw new Error('cancel search')
      if (patch) {
        patch = false
        if (collection) resolver.mount(aliased('patch.xp3', 'Intro.ks'))
        else resolver.addAutoPath('patch/')
      }
    })
    try {
      const names = ['Intro.ks', ...Array.from({ length: 9999 }, (_, i) => 'chapter-' + i + '.ks')]
      if (collection) resolver.mount(names.flatMap(name => aliased('game.xp3', name)))
      else {
        resolver.mount([...names.map(name => resource('base/' + name, 'original')), resource('patch/Intro.ks', 'patch')])
        resolver.addAutoPath('base/')
      }
      await assert.rejects(resolver.lookupAsync('intro.ks'), /cancel search/)
      cancel = false
      assert.equal((await resolver.resolveAsync('intro.ks')).name, collection ? 'patch.xp3>Intro.ks' : 'patch/Intro.ks')
      assert.equal((await resolver.resolveAsync('CHAPTER-9998.KS')).name,
        collection ? 'game.xp3>chapter-9998.ks' : 'base/chapter-9998.ks')
      assert(checks > 1)
      const previous = checks
      for (let i = 0; i < 64; i++) assert.equal(await resolver.lookupAsync('voice-' + i + '.ogg'), undefined)
      assert.equal(checks, previous)
    } finally { resolver.dispose() }
  }
})

for (const collection of [false, true])
test(`a loose file mounted during ${collection ? 'alias' : 'AutoPath'} discovery wins the pending lookup`, async () => {
  let mounted = false
  const resolver = new StorageResolver('', collection, undefined, async () => {
    if (mounted) return
    mounted = true
    resolver.mount([resource('Intro.ks', 'loose')])
  })
  try {
    const names = ['Intro.ks', ...Array.from({ length: 256 }, (_, i) => 'talk-' + i + '.ks')]
    if (collection) resolver.mount(names.flatMap(name => aliased('data.xp3', name)))
    else {
      resolver.mount(names.map(name => resource('story/' + name, 'base')))
      resolver.addAutoPath('story/')
    }
    const story = await resolver.resolveAsync('INTRO.KS')
    assert.equal(story.name, 'Intro.ks')
    assert.equal(new TextDecoder().decode(await story.read()), 'loose')
  } finally { resolver.dispose() }
})

test('decomposed loose folders, read-only roots and collection aliases keep their physical spelling', async () => {
  const resolver = new StorageResolver()
  const folder = 'ハ\u309aッチ/', file = 'カ\u3099イト\u3099.TJS', imported = folder + file
  try {
    resolver.mount([resource(imported, 'chapter'), resource('Ａ.txt', 'wide')], {
      directories: [folder + '空'], readonlyRoots: [folder],
    })
    const placed = resolver.resolve('パッチ/ガイド.tjs')
    assert.equal(placed.name, imported)
    assert.equal(placed, await resolver.resolveAsync(imported))
    assert.equal(placed.cacheToken, (await resolver.resolveAsync('パッチ/ガイド.TJS')).cacheToken)
    assert.equal(resolver.find('A.txt'), undefined)
    assert.equal(await resolver.lookupAsync('ﾊﾟｯﾁ/ｶﾞｲﾄﾞ.tjs'), undefined)
    assert.deepEqual(await resolver.listDirectory('パッチ/'), {
      name: folder, entries: [{ name: imported, size: 7 }], directories: [folder + '空/'],
    })
    resolver.addAutoPath('パッチ/')
    assert.equal(resolver.resolve('ガイド.tjs'), placed)
    assert.equal(await resolver.resolveAsync('ガイド.tjs'), placed)
    assert.equal(resolver.hasTree('パッチ'), true)
    assert.equal(resolver.hasTree('パッチ/空/child'), true)
    assert.equal(resolver.isReadonlyImport('パッチ/別.txt'), true)
    assert.throws(() => resolver.assertWritable('game://./パッチ/別.txt'), /read-only/)
    assert.throws(() => resolver.mount([resource('パッチ/別.txt', 'wrong')]), /read-only/)
    resolver.assertWritable('パッチ2/別.txt')
    resolver.clear()
    assert.equal(resolver.find('パッチ/ガイド.TJS'), undefined)

    resolver.mount(aliased('extra.xp3', imported))
    const original = resolver.resolve('パッチ/ガイド.tjs')
    assert.equal(original.name, 'extra.xp3>' + imported)
    assert.equal(await resolver.resolveAsync('パッチ/ガイド.tjs'), original)
    resolver.addAutoPath('パッチ/')
    assert.equal(await resolver.resolveAsync('ガイド.tjs'), original)
    resolver.mount(aliased('update.xp3', imported))
    assert.equal((await resolver.resolveAsync('ガイド.tjs')).name, 'update.xp3>' + imported)
    assert.equal(resolver.resolve('ガイド.tjs').name, 'update.xp3>' + imported)
  } finally { resolver.dispose() }
})

for (const reverse of [false, true])
  test(`case and canonical spelling collisions stay independent in ${reverse ? 'reverse' : 'forward'} order`, async () => {
    const resolver = new StorageResolver('', false)
    const one = 'カ\u3099ギ', two = 'ガキ\u3099', other = 'カ\u3099キ\u3099'
    try {
      const paths = [one + '.TJS', two + '.TJS', one + '/a.txt', two + '/b.txt',
        'base/ガギ.TJS', 'patch/' + one + '.TJS', 'late/' + two + '.TJS']
      resolver.mount((reverse ? paths.reverse() : paths).map(name => resource(name, name)))
      assert.equal(resolver.resolve(one + '.tjs').name, one + '.TJS')
      assert.equal(resolver.resolve(two + '.tjs').name, two + '.TJS')
      assert.throws(() => resolver.resolve('ガギ.TJS'), /Ambiguous resource name/)
      await assert.rejects(resolver.resolveAsync(other + '.tjs'), /Ambiguous resource name/)
      await assert.rejects(resolver.listDirectory('ガギ/'), /Ambiguous storage directory/)
      assert.deepEqual((await resolver.listDirectory(one + '/')).entries.map(entry => entry.name), [one + '/a.txt'])
      resolver.mount([resource('ガギ.TJS', 'composed'), resource('ガギ/c.txt', 'composed')])
      assert.equal(resolver.resolve('ガギ.tjs').name, 'ガギ.TJS')
      assert.throws(() => resolver.resolve(other + '.TJS'), /Ambiguous resource name/)
      assert.deepEqual((await resolver.listDirectory('ガギ/')).entries.map(entry => entry.name), ['ガギ/c.txt'])

      resolver.addAutoPath('base/')
      resolver.addAutoPath('patch/')
      resolver.addAutoPath('late/')
      for (const name of ['ガギ', one, two]) {
        const expected = (name === 'ガギ' ? 'base/' : name === one ? 'patch/' : 'late/') + name + '.TJS'
        assert.equal(resolver.resolve('absent/' + name + '.tjs').name, expected)
        assert.equal((await resolver.resolveAsync('absent/' + name + '.tjs')).name, expected)
      }
      assert.throws(() => resolver.resolve('absent/' + other + '.tjs'), /Ambiguous resource name/)
      await assert.rejects(resolver.resolveAsync('absent/' + other + '.tjs'), /Ambiguous resource name/)
      resolver.removeAutoPath('patch/')
      resolver.removeAutoPath('late/')
      assert.equal((await resolver.resolveAsync('absent/' + other + '.tjs')).name, 'base/ガギ.TJS')
    } finally { resolver.dispose() }
  })
