/** Describe differences within multi-call rows without changing the journal,
 * the expected exceptions, or the all-fields comparison. Only assign a call
 * name when the complete set of fields is present. */
export function argumentObservations(id: string, expected: string, observed?: string) {
  const calls: Record<number, string> = id === 'menu-construction' ? {
    8: 'new MenuItem(7,"bad")', 9: 'new MenuItem(void)',
    10: 'new MenuItem(null,null)', 11: 'new MenuItem(null,%[])',
  } : id.startsWith('video-arguments-') ? {
    0: 'new VideoOverlay()', 8: 'new VideoOverlay(void)', 9: 'new VideoOverlay(42)',
    10: 'new VideoOverlay(null)', 11: 'new VideoOverlay(fake)', 12: 'new VideoOverlay(layer)',
  } : {}
  if (!Object.keys(calls).length || observed === undefined) return undefined
  const fields = observed.split('|'), contract = expected.split('|')
  const counts = { expectedFields: contract.length, observedFields: fields.length }
  if (fields.length !== contract.length) return counts
  return { ...counts, differences: contract.flatMap((value, index) => fields[index] === value ? [] : [{
    index, call: calls[index], expected: value, observed: fields[index],
  }]) }
}
