import { Schema } from 'effect'
import { StartupRead, type Parameters } from './startup.ts'
import { carry, make, type Location } from '@kalfa/diagnostics/Diagnostic'
import { errorTag, operation, type Catalog, type Endpoint } from '../flow.ts'
import { parse, type parseOperation, type Field, type Path, type Route, type EventName } from './parse.ts'
import type { EventDeclaration } from './script.ts'
import { location, UnavailableValue, UnknownName, type SourceFile } from './name-error.ts'

const missingRecipient = make('fabsh/missing-recipient', {
  explain: 'A call can only address a Program visible in this script.',
})
const missingOperation = make('fabsh/missing-operation', {
  explain: 'A call must name an operation declared by its recipient.',
})

const wrongHandler = make('fabsh/wrong-handler', {
  explain: 'An event handler can only catch a failure the call declares.',
})

const missingHandler = make('fabsh/missing-handler', {
  explain: 'A chain started by an event has no waiting caller to answer.',
})

const wrongParameters = make('fabsh/operation-fields', {
  explain: 'This operation passes its input directly to its first call.',
})

const wrongInput = make('fabsh/wrong-input', {
  explain: 'A direct call must accept the schema supplied by the preceding step.',
})

export type Slot = { id: string, alias?: string }
type Reference = { source: string, field: string } | { binding: string, output: string }
type Mapping = { kind: 'map', fields: Record<string, Reference>, output: Slot }
export type Call = {
  kind: 'call'
  id: string
  operation: { binding: string, operation: string }
  location?: Location
  // Only the legacy, unmapped failure call needs a local class on replay.
  directError?: Schema.Top
  // Only the final call of a scripted operation can return a refusal.
  forwardError?: Schema.Codec<unknown, unknown>
  success: Slot
}
export type Emit = { kind:'emit', event:EventName, schema:Schema.Struct<Fields> }
export type Step = Mapping | Call | Emit
export type Chain = { steps: readonly [...Step[], Call | Emit], handlers: readonly Handler[] }
export type Handler = { source: { tag: string, sources: string[] }, input: Slot, chain: Chain, location?: Location }
export type Body = { input: Slot, chain: Chain }
export type Definition = Body & { when: Endpoint }

type Fields = Readonly<Record<string, Schema.Codec<unknown,unknown>>>
type Mapped = Record<string, Fields[string] | StartupRead>
type Shape = { direct: Schema.Top } | { mapped: Mapped }
type Value = { slot: Slot, shape: Shape }
type Scope = Map<string, Value>

function fieldsOf(schema: Schema.Top) {
  return (schema as { fields?: Fields }).fields
}

function shapeFields(shape: Shape) {
  return 'direct' in shape ? fieldsOf(shape.direct) : shape.mapped
}

function offersField(scope: Scope, field: string) {
  for (const { shape } of scope.values()) {
    const fields = shapeFields(shape)
    if (fields && Object.hasOwn(fields, field)) return true
  }
  return false
}

function checkInput(value: Shape, expected: Schema.Top, {target, offset}: Path['call'], file?: SourceFile) {
  if ('direct' in value) {
    if (value.direct !== expected) {
      const message = `Wrong input schema for ${target.join(':')}`
      if (!file) throw Error(message)
      const supplied = fieldsOf(value.direct), required = fieldsOf(expected)
      const list = (fields: Schema.Struct.Fields) => `{ ${Object.keys(fields).join(', ')} }`
      const hint = supplied && required && list(supplied) !== list(required)
        ? `The previous step supplies ${list(supplied)}. @${target.join(':')} needs ${list(required)}.`
        : `Check that the preceding step supplies the exact input schema declared by @${target.join(':')}.`
      const diagnostic = carry(wrongInput, {message, hint, location:location(file, offset)})
      throw Object.assign(Error(message), {diagnostic})
    }
    return
  }
  const fields = fieldsOf(expected)
  if (!fields || errorTag(expected)) throw new Error(`Expected record input for ${target.join(':')}`)
  for (const key of Object.keys(fields)) {
    if (!Object.hasOwn(value.mapped, key)) throw new Error(`Missing field ${key}`)
    const source = value.mapped[key]
    if (source instanceof StartupRead) source.expect(fields[key]!)
    else if (source !== fields[key]) throw new Error(`Wrong schema for field ${key}`)
  }
  for (const key of Object.keys(value.mapped)) {
    if (!Object.hasOwn(fields, key)) throw new Error(`Extra field ${key}`)
  }
}

export function compile(source: string, catalog: Catalog, file?: SourceFile): Definition {
  return compileHandler(parse(source), catalog, file)
}

