import { read } from '@kalfa/fabsh'
import { Program } from '@kalfa/program'
import { resolveCall } from './compile.ts'
import { carry, make } from '@kalfa/diagnostics/Diagnostic'
import { location } from './name-error.ts'
import { Effect, Result, Schema, SchemaAST, SchemaIssue } from 'effect'
import { checkedScript, readScript } from './script.ts'
import { Parameters, startupSnapshot, type StartupValues } from './startup.ts'
import { run, type Catalog, type Definition, type IO, type Occurrence, type Outcome, type Request } from './fom.ts'

export type Script = ReturnType<typeof readScript>
export type Start = { alias: string, name: string, program: Catalog[string], args: Readonly<Record<string, unknown>> }
export type Connection = {
  alias: string
  notebook: string
  ended?: () => string | undefined
  invoke(method: 'send' | 'lookup', request: Request): Promise<Outcome>
}
export type Progress = Pick<IO, 'load' | 'save' | 'mapped' | 'readOutput'> & {
  // Hosts reopening existing journals can retain their earlier storage keys.
  key?: (event: Occurrence, handler: Definition) => string
}

type EventHistory = Pick<Progress,'load' | 'save'> & { ended(): string | undefined }

export class InvalidBinding extends Error {
  readonly offset: number
  constructor(field: string, name: string, offset: number) {
    super(`Invalid binding ${field}: @${name}`)
    this.offset = offset
  }
}

// Match the caller's names to required instances without touching their values.
export function bindings(text: string, name: string, required: readonly string[], available: object) {
  const {choices, start} = scriptStart(text, name, required, available)
  if (start.args.length) throw Error(`Expected a literal ${name} start with an alias`)
  return choices
}

export function scriptStart(text: string, name: string, required: readonly string[], available: object) {
  const caller = read(text, 'script')
  const [start] = caller.nodes
  if (caller.faults.length || caller.nodes.length !== 1 || start?._tag !== 'start' ||
      start.program._tag !== 'program' || start.program.text !== name || !start.alias) {
    throw Error(`Expected a literal ${name} start with an alias`)
  }
  const choices = new Map<string,string>()
  for (const {field, value} of start.bindings ?? []) {
    if (choices.has(field.text) || !required.includes(field.text) || !Object.hasOwn(available, value.text)) {
      throw new InvalidBinding(field.text, value.text, value.range.start)
    }
    choices.set(field.text, value.text)
  }
  for (const key of required) {
    if (!choices.has(key)) throw Error(`Missing requirement @${key}`)
  }
  return {choices, start, file:{path:'<start>',text}}
}

const missingImport = make('fabsh/missing-import', {
  explain: 'Local imports are resolved in the room of the importing script.',
})

const invalidArgument = make('fabsh/invalid-argument', {
  explain: 'A start flag must name a declared argument and supply a compatible value.',
})
const missingArgument = make('fabsh/missing-argument', {
  explain: 'The Program requires an argument that this start omitted.',
})
const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1()

type Caller = Pick<ReturnType<typeof scriptStart>, 'start' | 'file'>
export function callerArguments(caller: Caller, fields: Catalog[string]['args']) {
  return startArguments(caller.file,caller.start,fields)({})
}
function startArguments(file: Script['file'], node: Script['starts'][number], fields: Catalog[string]['args'], parameters?: Parameters) {
  const name = node.program.text
  const reject = (kind: 'Invalid' | 'Missing', key: string, offset: number, hint: string): never => {
    const message = `${kind} argument --${key} for ${name}`
    const diagnostic = carry(kind === 'Missing' ? missingArgument : invalidArgument, {
      message, hint, location: location(file, offset),
    })
    throw Object.assign(Error(message), {diagnostic})
  }
  return argumentReader(Schema.Struct(fields), node.args, name, reject,
    key => reject('Missing', key, node.alias!.range.start, `Supply --${key} before as ${node.alias!.text}.`), parameters)
}

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/

// Prompt operations and literal starts share the same flag reader and codec.
// Input fields are decoded together: never guess types from the flag name.
type Reject = (kind: 'Invalid', key: string, offset: number, hint: string) => never
type Flags = Script['starts'][number]['args']
type Arguments = Schema.Struct<Catalog[string]['args']>
export function literalArguments(schema: Arguments, flags: Flags, name: string, reject: Reject, missing: (key: string) => never) {
  return argumentReader(schema,flags,name,reject,missing)({})
}

