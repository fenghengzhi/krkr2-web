import { Scenario } from './scenario.ts'
import { KagTagSyntaxError, lexTag, lowerKagName, type Attribute, type LexedTag } from './lexer.ts'
import { KagReference, integer, list, record, string, tagReferences, type Data, type RecordData } from './data.ts'
import { TvpError } from '../system/tvp-error.ts'
import { extractStorageName } from '../storage/public-path.ts'
import { boundedEngineLog } from '../diagnostics/log.ts'

export interface Effect {
  kind: string
  args: Data[]
}
export type Task<Result = Data> = Generator<Effect, Result, Data | Scenario>
interface TagState { values: RecordData; names: Data[]; published: boolean }
interface ParsedTag { token: LexedTag; state: TagState; condition: boolean; kind: string }
const vmAttribute = Symbol('VM-owned KAG attribute')
const special = new Set([
  'if',
  'ignore',
  'endif',
  'endignore',
  'else',
  'elsif',
  'emb',
  'macro',
  'endmacro',
  'macropop',
  'erasemacro',
  'jump',
  'call',
  'return',
])
// The order of the source attributes belongs to the parser. A game may
// itself supply "taglist", including a property, an object or explicit void.
// Keep the order outside the Dictionary on every crossing of the VM boundary.
const tagPacket = ({ values, names }: Pick<TagState, 'values' | 'names'>): RecordData => ({
  ...tagReferences(values),
  order: names,
  hasTaglist: Object.hasOwn(values, 'taglist'),
})
const tag = (tagname: string, attributes: RecordData = {}): RecordData =>
  tagPacket({ values: { tagname, ...attributes }, names: ['tagname', ...Object.keys(attributes)] })
const hexStack = (values: number[]) =>
  values.map((value) => (value >>> 0).toString(16).padStart(8, '0')).join('')
function parseHex(value: Data, restoring = false): number[] {
  const encoded = string(value)
  if (!/^(?:[0-9a-fA-F]{8})*$/.test(encoded)) throw new Error('Malformed KAG condition stack')
  // The stock RestoreIntStackFromStr reads str[i..i+7], advancing one
  // character for each stored integer. Preserve this observable behavior
  // for valid bookmarks; nested excluded branches can resume differently.
  const result: number[] = []
  for (let i = 0; i < encoded.length / 8; i++) {
    const start = restoring ? i : i * 8
    result.push(parseInt(encoded.slice(start, start + 8), 16) | 0)
  }
  return result
}

/** State machine for the native KAGParser contract. Effects are resumed by a
 * TJS trampoline: expression evaluation never re-enters a suspended JS frame. */
export class KagParser {
  constructor(private readonly archiveDelimiter = '>') {}
  private scenario?: Scenario
  private storageName = ''
  private storageShortName = ''
  curLine = 0
  curPos = 0
  curLabel = ''
  // Store exposes the last expanded line even after reading has moved back
  // to the scenario. Only the flag selects it as a source for the cursor.
  private lineBuffer = ''
  private usingLineBuffer = false
  // Native CurLineStr retains its selected line even after a line-command
  // advances CurLine. It changes when the next line is actually selected.
  private lineText = ''
  private interrupted = false
  private recording?: { name: string; source: string }
  private excludeLevel = -1
  private ifLevel = 0
  private excludes: number[] = []
  private executed: boolean[] = []
  private macroBase = 0
  private macroDepth = 0
  // KAGParser.h ValueVariant survives tag boundaries, loads and restores.
  // Keep scalar values here. A real, octet or object stays in the VM, never
  // in a bookmark or as an index into another getNextTag's reference table.
  private attributeValue: Data | typeof vmAttribute
  private calls: RecordData[] = []
  processSpecialTags = true
  ignoreCR = false
  debugLevel = 1
  get curStorage(): string {
    return this.storageName
  }
  get curLineStr(): string {
    return this.lineText
  }
  get callStackDepth(): number {
    return this.calls.length
  }