export function compileHandler(parsed: ReturnType<typeof parse>, catalog: Catalog, file?: SourceFile, parameters?: Parameters, declared?: EventDeclaration): Definition {
  const { when } = parsed
  const [binding, event] = when
  if (!Object.hasOwn(catalog, binding) || !Object.hasOwn(catalog[binding]!.events, event)) {
    throw new Error(`Missing event ${binding}#${event}`)
  }

  const { body } = compileBody('handler', parsed, catalog[binding]!.events[event]!, catalog, file, parameters, declared)
  return { when, ...body }
}

export function resolveCall(call: Path['call'], catalog: Catalog, file?: SourceFile) {
  const [recipient, name] = call.target
  if (file && !Object.hasOwn(catalog,recipient)) {
    const message = `Missing Program ${recipient}`
    const names = Object.keys(catalog).map(alias => `@${alias}`)
    const hint = names.length ? `Available here: ${names.join(', ')}` : 'Start a Program before calling it.'
    const diagnostic = carry(missingRecipient,{message,hint,location:location(file,call.offset)})
    throw Object.assign(Error(message),{diagnostic})
  }
  const ops = catalog[recipient]?.operations
  if (file && ops && !Object.hasOwn(ops, name)) {
    const choices = Object.keys(ops).map(op => `@${recipient}:${op}`)
    const message = `Missing operation @${recipient}:${name}`
    const hint = choices.length ? `Available calls: ${choices.join(', ')}` : `@${recipient} has no operations.`
    const diagnostic = carry(missingOperation, {message, hint, location:location(file, call.offset)})
    throw Object.assign(Error(message), {diagnostic})
  }
  return operation(catalog, call.target)
}

export function compileOperation(parsed: ReturnType<typeof parseOperation>, catalog: Catalog, file: SourceFile, parameters: Parameters) {
  const { input } = resolveCall(parsed.first.call, catalog, file)
  const fields = fieldsOf(input)
  if (!fields || errorTag(input)) throw Error('Expected a struct input for the first call')
  const expected = Object.keys(fields).map(name => `--${name}`)
  const missing = new Set(expected)
  const invalid = parsed.flags.find(({flag}) => !flag || !missing.delete(flag))
  if (invalid || missing.size) {
    const message = `Expected input flags: ${expected.join(' ') || '(none)'}`
    const hint = `Use the fields required by @${parsed.first.call.target.join(':')} exactly once each.`
    const diagnostic = carry(wrongParameters, {message, hint, location:location(file, invalid?.offset ?? parsed.offset)})
    throw Object.assign(Error(message), {diagnostic})
  }
  for (const key of Object.keys(fields)) if (parameters.has(key)) throw Error(`Cannot shadow $${key}`)
  const { body, reply, error } = compileBody('operation', parsed, input, catalog, file, parameters)
  return { body, declaration: { input, success: reply, error } }
}

const eventMismatch = make('fabsh/event-mismatch', {
  explain: 'Emit the declared fields and use ! on both names for a final event, or neither for an ordinary one.',
})
function emission(event: EventName, shape: Shape, declared?: EventDeclaration, file?: SourceFile): Emit {
  const label = ({name,final}: EventName) => name + (final ? '!' : '')
  function reject(message: string, hint: string): never {
    if (!file) throw Error(message)
    const diagnostic = carry(eventMismatch,{message,hint,location:location(file,event.offset)})
    throw Object.assign(Error(message),{diagnostic})
  }
  if (!declared) return reject(`Undeclared event #${label(event)}`, 'Declare the event before its handler.')
  if (label(event) !== label(declared)) {
    return reject(`#${label(event)} does not match ${label(declared)}`,`Emit #${label(declared)} here.`)
  }
  const fields = shapeFields(shape)
  if (!fields || Object.keys(fields).length !== declared.fields.length || declared.fields.some(key => !Object.hasOwn(fields,key))) {
    return reject(`Wrong fields for #${event.name}`,`Supply exactly { ${declared.fields.join(', ')} }.`)
  }
  const entries = declared.fields.map(key => {
    const codec = fields[key]!
    if (codec instanceof StartupRead) return reject(`Cannot infer event field ${key}`, 'Map a typed value from the handler.')
    return [key,codec] as const
  })
  return {kind:'emit',event,schema:Schema.Struct(Object.fromEntries(entries))}
}

