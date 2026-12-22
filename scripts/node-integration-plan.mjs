// Preserve the existing round-robin allocation to four shards. Shard 2
// runs on two machines, split in the middle of its own sorted list.
export const integrationPlans = [
  { shard: 1 }, { shard: 2, part: 1 }, { shard: 2, part: 2 }, { shard: 3 }, { shard: 4 },
]

export function integrationFiles(inventory, shard, part) {
  if (!integrationPlans.some(plan => plan.shard === shard && plan.part === part))
    throw new Error('Invalid integration shard or part')
  const files = inventory.filter((_, index) => index % 4 === shard - 1)
  if (part === undefined) return files
  const half = Math.ceil(files.length / 2)
  return part === 1 ? files.slice(0, half) : files.slice(half)
}