  private *effect(kind: string, ...args: Data[]): Task {
    const value = yield { kind, args }
    if (value instanceof Scenario) throw new Error('Unexpected KAG scenario reply')
    return value
  }
  private *callback(name: string, ...args: Data[]): Task {
    return yield* this.effect('callback', name, args)
  }
  private *log(message: string, state?: TagState): Task {
    const text = boundedEngineLog(message)
    // endmacro is still the live control tag when its observer runs.
    if (state) return yield* this.tagEffect(state, 'log', text)
    return yield* this.effect('log', text)
  }
  private *text(value: Data): Task<string> {
    return value instanceof KagReference
      ? string(yield* this.effect('string', value.index)) : string(value)
  }
  private decodeFields(input: Data): { values: RecordData; names: Data[] } {
    const encoded = record(input), values = record(encoded.values)
    for (const item of list(encoded.references)) {
      const pair = list(item), name = string(pair[0]), index = integer(pair[1])
      if (pair.length !== 2 || !Object.hasOwn(values, name) || index < 0 || index >= 100000)
        throw new Error('Malformed KAG parameter reference')
      values[name] = new KagReference(index)
    }
    return { values, names: list(encoded.names) }
  }
  private decodeValue(input: Data): Data {
    const result = record(input)
    if (!Object.hasOwn(result, 'reference')) return result.value
    const index = integer(result.reference, -1)
    if (index < 0 || index >= 100000) throw new Error('Malformed KAG parameter reference')
    return new KagReference(index)
  }
  private *tagEffect(state: TagState, kind: string, ...args: Data[]): Task {
    state.published = true
    const reply = record(yield* this.effect('tag', kind, args, tagPacket(state)))
    const current = this.decodeFields(reply.tag)
    // Expressions can edit the same dictionary retained by an earlier caller.
    // Preserve those writes, including deletes and live object values.
    for (const name of Object.keys(state.values)) delete state.values[name]
    Object.assign(state.values, current.values)
    state.names.length = 0
    for (const name of current.names) state.names.push(name)
    return reply.value
  }
  private *controlExpression(state: TagState, boolean = false): Task {
    const source = yield* this.text(yield* this.readTagValue(state, 'exp'))
    if (!source) {
      yield* this.effect('publishTag', tagPacket(state))
      throw new TvpError('TVPKAGSyntaxError')
    }
    return yield* this.tagEffect(state, 'eval', source, boolean)
  }
  private *parameters(state: TagState): Task<{ values: RecordData; names: Data[] } | null> {
    const input = yield* this.tagEffect(state, 'params')
    if (input === null) return null
    return this.decodeFields(input)
  }
  private *readTagValue(state: TagState, name: string, prior?: Data): Task {
    // Control tags perform PropGet on their current Dictionary. A property
    // forwarded by * (or installed by script) is evaluated at this point.
    return state.values[name] instanceof KagReference
      ? this.decodeValue(yield* this.tagEffect(state, 'get', name, tagReferences({ value: prior }))) : state.values[name]
  }
  private *writeTag(state: TagState, name: string, value: Data): Task {
    // PropSet invokes an existing property's setter. Raw Dictionary.assign
    // (used by * forwarding) must not turn this into property replacement.
    // Plain attributes remain entirely in the parser until publication.
    if (state.values[name] instanceof KagReference)
      yield* this.tagEffect(state, 'set', name, tagReferences({ value }))
    else state.values[name] = value
    return
  }
  private *popTo(depth: number): Task {
    if (depth < 0) throw new Error('KAG macro argument stack underflow')
    // An explicit pop in the called chapter hides the caller's dictionary.
    // Return restores its saved depth in the retained TJS slot pool.
    yield* this.effect('popParams', depth)
    this.macroDepth = depth
    return
  }
  private resetConditions(): void {
    this.recording = undefined
    this.excludeLevel = -1
    this.ifLevel = 0
    this.excludes = []
    this.executed = []
  }
  private *breakCondition(): Task {
    this.resetConditions()
    yield* this.popTo(this.macroBase)
    return
  }
  *loadScenario(name: string, reason: 'load' | 'return' | 'restore' = 'load'): Task {
    yield* this.breakCondition()
    // Only an explicit storage request crosses to the inserted disc.
    // A local return must resume the line that made the call, even when
    // the drive changed while the player was reading the subroutine.
    const loaded = !this.scenario || this.curStorage !== name || reason === 'restore' ||
      (reason === 'load' && !this.scenario.current)
    if (loaded) {
      this.scenario = undefined
      this.lineText = ''
      this.storageName = this.storageShortName = ''
      const provided = yield* this.callback('onScenarioLoad', name)
      const scenario = typeof provided === 'string' ? new Scenario(name, provided, true)
        : yield { kind: 'read', args: [name] }
      if (!(scenario instanceof Scenario)) throw new Error('Missing KAG scenario reply')
      this.scenario = scenario
    }
    this.curLine = this.curPos = 0
    this.usingLineBuffer = false
    this.lineText = this.scenario!.lines[0] ?? ''
    // Native Rewind runs after onScenarioLoad and installation of its result.
    // That callback may reenter this parser while preparing a virtual story;
    // its temporary conditions/macros must not become the new story's state.
    yield* this.breakCondition()
    if (loaded) {
      this.storageName = name
      this.storageShortName = extractStorageName(name, this.archiveDelimiter)
    }
    // Stock selects the pair at once. A handler can change debugLevel or
    // load another chapter between the separator and onScenarioLoaded.
    if (loaded && this.debugLevel >= 1) {
      yield* this.log('='.repeat(80))
      yield* this.log(`Scenario loaded : ${name}`)
    }
    yield* this.callback('onScenarioLoaded', this.curStorage)
    return
  }
  *goToLabel(name: string): Task {
    if (!name) return
    if (!this.scenario) throw new Error('No scenario is loaded')
    this.curLine = this.scenario.find(name)
    this.curPos = 0
    this.usingLineBuffer = false
    this.curLabel = this.scenario.label(this.curLine)
    if (this.debugLevel >= 1) {
      yield* this.log('- '.repeat(40))
      yield* this.log(`${this.storageShortName} : jumped to : ${name}`)
    }
    yield* this.breakCondition()
  }
  private *goTo(storage: Data, target: Data): Task {
    if (string(storage)) yield* this.loadScenario(string(storage))
    if (string(target)) yield* this.goToLabel(string(target))
    return
  }
  *callLabel(name: string): Task {
    yield* this.pushCall()
    yield* this.goToLabel(name)
    return
  }
  private *pushCall(): Task {
    if (this.debugLevel >= 2)
      yield* this.log(`${this.storageShortName} : call stack depth before calling : ${this.calls.length}`)
    if (this.calls.length >= 4096) throw new Error('KAG call stack budget exceeded')
    const address = this.scenario?.returnAddress(this.curLine) ?? { label: '', offset: this.curLine }
    this.calls.push({
      storage: this.curStorage,
      ...address,
      orgLineStr: this.scenario?.lines[this.curLine] ?? '',
      lineBuffer: this.lineBuffer,
      pos: this.curPos,
      lineBufferUsing: this.usingLineBuffer,
      macroArgStackBase: this.macroBase,
      macroArgStackDepth: this.macroDepth,
      ...this.conditions(),
    })
    this.macroBase = this.macroDepth
    return
  }
  private requireCaller(frame: RecordData): Scenario {
    // A logger or a chapter callback can replace the stack. Never apply the
    // original return position to a replacement call or pop that new call.
    if (!this.scenario || this.calls.at(-1) !== frame) throw new TvpError('TVPKAGReturnLostSync')
    return this.scenario
  }
  private *popCall(storage: Data, target: Data): Task {
    const frame = this.calls.at(-1)
    if (!frame) throw new TvpError('TVPKAGCallStackUnderflow')
    this.macroBase = integer(frame.macroArgStackDepth)
    yield* this.popTo(this.macroBase)
    if (string(storage) || string(target)) yield* this.goTo(storage, target)
    else {
      yield* this.loadScenario(string(frame.storage), 'return')
      this.requireCaller(frame)
      yield* this.goToLabel(string(frame.label))
      const { lines } = this.requireCaller(frame)
      this.curLine += integer(frame.offset)
      if (this.curLine > lines.length ||
          (this.curLine < lines.length && lines[this.curLine] !== frame.orgLineStr))
        throw new TvpError('TVPKAGReturnLostSync')
      this.curPos = integer(frame.pos)
      if (frame.lineBufferUsing) {
        this.lineBuffer = string(frame.lineBuffer)
        this.lineText = this.lineBuffer
        this.usingLineBuffer = true
      } else if (this.curLine < lines.length) {
        this.lineText = lines[this.curLine]!
        this.usingLineBuffer = false
      }
      this.restoreConditions(frame)
      if (this.debugLevel >= 1) {
        const label = string(frame.label) || '(start)'
        yield* this.log(`${this.storageShortName} : returned to : ${label} line offset ${integer(frame.offset)}`)
      }
    }
    this.requireCaller(frame)
    this.macroBase = integer(frame.macroArgStackBase)
    this.calls.pop()
    yield* this.callback('onAfterReturn')
    if (this.debugLevel >= 2)
      yield* this.log(`${this.storageShortName} : call stack depth after returning : ${this.calls.length}`)
    return
  }
  *clearCallStack(): Task {
    this.calls = []
    this.macroBase = 0
    yield* this.popTo(0)
    return
  }
  *clear(): Task {
    this.scenario = undefined
    this.lineText = ''
    this.storageName = this.storageShortName = ''
    // Clear releases the scenario. Rewind on the next load resets its
    // position; scripts can still store the previous cursor between chapters.
    // ClearBuffer hides the current chapter's parameters. ClearMacroArgs
    // then releases even cached slots, while the caller stack is still
    // observable to their finalizers. A finalizer can open another chapter.
    this.resetConditions()
    this.macroDepth = this.macroBase
    try {
      yield* this.effect('clearParams', this.macroBase)
    } finally {
      // ClearCallStack does not rewind a chapter selected during cleanup.
      this.calls = []
      this.macroBase = this.macroDepth = 0
    }
    return
  }
  interrupt(): void {
    this.interrupted = true
  }
  resetInterrupt(): void {
    this.interrupted = false
  }
  restoreMissingArgs(): never {
    // Restore sets the active depth to zero before discovering that omitted
    // macroArgs cannot replace an existing cached parameter pool.
    this.macroDepth = 0
    throw new TvpError('TVPKAGMalformedSaveData')
  }
  *popMacroArgs(): Task {
    if (this.macroDepth === 0) throw new TvpError('TVPKAGSyntaxError')
    yield* this.popTo(this.macroDepth - 1)
    return
  }
  private nextLine(): void {
    this.curLine++
    this.curPos = 0
    this.usingLineBuffer = false
  }