function argumentReader(schema: Arguments, flags: Flags, name: string, reject: Reject, missing: (key: string) => never, parameters?: Parameters) {
  const readers = new Map<string,(values: StartupValues) => unknown>()
  for (const {name: field, value} of flags) {
    const key = field.text
    if (!Object.hasOwn(schema.fields, key)) reject('Invalid', key, field.range.start, `No such argument on ${name}.`)
    if (readers.has(key)) reject('Invalid', key, field.range.start, `Supply --${key} only once.`)
    if (value._tag === 'reference' && parameters?.has(value.text)) {
      const codec = schema.fields[key]!
      parameters.read(value.text, value.range.start).expect(codec)
      const encode = Schema.encodeUnknownResult(codec)
      readers.set(key, values => {
        const encoded = encode(values[value.text])
        if (Result.isFailure(encoded)) return reject('Invalid', key, value.range.start, encoded.failure.message)
        return encoded.success
      })
      continue
    }
    if (value._tag !== 'word' && value._tag !== 'quoted') {
      return reject('Invalid', key, value.range.start, value._tag === 'reference' && parameters
        ? `Declare --${value.text} in args before using $${value.text}.` : 'Use a literal word or quoted string.')
    }
    // A quote means text. An unquoted decimal can denote a number when
    // the field accepts one on the wire. Leave explicit text codecs alone.
    const number = Number(value.text)
    const encoded = Schema.toEncoded(schema.fields[key]!)
    const literal = value._tag === 'word' && decimal.test(value.text) && Number.isFinite(number) &&
      (SchemaAST.isNumber(encoded.ast) || Schema.is(encoded)(number)) ? number : value.text
    readers.set(key, () => literal)
  }
  return (values: StartupValues) => {
    const literals = Object.fromEntries(Array.from(readers, ([key,read]) => [key,read(values)]))
    return decodeArguments(schema,flags,literals,reject,missing)
  }
}

function decodeArguments(schema: Arguments, flags: Flags, literals: StartupValues, reject: Reject, missing: (key: string) => never) {
  const decoded = Schema.decodeUnknownResult(schema)(literals)
  // Like native open, check both directions of the storage codec. A value
  // can decode from literal text but fail to encode back to valid JSON.
  const storage = Schema.toCodecJson(schema)
  const strict = {onExcessProperty:'error'} as const
  const checked = Result.flatMap(decoded, args => Schema.encodeUnknownResult(storage, strict)(args).pipe(
    Result.flatMap(Schema.decodeUnknownResult(storage, strict)),
    Result.map(() => args),
  ))
  if (Result.isSuccess(checked)) return checked.success
  const issue = formatIssue(checked.failure.issue).issues[0]!
  const key = String(issue.path![0])
  const arg = flags.find(arg => arg.name.text === key)
  if (!arg) return missing(key)
  const hint = Result.isFailure(decoded) ? issue.message : `This value cannot be stored. ${issue.message}`
  return reject('Invalid', key, arg.value.range.start, hint)
}

// Bind declarations only. Even the last handler must check before a host can
// open the first Program. Supplied dependencies are not local starts.
export function linkStarts(script: Pick<Script, 'file' | 'requirements' | 'imports' | 'starts' | 'parameters'>, programs: Catalog, supplied: Catalog = {}) {
  const parameters = new Parameters(script.file,script.parameters)
  const catalog: Record<string, Catalog[string]> = Object.create(null)
  for (const name of script.requirements) {
    if (!Object.hasOwn(supplied, name)) throw Error(`Missing requirement @${name}`)
    catalog[name] = supplied[name]!
  }
  for (const [name, offset] of script.imports) {
    if (Object.hasOwn(programs, name)) continue
    const message = `Missing native Program ${name}`
    const hint = `Looked in the room of ${script.file.path}. Check the name in its local imports.`
    const diagnostic = carry(missingImport, {message, hint, location:location(script.file, offset)})
    throw Object.assign(Error(message), {diagnostic})
  }
  const readers = script.starts.map(node => {
    if (!node.alias || node.program._tag !== 'program' || node.bindings) throw Error('Expected a literal local start with an alias')
    const name = node.program.text, alias = node.alias.text
    if (!script.imports.has(name)) throw Error(`Not imported: ${name}`)
    const program = programs[name]!
    catalog[alias] = program
    const read = startArguments(script.file,node,program.args,parameters)
    return (values: StartupValues): Start => ({name,alias,program,args:read(values)})
  })
  function resolve(values: StartupValues) {
    const bound = readers.map(read => {
      const {args,...start} = read(values)
      const snapshot = startupSnapshot(start.program.args,args)
      return () => ({...start,args:snapshot.values()})
    })
    return () => bound.map(start => start())
  }
  return { catalog, parameters, resolve }
}

export function openStarts<C extends Connection, E, R>(starts: readonly Start[], connect: (start: Start) => Effect.Effect<C, E, R>) {
  return Effect.gen(function* () {
    const hosts = new Map<string,C>()
    for (const start of starts) {
      const connection = yield* connect(start)
      if (connection.alias !== start.alias) throw Error(`Opened @${connection.alias} instead of @${start.alias}`)
      hosts.set(connection.alias, connection)
    }
    function host(alias: string) {
      const target = hosts.get(alias)
      if (!target) throw Error(`No connected recipient @${alias}`)
      return target
    }
    function invoke(method: 'send' | 'lookup', request: Request) {
      const target = host(request.target[0])
      if (target.notebook !== request.notebook) throw Error('Recipient changed')
      return target.invoke(method, request)
    }
    const calls = {
      identify: (alias: string) => host(alias).notebook,
      send: (request: Request) => invoke('send', request),
      lookup: (request: Request) => invoke('lookup', request),
    }
    return { hosts, calls }
  })
}