type Routes = { first: Route, success: Route[], refusal?: ReturnType<typeof parse>['refusal'] }
function compileBody(kind: 'handler' | 'operation', { first, success, refusal }: Routes, schema: Schema.Top, catalog: Catalog, file?: SourceFile, parameters?: Parameters, declared?: EventDeclaration) {
  const failure = refusal?.failure
  let next = 0
  const id = () => String(next++)
  const direct = (schema: Schema.Top): Value => ({ slot: { id: id() }, shape: { direct: schema } })
  const unused = new Set<Slot>()
  function bind(scope: Scope, alias: string | undefined, value: Value) {
    if (!alias) return
    if (scope.has(alias) || parameters?.has(alias)) throw new Error(`Cannot shadow $${alias}`)
    value.slot.alias = alias
    scope.set(alias, value)
    unused.add(value.slot)
  }

  // Only recommend a concrete read when the incoming refusal has the field
  // the next call asks for, with the very same schema. Don't guess by type alone.
  function refusalRead(route: Path, current: Value, field: string) {
    if (route !== failure || route.maps.length !== 1 || !('direct' in current.shape)) return
    const [target, op] = route.call.target
    const input = catalog[target]?.operations?.[op]?.input
    const supplied = fieldsOf(current.shape.direct)
    const required = input && fieldsOf(input)
    if (!supplied || !required || !Object.hasOwn(supplied, field) || !Object.hasOwn(required, field)) return
    if (supplied[field] !== required[field]) return
    const alias = current.slot.alias
    return `${alias ? '$' + alias : ''}.${field}`
  }

  function refusalHint(current: Value) {
    const direct = 'direct' in current.shape
    if (current.slot.alias && unused.has(current.slot)) {
      const source = direct ? 'the refusal' : 'the previous mapping'
      return `Read a field from ${source} through $${current.slot.alias}.`
    }
    return direct
      ? 'Use a field from the refusal or a name bound before the call.'
      : 'Use a field from the previous mapping or a name already bound on this refusal path.'
  }

  function missingName(route: Route, current: Value, scope: Scope, alias: string, { name, field, offset }: Field) {
    if (!file) return new Error(`Unknown name $${alias}`)
    // Success has already been checked when compiling the refusal. Its bindings
    // explain a failed lookup but never participate in resolving a read.
    const declaration = refusal && route === refusal.failure
      ? success.flatMap(path => 'call' in path ? [...path.maps, path.call] : path.maps).find(step => step.binding?.alias === alias)?.binding
      : undefined
    // A typo in $commment.body shouldn't change which field the author reads.
    const possibleTypo = !declaration && offersField(scope, field)
    const candidate = possibleTypo || !('call' in route) ? undefined : refusalRead(route, current, name)
    let hint = 'Check the spelling or bind the name before this read on the same path.'
    if (candidate) hint = `Use ${candidate} from the refusal here.`
    else if (declaration) hint = refusalHint(current)
    const successValue = declaration && successScope.get(alias)
    if (successValue && unused.has(successValue.slot)) {
      hint += ` Remove only the unused $${alias} binding on the success path; keep the -> and the step that follows.`
    }
    const read = { alias, location: location(file, offset), hint }
    return declaration && refusal ? new UnavailableValue({
      ...read, declaration: location(file, declaration.offset), errorHandler: location(file, refusal.errorHandler),
    }) : new UnknownName(read)
  }

  function mapped(route: Route, current: Value, scope: Scope) {
    const { maps } = route
    const steps: Mapping[] = []
    for (const map of maps) {
      bind(scope, map.binding?.alias, current)
      const fields: Record<string, Reference> = Object.create(null)
      const mapped: Mapped = Object.create(null)
      for (const read of map.fields) {
        const { name, alias, field } = read
        if (Object.hasOwn(fields, name)) throw new Error(`Duplicate field ${name}`)
        if (read.outputBinding) {
          // There is no checkpoint for a completed call awaiting a new mapping.
          if (route !== first) throw new Error('Output reads must precede the first call')
          const binding = read.outputBinding
          if (!Object.hasOwn(catalog, binding)) throw new Error(`Missing Program ${binding}`)
          const { outputs } = catalog[binding]!
          if (!outputs || !Object.hasOwn(outputs, field)) throw new Error(`Missing output @${binding}.${field}`)
          mapped[name] = outputs[field]!
          fields[name] = { binding, output: field }
          continue
        }
        if (read.argument && parameters?.has(field)) {
          mapped[name] = parameters.read(field, read.offset)
          fields[name] = {source:'startup',field}
          continue
        }
        // Only operations declare per-invocation arguments. Event fields
        // are read as .field, never as an undeclared $field.
        if (read.argument && kind === 'handler') {
          if (parameters) parameters.read(field, read.offset)
          throw Error(`Unknown name $${field}`)
        }
        let from = read.argument ? input : current
        if (alias) {
          const bound = scope.get(alias)
          if (!bound) throw missingName(route, current, scope, alias, read)
          unused.delete(bound.slot)
          from = bound
        }
        const available = shapeFields(from.shape)
        if (!available || !Object.hasOwn(available, field)) {
          if (read.argument && file) {
            const names = Object.keys(available ?? {}).map(key => '$' + key)
            throw new UnknownName({alias:field, location:location(file, read.offset),
              hint:names.length ? `Operation arguments: ${names.join(', ')}` : 'This operation takes no arguments.'})
          }
          throw new Error(`Unknown field ${alias ? '$' + alias : ''}.${field}`)
        }
        mapped[name] = available[field]!
        fields[name] = { source: from.slot.id, field }
      }
      current = { slot: { id: id() }, shape: { mapped } }
      steps.push({ kind: 'map', fields, output: current.slot })
    }
    return { steps, current }
  }
  function path(route: Path, value: Value, scope: Scope) {
    const { steps, current } = mapped(route,value,scope)
    const { call } = route
    bind(scope, call.binding?.alias, current)
    const declaration = resolveCall(call, catalog, file)
    checkInput(current.shape, declaration.input, call, file)
    const reply = direct(declaration.success)
    const site: Call = {
      kind: 'call', id: id(), operation: { binding: call.target[0], operation: call.target[1] },
      success: reply.slot,
      ...(file && { location: location(file, call.offset) }),
    }
    if (errorTag(declaration.input)) site.directError = declaration.input
    return { steps: [...steps, site] as const, site, reply, declaration }
  }

  const input = direct(schema)
  const scope: Scope = new Map()
  const successScope = new Map(scope)
  function finish(route: Extract<Route,{emit:EventName}>, value: Value, scope: Scope) {
    const {steps, current} = mapped(route,value,scope)
    const emit = emission(route.emit,current.shape,declared,file)
    return [...steps,emit] as const
  }
  if ('emit' in first) {
    if (refusal || success.length) throw Error('An event ends this chain')
    const steps = finish(first,input,scope)
    for (const slot of unused) throw Error(`Unused name $${slot.alias}`)
    const body: Body = {input:input.slot,chain:{steps,handlers:[]}}
    return {body,reply:Schema.Never,error:Schema.Never}
  }
  const start = path(first, input, scope)
  if (refusal && errorTag(start.declaration.error) !== refusal.tag) {
    const message = `Call must declare tagged error ${refusal.tag}`
    if (!file) throw Error(message)
    const target = `@${first.call.target.join(':')}`
    const tag = errorTag(start.declaration.error)
    const hint = tag ? `${target} can return ${tag}. Use on ${tag} instead of on ${refusal.tag}.`
      : `${target} declares no single tagged error to handle.`
    const diagnostic = carry(wrongHandler, {message, hint, location:location(file, refusal.errorHandler)})
    throw Object.assign(Error(message), {diagnostic})
  }
  // Both continuations inherit only names bound at the call, not each other's replies.
  for (const [name,value] of scope) successScope.set(name,value)
  const prefix: Step[] = []
  let ending: ReturnType<typeof finish> | undefined
  let last = start
  function checkCall(call: ReturnType<typeof path>, final: boolean) {
    const { error } = call.declaration
    if (error === Schema.Never) return
    const tag = errorTag(error)
    if (kind === 'operation' && final && tag !== undefined) {
      call.site.forwardError = error
      return
    }
    const { binding, operation } = call.site.operation
    const message = `Unhandled ${tag ?? 'error'} from @${binding}:${operation}`
    if (!tag || !call.site.location || kind !== 'handler' || call !== start) throw Error(message)
    const hint = `Add on ${tag} inside this event handler.`
    const diagnostic = carry(missingHandler, {message, hint, location:call.site.location})
    throw Object.assign(Error(message), {diagnostic})
  }
  if (!refusal) checkCall(start, success.length === 0)
  for (const [index, route] of success.entries()) {
    prefix.push(...last.steps)
    if ('emit' in route) {
      if (index !== success.length - 1) throw Error('An event ends this chain')
      ending = finish(route,last.reply,successScope)
      break
    }
    last = path(route, last.reply, successScope)
    checkCall(last, index === success.length - 1)
  }
  const handlers: Handler[] = []
  if (refusal) {
    const error = direct(start.declaration.error)
    const handler = path(refusal.failure, error, new Map(scope))
    checkCall(handler, true)
    handlers.push({
      source: { tag: refusal.tag, sources: [start.site.id] }, input: error.slot,
      ...(file && { location: location(file, refusal.errorHandler) }),
      chain: { steps: handler.steps, handlers: [] },
    })
  }
  for (const slot of unused) throw new Error(`Unused name $${slot.alias}`)
  const body: Body = { input: input.slot, chain: { steps: [...prefix, ...(ending ?? last.steps)], handlers } }
  return { body, reply: last.declaration.success, error: last.site.forwardError ?? Schema.Never }
}
