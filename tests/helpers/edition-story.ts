import { directoryMember, distributionZip, member } from './deflated-distribution.ts'
import { launcherStory } from './launcher-story.ts'

export const storyPackage = 'Bundle.zip'
export const storyEdition = 'Editions/Story.zipx'
export const trialEdition = 'Editions/Trial.zip'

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
