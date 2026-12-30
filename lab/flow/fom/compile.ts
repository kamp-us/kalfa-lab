import { Schema } from 'effect'
import { errorTag, operation, type Catalog, type Endpoint } from '../flow.ts'
import { parse, type Path } from './parse.ts'

export type Slot = { id: string, alias?: string }
type Reference = { source: string, field: string }
type Mapping = { kind: 'map', fields: Record<string, Reference>, output: Slot }
export type Call = {
  kind: 'call'
  id: string
  operation: { binding: string, operation: string }
  // Only the legacy, unmapped failure call needs a local class on replay.
  directError?: Schema.Top
  success: Slot
}
export type Step = Mapping | Call
export type Chain = { steps: readonly [...Step[], Call], handlers: readonly Handler[] }
export type Handler = { source: { tag: string, sources: string[] }, input: Slot, chain: Chain }
export type Definition = { when: Endpoint, input: Slot, chain: Chain }

type Shape = { direct: Schema.Top } | { mapped: Schema.Struct.Fields }
type Value = { slot: Slot, shape: Shape }
type Scope = Map<string, Value>

function fieldsOf(schema: Schema.Top) {
  return (schema as { fields?: Schema.Struct.Fields }).fields
}

function checkInput(value: Shape, expected: Schema.Top, target: Endpoint) {
  if ('direct' in value) {
    if (value.direct !== expected) throw new Error(`Wrong input schema for ${target.join(':')}`)
    return
  }
  const fields = fieldsOf(expected)
  if (!fields || errorTag(expected)) throw new Error(`Expected record input for ${target.join(':')}`)
  for (const key of Object.keys(fields)) {
    if (!Object.hasOwn(value.mapped, key)) throw new Error(`Missing field ${key}`)
    if (value.mapped[key] !== fields[key]) throw new Error(`Wrong schema for field ${key}`)
  }
  for (const key of Object.keys(value.mapped)) {
    if (!Object.hasOwn(fields, key)) throw new Error(`Extra field ${key}`)
  }
}

export function compile(source: string, catalog: Catalog): Definition {
  const { when, first, success, failure, tag } = parse(source)
  const [binding, event] = when
  if (!Object.hasOwn(catalog, binding) || !Object.hasOwn(catalog[binding]!.events, event)) {
    throw new Error(`Missing event ${binding}#${event}`)
  }

  let next = 0
  const id = () => String(next++)
  const direct = (schema: Schema.Top): Value => ({ slot: { id: id() }, shape: { direct: schema } })
  const unused = new Set<Slot>()
  function bind(scope: Scope, alias: string | undefined, value: Value) {
    if (!alias) return
    if (scope.has(alias)) throw new Error(`Cannot shadow $${alias}`)
    value.slot.alias = alias
    scope.set(alias, value)
    unused.add(value.slot)
  }

  function path({ maps, call }: Path, current: Value, scope: Scope) {
    const steps: Mapping[] = []
    for (const map of maps) {
      bind(scope, map.alias, current)
      const fields: Record<string, Reference> = {}
      const mapped: Record<string, Schema.Constraint> = {}
      for (const { name, alias, field } of map.fields) {
        if (Object.hasOwn(fields, name)) throw new Error(`Duplicate field ${name}`)
        const from = alias ? scope.get(alias) : current
        if (!from) throw new Error(`Unknown name $${alias}`)
        if (alias) unused.delete(from.slot)
        const shape = from.shape
        const available = 'direct' in shape ? fieldsOf(shape.direct) : shape.mapped
        if (!available || !Object.hasOwn(available, field)) {
          throw new Error(`Unknown field ${alias ? '$' + alias : ''}.${field}`)
        }
        mapped[name] = available[field]!
        fields[name] = { source: from.slot.id, field }
      }
      current = { slot: { id: id() }, shape: { mapped } }
      steps.push({ kind: 'map', fields, output: current.slot })
    }
    bind(scope, call.alias, current)
    const declaration = operation(catalog, call.target)
    checkInput(current.shape, declaration.input, call.target)
    const reply = direct(declaration.success)
    const site: Call = {
      kind: 'call', id: id(), operation: { binding: call.target[0], operation: call.target[1] },
      success: reply.slot,
    }
    if (errorTag(declaration.input)) site.directError = declaration.input
    return { steps: [...steps, site] as const, site, reply, error: declaration.error }
  }

  const input = direct(catalog[binding]!.events[event]!)
  const scope: Scope = new Map()
  const start = path(first, input, scope)
  if (errorTag(start.error) !== tag) throw new Error(`Call must declare tagged error ${tag}`)
  // Both continuations inherit only names bound at the call, not each other's replies.
  const then = path(success, start.reply, new Map(scope))
  const error = direct(start.error)
  const handler = path(failure, error, new Map(scope))
  if (then.error !== Schema.Never || handler.error !== Schema.Never) {
    throw new Error('Terminal operations must not declare errors')
  }
  for (const slot of unused) throw new Error(`Unused name $${slot.alias}`)
  return {
    when, input: input.slot,
    chain: {
      steps: [...start.steps, ...then.steps],
      handlers: [{
        source: { tag, sources: [start.site.id] }, input: error.slot,
        chain: { steps: handler.steps, handlers: [] },
      }],
    },
  }
}
