import { KagParser, type Task } from './parser.ts'
import { Scenario } from './scenario.ts'
import type { DiscRevision } from '../ports/storage.ts'
import { TjsError } from '../system/tjs-error.ts'
import { TvpError } from '../system/tvp-error.ts'
import { ExecutionCancelled } from '../scheduler/control.ts'
import { fromScript, integer, record, string, toScript, type Data } from './data.ts'
import {
  builtinContainer,
  isScriptObject,
  type HostContext,
  type ScriptObject,
  type ScriptRuntime,
  type ScriptValue,
  type ScriptWeakObject,
} from '../script/runtime.ts'

type ParserLifetime = Pick<ScriptRuntime, 'observe' | 'unobserve' | 'matchesOwner' |
  'registerNativeLifetime' | 'nativeLifetimeIdentifier'>

export class KagService {
  private nextId = 1
  private nextToken = 1
  private readonly parsers = new Map<number, {
    parser: KagParser
    lifetime: ParserLifetime
    owner: ScriptWeakObject
    state: ScriptWeakObject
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
  create(owner: ScriptObject, state: ScriptObject, lifetime: ParserLifetime): bigint {
    const existing = lifetime.nativeLifetimeIdentifier(owner, 'KAG.invalidate')
    if (existing !== undefined) {
      if (!this.parsers.has(existing)) throw new TjsError('TJSNativeClassCrash')
      return BigInt(existing)
    }
    if (this.parsers.size >= 256) throw new Error('KAG parser instance budget exceeded')
    const id = this.nextId++, parser = new KagParser(this.archiveDelimiter())
    // Store the live tag and macro dictionaries in the native instance. The
    // host must not root a chapter via a macro value pointing back to it.
    const weak = lifetime.observe(owner, () => this.retire(id))
    let scriptState: ScriptWeakObject | undefined
    try {
      scriptState = lifetime.observe(state, () => {})
      lifetime.registerNativeLifetime(owner, 'KAG.invalidate', id, state)
      this.parsers.set(id, { parser, lifetime, owner: weak, state: scriptState })
    } catch (error) {
      if (scriptState) lifetime.unobserve(scriptState)
      lifetime.unobserve(weak)
      throw error
    }
    return BigInt(id)
  }
  private retire(id: number): void {
    const entry = this.parsers.get(id)
    if (!entry) return
    this.parsers.delete(id)
    for (const [token, task] of this.tasks) if (task.parser === id) this.tasks.delete(token)
    entry.lifetime.unobserve(entry.state)
    entry.lifetime.unobserve(entry.owner)
  }
  immediateState(id: number): ScriptWeakObject | undefined {
    return this.parsers.get(id)?.state
  }
  private parser(id: number): KagParser {
    const parser = this.parsers.get(id)?.parser
    if (!parser) throw new Error('KAGParser has been invalidated')
    return parser
  }
  private instance(value: ScriptValue, lifetime: ParserLifetime) {
    if (!isScriptObject(value)) return
    const id = lifetime.nativeLifetimeIdentifier(value, 'KAG.invalidate')
    const entry = id === undefined ? undefined : this.parsers.get(id)
    if (entry && lifetime.matchesOwner(entry.owner, value)) return entry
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
            ? record(step.value) : { value: step.value }) })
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
  async host(operation: string, args: ScriptValue[], context: HostContext, lifetime: ParserLifetime): Promise<ScriptValue> {
    if (operation === 'KAG.packet' || operation === 'KAG.items')
      return builtinContainer('KAG', operation === 'KAG.items', args)
    if (operation === 'KAG.invalidate') {
      this.retire(Number(args[0]))
      return
    }
    if (operation === 'KAG.state' || operation === 'KAG.source' ||
        operation === 'KAG.missingArguments' || operation === 'KAG.assign') {
      const target = this.instance(args[0], lifetime)
      if (!target) {
        if (operation === 'KAG.source') throw new TvpError('TVPKAGSpecifyKAGParser')
        throw new TjsError('TJSNativeClassCrash')
      }
      if (operation === 'KAG.missingArguments') throw new TjsError('TJSBadParamCount')
      if (operation !== 'KAG.assign') return target.state
      const source = this.instance(args[1], lifetime)
      if (!source) throw new TvpError('TVPKAGSpecifyKAGParser')
      target.parser.assign(source.parser)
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
      const pending = this.tasks.get(token)
      if (pending?.parser === id) {
        this.tasks.delete(token)
        // Finish synchronous cleanup even when a VM callback interrupted
        // Clear. Never resume another parser's operation with this token.
        pending.task.return(undefined)
      }
      return
    }
    const parser = this.parser(id)
    // Older kernels lack the raw Dictionary count. Request the same
    // end-of-scan field copy without inspecting the live tag here.
    if (operation === 'KAG.hasLineFields') return 1n
    // Older kernels can only release the entire array in the binding.
    if (operation === 'KAG.releaseParam') return 0n
    // Older kernels route property helpers through the host. Fall back to
    // ordinary TJS dispatch without snapshotting the live dictionaries.
    if (operation === 'KAG.writeTagProperty' || operation === 'KAG.readMacroProperty' ||
        operation === 'KAG.publishOrder') return 0n
    // Older kernels cannot inspect the optional Web ordering lists raw.
    // Use the restored Dictionary's field order as for a native bookmark.
    if (operation === 'KAG.argumentOrder') return
    if (operation === 'KAG.malformedSave') parser.restoreMissingArgs()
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
    } else if (operation === 'KAG.store') return toScript(parser.store())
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
    for (const id of this.parsers.keys()) this.retire(id)
  }
}
