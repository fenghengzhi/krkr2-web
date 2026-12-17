/** PKWARE APPNOTE 4.1.1 recognizes ZIPX as an ordinary ZIP extension.
 * These names select an existing archive reader; its signatures and index
 * still determine the actual format and supported compression method. */
export const isZipName = (name: string): boolean => /\.zipx?$/i.test(name)
export const isZipOrExecutableName = (name: string): boolean => isZipName(name) || /\.exe$/i.test(name)
export const isArchiveName = (name: string): boolean => isZipOrExecutableName(name) || /\.xp3$/i.test(name)

/** TVP treats a run of separators at the start of an in-archive name as
 * the archive root. Keep the stored spelling of letters for Web lookups. */
export const normalizeArchiveMemberSeparators = (name: string): string => name.replace(/[\\/]+/g, '/').replace(/^\//, '')