  /** Only an interior literal on the currently selected line. Never scan
   * ahead of a label, command, expansion, escape or end-of-line decision.
   * The preceding tag's destructor may change any of these conditions. */
  plainUnit(): number | undefined {
    if (!this.scenario || this.curLine >= this.scenario.lines.length || this.curPos <= 0 ||
        this.interrupted || this.recording || this.excludeLevel !== -1) return
    const code = this.lineText.charCodeAt(this.curPos)
    if (code >= 32 && code !== 91 && code !== 92) return code
  }

  /** Called only after the old live tag and its ordering list were cleared. */
  takePlainUnit(): number | undefined {
    const code = this.plainUnit()
    if (code === undefined) return
    this.curPos++
    return code
  }

  private *skipLines(): Task<'plain' | 'observed' | false> {
    this.scenario?.ensureLabelCache()
    let work = 0, observed = false
    while (this.scenario && this.curLine < this.scenario.lines.length) {
      if (++work % 1024 === 0) yield* this.effect('yield')
      const source = this.scenario.lines[this.curLine]!
      if (source.startsWith(';')) {
        this.curLine++
        continue
      }
      if (source.startsWith('*')) {
        if (this.recording) throw new TvpError('TVPLabelOrScriptInMacro')
        this.curLabel = this.scenario.label(this.curLine)
        const separator = source.indexOf('|')
        observed = !!(yield* this.callback(
          'onLabel',
          this.curLabel,
          separator < 0 ? undefined : source.slice(separator + 1),
        ))
        // onLabel may have opened another chapter and read its first tag.
        // The stock line scanner increments the live line, retaining CurPos.
        this.curLine++
        continue
      }
      if (/^(?:\[iscript\]\\?|@iscript)$/.test(source)) {
        if (this.recording) throw new TvpError('TVPLabelOrScriptInMacro')
        this.curLine++
        const start = this.curLine
        let script = ''
        while (
          this.curLine < this.scenario.lines.length &&
          !/^(?:\[endscript\]\\?|@endscript)$/.test(this.scenario.lines[this.curLine]!)
        ) {
          if (++work % 1024 === 0) yield* this.effect('yield')
          if (this.excludeLevel === -1) script += this.scenario.lines[this.curLine]! + '\r\n'
          this.curLine++
        }
        if (this.curLine === this.scenario.lines.length)
          throw new TvpError('TVPKAGInlineScriptNotEnd')
        if (this.excludeLevel === -1)
          observed = !!(yield* this.callback('onScript', script, this.storageShortName, start))
        this.curLine++
        continue
      }
      this.lineText = source
      this.usingLineBuffer = false
      if (this.debugLevel >= 2) {
        // A local capture without any logging handlers returns void. Keep
        // the last callback's answer unless the VM actually ran an observer.
        const fields = yield* this.effect('log', boundedEngineLog(`${this.storageShortName} : ${source}`), true)
        if (fields !== undefined) observed = !!fields
      }
      if (!this.scenario) return false
      return observed ? 'observed' : 'plain'
    }
    return false
  }
  private advance(token: LexedTag): void {
    if (token.lineCommand) this.nextLine()
    // Native TVP_KAG_STEP_NEXT advances the live cursor. A callback can have
    // loaded another scenario or moved to another label before it returns.
    else this.curPos++
  }
  private recordText(text: string): void {
    if (!this.recording) return
    if (this.recording.source.length + text.length > 8 * 1024 * 1024)
      throw new Error('KAG macro definition exceeds text budget')
    this.recording.source += text
  }
  private insert(token: LexedTag, source: string, start: number): void {
    const old = this.curLineStr
    const buffer =
      old.slice(0, start) +
      source +
      // Expression evaluation can consume text or load another scenario.
      // Native inserts before the suffix at its live post-evaluation cursor.
      old.slice(this.curPos) +
      (token.lineCommand && !this.ignoreCR ? '\\' : '')
    if (buffer.length > 8 * 1024 * 1024) throw new Error('KAG macro expansion exceeds text budget')
    this.lineBuffer = buffer
    this.usingLineBuffer = true
    this.lineText = buffer
    this.curPos = start
  }
  // SkipCommentOrLabel shares this iteration's live dictionary with the
  // following tag. Keep arbitrary script objects in the current VM frame.
  private *lineTag(): Task<TagState | undefined> {
    const fields = this.decodeFields(yield* this.effect('lineTag'))
    if (!Object.keys(fields.values).length) return
    return { values: Object.assign(Object.create(null), fields.values), names: [], published: true }
  }
  private *literal(state: TagState, name: 'ch' | 'r', field?: 'text' | 'eol'): Task<RecordData> {
    yield* this.writeTag(state, 'tagname', name)
    state.names.push('tagname')
    if (field) {
      // Native constructs ch_val from the live cursor after PropSet. A
      // tagname setter can have loaded another scenario in the meantime.
      const value = field === 'text' ? this.curLineStr.charAt(this.curPos) : 'true'
      yield* this.writeTag(state, field, value)
      state.names.push(field)
    }
    return tagPacket(state)
  }
  private *readTag(source: string, start: number, lineCommand: boolean, inherited?: TagState): Task<ParsedTag> {
    const header = lexTag(source, start, lineCommand), name = header.name
    this.curPos = header.afterName
    const state: TagState = inherited ?? { values: Object.create(null), names: [], published: false }
    if (inherited) yield* this.writeTag(state, 'tagname', name)
    else state.values.tagname = name
    state.names.push('tagname')
    const fields = header.fields(inherited ? { source: this.curLineStr, position: this.curPos } : undefined)
    const kind = this.processSpecialTags && special.has(name) ? name : ''
    const { values, names } = state
    let condition = true
    // Native evaluates each attribute before examining the next delimiter.
    // An expression can observe curPos or take effect before a later error.
    for (;;) {
      let next: IteratorResult<Attribute, LexedTag>
      try { next = fields.next({ source: this.curLineStr, position: this.curPos }) }
      catch (error) {
        if (error instanceof KagTagSyntaxError) {
          this.curPos = error.position
          yield* this.effect('publishTag', tagPacket(state))
        }
        throw error
      }
      if (next.done) {
        const token = next.value
        this.curPos = token.lineCommand ? token.end : token.end - 1
        return { token, state, condition, kind }
      }
      const attribute = next.value
      this.curPos = attribute.end
      if (attribute.forward) {
        if (!this.recording) {
          const current = yield* this.parameters(state)
          if (current !== null) {
            const params = current.values
            for (const key of Object.keys(values)) delete values[key]
            Object.assign(values, params)
            const ordered = current.names.map(string).filter((name) => name !== 'tagname' && Object.hasOwn(params, name))
            const known = new Set(ordered)
            names.length = 0
            names.push('tagname')
            for (const field of ordered) names.push(field)
            for (const field of Object.keys(params))
              if (field !== 'tagname' && !known.has(field)) names.push(field)
          }
          // Native resets the tag name even when there is no active macro.
          yield* this.writeTag(state, 'tagname', name)
        }
        continue
      }
      let value: Data = attribute.value
      if (
        (!this.recording && this.excludeLevel === -1) ||
        kind === 'elsif'
      ) {
        if (attribute.entity) value = yield* this.tagEffect(state, 'eval', value, false)
        else if (attribute.parameter) {
          const separator = attribute.value.indexOf('|'),
            name = separator < 0 ? attribute.value : attribute.value.slice(0, separator),
            current = this.attributeValue === vmAttribute
              ? yield* this.tagEffect(state, 'param', name)
              : yield* this.tagEffect(state, 'param', name, this.attributeValue)
          if (current !== null) {
            // A native macro parameter is a real Dictionary property read,
            // not the raw value copied by Dictionary.assign for the * form.
            // Its getter can change the game, this parser or the live tag.
            value = this.decodeValue(current)
            if (value === undefined && separator >= 0) value = attribute.value.slice(separator + 1)
          }
        }
        const release = this.attributeValue === vmAttribute && !(value instanceof KagReference)
        this.attributeValue = value instanceof KagReference ? vmAttribute : value
        if (release) yield* this.tagEffect(state, 'releaseValue')
        if (attribute.name === 'cond') {
          const expression = yield* this.text(value)
          condition = !!(yield* this.tagEffect(state, 'eval', expression, true))
          continue
        }
      } else {
        // Macro recording and excluded branches skip evaluation. A partially
        // published tag (e.g. a syntax error) still receives ValueVariant.
        value = this.attributeValue === vmAttribute
          ? this.decodeValue(yield* this.tagEffect(state, 'previous')) : this.attributeValue
      }
      yield* this.writeTag(state, attribute.name, value)
      names.push(attribute.name)
    }
  }
  *getNextTag(): Task {
    // EOF takes precedence over interrupt in the native class.
    if (!this.scenario || this.curLine >= this.scenario.lines.length) return
    // Release the old VM-owned fields before advancing any parser cursor.
    // A field's finalizer can read/reenter this parser or request interrupt.
    // Entry EOF above deliberately does not clear the previous result.
    yield* this.effect('clearTag')
    // DicClear belongs to the start of the next iteration. The tag may
    // reach the VM only while evaluating a control expression (notably
    // elsif inside an excluded branch), after its attributes were parsed.
    let consumed: TagState | undefined
    for (let work = 0; ; work++) {
      if (consumed?.published) yield* this.effect('clearTag')
      consumed = undefined
      // Long skipped text and macro definitions remain cancellable in a Worker.
      if (work % 1024 === 1023) yield* this.effect('yield')
      if (this.interrupted) {
        this.interrupted = false
        return tag('interrupt')
      }
      if (!this.scenario || this.curLine >= this.scenario.lines.length) return
      // Expansion replaces the prefix at the cursor from before onLabel or
      // onScript. Lexing starts at the position the callback left behind.
      const expansionStart = this.curPos
      let inherited: TagState | undefined
      if (!this.usingLineBuffer && this.curPos === 0) {
        const line = yield* this.skipLines()
        if (!line) return
        if (line === 'observed') {
          inherited = yield* this.lineTag()
          // Even an ignored empty line or skipped character ends the
          // iteration. Only then does the native loop clear these fields.
          consumed = inherited
        }
      }
      const source = this.curLineStr
      const start = this.curPos
      if (
        !this.ignoreCR &&
        ((start + 1 === source.length && source[start] === '\\') ||
          (start === source.length && source.endsWith('[p]')))
      ) {
        this.nextLine()
        continue
      }
      if (start >= source.length) {
        const emit = !this.ignoreCR
        const row = inherited && emit ? yield* this.literal(inherited, 'r', 'eol') : undefined
        this.nextLine()
        if (!emit) continue
        if (this.recording) this.recordText('[r eol=true]')
        else if (this.excludeLevel === -1) return row ?? tag('r', { eol: 'true' })
        continue
      }
      const lineCommand = !this.usingLineBuffer && start === 0 && source[0] === '@'
      if (!lineCommand && (source[start] !== '[' || source[start + 1] === '[')) {
        const character = source[start]!
        if (character === '\t') { this.curPos++; continue }
        let row: RecordData | undefined
        if (inherited) {
          row = character === '\n'
            ? yield* this.literal(inherited, 'r')
            : yield* this.literal(inherited, 'ch', 'text')
        }
        // A text setter can move the cursor before native code consumes
        // the second bracket of an escaped literal.
        this.curPos += (inherited ? this.curLineStr[this.curPos] : character) === '[' ? 2 : 1
        if (this.recording)
          this.recordText(character === '[' ? '[[' : character === '\n' ? '[r]' : character)
        else if (this.excludeLevel === -1)
          return row ?? (character === '\n' ? tag('r') : tag('ch', { text: character }))
        continue
      }
      let parsed: ParsedTag
      try { parsed = yield* this.readTag(source, start, lineCommand, inherited) }
      catch (error) {
        if (error instanceof KagTagSyntaxError) this.curPos = error.position
        throw error
      }
      const { token, state, condition, kind } = parsed
      consumed = state
      if (condition && this.excludeLevel === -1) {
        if (kind === 'endmacro') {
          if (!this.recording) throw new TvpError('TVPKAGSyntaxError')
          // Stock closes recording before Macros.PropSet. A script setter
          // can read the live endmacro tag, reenter the parser, or throw.
          const { name, source: body } = this.recording
          this.recording = undefined
          if (this.debugLevel >= 2)
            yield* this.log(`macro : ${name} : ${body}`, state)
          yield* this.tagEffect(state, 'setMacro', name, body + '[macropop]')
        }
        if (this.recording) {
          this.recordText(token.raw)
          this.advance(token)
          continue
        }
      }
      // Stock queries the live macro dictionary before handling any control
      // tag, including if/call. A property can update the current tag or game
      // state, but its returned body only replaces ordinary tags (and emb).
      // Excluded/cond=false tags and a macro being recorded never read it.
      const macro = condition && this.excludeLevel === -1
        ? yield* this.tagEffect(state, 'getMacro', token.name) : undefined
      // Control tags always adjust nesting, including within an excluded branch.
      if (kind === 'if' || kind === 'ignore') {
        this.ifLevel++
        this.excludes.push(this.excludeLevel)
        this.executed.push(false)
        if (this.excludeLevel === -1) {
          let included = !!(yield* this.controlExpression(state, true))
          if (kind === 'ignore') included = !included
          this.executed[this.executed.length - 1] = included
          if (!included) this.excludeLevel = this.ifLevel
        }
      } else if (kind === 'elsif' || kind === 'else') {
        if (this.executed.length) {
          if (this.executed.at(-1)) this.excludeLevel = this.ifLevel
          else if (
            this.ifLevel === this.excludeLevel &&
            (kind === 'else' || !!(yield* this.controlExpression(state, true)))
          ) {
            this.executed[this.executed.length - 1] = true
            this.excludeLevel = -1
          }
        }
      } else if (kind === 'endif' || kind === 'endignore') {
        this.excludeLevel = this.excludes.pop() ?? this.excludeLevel
        this.executed.pop()
        this.ifLevel = Math.max(0, this.ifLevel - 1)
        this.advance(token)
        continue
      }
      if (!condition || this.excludeLevel !== -1) {
        this.advance(token)
        continue
      }
      if (kind === 'emb' || (!kind && macro !== undefined)) {
        // The closing delimiter is consumed before evaluating emb. A
        // callback observing/reentering this parser must see the suffix.
        if (!token.lineCommand) this.curPos++
        let content = macro === undefined ? string(yield* this.controlExpression(state)) : string(macro)
        // Original emb always produces text, regardless of an escape field.
        // A real macro (including a macro named emb) still inserts tag source.
        if (macro === undefined) content = content.replace(/\[/g, '[[')
        this.insert(token, content, expansionStart)
        if (macro !== undefined) {
          if (this.macroDepth >= 4096) throw new Error('KAG macro argument stack budget exceeded')
          this.macroDepth++
          yield* this.effect('pushParams', tagPacket(state))
        }
        continue
      }
      if (kind === 'jump' || kind === 'call' || kind === 'return') {
        // Native copies/converts these before the callback. Parameter values
        // can be live objects even though ordinary expression entities are strings.
        const destination = yield* this.readTagValue(state, 'storage'),
          storage = yield* this.text(destination),
          target = yield* this.text(yield* this.readTagValue(state, 'target', destination))
        if (
          yield* this.callback(
            kind === 'jump' ? 'onJump' : kind === 'call' ? 'onCall' : 'onReturn',
            tagPacket(state),
          )
        ) {
          if (kind === 'return') yield* this.popCall(storage, target)
          else {
            // Jump restarts parsing without consuming the old tag; call
            // first advances the live cursor and captures that return point.
            if (kind === 'call') { this.advance(token); yield* this.pushCall() }
            yield* this.goTo(storage, target)
          }
          // Native goto parse_start checks EOF/no scenario before interrupt.
          // In particular, onJump may clear the scenario and request a later
          // interrupt; that pending interrupt belongs to a future load.
          if (!this.scenario || this.curLine >= this.scenario.lines.length) return
          continue
        }
      } else if (kind === 'macro') {
        const name = lowerKagName(yield* this.text(yield* this.readTagValue(state, 'name')))
        if (!name) throw new TvpError('TVPKAGSyntaxError')
        this.recording = { name, source: '' }
      } else if (kind === 'macropop') yield* this.popMacroArgs()
      else if (kind === 'erasemacro') {
        const name = yield* this.text(yield* this.readTagValue(state, 'name'))
        if (!(yield* this.effect('eraseMacro', name))) throw new TvpError('TVPUnknownMacroName', [name])
      }
      this.advance(token)
      if (!kind) return tagPacket(state)
    }
  }

  private conditions(): RecordData {
    return {
      ExcludeLevel: this.excludeLevel,
      IfLevel: this.ifLevel,
      ExcludeLevelStack: hexStack(this.excludes),
      IfLevelExecutedStack: this.executed.map((value) => (value ? '1' : '0')).join(''),
    }
  }
  private checkConditionNesting(): void {
    if (this.excludes.length !== this.executed.length || this.ifLevel !== this.executed.length)
      throw new Error('Malformed KAG condition nesting')
  }
  private setExecutedStack(value: Data): void {
    const bits = string(value)
    if (!/^[01]*$/.test(bits)) throw new Error('Malformed KAG condition nesting')
    this.executed = [...bits].map((bit) => bit === '1')
  }
  private restoreConditions(data: RecordData, restoring = false): void {
    this.excludes = parseHex(data.ExcludeLevelStack, restoring)
    this.setExecutedStack(data.IfLevelExecutedStack)
    this.excludeLevel = integer(data.ExcludeLevel, -1)
    this.ifLevel = integer(data.IfLevel)
    this.checkConditionNesting()
  }
  store(): RecordData {
    return {
      // The VM adds its own shallow copies of macros, macroArgs and the
      // optional Web ordering lists. None of their contents cross this bridge.
      callStack: this.calls.map((frame) => ({ ...frame })),
      storageName: this.curStorage,
      storageShortName: this.storageShortName,
      curLine: this.curLine,
      curPos: this.curPos,
      curLabel: this.curLabel,
      lineBuffer: this.lineBuffer,
      lineBufferUsing: this.usingLineBuffer,
      macroArgStackBase: this.macroBase,
      macroArgStackDepth: this.macroDepth,
      ...this.conditions(),
    }
  }
  *restore(): Task {
    // The TJS binding restores the optional macro dictionary before it reads
    // the parameter stack, so callbacks can retain their original identity.
    this.macroDepth = 0
    const data = record(yield* this.effect('readRestoreParams'))
    const depth = integer(data.macroArgStackDepth)
    if (depth !== integer(data.count, -1)) throw new TvpError('TVPKAGMalformedSaveData')
    if (depth < 0 || depth > 4096) throw new Error('Malformed KAG macro depth')
    this.macroDepth = depth
    const installedCount = yield* this.effect('restoreParams', depth)
    if (integer(installedCount) !== this.macroDepth) throw new TvpError('TVPKAGMalformedSaveData')
    this.macroBase = this.macroDepth
    const suppliedCount = yield* this.effect('restoreCallCount')
    if (suppliedCount !== undefined) {
      const count = integer(suppliedCount)
      if (count < 0 || count > 4096) throw new Error('Malformed KAG call stack')
      this.calls = []
      const validator = new KagParser()
      for (let index = 0; index < count; index++) {
        const frame = record(yield* this.effect('restoreCallFrame', index))
        validator.restoreConditions(frame, true)
        const frameDepth = integer(frame.macroArgStackDepth), frameBase = integer(frame.macroArgStackBase)
        if (integer(frame.offset) < 0 || integer(frame.pos) < 0 || frameBase < 0 ||
          frameDepth < frameBase || frameDepth > this.macroDepth || this.calls.length >= 4096)
          throw new Error('Malformed KAG call frame')
        // Native Restore decodes each saved frame now; ordinary return then
        // copies its vectors without decoding that serialized string again.
        this.calls.push({ ...frame, ...validator.conditions() })
      }
    }
    // A bookmark can implement each field as a getter on the running game.
    // Install each result before invoking the getter for the following field.
    let value = yield* this.effect('restoreField', 'storageName')
    if (value !== undefined) this.storageName = string(value)
    value = yield* this.effect('restoreField', 'storageShortName')
    if (value !== undefined) this.storageShortName = string(value)
    value = yield* this.effect('restoreField', 'curLabel')
    if (value !== undefined) this.curLabel = string(value)
    const storage = this.curStorage, label = this.curLabel
    // Native restore resumes from the saved label, not the middle of a text run.
    if (storage) {
      yield* this.loadScenario(storage, 'restore')
      yield* this.goToLabel(label)
    } else {
      this.scenario = undefined
      this.lineText = ''
      this.storageShortName = ''
      this.usingLineBuffer = false
      this.curLine = this.curPos = 0
      yield* this.breakCondition()
    }
    // The original reads these fields after the chapter callbacks. Those
    // callbacks can advance the parser or update the bookmark being loaded.
    const priorConditions = this.conditions()
    value = yield* this.effect('restoreField', 'ExcludeLevel')
    if (value !== undefined) this.excludeLevel = integer(value)
    value = yield* this.effect('restoreField', 'IfLevel')
    if (value !== undefined) this.ifLevel = integer(value)
    value = yield* this.effect('restoreField', 'ExcludeLevelStack')
    if (value !== undefined) this.excludes = parseHex(value, true)
    value = yield* this.effect('restoreField', 'IfLevelExecutedStack')
    if (value !== undefined) this.setExecutedStack(value)
    value = yield* this.effect('restoreField', 'macroArgStackBase')
    const restoredBase = integer(value, this.macroBase)
    if (restoredBase < 0 || restoredBase > this.macroDepth) throw new Error('Malformed KAG macro depth')
    try {
      this.checkConditionNesting()
    } catch (error) {
      // A finished, structurally invalid bookmark is rejected. Restore the
      // coherent branch that was active after loading the chapter. A script
      // getter that throws earlier retains the fields already applied.
      this.restoreConditions(priorConditions)
      throw error
    }
    this.macroBase = restoredBase
    return
  }
  assign(other: KagParser): void {
    this.scenario = other.scenario
    this.storageName = other.storageName
    this.storageShortName = other.storageShortName
    this.curLine = other.curLine
    this.curPos = other.curPos
    this.curLabel = other.curLabel
    this.lineBuffer = other.lineBuffer
    this.usingLineBuffer = other.usingLineBuffer
    this.lineText = other.lineText
    this.recording = other.recording && { ...other.recording }
    this.macroBase = other.macroBase
    // Native assignment clears the destination pool before reading the
    // source depth; self-assignment therefore has no active macro arguments.
    this.macroDepth = other === this ? 0 : other.macroDepth
    this.calls = other.calls.map((frame) => ({ ...frame }))
    this.excludeLevel = other.excludeLevel
    this.ifLevel = other.ifLevel
    this.excludes = [...other.excludes]
    this.executed = [...other.executed]
    this.debugLevel = other.debugLevel
    this.ignoreCR = other.ignoreCR
  }
}
