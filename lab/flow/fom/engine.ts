import { read } from '@kalfa/fabsh'
import { carry, make } from '@kalfa/diagnostics/Diagnostic'
import { location } from './name-error.ts'
import { Effect, Result, Schema, SchemaAST, SchemaIssue } from 'effect'
import { checkHandlers, readScript } from './script.ts'
import { run, type Catalog, type Definition, type IO, type Occurrence, type Outcome, type Request } from './fom.ts'

export type Script = ReturnType<typeof readScript>
export type Start = { alias: string, name: string, program: Catalog[string], args: Readonly<Record<string, unknown>> }
export type Connection = {
  alias: string
  notebook: string
  invoke(method: 'send' | 'lookup', request: Request): Promise<Outcome>
}
export type Progress = Pick<IO, 'load' | 'save' | 'mapped' | 'readOutput'> & {
  // Hosts reopening existing journals can retain their earlier storage keys.
  key?: (event: Occurrence, handler: Definition) => string
}

export class InvalidBinding extends Error {
  readonly offset: number
  constructor(field: string, name: string, offset: number) {
    super(`Invalid binding ${field}: @${name}`)
    this.offset = offset
  }
}

// Match the caller's names to required instances without touching their values.
export function bindings(text: string, name: string, required: readonly string[], available: object) {
  const caller = read(text, 'script')
  const [start] = caller.nodes
  if (caller.faults.length || caller.nodes.length !== 1 || start?._tag !== 'start' ||
      start.program._tag !== 'program' || start.program.text !== name || !start.alias || start.args.length) {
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
  return choices
}

const missingImport = make('fabsh/missing-import', {
  explain: 'Local imports are resolved in the room of the importing script.',
})

const invalidArgument = make('fabsh/invalid-argument', {
  explain: 'Each local start flag must name a declared argument and supply one literal value.',
})
const missingArgument = make('fabsh/missing-argument', {
  explain: 'The Program requires an argument that this start omitted.',
})
const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1()

// The reader owns flag spelling. The Program's schema owns required keys,
// optional keys and conversion from literal text to setup values.
function localStart(script: Pick<Script, 'file' | 'imports'>, node: Script['starts'][number], programs: Catalog): Start {
  if (!node.alias || node.program._tag !== 'program' || node.bindings) throw Error('Expected a literal local start with an alias')
  const name = node.program.text, alias = node.alias.text
  if (!script.imports.has(name)) throw Error(`Not imported: ${name}`)
  const program = programs[name]!
  const reject = (kind: 'Invalid' | 'Missing', key: string, offset: number, hint: string): never => {
    const message = `${kind} argument --${key} for ${name}`
    const diagnostic = carry(kind === 'Missing' ? missingArgument : invalidArgument, {
      message, hint, location: location(script.file, offset),
    })
    throw Object.assign(Error(message), {diagnostic})
  }
  const args = literalArguments(Schema.Struct(program.args), node.args, name, reject,
    key => reject('Missing', key, node.alias!.range.start, `Supply --${key} before as ${alias}.`))
  return {name, alias, program, args}
}

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/

// Prompt operations and literal starts share the same flag reader and codec.
// Input fields are decoded together: never guess types from the flag name.
export function literalArguments(
  schema: Schema.Struct<Catalog[string]['args']>, flags: Script['starts'][number]['args'], name: string,
  reject: (kind: 'Invalid', key: string, offset: number, hint: string) => never, missing: (key: string) => never,
) {
  const literals: Record<string, string | number> = Object.create(null)
  for (const {name: field, value} of flags) {
    const key = field.text
    if (!Object.hasOwn(schema.fields, key)) reject('Invalid', key, field.range.start, `No such argument on ${name}.`)
    if (Object.hasOwn(literals, key)) reject('Invalid', key, field.range.start, `Supply --${key} only once.`)
    if (value._tag !== 'word' && value._tag !== 'quoted') {
      return reject('Invalid', key, value.range.start, 'Use a literal word or quoted string.')
    }
    // A quote means text. An unquoted decimal can denote a number when
    // the field accepts one on the wire. Leave explicit text codecs alone.
    const number = Number(value.text)
    const encoded = Schema.toEncoded(schema.fields[key]!)
    literals[key] = value._tag === 'word' && decimal.test(value.text) && Number.isFinite(number) &&
      (SchemaAST.isNumber(encoded.ast) || Schema.is(encoded)(number)) ? number : value.text
  }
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
export function linkStarts(script: Pick<Script, 'file' | 'requirements' | 'imports' | 'starts'>, programs: Catalog, supplied: Catalog = {}) {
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
  const starts = script.starts.map(node => localStart(script, node, programs))
  for (const {alias, program} of starts) catalog[alias] = program
  return { catalog, starts }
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

export function link(script: Script, programs: Catalog, supplied: Catalog = {}) {
  const { catalog, starts } = linkStarts(script, programs, supplied)
  // In this host an external binding supplies reads, not a local operation
  // client. Don't wait for a matching event to discover a missing connection.
  const definitions = checkHandlers(script, catalog)
  for (const {chain} of definitions) {
    for (const branch of [chain, ...chain.handlers.map(handler => handler.chain)]) {
      for (const step of branch.steps) {
        if (step.kind === 'call' && script.requirements.includes(step.operation.binding)) {
          throw Error(`No operation client for supplied @${step.operation.binding}`)
        }
      }
    }
  }
  const { forward } = script

  function launch<C extends Connection, E, R>(connect: (start: Start) => Effect.Effect<C, E, R>) {
    return Effect.gen(function* () {
      const { hosts, calls } = yield* openStarts(starts, connect)
      // One event may have independent listeners. A waiting listener must not
      // block the others. Only the store owns progress between openings.
      async function handle(event: Occurrence, io: Progress): Promise<'pending' | 'done'> {
        let status: 'pending' | 'done' = 'done'
        for (const [index, definition] of definitions.entries()) {
          if (definition.when[0] !== event.source[0] || definition.when[1] !== event.source[1]) continue
          const id = io.key?.(event, definition) ?? JSON.stringify([event.id,index])
          const result = await run(definition, {...event,id}, { ...io, ...calls })
          if (result !== 'done') status = 'pending'
        }
        return status
      }
      return {hosts, handle}
    })
  }
  return { starts, catalog, definitions, forward, launch }
}
