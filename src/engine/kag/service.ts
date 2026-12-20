import { KagParser, type Task } from './parser.ts'
import { Scenario } from './scenario.ts'
import type { DiscRevision } from '../ports/storage.ts'
import { TjsError } from '../system/tjs-error.ts'
import { TvpError } from '../system/tvp-error.ts'
import { ExecutionCancelled } from '../scheduler/control.ts'
import { fromScript, integer, record, string, tagReferences, toScript, type Data } from './data.ts'
import {
  isScriptObject,
  type HostContext,
  type ScriptObject,
  type ScriptRuntime,
  type ScriptValue,
  type ScriptWeakObject,
} from '../script/runtime.ts'

type ParserLifetime = Pick<ScriptRuntime, 'observe' | 'unobserve' | 'matchesOwner'>

export class KagService {
  private nextId = 1
  private nextToken = 1
  private readonly parsers = new Map<number, {
    parser: KagParser
    lifetime: ParserLifetime
    owner: ScriptWeakObject
  }>()
  private readonly tasks = new Map<number, { parser: number; task: Task; returnsTag: boolean; clearingText?: boolean }>()
  private readonly scenarios = new Map<string, Scenario>()
  private readonly scenarioReads = new Map<string, Promise<Scenario>>()
  constructor(
    private readonly read: (name: string, media: Set<DiscRevision>) => Promise<string>,
    private readonly captureWithoutHandlers: (text: string) => boolean,
    private readonly archiveDelimiter: () => string = () => '>',
  ) {}
  get count(): number { return this.parsers.size }
  get pending(): number { return this.tasks.size }
  create(owner: ScriptObject, lifetime: ParserLifetime): bigint {
    if (this.parsers.size >= 256) throw new Error('KAG parser instance budget exceeded')
    const id = this.nextId++, parser = new KagParser(this.archiveDelimiter())
    // The script's finalize method can be replaced, omitted or retried.
    // Drop host state only after actual invalidation or destruction, without
    // holding a strong reference or dispatching script from this callback.
    const weak = lifetime.observe(owner, () => {
      this.parsers.delete(id)
      for (const [token, task] of this.tasks) if (task.parser === id) this.tasks.delete(token)
    })
    try {
      this.parsers.set(id, { parser, lifetime, owner: weak })
    } catch (error) {
      lifetime.unobserve(weak)
      throw error
    }
    return BigInt(id)
  }
  private parser(id: number): KagParser {
    const parser = this.parsers.get(id)?.parser
    if (!parser) throw new Error('KAGParser has been invalidated')
    return parser
  }
  private parserForInstance(value: ScriptValue): KagParser | undefined {
    if (!isScriptObject(value)) return
    // Only assign needs this lookup. The parser pool has at most 256 live
    // entries, each already observed for invalidation.
    for (const { parser, owner, lifetime } of this.parsers.values())
      if (lifetime.matchesOwner(owner, value)) return parser
  }
  private loadStorage(name: string): Promise<Scenario> {
    const cached = this.scenarios.get(name)
    if (cached?.current) {
      this.scenarios.delete(name)
      this.scenarios.set(name, cached)
      return Promise.resolve(cached)
    }
    const pending = this.scenarioReads.get(name)
    if (pending) return pending
    const media = new Set<DiscRevision>()
    const reading: Promise<Scenario> = this.read(name, media).then((source) => {
      const scenario = new Scenario(name, source, false, media.size ? media : undefined)
      // Clear can run while storage I/O is suspended. An active reader keeps
      // its scenario, but a retired request cannot repopulate the cache.
      if (scenario.current && this.scenarioReads.get(name) === reading) {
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
  discChanged(): void {
    // A pending lookup may still be choosing a drive. Retire its cache
    // slot, leaving the original caller and unrelated completed hits alone.
    this.scenarioReads.clear()
    for (const [name, scenario] of this.scenarios) if (!scenario.current) this.scenarios.delete(name)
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
    const parser = this.parsers.get(id)?.parser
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
        if (kind === 'log' && this.captureWithoutHandlers(string(args[0]))) {
          input = undefined
          continue
        }
        return toScript({ done: false, token, kind, args })
      }
    } catch (error) {
      this.tasks.delete(token)
      if (error instanceof TvpError || error instanceof TjsError || error instanceof ExecutionCancelled) throw error
      const parser = this.parsers.get(id)?.parser
      if (!parser) throw error
      throw new Error(
        `${parser.curStorage || 'KAGParser'}:${parser.curLine + 1}:${parser.curPos + 1}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
  async host(operation: string, args: ScriptValue[], context: HostContext): Promise<ScriptValue> {
    if (operation === 'KAG.assign') {
      const target = this.parserForInstance(args[0])
      if (!target) throw new TjsError('TJSNativeClassCrash')
      const source = this.parserForInstance(args[1])
      if (!source) throw new TvpError('TVPKAGSpecifyKAGParser')
      target.assign(source)
      return
    }
    const data = (index: number): Data => {
      const value = args[index]
      return fromScript(isScriptObject(value) ? context.snapshot(value) : value)
    }
    const id = integer(data(0))
    if (operation === 'KAG.cancel') {
      // An effect may itself invalidate the parser and then throw. Cancelling
      // an already retired task must not mask that original script error.
      const token = integer(data(1))
      if (this.tasks.get(token)?.parser === id) this.tasks.delete(token)
      return
    }
    const parser = this.parser(id)
    // Older kernels route property helpers through the host. Fall back to
    // ordinary TJS dispatch without snapshotting the live dictionaries.
    if (operation === 'KAG.writeTagProperty' || operation === 'KAG.readMacroProperty') return 0n
    if (operation === 'KAG.missingArguments') throw new TjsError('TJSBadParamCount')
    else if (operation === 'KAG.malformedSave') parser.restoreMissingArgs()
    else if (operation === 'KAG.resume') return this.advance(id, integer(data(1)), data(2))
    else if (operation === 'KAG.get') {
      return toScript(this.property(parser, string(data(1))))
    } else if (operation === 'KAG.set') {
      const property = string(data(1))
      if (property === 'debugLevel')
        parser.debugLevel = typeof args[2] === 'bigint' ? Number(BigInt.asIntN(32, args[2])) : integer(data(2)) | 0
      else if (property === 'ignoreCR' || property === 'processSpecialTags')
        parser[property] = !!data(2)
      else throw new Error('KAG property is read-only')
    } else if (operation === 'KAG.store') return toScript(parser.store(data(1), data(2), data(3)))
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
    for (const { owner, lifetime } of this.parsers.values()) lifetime.unobserve(owner)
    this.parsers.clear()
  }
}
