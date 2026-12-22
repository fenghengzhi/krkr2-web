import { directoryMember, distributionZip, member } from './deflated-distribution.ts'
import { launcherStory } from './launcher-story.ts'

export const storyPackage = 'Bundle.zip'
export const storyEdition = 'Editions/Story.zipx'
export const trialEdition = 'Editions/Trial.zip'

// The ZIP directory came from a filesystem that decomposed kana. The
// launcher's option file and the player's typed selection use composed kana.
// Both games install to Release/ and write the same bookmark filename.
export const kanaEdition = (trial: boolean) => ((trial ? '体験版' : '本編') + '/ゲーム.zipx').normalize('NFD')
export const kanaLauncher = 'Release/プレイヤー.exe'
export function kanaDistribution(binary: boolean) {
  const files = launcherStory(binary), name = 'Stories.zip'
  const edition = (trial: boolean) => distributionZip([
    ...Object.entries(files).map(([path, bytes]) => member(
      path === 'Release/Novel.exe' ? kanaLauncher.normalize('NFD') :
      path === 'Release/Novel.cf' ? 'Release/プレイヤー.cf' : path, bytes)),
    member('Release/Setup.exe', 'inert setup entry'),
    member('Release/Setup.cf', 'arcdelim=!\r\n'),
    member('Release/edition.tjs', JSON.stringify(trial ? 'trial' : 'full')),
  ])
  const full = edition(false), cut = Math.floor(full.length / 2)
  return { name, prefix: name, bytes: distributionZip([
    member(kanaEdition(true), edition(true)),
    member(kanaEdition(false) + '.002', full.subarray(cut)),
    member(kanaEdition(false) + '.001', full.subarray(0, cut)),
    member('Release/プレイヤー.cf', 'arcdelim=!\r\n'),
    member('wrapper-only.tjs', '0'),
  ]) }
}

export function storyDistribution(binary: boolean, includeTrial: boolean, anthology: boolean) {
  const bundle = editionStory(binary, includeTrial)
  if (!anthology) return { name: storyPackage, prefix: storyPackage, bytes: bundle }
  const name = 'Collection.zip', middle = 'Games/冬.zipx', inner = 'Release/' + storyPackage
  const season = distributionZip([
    member('Guide.zip', 'not an archive'),
    member('Release/edition.tjs', '"season"'),
    member(inner + '.002', bundle.subarray(11)),
    member(inner + '.001', bundle.subarray(0, 11)),
  ])
  return { name, prefix: [name, middle, inner].join('>'), bytes: distributionZip([
    member(middle, season), member('Release/Novel.cf', 'arcdelim=!\r\n'),
    member('collection-only.tjs', '99'), member('Guide/Manual.zip', distributionZip([member('readme.txt', 'guide')])),
  ]) }
}

// Both releases install to the same directories. A wrong selection can
// successfully start the game and even restore the other edition's bookmark.
export function editionStory(binary: boolean, includeTrial: boolean): Buffer {
  const files = launcherStory(binary)
  const edition = (name: string) => distributionZip([
    ...Object.entries(files).map(([path, bytes]) => member(path, bytes)),
    member('Release/edition.tjs', JSON.stringify(name)),
    directoryMember('Release/savedata/Extras/'),
  ])
  const full = edition('full'), cut = Math.floor(full.length / 2)
  return distributionZip([
    member('Setup.exe', 'This installer is not a game.'),
    member('Release/Novel.cf', 'arcdelim=!\r\n'),
    member('Release/edition.tjs', '"wrapper"'),
    member('wrapper-only.tjs', '99'),
    ...(includeTrial ? [member(trialEdition, edition('trial'))] : []),
    // Physical order differs from logical order. The end record spans disks.
    member(storyEdition + '.003', full.subarray(-10)),
    member(storyEdition + '.001', full.subarray(0, cut)),
    member(storyEdition + '.002', full.subarray(cut, -10)),
  ])
}
