/** Advance one native watch beat at a time, without delivering work created
 * by that same beat until the next advance. */
export class WatchClock {
  value = 0
  tasks = new Set<{ at: number; run(): void }>()
  now = () => this.value
  schedule = (run: () => void, delay: number) => {
    const task = { at: this.value + delay, run }
    this.tasks.add(task)
    return () => { this.tasks.delete(task) }
  }
  at(value: number) {
    this.value = value
    for (const task of [...this.tasks]) if (task.at <= value && this.tasks.delete(task)) task.run()
  }
}