export function link(script: Script, programs: Catalog, supplied: Catalog = {}, caller?: Caller) {
  const linked = handlerProgram(script,programs,supplied)
  return linked.configure(caller ? callerArguments(caller,linked.program.args) : {},caller?.start.alias?.text)
}

// Resolve the declaration once. Each actual start owns a separate snapshot
// and separate connections, whether the caller is a prompt or another file.
export function handlerProgram(script: Script, programs: Catalog, supplied: Catalog = {}) {
  const { catalog, parameters, resolve } = linkStarts(script, programs, supplied)
  // In this host an external binding supplies reads, not a local operation
  // client. Don't wait for a matching event to discover a missing connection.
  const {definitions,emitted} = checkedScript(script, catalog, parameters)
  const fields = parameters.fields()
  for (const {chain} of definitions) {
    for (const branch of [chain, ...chain.handlers.map(handler => handler.chain)]) {
      for (const step of branch.steps) {
        if (step.kind === 'call' && script.requirements.includes(step.operation.binding)) {
          throw Error(`No operation client for supplied @${step.operation.binding}`)
        }
      }
    }
  }
  const { forward, exposure } = script
  const published = exposure && resolveCall(exposure.call,catalog,script.file)
  if (exposure && script.requirements.includes(exposure.call.target[0])) {
    throw Error(`No operation client for supplied @${exposure.call.target[0]}`)
  }
  const program = Program.make(script.file.path, {
    args:fields, outputs:{},
    events:emitted ? { [emitted.event.name]:emitted.schema }
      : forward ? { [forward.event]:catalog[forward.binding]!.events[forward.event]! } : {},
    operations:exposure && published ? { [exposure.name]:published } : {},
  })

  function configure(args: StartupValues, publicAlias?: string) {
    const startup = startupSnapshot(fields,args)
    const starts = resolve(startup.values())
    function launch<C extends Connection, E, R>(connect: (start: Start) => Effect.Effect<C, E, R>, history?: EventHistory) {
      if (emitted && !history) throw Error('Event emission needs a persistent script room')
      if (script.questions.length && !history) throw Error('Questions need a persistent script room')
      return open(starts,startup,publicAlias,connect,history)
    }
    return { get starts() { return starts() }, catalog, definitions, questions:script.questions, forward, emitted, program, launch,
      get startup() { return startup.encoded() } }
  }
  function open<C extends Connection, E, R>(starts: () => Start[], startup: ReturnType<typeof startupSnapshot>,
    publicAlias: string | undefined, connect: (start: Start) => Effect.Effect<C, E, R>, history?: EventHistory) {
    return Effect.gen(function* () {
      const { hosts, calls } = yield* openStarts(starts(), connect)
      // One event may have independent listeners. A waiting listener must not
      // block the others. Only the store owns progress between openings.
      async function handle(event: Occurrence, io: Progress): Promise<'pending' | 'done'> {
        let status: 'pending' | 'done' = 'done'
        for (const [index, definition] of definitions.entries()) {
          if (history?.ended()) break
          if (definition.when[0] !== event.source[0] || definition.when[1] !== event.source[1]) continue
          const id = io.key?.(event, definition) ?? JSON.stringify([event.id,index])
          const result = await run(definition, {...event,id}, { ...io, ...calls, startup:startup.values,
            recipientEnded:alias => hosts.get(alias)?.ended?.(),
            load:key => (history ?? io).load(key), save:(key,row) => (history ?? io).save(key,row) })
          if (result !== 'done') status = 'pending'
        }
        // A later handler may have finished this run while an earlier one
        // was waiting. The parent can already consume that committed ending.
        return history?.ended() ? 'done' : status
      }
      // Forward the caller's original request, including on lookup. Only
      // the address changes. The event handler is not part of this reply.
      function expose({name,call}: NonNullable<Script['exposure']>) {
        const [binding,operation] = call.target
        const notebook = calls.identify(binding)
        const ended = () => history?.ended() ?? hosts.get(binding)?.ended?.()
        const invoke: Connection['invoke'] = async (method,request) => {
          if (publicAlias && request.target[0] !== publicAlias) throw Error(`Unknown instance @${request.target[0]}`)
          if (request.target[1] !== name) throw Error(`Missing operation ${request.target[1]}`)
          if (method === 'send' && ended()) return {kind:'notAccepted'}
          return calls[method]({...request,target:[binding,operation]})
        }
        return { program, notebook, invoke, ended, name, alias:publicAlias, operation }
      }
      return {hosts, handle, public:exposure && expose(exposure)}
    })
  }
  return { program, configure }
}
