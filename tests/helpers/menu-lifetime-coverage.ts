// This inventory is independent of the test registration stream. A process
// that never reaches a declaration cannot reduce the required coverage.
const scenarios = [
  'startup popup pumps Timer and AsyncTrigger before returning and queues selection after its caller resumes',
  'a menu opened from a host input callback accepts its selection while the original callback is still suspended',
  'a hidden bar can track ownerless commands and release their slots without notifying the game',
  'popup returns BOOL or an independent stable Word command and preserves flags below an imprecise Number boundary',
  'ordinary cancellation returns BOOL or zero for R and stale cancellation identities cannot end the next popup',
  'a Timer popup without recurse returns zero while preserving the original popup and its caller',
  'a recursive popup restores the parent request and dispatches its selected notification after the child returns',
  "a child Window cancels its blocked parent's menu UI without ending the child modal frame",
  'a modal Window opens its own popup while blocked Window menu input stays disabled',
  "a selected notification ignores later UI visibility, separator and submenu changes and can run in the caller's next modal",
  'a selected notification follows current native Parent ancestry while its old DOM request cannot follow the move',
  'pending selected notifications recheck enabled ancestry, native lifetime and current Window visibility at delivery',
  'pause cancels popup availability without resuming TJS and Stop releases nested menu frames and every receipt',
]
export const menuLifetimeDefinitions = Object.freeze(
  ['source', 'bytecode'].flatMap(mode => scenarios.map(title => mode + ': ' + title)),
)

function inventory(names: readonly string[]) {
  const expected = new Set(menuLifetimeDefinitions), seen = new Set<string>(), repeated = new Set<string>()
  const unexpected = new Set<string>()
  for (const name of names) {
    if (!expected.has(name)) unexpected.add(name)
    if (seen.has(name)) repeated.add(name)
    seen.add(name)
  }
  const missing = menuLifetimeDefinitions.filter(name => !seen.has(name))
  return {
    count: names.length, missing, unexpected: [...unexpected], repeated: [...repeated],
    complete: !missing.length && !unexpected.size && !repeated.size && names.length === expected.size,
  }
}

export function menuLifetimeCoverage(
  journal: { registered: readonly string[]; started: readonly string[]; passed: readonly string[] },
  tap: string,
) {
  const count = menuLifetimeDefinitions.length
  const streams = {
    registered: inventory(journal.registered),
    started: inventory(journal.started),
    passed: inventory(journal.passed),
    tap: inventory([...tap.matchAll(/^ok \d+ - (.+)$/gm)].map(match => match[1]!)),
  }
  const totals = { tests: count, pass: count, fail: 0, cancelled: 0, skipped: 0, todo: 0 }
  const mismatches = Object.entries(totals).filter(([field, value]) => {
    const lines = [...tap.matchAll(new RegExp('^# ' + field + ' (.+)$', 'gm'))]
    return lines.length !== 1 || lines[0]![1]!.trim() !== String(value)
  }).map(([field]) => field)
  const plan = [...tap.matchAll(/^1\.\.(\d+)$/gm)]
  if (plan.length !== 1 || plan[0]![1] !== String(count)) mismatches.push('plan')
  return {
    streams, mismatches,
    complete: Object.values(streams).every(stream => stream.complete) &&
      !mismatches.length && !/^not ok\b/m.test(tap),
  }
}
