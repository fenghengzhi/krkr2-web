import { KagParser, type Task } from './parser.ts'
import { Scenario } from './scenario.ts'
import { TjsError } from '../system/tjs-error.ts'
import { TvpError } from '../system/tvp-error.ts'
import { ExecutionCancelled } from '../scheduler/control.ts'
import { fromScript, integer, record, string, tagReferences, toScript, type Data } from './data.ts'
import { isScriptObject, type HostContext, type ScriptValue } from '../script/runtime.ts'

export class KagService {
  private nextId = 1
  private nextToken = 1
  private parsers = new Map<number, KagParser>()
  private tasks = new Map<number, { parser: number; task: Task; returnsTag: boolean; clearingText?: boolean }>()
  private readonly scenarios = new Map<string, Scenario>()
  private readonly scenarioReads = new Map<string, Promise<Scenario>>()
  constructor(
    private readonly read: (name: string) => Promise<string>,
    private readonly log: (text: string) => void,
    private readonly archiveDelimiter: () => string = () => '>',
  ) {}
  private parser(id: number): KagParser {
    const parser = this.parsers.get(id)
    if (!parser) throw new Error('KAGParser has been invalidated')
    return parser
  }
  private loadStorage(name: string): Promise<Scenario> {
    const cached = this.scenarios.get(name)
    if (cached) {
      this.scenarios.delete(name)
      this.scenarios.set(name, cached)
      return Promise.resolve(cached)
    }
    const pending = this.scenarioReads.get(name)
    if (pending) return pending
    const reading: Promise<Scenario> = this.read(name).then((source) => {
      const scenario = new Scenario(name, source)
      // Clear can run while storage I/O is suspended. An active reader keeps
      // its scenario, but a retired request cannot repopulate the cache.
      if (this.scenarioReads.get(name) === reading) {
        this.scenarios.set(name, scenario)
        if (this.scenarios.size > 8) this.scenarios.delete(this.scenarios.keys().next().value!)
      }
      return scenario
    }).finally(() => { if (this.scenarioReads.get(name) === reading) this.scenarioReads.delete(name) })
    this.scenarioReads.set(name, reading)
    return reading
  }
  compact(): void {
    this.scenarioReads.clear()
    this.scenarios.clear()
  }
  private property(parser: KagParser, name: string): number | string | boolean {
    switch (name) {
      case 'curLine': case 'curPos': case 'curLineStr': case 'curStorage':
      case 'curLabel': case 'callStackDepth': case 'ignoreCR':
      case 'processSpecialTags': case 'debugLevel':
        return parser[name]
      default: throw new Error('Unknown KAG property')
    }
  }
  immediateInteger(id: number, key: string | number): number | undefined {
    const parser = this.parsers.get(id)
    if (!parser) return
    if (typeof key === 'string') {
      const value = this.property(parser, key)
      return typeof value === 'string' ? undefined : Number(value)
    }
    if (key === 0) {
      if (this.nextToken > 0x7fffffff || parser.plainUnit() === undefined) return
      // Keep the real continuation parked at DicClear. A nested parser call
      // can move to another chapter, interrupt, or destroy this parser.
      const task = parser.getNextTag(), first = task.next()
      if (first.done || first.value.kind !== 'clearTag') return
      const token = this.nextToken++
      this.tasks.set(token, { parser: id, task, returnsTag: true, clearingText: true })
      return token
    }
    const entry = this.tasks.get(key)
    if (!entry?.clearingText || entry.parser !== id) return
    const code = parser.takePlainUnit()
    if (code === undefined) return
    this.tasks.delete(key)
    return code
  }
  private async advance(id: number, token: number, input?: Data | Scenario): Promise<ScriptValue> {
    const task = this.tasks.get(token)
    if (!task || task.parser !== id) throw new Error('Stale KAG parser continuation')
    task.clearingText = false
    try {
      while (true) {
        const step = task.task.next(input)
        if (step.done) {
          this.tasks.delete(token)
          return toScript({ done: true, ...(task.returnsTag && step.value !== undefined
            ? tagReferences(record(step.value)) : { value: step.value }) })
        }
        const { kind, args } = step.value
        if (kind === 'read') {
          input = await this.loadStorage(string(args[0]))
          if (this.tasks.get(token) !== task) throw new Error('KAG parser continuation was retired')
          continue
        }
        if (kind === 'log') {
          this.log(string(args[0]))
          input = undefined
          continue
        }
        return toScript({ done: false, token, kind, args })
      }
    } catch (error) {
      this.tasks.delete(token)
      if (error instanceof TvpError || error instanceof TjsError || error instanceof ExecutionCancelled) throw error
      const parser = this.parsers.get(id)
      if (!parser) throw error
      throw new Error(
        `${parser.curStorage || 'KAGParser'}:${parser.curLine + 1}:${parser.curPos + 1}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
  async host(operation: string, args: ScriptValue[], context: HostContext): Promise<ScriptValue> {
    const data = (index: number): Data => {
      const value = args[index]
      return fromScript(isScriptObject(value) ? context.snapshot(value) : value)
    }
    if (operation === 'KAG.create') {
      if (this.parsers.size >= 256) throw new Error('KAG parser instance budget exceeded')
      const id = this.nextId++
      this.parsers.set(id, new KagParser(this.archiveDelimiter()))
      return BigInt(id)
    }
    const id = integer(data(0)),
      parser = this.parser(id)
    // Older kernels route property helpers through the host. Fall back to
    // ordinary TJS dispatch without snapshotting the live dictionaries.
    if (operation === 'KAG.writeTagProperty' || operation === 'KAG.readMacroProperty') return 0n
    if (operation === 'KAG.destroy') {
      this.parsers.delete(id)
      for (const [token, entry] of this.tasks) if (entry.parser === id) this.tasks.delete(token)
    } else if (operation === 'KAG.invalidAssign') throw new TvpError('TVPKAGSpecifyKAGParser')
    else if (operation === 'KAG.malformedSave') parser.restoreMissingArgs()
    else if (operation === 'KAG.cancel') {
      const token = integer(data(1))
      if (this.tasks.get(token)?.parser === id) this.tasks.delete(token)
    }
    else if (operation === 'KAG.resume') return this.advance(id, integer(data(1)), data(2))
    else if (operation === 'KAG.get') {
      return toScript(this.property(parser, string(data(1))))
    } else if (operation === 'KAG.set') {
      const property = string(data(1))
      if (property === 'debugLevel') parser.debugLevel = integer(data(2))
      else if (property === 'ignoreCR' || property === 'processSpecialTags')
        parser[property] = !!data(2)
      else throw new Error('KAG property is read-only')
    } else if (operation === 'KAG.store') return toScript(parser.store(data(1), data(2), data(3)))
    else if (operation === 'KAG.assign') parser.assign(this.parser(integer(data(1))))
    else if (operation === 'KAG.interrupt') parser.interrupt()
    else if (operation === 'KAG.resetInterrupt') parser.resetInterrupt()
    else if (operation === 'KAG.begin' || operation === 'KAG.step') {
      if (operation === 'KAG.step') {
        const token = integer(data(1))
        if (token) {
          if (!this.tasks.get(token)?.clearingText) throw new Error('Stale KAG text continuation')
          return this.advance(id, token)
        }
      }
      const method = operation === 'KAG.step' ? 'getNextTag' : string(data(1))
      let task: Task
      switch (method) {
        case 'loadScenario':
          task = parser.loadScenario(string(data(2)))
          break
        case 'goToLabel':
          task = parser.goToLabel(string(data(2)))
          break
        case 'callLabel':
          task = parser.callLabel(string(data(2)))
          break
        case 'getNextTag':
          task = parser.getNextTag()
          break
        case 'clear':
          this.compact()
          task = parser.clear()
          break
        case 'clearCallStack':
          task = parser.clearCallStack()
          break
        case 'popMacroArgs':
          task = parser.popMacroArgs()
          break
        case 'restore':
          task = parser.restore()
          break
        default:
          throw new Error(`Unknown KAG method ${method}`)
      }
      const token = this.nextToken++
      this.tasks.set(token, { parser: id, task, returnsTag: method === 'getNextTag' })
      return this.advance(id, token)
    } else throw new Error(`Unknown KAG operation ${operation}`)
  }
  clear(): void {
    this.compact()
    this.tasks.clear()
    this.parsers.clear()
  }
}
